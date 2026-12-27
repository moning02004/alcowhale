"""추천의 '원하는 맛' 필터: 술 종류마다 고를 수 있는 기준(축)과 향 계열.

여기 하나에만 정의하고, 웹은 GET /groups/<id>/recommendations 의 filters 로 받아 그린다.
요청은 {"category": "wine", "axes": {"tannin": "강하게"}, "flavors": ["오크·바닐라"]} 모양.
"""

# 축: 하나만 고른다 (다시 누르면 해제). 향: 여러 개(최대 MAX_FLAVORS)
FILTERS = [
    {"category": "wine", "label": "와인", "axes": [
        {"key": "type", "label": "종류", "options": ["레드", "화이트", "스파클링", "로제", "디저트"]},
        {"key": "sweetness", "label": "당도", "options": ["드라이", "오프 드라이", "스위트"]},
        {"key": "tannin", "label": "탄닌", "options": ["부드럽게", "적당히", "강하게"]},
        {"key": "acidity", "label": "산도", "options": ["낮게", "적당히", "상큼하게"]},
        {"key": "body", "label": "바디", "options": ["가볍게", "중간", "묵직하게"]},
    ], "flavors": ["과일", "꽃", "오크·바닐라", "흙·버섯", "향신료", "미네랄"]},
    {"category": "whisky", "label": "위스키", "axes": [
        {"key": "type", "label": "종류", "options": ["싱글몰트", "블렌디드", "버번", "재패니즈"]},
        {"key": "peat", "label": "피트", "options": ["없이", "살짝", "강하게"]},
        {"key": "body", "label": "바디", "options": ["가볍게", "중간", "묵직하게"]},
        {"key": "strength", "label": "도수", "options": ["순하게", "보통", "캐스크 스트렝스"]},
    ], "flavors": ["바닐라·꿀", "과일", "셰리·말린 과일", "스파이시", "스모키", "오크"]},
    {"category": "beer", "label": "맥주", "axes": [
        {"key": "type", "label": "스타일", "options": ["라거·필스너", "밀맥주", "페일 에일", "IPA", "스타우트·포터", "사워"]},
        {"key": "bitterness", "label": "쓴맛", "options": ["약하게", "적당히", "쌉쌀하게"]},
        {"key": "body", "label": "바디", "options": ["가볍게", "중간", "묵직하게"]},
    ], "flavors": ["시트러스", "열대 과일", "몰트·빵", "커피·초콜릿", "바나나·정향"]},
    {"category": "traditional", "label": "막걸리·전통주", "axes": [
        {"key": "type", "label": "종류", "options": ["막걸리", "약주·청주", "증류식 소주", "과실주"]},
        {"key": "sweetness", "label": "단맛", "options": ["드라이", "적당히", "달게"]},
        {"key": "carbonation", "label": "탄산", "options": ["없이", "살짝", "톡톡"]},
        {"key": "acidity", "label": "산미", "options": ["낮게", "적당히", "새콤하게"]},
    ], "flavors": ["쌀·누룩", "과일", "꽃", "고소함", "요구르트"]},
    {"category": "sake", "label": "사케", "axes": [
        {"key": "type", "label": "등급", "options": ["준마이", "긴조", "다이긴조", "니고리"]},
        {"key": "sweetness", "label": "맛", "options": ["드라이(카라구치)", "중간", "스위트(아마구치)"]},
        {"key": "aroma", "label": "향", "options": ["은은하게", "화사하게"]},
        {"key": "serving", "label": "마시는 온도", "options": ["차게", "상온", "데워서"]},
    ], "flavors": ["과일", "쌀", "꽃", "감칠맛"]},
    {"category": "spirits", "label": "증류주", "axes": [
        {"key": "type", "label": "종류", "options": ["진", "럼", "보드카", "데킬라·메즈칼", "브랜디·코냑"]},
        {"key": "sweetness", "label": "단맛", "options": ["드라이", "적당히", "달게"]},
        {"key": "use", "label": "마시는 법", "options": ["스트레이트", "칵테일·하이볼"]},
    ], "flavors": ["허브·주니퍼", "시트러스", "바닐라·캐러멜", "스모키", "과일"]},
    {"category": "soju", "label": "소주", "axes": [
        {"key": "type", "label": "종류", "options": ["희석식", "증류식"]},
        {"key": "strength", "label": "도수", "options": ["순하게", "보통", "독하게"]},
        {"key": "sweetness", "label": "맛", "options": ["깔끔하게", "달게"]},
    ], "flavors": ["쌀", "과일", "깔끔함"]},
]
MAX_FLAVORS = 3
_BY_CATEGORY = {f["category"]: f for f in FILTERS}


def clean(raw) -> dict:
    """요청의 taste 를 허용된 값만 남겨 돌려준다. 종류가 없거나 틀리면 빈 dict"""
    if not isinstance(raw, dict):
        return {}
    spec = _BY_CATEGORY.get(raw.get("category"))
    if not spec:
        return {}
    axes_in = raw.get("axes") if isinstance(raw.get("axes"), dict) else {}
    axes = {a["key"]: axes_in[a["key"]] for a in spec["axes"] if axes_in.get(a["key"]) in a["options"]}
    flavors_in = raw.get("flavors") if isinstance(raw.get("flavors"), list) else []
    flavors = [f for f in spec["flavors"] if f in flavors_in][:MAX_FLAVORS]
    return {"category": spec["category"], "axes": axes, "flavors": flavors}


def describe(taste: dict) -> list[str]:
    """AI 에 넘길 '바라는 맛' 줄들 (사람이 읽는 말로)"""
    spec = _BY_CATEGORY.get(taste.get("category")) if taste else None
    if not spec:
        return []
    labels = {a["key"]: a["label"] for a in spec["axes"]}
    lines = [f"- 종류: {spec['label']} (이 종류 안에서만 추천한다)"]
    lines += [f"- {labels[k]}: {v}" for k, v in taste.get("axes", {}).items() if k in labels]
    if taste.get("flavors"):
        lines.append(f"- 좋아하는 향·맛: {', '.join(taste['flavors'])}")
    return lines


def summary(taste: dict) -> str:
    """화면에 짧게: '와인 · 드라이 · 탄닌 강하게 · 과일'"""
    spec = _BY_CATEGORY.get(taste.get("category")) if taste else None
    if not spec:
        return ""
    labels = {a["key"]: a["label"] for a in spec["axes"]}
    bits = [spec["label"]]
    for k, v in taste.get("axes", {}).items():
        bits.append(v if k in ("type", "sweetness") else f"{labels.get(k, k)} {v}")
    bits += taste.get("flavors", [])
    return " · ".join(bits)
