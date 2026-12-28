"""AI 분석(그리고 추천, recommend.py)을 요청과 떼어 뒤에서 돌린다 (웹 검색까지 하면 30초~1분 넘게 걸려 프록시 제한에 걸리지 않게).

워커 프로세스마다 작은 스레드 풀 하나. 프로세스가 내려가면 하던 분석은 '오래 걸림'으로 실패 처리된다(STALE_AFTER).
가족 규모라 큐 서버를 따로 두지 않는다.
"""
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from django.conf import settings
from django.db import close_old_connections, transaction
from django.utils import timezone

from apps import ai
from apps.drinks import bottle_lookup
from apps.drinks.models import Analysis, Drink, Record, normalize_name
from apps.files import storage

log = logging.getLogger(__name__)
STALE_AFTER = timedelta(minutes=6)
_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="ai")


def pool() -> ThreadPoolExecutor:
    """AI 일(사진 분석·추천)을 같이 돌리는 풀"""
    return _pool


DRINK_FIELDS = ["name", "name_original", "short_name", "category", "subtype", "producer", "country", "region", "vintage",
                "age_years", "abv", "volume_ml", "ingredients", "description", "tasting_notes", "food_pairing",
                "serving", "market_price_low", "market_price_high", "sources", "bottle"]
UNKNOWN_NAME = "이름 모를 술"


def find_same_drink(group_id: int, result: dict, exclude: int | None = None) -> Drink | None:
    keys = {normalize_name(result.get("name", "")), normalize_name(result.get("name_original", ""))} - {""}
    if not keys:
        return None
    qs = Drink.objects.filter(group_id=group_id, normalized_name__in=keys, pending=False).exclude(id=exclude)
    if result.get("vintage"):
        same_vintage = qs.filter(vintage=result["vintage"]).first()
        if same_vintage:
            return same_vintage
    return qs.order_by("-updated_at").first()


def run(analysis_id: int) -> None:
    close_old_connections()
    try:
        a = Analysis.objects.select_related("photo").get(id=analysis_id)
        a.status, a.provider = Analysis.RUNNING, settings.AI_PROVIDER
        a.save(update_fields=["status", "provider"])
        try:
            result, model = ai.analyze(storage.get_bytes(a.photo.key), "image/webp")
            a.result, a.model, a.status = result, model, Analysis.DONE
            a.matched_drink = find_same_drink(a.group_id, result) if result.get("is_drink") else None
        except ai.AIError as e:
            a.status, a.error = Analysis.FAILED, str(e)[:300]
        except Exception:
            log.exception("AI 분석 %s 실패", analysis_id)
            a.status, a.error = Analysis.FAILED, "분석 중에 문제가 생겼어요. 다시 해 주세요."
        a.finished_at = timezone.now()
        a.save(update_fields=["status", "result", "model", "error", "matched_drink", "finished_at"])
        if a.record_id:
            finish_capture(a, apply_to_record(a))
    finally:
        close_old_connections()


def finish_capture(a: Analysis, drink: Drink | None) -> None:
    """찍어서 캐비넷에 넣기의 나머지: 웹에서 병 찾기 → 다 됨 → 투게더 푸시 (화면을 닫았어도 여기서 끝까지)"""
    from apps.sso import together
    try:
        if drink is not None and drink.name != UNKNOWN_NAME and bottle_lookup.wanted(drink):
            a.stage = Analysis.BOTTLE
            a.save(update_fields=["stage"])
            bottle_lookup.run(drink.id)
        a.stage = Analysis.FINISHED
        a.save(update_fields=["stage"])
    except Exception:
        log.exception("캐비넷 넣기 %s 마무리 실패", a.id)
        a.stage = Analysis.FINISHED
        a.save(update_fields=["stage"])
    if drink is None:
        return
    drink.refresh_from_db()
    if drink.name == UNKNOWN_NAME:
        together.notify(a.requested_by_id, "캐비넷에 넣었어요", "어떤 술인지 알아보지 못했어요. 이름을 적어 주세요.", f"drinks/{drink.id}")
    else:
        together.notify(a.requested_by_id, "캐비넷에 추가했어요", drink.name, f"drinks/{drink.id}")


@transaction.atomic
def apply_to_record(a: Analysis) -> Drink | None:
    """찍어서 바로 기록한 술(임시)을 분석 결과로 채운다. 술장에 같은 술이 있으면 기록을 그 술로 옮기고 임시 술은 지운다.
    알아보지 못했으면 '이름 모를 술'로 남겨 사람이 고치게 한다."""
    r = Record.objects.select_related("drink").filter(id=a.record_id).first()
    if r is None:
        return None  # 그새 지웠다
    if not r.drink.pending:
        return r.drink  # 사람이 이미 고쳤다
    temp = r.drink
    result = a.result if a.status == Analysis.DONE and a.result and a.result.get("is_drink") else None
    if result is None:
        temp.name, temp.pending = UNKNOWN_NAME, False
        temp.save(update_fields=["name", "pending"])
        return temp
    fields = {k: result[k] for k in DRINK_FIELDS if k in result}
    same = find_same_drink(a.group_id, result, exclude=temp.id)
    if same is None:
        for k, v in fields.items():
            setattr(temp, k, v)
        temp.pending = False
        temp.save()
        return temp
    changed = [k for k, v in fields.items() if v not in (None, "", [], {}) and not getattr(same, k)]
    for k in changed:
        setattr(same, k, fields[k])
    if same.label_photo_id is None:
        same.label_photo_id = temp.label_photo_id
        changed.append("label_photo")
    if changed:
        same.save()
    Record.objects.filter(drink=temp).update(drink=same)
    temp.delete()
    return same


def submit(analysis_id: int) -> None:
    if getattr(settings, "ANALYSIS_INLINE", False):  # 테스트
        run(analysis_id)
    else:
        _pool.submit(run, analysis_id)


def expire_if_stale(a: Analysis) -> Analysis:
    if a.status in (Analysis.PENDING, Analysis.RUNNING) and timezone.now() - a.created_at > STALE_AFTER:
        a.status, a.error, a.finished_at = Analysis.FAILED, "시간이 너무 오래 걸렸어요. 다시 해 주세요.", timezone.now()
        a.save(update_fields=["status", "error", "finished_at"])
    if a.stage in (Analysis.ANALYZING, Analysis.BOTTLE) and timezone.now() - a.created_at > STALE_AFTER:
        a.stage = Analysis.GAVE_UP  # 서버가 내려가 멈췄다 — 기록은 남아 있으니 다시 찍을 수 있게
        a.save(update_fields=["stage"])
    return a
