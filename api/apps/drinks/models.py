import re

from django.contrib.auth.models import User
from django.db import models
from django.db.models.signals import post_delete
from django.dispatch import receiver

from apps.files import storage
from apps.groups.models import Group

CATEGORIES = [
    ("wine", "와인"),
    ("whisky", "위스키"),
    ("beer", "맥주"),
    ("soju", "소주"),
    ("traditional", "전통주"),   # 막걸리·약주·청주·증류식 소주
    ("sake", "사케"),
    ("spirits", "증류주"),       # 진·럼·보드카·데킬라·브랜디·코냑
    ("liqueur", "리큐르"),
    ("cocktail", "칵테일"),
    ("other", "기타"),
]
CATEGORY_KEYS = [k for k, _ in CATEGORIES]
CATEGORY_LABELS = dict(CATEGORIES)


def normalize_name(name: str) -> str:
    """같은 술 찾기용: 대소문자·공백·기호 무시 ('Glenfiddich 12' = 'glenfiddich-12')"""
    return re.sub(r"[\W_]+", "", (name or "").lower())


class Drink(models.Model):
    """그룹의 술장에 있는 술 한 종류. AI 가 채운 정보는 고칠 수 있다."""
    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name="drinks")
    name = models.CharField(max_length=200)
    name_original = models.CharField(max_length=200, blank=True)
    # 캐비넷 이름표에 쓰는 짧은 이름 (AI 가 지어 줌, 비면 웹이 이름을 줄여 쓴다)
    short_name = models.CharField(max_length=30, blank=True)
    normalized_name = models.CharField(max_length=200, db_index=True, editable=False)
    category = models.CharField(max_length=20, choices=CATEGORIES, default="other")
    subtype = models.CharField(max_length=100, blank=True)          # 레드 와인, 싱글몰트 스카치 …
    producer = models.CharField(max_length=200, blank=True)
    country = models.CharField(max_length=100, blank=True)
    region = models.CharField(max_length=200, blank=True)
    vintage = models.PositiveSmallIntegerField(null=True, blank=True)
    age_years = models.PositiveSmallIntegerField(null=True, blank=True)
    abv = models.FloatField(null=True, blank=True)
    volume_ml = models.PositiveIntegerField(null=True, blank=True)
    ingredients = models.JSONField(default=list, blank=True)         # 품종·원료·캐스크
    description = models.TextField(blank=True)
    tasting_notes = models.JSONField(default=list, blank=True)
    food_pairing = models.JSONField(default=list, blank=True)
    serving = models.CharField(max_length=300, blank=True)
    market_price_low = models.PositiveIntegerField(null=True, blank=True)    # 한국 소매가(원)
    market_price_high = models.PositiveIntegerField(null=True, blank=True)
    sources = models.JSONField(default=list, blank=True)             # [{title, url}] 웹 검색 출처
    label_photo = models.ForeignKey("Photo", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    # 술장에 그릴 병 {shape, glass, cap, liquid, label} (bottle.py). 비면 종류에 맞는 기본 병
    bottle = models.JSONField(default=dict, blank=True)
    # 찍어서 바로 기록한 뒤 AI 가 아직 알아보는 중 (이름이 '알아보는 중…'인 임시 술)
    pending = models.BooleanField(default=False)
    created_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=["group", "category"])]

    def save(self, *args, **kwargs):
        self.normalized_name = normalize_name(self.name)[:200]
        if kwargs.get("update_fields") is not None and "name" in kwargs["update_fields"]:
            kwargs["update_fields"] = {*kwargs["update_fields"], "normalized_name"}
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class Record(models.Model):
    """한 병(한 번)을 마신 기록. 위스키처럼 오래 두고 마시면 drank_on(딴 날·처음 마신 날) ~ finished_on(다 마신 날, 선택)
    기간이 되고, 마실 때마다 느낀 것은 RecordNote 로 날짜별로 쌓는다."""
    GOOD, OK, BAD = 1, 0, -1
    RATINGS = [(GOOD, "만족"), (OK, "보통"), (BAD, "실망")]

    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name="records")
    drink = models.ForeignKey(Drink, on_delete=models.CASCADE, related_name="records")
    user = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="drink_records")
    drank_on = models.DateField(db_index=True)
    finished_on = models.DateField(null=True, blank=True)   # 다 마신 날 (비면 아직 마시는 중 또는 한 번에 마심)
    rating = models.SmallIntegerField(choices=RATINGS, default=OK)
    memo = models.TextField(blank=True)   # 예전 한 줄 메모 (지금은 RecordNote 로 쓴다, 0004 가 옮김)
    purchase_price = models.PositiveIntegerField(null=True, blank=True)   # 원, 선택
    purchase_place = models.CharField(max_length=100, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["group", "drank_on"])]
        ordering = ["-drank_on", "-created_at"]


