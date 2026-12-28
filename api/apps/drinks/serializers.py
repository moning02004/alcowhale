from rest_framework import serializers

from apps.drinks import bottle, pricing
from apps.drinks.models import CATEGORIES, CATEGORY_LABELS, Analysis, Drink, Photo, Record, RecordNote
from apps.files import storage

DRINK_FIELDS = ["name", "name_original", "short_name", "category", "subtype", "producer", "country", "region", "vintage",
                "age_years", "abv", "volume_ml", "ingredients", "description", "tasting_notes", "food_pairing",
                "serving", "market_price_low", "market_price_high", "sources", "bottle"]


class StrList(serializers.ListField):
    child = serializers.CharField(max_length=60, allow_blank=False)
    max_length = 12


class DrinkInput(serializers.ModelSerializer):
    """새 술 등록·고치기 (AI 결과를 사람이 고친 값)"""
    category = serializers.ChoiceField(choices=CATEGORIES)
    ingredients = StrList(required=False)
    tasting_notes = StrList(required=False)
    food_pairing = StrList(required=False)
    sources = serializers.ListField(child=serializers.DictField(), required=False, max_length=10)
    bottle = serializers.JSONField(required=False)

    class Meta:
        model = Drink
        fields = DRINK_FIELDS
        extra_kwargs = {f: {"required": False} for f in DRINK_FIELDS if f not in ("name", "category")}

    def validate_name(self, v):
        v = v.strip()
        if not v:
            raise serializers.ValidationError("술 이름을 적어 주세요.")
        return v

    def validate_bottle(self, v):
        return bottle.clean(v)

    def validate_sources(self, v):
        return [{"title": str(s.get("title", ""))[:120], "url": str(s.get("url", ""))[:500]}
                for s in v if str(s.get("url", "")).startswith(("http://", "https://"))]

    def validate(self, attrs):
        low, high = attrs.get("market_price_low"), attrs.get("market_price_high")
        if low and high and low > high:
            attrs["market_price_low"], attrs["market_price_high"] = high, low
        return attrs


class RecordInput(serializers.Serializer):
    drink_id = serializers.IntegerField(required=False)
    drink = DrinkInput(required=False)
    analysis_id = serializers.IntegerField(required=False)
    photo_ids = serializers.ListField(child=serializers.IntegerField(), required=False, max_length=6)
    drank_on = serializers.DateField()
    finished_on = serializers.DateField(required=False, allow_null=True)
    rating = serializers.ChoiceField(choices=[1, 0, -1])
    memo = serializers.CharField(required=False, allow_blank=True, max_length=1000)   # 첫 메모 (RecordNote 로 남긴다)
    purchase_price = serializers.IntegerField(required=False, allow_null=True, min_value=0, max_value=100_000_000)
    purchase_place = serializers.CharField(required=False, allow_blank=True, max_length=100)

    def validate(self, attrs):
        start, end = attrs.get("drank_on"), attrs.get("finished_on")
        if start and end and end < start:
            raise serializers.ValidationError({"finished_on": ["다 마신 날은 딴 날보다 앞일 수 없어요."]})
        return attrs


class NoteInput(serializers.Serializer):
    noted_on = serializers.DateField(required=False)
    text = serializers.CharField(max_length=1000)

    def validate_text(self, v):
        v = v.strip()
        if not v:
            raise serializers.ValidationError("메모를 적어 주세요.")
        return v


def user_json(u) -> dict:
    return {"id": u.id, "name": u.first_name or u.username} if u else {"id": None, "name": "알 수 없음"}


def note_json(n: RecordNote) -> dict:
    return {"id": n.id, "noted_on": n.noted_on.isoformat(), "text": n.text, "user": user_json(n.user),
            "created_at": n.created_at.isoformat()}


def photo_json(p: Photo) -> dict:
    return {"id": p.id, "url": storage.url_for(p.key), "thumb_url": storage.url_for(p.thumb_key),
            "width": p.width, "height": p.height}


def drink_brief(d: Drink) -> dict:
    return {"id": d.id, "name": d.name, "name_original": d.name_original, "short_name": d.short_name, "category": d.category,
            "category_label": CATEGORY_LABELS.get(d.category, "기타"), "subtype": d.subtype,
            "vintage": d.vintage, "age_years": d.age_years, "pending": d.pending, "bottle": d.bottle or {},
            "thumb_url": storage.url_for(d.label_photo.thumb_key) if d.label_photo_id and d.label_photo else None}


def drink_json(d: Drink) -> dict:
    data = drink_brief(d)
    data.update({f: getattr(d, f) for f in DRINK_FIELDS})
    data["photo_url"] = storage.url_for(d.label_photo.key) if d.label_photo_id and d.label_photo else None
    return data


def record_json(r: Record, history: list[int] | None = None) -> dict:
    d = r.drink
    return {
        "id": r.id, "drank_on": r.drank_on.isoformat(),
        "finished_on": r.finished_on.isoformat() if r.finished_on else None, "rating": r.rating, "memo": r.memo,
        "notes": [note_json(n) for n in r.notes.all()],
        "purchase_price": r.purchase_price, "purchase_place": r.purchase_place,
        "price_verdict": pricing.verdict(r.purchase_price, d.market_price_low, d.market_price_high, history),
        "user": user_json(r.user),
        "drink": drink_brief(d),
        "photos": [photo_json(p) for p in r.photos.all()],
        "created_at": r.created_at.isoformat(),
    }


def analysis_json(a: Analysis) -> dict:
    return {"id": a.id, "status": a.status, "error": a.error or None, "result": a.result,
            "provider": a.provider, "model": a.model,
            "matched_drink": drink_brief(a.matched_drink) if a.matched_drink else None,
            "photo": photo_json(a.photo)}
