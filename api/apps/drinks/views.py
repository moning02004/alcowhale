import uuid
from collections import defaultdict
from datetime import date, timedelta

from django.db import transaction
from django.db.models import Avg, Count, F, Max, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps import ai
from apps.drinks import bottle_lookup, jobs, recommend, stats, taste
from apps.drinks.models import CATEGORY_KEYS, Analysis, Drink, Photo, Recommendation, Record, RecordNote, normalize_name
from apps.drinks.serializers import (
    DrinkInput,
    NoteInput,
    RecordInput,
    analysis_json,
    drink_brief,
    drink_json,
    note_json,
    photo_json,
    record_json,
)
from apps.files import images, storage
from apps.groups.access import membership

MAX_UPLOAD = 25 * 1024 * 1024


def parse_month(value: str | None) -> tuple[int, int] | None:
    try:
        y, m = (int(x) for x in (value or "").split("-"))
        date(y, m, 1)
        return y, m
    except (ValueError, TypeError):
        return None


def price_histories(group_id: int, drink_ids) -> dict[int, list[tuple[int, int]]]:
    """술마다 [(기록 id, 산 값)] — 싼지 비싼지를 우리 그룹이 전에 산 값과 비교할 때"""
    out: dict[int, list[tuple[int, int]]] = defaultdict(list)
    for rid, did, price in Record.objects.filter(group_id=group_id, drink_id__in=set(drink_ids),
                                                 purchase_price__isnull=False).values_list("id", "drink_id",
                                                                                            "purchase_price"):
        out[did].append((rid, price))
    return out


def records_json(group_id: int, records) -> list[dict]:
    records = list(records)
    hist = price_histories(group_id, [r.drink_id for r in records])
    return [record_json(r, [p for i, p in hist.get(r.drink_id, []) if i != r.id]) for r in records]


def record_queryset(group_id: int):
    return (Record.objects.filter(group_id=group_id)
            .select_related("drink", "drink__label_photo", "user").prefetch_related("photos", "notes__user"))


# ---- 사진 ----------------------------------------------------------------------

class PhotoUploadView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "photo"

    def post(self, request, group_id):
        membership(request.user, group_id)
        f = request.FILES.get("file")
        if f is None:
            return Response({"file": ["사진을 골라 주세요."]}, status=400)
        if f.size > MAX_UPLOAD:
            return Response({"file": ["사진이 너무 커요 (25MB 까지)."]}, status=400)
        try:
            out = images.process(f.read())
        except images.BadImage as e:
            return Response({"file": [str(e)]}, status=400)
        base = f"groups/{group_id}/photos/{uuid.uuid4().hex}"
        storage.put_bytes(f"{base}.webp", out.full, "image/webp")
        storage.put_bytes(f"{base}_t.webp", out.thumb, "image/webp")
        p = Photo.objects.create(group_id=group_id, uploaded_by=request.user, key=f"{base}.webp",
                                 thumb_key=f"{base}_t.webp", width=out.width, height=out.height)
        return Response(photo_json(p), status=201)


# ---- AI 분석 -------------------------------------------------------------------

class AnalysisCreateView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "analysis"

    def get(self, request, group_id):
        """AI 가 켜져 있는지 (웹이 '사진으로 알아보기'를 보일지)"""
        membership(request.user, group_id)
        return Response({"enabled": ai.enabled(), "provider": ai.provider_label()})

    def get_throttles(self):
        return super().get_throttles() if self.request.method == "POST" else []

    def post(self, request, group_id):
        membership(request.user, group_id)
        if not ai.enabled():
            return Response({"detail": "AI 분석이 꺼져 있어요. 직접 입력해 주세요."}, status=503)
        photo = get_object_or_404(Photo, id=request.data.get("photo_id"), group_id=group_id)
        a = Analysis.objects.create(group_id=group_id, photo=photo, requested_by=request.user)
        transaction.on_commit(lambda: jobs.submit(a.id))
        return Response(analysis_json(a), status=202)


class AnalysisDetailView(APIView):
    def get(self, request, analysis_id):
        a = get_object_or_404(Analysis.objects.select_related("photo", "matched_drink"), id=analysis_id)
        membership(request.user, a.group_id)
        return Response(analysis_json(jobs.expire_if_stale(a)))


