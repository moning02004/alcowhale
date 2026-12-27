"""AI 분석(그리고 추천, recommend.py)을 요청과 떼어 뒤에서 돌린다 (웹 검색까지 하면 30초~1분 넘게 걸려 프록시 제한에 걸리지 않게).

워커 프로세스마다 작은 스레드 풀 하나. 프로세스가 내려가면 하던 분석은 '오래 걸림'으로 실패 처리된다(STALE_AFTER).
가족 규모라 큐 서버를 따로 두지 않는다.
"""
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from django.conf import settings
from django.db import close_old_connections
from django.utils import timezone

from apps import ai
from apps.drinks.models import Analysis, Drink, normalize_name
from apps.files import storage

log = logging.getLogger(__name__)
STALE_AFTER = timedelta(minutes=6)
_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="ai")


def pool() -> ThreadPoolExecutor:
    """AI 일(사진 분석·추천)을 같이 돌리는 풀"""
    return _pool


def find_same_drink(group_id: int, result: dict) -> Drink | None:
    keys = {normalize_name(result.get("name", "")), normalize_name(result.get("name_original", ""))} - {""}
    if not keys:
        return None
    qs = Drink.objects.filter(group_id=group_id, normalized_name__in=keys)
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
    finally:
        close_old_connections()


def submit(analysis_id: int) -> None:
    if getattr(settings, "ANALYSIS_INLINE", False):  # 테스트
        run(analysis_id)
    else:
        _pool.submit(run, analysis_id)


def expire_if_stale(a: Analysis) -> Analysis:
    if a.status in (Analysis.PENDING, Analysis.RUNNING) and timezone.now() - a.created_at > STALE_AFTER:
        a.status, a.error, a.finished_at = Analysis.FAILED, "시간이 너무 오래 걸렸어요. 다시 해 주세요.", timezone.now()
        a.save(update_fields=["status", "error", "finished_at"])
    return a