class RecordNote(models.Model):
    """마시면서 느낀 것 (날짜별). 예: 12-01 땄을 때 알코올이 독함 → 12-10 부드러워짐 → 1년 뒤 향이 날아가 아쉬움"""
    record = models.ForeignKey(Record, on_delete=models.CASCADE, related_name="notes")
    user = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="+")
    noted_on = models.DateField()
    text = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["noted_on", "created_at"]


class Photo(models.Model):
    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name="photos")
    record = models.ForeignKey(Record, null=True, blank=True, on_delete=models.SET_NULL, related_name="photos")
    uploaded_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="+")
    key = models.CharField(max_length=300)
    thumb_key = models.CharField(max_length=300)
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)


@receiver(post_delete, sender=Photo)
def _delete_photo_files(sender, instance: Photo, **kwargs):
    storage.delete(instance.key)
    storage.delete(instance.thumb_key)


class Analysis(models.Model):
    """사진 한 장을 AI 로 알아보기. 오래 걸리므로(웹 검색) 뒤에서 돌고 웹은 상태를 다시 묻는다."""
    PENDING, RUNNING, DONE, FAILED = "pending", "running", "done", "failed"
    STATUSES = [(PENDING, "대기"), (RUNNING, "분석 중"), (DONE, "완료"), (FAILED, "실패")]

    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name="analyses")
    photo = models.ForeignKey(Photo, on_delete=models.CASCADE, related_name="analyses")
    requested_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="+")
    status = models.CharField(max_length=10, choices=STATUSES, default=PENDING)
    provider = models.CharField(max_length=20, blank=True)
    model = models.CharField(max_length=100, blank=True)
    result = models.JSONField(null=True, blank=True)
    error = models.CharField(max_length=300, blank=True)
    matched_drink = models.ForeignKey(Drink, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    # 찍어서 바로 기록했으면 그 기록 (분석이 끝나면 이 기록의 술을 채우거나 같은 술로 옮긴다, jobs.apply_to_record)
    record = models.ForeignKey("Record", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    # 찍어서 캐비넷에 넣기의 진행: 알아보는 중 → 웹에서 병 찾는 중 → 다 됨 (화면을 닫아도 서버에서 이어 간다)
    ANALYZING, BOTTLE, FINISHED, GAVE_UP = "analyzing", "bottle", "done", "failed"
    STAGES = [(ANALYZING, "알아보는 중"), (BOTTLE, "병 찾는 중"), (FINISHED, "다 됨"), (GAVE_UP, "멈춤")]
    stage = models.CharField(max_length=10, choices=STAGES, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)


class Recommendation(models.Model):
    """마신 술(0~5개)과 원하는 맛 필터로 '이것도 좋아할 거예요' 추천받기. 분석처럼 뒤에서 돌고 웹이 상태를 다시 묻는다.
    고른 술은 이름까지 picked 에 남긴다 (나중에 술장에서 지워도 무엇을 골랐는지 보이게)."""
    PENDING, RUNNING, DONE, FAILED = Analysis.PENDING, Analysis.RUNNING, Analysis.DONE, Analysis.FAILED
    SIMILAR, EXPLORE = "similar", "explore"
    MODES = [(SIMILAR, "같은 종류에서"), (EXPLORE, "다른 종류도")]

    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name="recommendations")
    requested_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="+")
    picked = models.JSONField(default=list)          # [{id, name, category, subtype}]
    mode = models.CharField(max_length=10, choices=MODES, default=SIMILAR)
    note = models.CharField(max_length=200, blank=True)   # 바라는 점 (예: 5만원 이하, 선물용)
    taste = models.JSONField(default=dict, blank=True)    # 원하는 맛 필터 {category, axes, flavors} (taste.py)
    status = models.CharField(max_length=10, choices=Analysis.STATUSES, default=PENDING)
    provider = models.CharField(max_length=20, blank=True)
    model = models.CharField(max_length=100, blank=True)
    result = models.JSONField(null=True, blank=True)  # {summary, picks: [...]}
    error = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["group", "-created_at"])]