# ---- 술장 ----------------------------------------------------------------------

def _drink_stats_qs(group_id: int):
    return (Drink.objects.filter(group_id=group_id).select_related("label_photo")
            .annotate(record_count=Count("records"), avg_rating=Avg("records__rating"),
                      last_drank_on=Max("records__drank_on"),
                      good=Count("records", filter=Q(records__rating=Record.GOOD)),
                      bad=Count("records", filter=Q(records__rating=Record.BAD))))


def _with_stats(d) -> dict:
    data = drink_brief(d)
    data.update({"record_count": d.record_count,
                 "avg_rating": round(d.avg_rating, 2) if d.avg_rating is not None else None,
                 "last_drank_on": d.last_drank_on.isoformat() if d.last_drank_on else None,
                 "good": d.good, "bad": d.bad, "producer": d.producer, "country": d.country,
                 "market_price_low": d.market_price_low, "market_price_high": d.market_price_high})
    return data


class DrinkListView(APIView):
    def get(self, request, group_id):
        membership(request.user, group_id)
        qs = _drink_stats_qs(group_id)
        category = request.GET.get("category")
        if category in CATEGORY_KEYS:
            qs = qs.filter(category=category)
        q = request.GET.get("q", "").strip()
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(name_original__icontains=q) | Q(producer__icontains=q)
                           | Q(normalized_name__contains=normalize_name(q)))
        sort = request.GET.get("sort", "recent")
        order = {"recent": F("last_drank_on").desc(nulls_last=True), "count": F("record_count").desc(),
                 "rating": F("avg_rating").desc(nulls_last=True), "name": F("name").asc()}.get(sort)
        qs = qs.order_by(order if order is not None else F("last_drank_on").desc(nulls_last=True), "name")
        return Response([_with_stats(d) for d in qs[:300]])

    def post(self, request, group_id):
        membership(request.user, group_id)
        s = DrinkInput(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.save(group_id=group_id, created_by=request.user)
        bottle_lookup.queue(d.id)
        return Response(drink_json(d), status=201)


class DrinkBottleView(APIView):
    """웹에서 병 사진을 다시 찾아 병 모양·색을 읽는다 (뒤에서, 몇십 초). 다 되면 술 정보의 bottle 이 바뀐다"""
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "analysis"

    def post(self, request, drink_id):
        d = get_object_or_404(Drink, id=drink_id)
        membership(request.user, d.group_id)
        if not ai.enabled():
            return Response({"detail": "AI 가 꺼져 있어 병을 찾을 수 없어요."}, status=400)
        bottle_lookup.queue(d.id, force=True)
        return Response({"queued": True}, status=202)


class DrinkDetailView(APIView):
    def _get(self, request, drink_id) -> Drink:
        d = get_object_or_404(Drink.objects.select_related("label_photo"), id=drink_id)
        membership(request.user, d.group_id)
        return d

    def get(self, request, drink_id):
        d = self._get(request, drink_id)
        data = drink_json(d)
        agg = _with_stats(_drink_stats_qs(d.group_id).get(id=d.id))
        data.update({k: agg[k] for k in ("record_count", "avg_rating", "last_drank_on", "good", "bad")})
        data["records"] = records_json(d.group_id, record_queryset(d.group_id).filter(drink=d)[:100])
        prices = [r["purchase_price"] for r in data["records"] if r["purchase_price"]]
        data["price_history"] = {"min": min(prices), "max": max(prices), "count": len(prices)} if prices else None
        return Response(data)

    def patch(self, request, drink_id):
        d = self._get(request, drink_id)
        s = DrinkInput(d, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        return Response(drink_json(d))

    def delete(self, request, drink_id):
        d = self._get(request, drink_id)
        Photo.objects.filter(record__drink=d).delete()
        d.delete()
        return Response(status=204)


# ---- 기록 ----------------------------------------------------------------------

class RecordListView(APIView):
    def get(self, request, group_id):
        membership(request.user, group_id)
        qs = record_queryset(group_id)
        ym = parse_month(request.GET.get("month"))
        if ym:
            qs = qs.filter(drank_on__year=ym[0], drank_on__month=ym[1])
        if request.GET.get("user"):
            qs = qs.filter(user_id=request.GET["user"])
        if request.GET.get("drink"):
            qs = qs.filter(drink_id=request.GET["drink"])
        if request.GET.get("rating") in ("1", "0", "-1"):
            qs = qs.filter(rating=int(request.GET["rating"]))
        try:
            limit = max(1, min(int(request.GET.get("limit", 50)), 200))
        except ValueError:
            limit = 50
        return Response(records_json(group_id, qs[:limit]))

    @transaction.atomic
    def post(self, request, group_id):
        membership(request.user, group_id)
        s = RecordInput(data=request.data)
        s.is_valid(raise_exception=True)
        v = s.validated_data

        photos = list(Photo.objects.filter(id__in=v.get("photo_ids", []), group_id=group_id, record__isnull=True))
        if v.get("drink_id"):
            drink = get_object_or_404(Drink, id=v["drink_id"], group_id=group_id)
        elif v.get("drink"):
            fields = dict(v["drink"])
            same = Drink.objects.filter(group_id=group_id, normalized_name=normalize_name(fields["name"]))
            if fields.get("vintage"):
                same = same.filter(vintage=fields["vintage"])
            drink = same.first()
            if drink is None:
                drink = Drink.objects.create(group_id=group_id, created_by=request.user, **fields)
                bottle_lookup.queue(drink.id)
            else:  # 이미 있는 술이면 비어 있던 칸만 채운다
                changed = [k for k, val in fields.items() if val not in (None, "", [], {}) and not getattr(drink, k)]
                for k in changed:
                    setattr(drink, k, fields[k])
                if changed:
                    drink.save()
        else:
            return Response({"drink": ["어떤 술인지 골라 주세요."]}, status=400)

        if drink.label_photo_id is None and photos:
            drink.label_photo = photos[0]
            drink.save(update_fields=["label_photo"])

        r = Record.objects.create(group_id=group_id, drink=drink, user=request.user, drank_on=v["drank_on"],
                                  finished_on=v.get("finished_on"), rating=v["rating"],
                                  purchase_price=v.get("purchase_price") or None,
                                  purchase_place=v.get("purchase_place", "").strip())
        if v.get("memo", "").strip():  # 처음 메모는 딴 날의 메모로
            RecordNote.objects.create(record=r, user=request.user, noted_on=v["drank_on"], text=v["memo"].strip())
        Photo.objects.filter(id__in=[p.id for p in photos]).update(record=r)
        return Response(records_json(group_id, record_queryset(group_id).filter(id=r.id))[0], status=201)


PENDING_NAME = "알아보는 중…"


class QuickRecordView(APIView):
    """찍어서 바로 기록: 사진 한 장으로 기록을 먼저 남기고, 어떤 술인지는 AI 가 뒤에서 알아내 채운다 (jobs.apply_to_record).
    AI 가 꺼져 있으면 '이름 모를 술'로 남겨 사람이 고친다. 잘못 찍었으면 기록을 지우면 술장에서도 빠진다."""
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "analysis"

    @transaction.atomic
    def post(self, request, group_id):
        membership(request.user, group_id)
        if active_capture(request.user, group_id):
            return Response({"detail": "지금 캐비넷에 넣고 있는 술이 있어요. 끝나면 다시 찍어 주세요."}, status=409)
        photo = get_object_or_404(Photo, id=request.data.get("photo_id"), group_id=group_id, record__isnull=True)
        try:
            rating = int(request.data.get("rating", Record.OK))
        except (TypeError, ValueError):
            rating = Record.OK
        if rating not in (Record.GOOD, Record.OK, Record.BAD):
            rating = Record.OK
        use_ai = ai.enabled()
        drink = Drink.objects.create(group_id=group_id, created_by=request.user, label_photo=photo, category="other",
                                     name=PENDING_NAME if use_ai else jobs.UNKNOWN_NAME, pending=use_ai)
        r = Record.objects.create(group_id=group_id, drink=drink, user=request.user, drank_on=date.today(), rating=rating)
        photo.record = r
        photo.save(update_fields=["record"])
        if use_ai:
            a = Analysis.objects.create(group_id=group_id, photo=photo, requested_by=request.user, record=r,
                                        stage=Analysis.ANALYZING)
            transaction.on_commit(lambda: jobs.submit(a.id))
        return Response(records_json(group_id, record_queryset(group_id).filter(id=r.id))[0], status=201)


def _captures(user, group_id):
    return Analysis.objects.filter(group_id=group_id, requested_by=user, record__isnull=False).exclude(stage="")


def active_capture(user, group_id) -> Analysis | None:
    for a in _captures(user, group_id).filter(stage__in=[Analysis.ANALYZING, Analysis.BOTTLE]).order_by("-id")[:3]:
        if jobs.expire_if_stale(a).stage in (Analysis.ANALYZING, Analysis.BOTTLE):
            return a
    return None


def capture_json(a: Analysis) -> dict:
    r = Record.objects.select_related("drink__label_photo").filter(id=a.record_id).first()
    return {"id": a.id, "stage": a.stage, "record_id": a.record_id, "drink": drink_brief(r.drink) if r else None,
            "thumb_url": storage.url_for(a.photo.thumb_key), "created_at": a.created_at}


class CaptureView(APIView):
    """내가 찍어서 캐비넷에 넣는 중인 것(하나)과 방금(30분 안) 끝난 것들. 웹은 어느 화면에서든 이걸 보고 진행을 보여 준다"""

    def get(self, request, group_id):
        membership(request.user, group_id)
        active = active_capture(request.user, group_id)
        recent = _captures(request.user, group_id).filter(
            stage=Analysis.FINISHED, created_at__gte=timezone.now() - timedelta(minutes=30)).select_related("photo").order_by("-id")[:5]
        return Response({"active": capture_json(active) if active else None,
                         "recent": [capture_json(a) for a in recent if a.record_id]})


class RecordDetailView(APIView):
    def _get(self, request, record_id) -> Record:
        r = get_object_or_404(Record, id=record_id)
        membership(request.user, r.group_id)
        return r

    def get(self, request, record_id):
        r = self._get(request, record_id)
        return Response(records_json(r.group_id, record_queryset(r.group_id).filter(id=r.id))[0])

    def patch(self, request, record_id):
        r = self._get(request, record_id)
        s = RecordInput(data={"drank_on": r.drank_on, "finished_on": r.finished_on, "rating": r.rating, **request.data},
                        partial=True)
        s.is_valid(raise_exception=True)
        for k in ("drank_on", "finished_on", "rating", "purchase_price", "purchase_place"):
            if k in s.validated_data:
                setattr(r, k, s.validated_data[k])
        r.save()
        return Response(records_json(r.group_id, record_queryset(r.group_id).filter(id=r.id))[0])

    @transaction.atomic
    def delete(self, request, record_id):
        r = self._get(request, record_id)
        drink = r.drink
        # 이 기록 하나로 술장에 들어온 술(라벨 사진이 이 기록의 사진)이면 술도 같이 뺀다 — 잘못 찍은 사진 지우기
        only = not Record.objects.filter(drink=drink).exclude(id=r.id).exists()
        own_label = drink.label_photo_id is not None and r.photos.filter(id=drink.label_photo_id).exists()
        if only and (own_label or drink.pending):
            r.photos.all().delete()
            r.delete()
            drink.delete()
            return Response(status=204)
        r.photos.exclude(id=drink.label_photo_id or 0).delete()
        r.delete()
        return Response(status=204)


class RecordNoteListView(APIView):
    """마시면서 남기는 메모 (날짜별, 기본은 오늘)"""
    def post(self, request, record_id):
        r = get_object_or_404(Record, id=record_id)
        membership(request.user, r.group_id)
        s = NoteInput(data=request.data)
        s.is_valid(raise_exception=True)
        n = RecordNote.objects.create(record=r, user=request.user, text=s.validated_data["text"],
                                      noted_on=s.validated_data.get("noted_on") or date.today())
        return Response(note_json(n), status=201)


class RecordNoteDetailView(APIView):
    def delete(self, request, note_id):
        n = get_object_or_404(RecordNote.objects.select_related("record"), id=note_id)
        m = membership(request.user, n.record.group_id)
        if n.user_id != request.user.id and m.role != m.OWNER:
            return Response({"detail": "내가 쓴 메모만 지울 수 있어요."}, status=403)
        n.delete()
        return Response(status=204)


# ---- 통계 ----------------------------------------------------------------------

class StatsView(APIView):
    def get(self, request, group_id):
        membership(request.user, group_id)
        today = date.today()
        ym = parse_month(request.GET.get("month")) or (today.year, today.month)
        user_id = request.GET.get("user")
        return Response(stats.month_stats(group_id, ym[0], ym[1], int(user_id) if user_id and user_id.isdigit() else None))


class HomeView(APIView):
    """홈 한 번에: 이번 달 요약 + 최근 기록"""

    def get(self, request, group_id):
        m = membership(request.user, group_id)
        today = date.today()
        summary = stats.month_summary(group_id, today.year, today.month)
        recent = records_json(group_id, record_queryset(group_id)[:8])
        return Response({"group": {"id": m.group_id, "name": m.group.name}, "month": f"{today:%Y-%m}",
                         "summary": summary, "recent": recent, "ai_enabled": ai.enabled()})


# ---- 추천 ----------------------------------------------------------------------

class RecommendationListView(APIView):
    """GET: 그룹의 최근 추천 10개 (+ AI 켜짐 여부, 맛 필터 목록)
    POST {drink_ids, taste, mode, note}: 추천 부탁 (뒤에서 돈다). 고른 술(0~5개)과 taste 중 하나는 있어야 한다"""
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "recommend"

    def get_throttles(self):
        return super().get_throttles() if self.request.method == "POST" else []

    def get(self, request, group_id):
        membership(request.user, group_id)
        qs = Recommendation.objects.filter(group_id=group_id).select_related("requested_by").order_by("-created_at")[:10]
        return Response({"enabled": ai.enabled(), "provider": ai.provider_label(),
                         "filters": taste.FILTERS, "max_flavors": taste.MAX_FLAVORS,
                         "items": [recommend.rec_json(recommend.expire_if_stale(r)) for r in qs]})

    def post(self, request, group_id):
        membership(request.user, group_id)
        if not ai.enabled():
            return Response({"detail": "AI 가 꺼져 있어 추천을 받을 수 없어요."}, status=503)
        raw = request.data.get("drink_ids")
        try:
            ids = list(dict.fromkeys(int(x) for x in raw)) if isinstance(raw, list) else []
        except (TypeError, ValueError):
            ids = []
        wanted = taste.clean(request.data.get("taste"))
        if len(ids) > recommend.MAX_PICK:
            return Response({"drink_ids": [f"마신 술은 {recommend.MAX_PICK}개까지 골라 주세요."]}, status=400)
        if not ids and not wanted:
            return Response({"detail": "마신 술을 고르거나 원하는 맛을 골라 주세요."}, status=400)
        drinks = {d.id: d for d in Drink.objects.filter(group_id=group_id, id__in=ids)}
        if len(drinks) != len(ids):
            return Response({"drink_ids": ["술장에 없는 술이 섞여 있어요."]}, status=400)
        mode = request.data.get("mode")
        mode = mode if mode in dict(Recommendation.MODES) else Recommendation.SIMILAR
        note = str(request.data.get("note") or "").strip()[:200]
        picked = [{"id": d.id, "name": d.name, "category": d.category, "subtype": d.subtype}
                  for d in (drinks[i] for i in ids)]
        rec = Recommendation.objects.create(group_id=group_id, requested_by=request.user, picked=picked,
                                            mode=mode, note=note, taste=wanted)
        transaction.on_commit(lambda: recommend.submit(rec.id))
        return Response(recommend.rec_json(rec), status=202)


class RecommendationDetailView(APIView):
    def _get(self, request, rec_id) -> Recommendation:
        rec = get_object_or_404(Recommendation.objects.select_related("requested_by"), id=rec_id)
        membership(request.user, rec.group_id)
        return rec

    def get(self, request, rec_id):
        return Response(recommend.rec_json(recommend.expire_if_stale(self._get(request, rec_id))))

    def delete(self, request, rec_id):
        self._get(request, rec_id).delete()
        return Response(status=204)
