"""추천받기: 고른 술(선택) + 원하는 맛 필터(선택, taste.py) + 우리 집 평가·메모 + 만족한/실망한 술을
글로 묶어 AI 에 넘기고, 뒤에서 돌린다. 고른 술과 필터 중 하나는 있어야 한다.

AI 에는 술 이름·특징·평가·메모만 간다 (누가 마셨는지·산 값·사진은 보내지 않는다).
"""
import logging

from django.conf import settings
from django.db import close_old_connections
from django.db.models import Avg, Count, Q
from django.utils import timezone

from apps import ai
from apps.drinks import jobs, taste
from apps.drinks.models import CATEGORY_LABELS, Drink, Recommendation, Record, RecordNote

log = logging.getLogger(__name__)
MAX_PICK = 5
RATING_WORD = {Record.GOOD: "만족", Record.OK: "보통", Record.BAD: "실망"}


def _drinks_with_ratings(group_id: int):
    return (Drink.objects.filter(group_id=group_id)
            .annotate(n=Count("records"), avg=Avg("records__rating"),
                      good=Count("records", filter=Q(records__rating=Record.GOOD)),
                      bad=Count("records", filter=Q(records__rating=Record.BAD))))


def _line(d: Drink) -> str:
    kind = " / ".join(x for x in (CATEGORY_LABELS.get(d.category, "기타"), d.subtype) if x)
    where = " ".join(x for x in (d.country, d.region) if x)
    bits = [f"{d.name}" + (f" ({d.name_original})" if d.name_original and d.name_original != d.name else ""), kind]
    if d.producer:
        bits.append(f"생산자 {d.producer}")
    if where:
        bits.append(where)
    if d.vintage:
        bits.append(f"{d.vintage} 빈티지")
    if d.age_years:
        bits.append(f"{d.age_years}년 숙성")
    if d.ingredients:
        bits.append("원료 " + ", ".join(d.ingredients[:4]))
    if d.tasting_notes:
        bits.append("맛 " + ", ".join(d.tasting_notes[:5]))
    return " · ".join(bits)


def build_context(group_id: int, picked_ids: list[int], mode: str, note: str, taste_filter: dict | None = None) -> str:
    drinks = {d.id: d for d in _drinks_with_ratings(group_id)}
    lines = ["# 고른 술과 우리 집 평가"] if picked_ids else [
        "# 고른 술 없음 — 아래 '바라는 맛'과 우리 집이 만족한/실망한 술을 보고 추천한다"]
    for did in picked_ids:
        d = drinks[did]
        lines.append(f"- {_line(d)}")
        lines.append(f"  우리 평가: {d.n}번 마심, 만족 {d.good}번, 실망 {d.bad}번")
        # 마시면서 남긴 메모 (날짜 순 — 딴 날부터 맛이 어떻게 바뀌었는지)
        notes = list(RecordNote.objects.filter(record__drink=d).order_by("-noted_on")
                     .values_list("record__rating", "noted_on", "text")[:6])
        for rating, noted_on, text in reversed(notes):
            lines.append(f"  메모({RATING_WORD.get(rating, '')}, {noted_on:%Y-%m-%d}): {text.strip()[:150]}")

    others = [d for did, d in drinks.items() if did not in picked_ids and d.n]
    loved = sorted([d for d in others if (d.avg or 0) >= 0.5], key=lambda d: (-(d.avg or 0), -d.n))[:8]
    meh = sorted([d for d in others if d.bad], key=lambda d: ((d.avg or 0), -d.bad))[:8]
    if loved:
        lines += ["", "# 우리 집이 좋아한 다른 술"] + [f"- {_line(d)}" for d in loved]
    if meh:
        lines += ["", "# 우리 집이 실망한 술 (이런 특징은 피하기)"] + [f"- {_line(d)}" for d in meh]

    lines += ["", "# 이미 술장에 있는 술 (추천하지 않기)",
              ", ".join(d.name for d in list(drinks.values())[:200])]
    wanted = taste.describe(taste_filter or {})
    if wanted:
        lines += ["", "# 바라는 맛 (꼭 지킨다)"] + wanted
    lines += ["", "# 조건"]
    if not wanted:
        lines.append("- 고른 술과 같은 종류 안에서 추천한다." if mode == Recommendation.SIMILAR
                     else "- 종류에 얽매이지 말고, 이 취향이면 좋아할 다른 종류의 술도 섞어서 추천한다.")
    if note:
        lines.append(f"- 바라는 점: {note}")
    return "\n".join(lines)


def run(rec_id: int) -> None:
    close_old_connections()
    try:
        rec = Recommendation.objects.get(id=rec_id)
        rec.status, rec.provider = Recommendation.RUNNING, settings.AI_PROVIDER
        rec.save(update_fields=["status", "provider"])
        try:
            ids = [p["id"] for p in rec.picked]
            if Drink.objects.filter(group_id=rec.group_id, id__in=ids).count() != len(ids):
                raise ai.AIError("고른 술 중에 술장에서 지워진 것이 있어요. 다시 골라 주세요.")
            context = build_context(rec.group_id, ids, rec.mode, rec.note, rec.taste)
            rec.result, rec.model = ai.recommend(context, [p["name"] for p in rec.picked])
            rec.status = Recommendation.DONE
        except ai.AIError as e:
            rec.status, rec.error = Recommendation.FAILED, str(e)[:300]
        except Exception:
            log.exception("추천 %s 실패", rec_id)
            rec.status, rec.error = Recommendation.FAILED, "추천 중에 문제가 생겼어요. 다시 해 주세요."
        rec.finished_at = timezone.now()
        rec.save(update_fields=["status", "result", "model", "error", "finished_at"])
    finally:
        close_old_connections()


def submit(rec_id: int) -> None:
    if getattr(settings, "ANALYSIS_INLINE", False):  # 테스트
        run(rec_id)
    else:
        jobs.pool().submit(run, rec_id)


def expire_if_stale(rec: Recommendation) -> Recommendation:
    if rec.status in (Recommendation.PENDING, Recommendation.RUNNING) and timezone.now() - rec.created_at > jobs.STALE_AFTER:
        rec.status, rec.error, rec.finished_at = Recommendation.FAILED, "시간이 너무 오래 걸렸어요. 다시 해 주세요.", timezone.now()
        rec.save(update_fields=["status", "error", "finished_at"])
    return rec


def rec_json(rec: Recommendation) -> dict:
    return {"id": rec.id, "status": rec.status, "error": rec.error or None, "picked": rec.picked, "mode": rec.mode,
            "note": rec.note, "taste": rec.taste or None, "taste_summary": taste.summary(rec.taste or {}), "provider": rec.provider, "model": rec.model, "result": rec.result,
            "created_at": rec.created_at.isoformat(),
            "requested_by": (rec.requested_by.first_name or rec.requested_by.username) if rec.requested_by else None}
