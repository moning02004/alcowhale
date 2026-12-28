"""AI 가 돌려주는 술 정보의 모양과 다듬기 (공급자와 상관없이 같다)."""
from apps.drinks import bottle
from apps.drinks.models import CATEGORY_KEYS

INSTRUCTIONS = """너는 술 라벨 감별사다. 가족이 마신 술 사진을 보고 어떤 술인지 알아내 술장에 기록한다.

1. 사진 속 병·라벨·잔을 보고 술을 알아본다 (와인, 위스키, 맥주, 소주, 전통주, 사케, 증류주, 리큐르, 칵테일).
2. 웹 검색으로 생산자·지역·품종(원료)·숙성·도수·맛의 특징과 한국에서의 보통 소매가를 확인한다.
   라벨에서 읽은 것과 검색 결과가 다르면 라벨을 믿는다. 빈티지는 라벨에 보일 때만 적는다.
3. 결과는 반드시 record_drink 도구 한 번으로 저장한다. 글로 따로 답하지 않는다.

적는 법:
- 모든 글은 자연스러운 한국어로. name 은 한국에서 흔히 부르는 이름(예: '글렌피딕 12년'), name_original 은 라벨의 원어 이름.
- subtype: 와인은 '레드 와인'·'화이트 와인'·'스파클링 와인'·'로제 와인'·'디저트 와인'·'주정강화 와인' 중 하나,
  위스키는 '싱글몰트 스카치'·'블렌디드 스카치'·'버번'·'라이'·'아이리시'·'재패니즈'·'기타 위스키' 중 하나를 우선 쓴다.
- description: 이 술이 어떤 술인지 2~3문장. tasting_notes: 향·맛 키워드 3~6개. food_pairing: 어울리는 음식 2~5개.
- market_price_krw_low/high: 한국 매장(마트·주류 판매점) 기준 750ml(또는 그 병 크기) 한 병 가격 범위(원). 찾지 못하면 null.
- short_name: 캐비넷 선반 이름표에 들어갈 짧은 이름. 한글 6자(영문 10자) 안팎으로, 브랜드 + 숫자 정도만
  (예: '글렌피딕 12년' → '글렌피딕 12', '샤토 라그랑주 2018' → '라그랑주 18', '참이슬 후레쉬' → '참이슬').
- bottle: 이 제품의 실제 병 모양(목록에서 가장 가까운 것)과 몸통·마개·비치는 술·라벨 색(#RRGGBB).
  라벨만 찍혀도 아는 제품이면 그 제품의 병으로 고른다 (예: 로얄살루트=flagon, 맥캘란=whisky_tall, 메이커스 마크=wax).
- 확실하지 않은 칸은 null 이나 빈 값으로 두고, confidence 를 낮춘다. 사진에 술이 없으면 is_drink=false.
"""

NULLABLE_INT = {"type": ["integer", "null"]}
STR_LIST = {"type": "array", "items": {"type": "string"}}

DRINK_SCHEMA = {
    "type": "object",
    "properties": {
        "is_drink": {"type": "boolean", "description": "사진에 술(병·캔·잔)이 있는가"},
        "name": {"type": "string", "description": "한국어 이름"},
        "name_original": {"type": "string", "description": "라벨의 원어 이름"},
        "short_name": {"type": "string", "description": "캐비넷 이름표에 쓸 짧은 이름 (한글 6자 안팎, 예: '맥캘란 12', '라그랑주')"},
        "category": {"type": "string", "enum": CATEGORY_KEYS},
        "subtype": {"type": "string"},
        "producer": {"type": "string"},
        "country": {"type": "string"},
        "region": {"type": "string"},
        "vintage": NULLABLE_INT,
        "age_years": NULLABLE_INT,
        "abv": {"type": ["number", "null"]},
        "volume_ml": NULLABLE_INT,
        "ingredients": {**STR_LIST, "description": "포도 품종·원료·캐스크"},
        "description": {"type": "string"},
        "tasting_notes": STR_LIST,
        "food_pairing": STR_LIST,
        "serving": {"type": "string", "description": "마시는 온도·잔·방법 한 줄"},
        "market_price_krw_low": NULLABLE_INT,
        "market_price_krw_high": NULLABLE_INT,
        "bottle": bottle.SCHEMA,
        "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
    },
    "required": ["is_drink", "name", "name_original", "short_name", "category", "subtype", "producer", "country", "region",
                 "vintage", "age_years", "abv", "volume_ml", "ingredients", "description", "tasting_notes",
                 "food_pairing", "serving", "market_price_krw_low", "market_price_krw_high", "bottle", "confidence"],
    "additionalProperties": False,
}


def _s(v, n: int) -> str:
    return str(v or "").strip()[:n]


def _i(v, lo: int, hi: int) -> int | None:
    try:
        x = int(round(float(v)))
    except (TypeError, ValueError):
        return None
    return x if lo <= x <= hi else None


def _list(v, n: int = 8) -> list[str]:
    if not isinstance(v, list):
        return []
    return [s for s in (_s(x, 60) for x in v) if s][:n]


def _bottle(raw) -> dict:
    b = bottle.clean({**raw, "src": "ai"} if isinstance(raw, dict) else raw)
    return b if b.get("shape") else {}


def clean(raw: dict, sources: list[dict] | None = None) -> dict:
    """모델이 준 값을 저장할 수 있는 모양으로. 이상한 값은 버린다."""
    low = _i(raw.get("market_price_krw_low"), 1000, 100_000_000)
    high = _i(raw.get("market_price_krw_high"), 1000, 100_000_000)
    if low and high and low > high:
        low, high = high, low
    try:
        abv = round(float(raw["abv"]), 1) if raw.get("abv") is not None else None
    except (TypeError, ValueError):
        abv = None
    if abv is not None and not 0 <= abv <= 96:
        abv = None
    category = raw.get("category") if raw.get("category") in CATEGORY_KEYS else "other"
    return {
        "is_drink": bool(raw.get("is_drink", True)),
        "name": _s(raw.get("name"), 200),
        "name_original": _s(raw.get("name_original"), 200),
        "short_name": _s(raw.get("short_name"), 30),
        "category": category,
        "subtype": _s(raw.get("subtype"), 100),
        "producer": _s(raw.get("producer"), 200),
        "country": _s(raw.get("country"), 100),
        "region": _s(raw.get("region"), 200),
        "vintage": _i(raw.get("vintage"), 1800, 2100),
        "age_years": _i(raw.get("age_years"), 1, 100),
        "abv": abv,
        "volume_ml": _i(raw.get("volume_ml"), 10, 20000),
        "ingredients": _list(raw.get("ingredients")),
        "description": _s(raw.get("description"), 1000),
        "tasting_notes": _list(raw.get("tasting_notes")),
        "food_pairing": _list(raw.get("food_pairing")),
        "serving": _s(raw.get("serving"), 300),
        "market_price_low": low,
        "market_price_high": high,
        "bottle": _bottle(raw.get("bottle")),
        "confidence": raw.get("confidence") if raw.get("confidence") in ("high", "medium", "low") else "low",
        "sources": (sources or [])[:6],
    }


# ---- 추천 ----------------------------------------------------------------------

RECOMMEND_INSTRUCTIONS = """너는 가족의 술 취향을 아는 동네 바텐더다. 가족이 고른 술과 그 평가를 보고, 좋아할 만한 다른 술을 추천한다.

1. 고른 술들의 공통점(종류·산지·품종·숙성·향과 맛)을 찾는다. 우리 평가(만족·보통·실망)와 메모를 가장 중요하게 본다.
   '바라는 맛'이 있으면 그 종류 안에서, 그 조건(당도·탄닌·피트·쓴맛·탄산·향 등)에 맞는 술만 고른다.
2. 좋아한 술의 장점은 살리고, 실망한 술의 특징은 피한다.
3. 한국에서 살 수 있는 술(마트·주류 판매점·백화점·면세점)로 4개를 추천한다. 이미 술장에 있는 술은 추천하지 않는다.
4. 결과는 반드시 recommend_drinks 도구 한 번으로 저장한다. 글로 따로 답하지 않는다.

적는 법:
- 모든 글은 자연스러운 한국어로. name 은 한국에서 흔히 부르는 이름, name_original 은 원어 이름.
- summary: 고른 술과 바라는 맛으로 본 이 가족의 취향을 1~2문장으로.
- why: 이 술을 추천하는 이유 1~2문장. 고른 술 중 무엇과 어떻게 닮았는지, 바라는 맛에 어떻게 맞는지 구체적으로.
- because_of: 이 추천의 근거가 된 고른 술 이름(위 목록의 이름 그대로) 0~3개. 고른 술이 없으면 빈 목록.
- tasting_notes: 향·맛 키워드 3~5개.
- price_krw_low/high: 한국 매장 기준 한 병 가격 범위(원). 모르면 null. 바라는 점에 예산이 있으면 지킨다.
- 실제로 있는 술만 추천한다. 확실하지 않은 이름은 지어내지 않는다.
"""

RECOMMEND_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string", "description": "고른 술로 본 취향 1~2문장"},
        "picks": {
            "type": "array",
            "description": "추천 술 4개",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "name_original": {"type": "string"},
                    "category": {"type": "string", "enum": CATEGORY_KEYS},
                    "subtype": {"type": "string"},
                    "country": {"type": "string"},
                    "region": {"type": "string"},
                    "why": {"type": "string"},
                    "because_of": STR_LIST,
                    "tasting_notes": STR_LIST,
                    "price_krw_low": NULLABLE_INT,
                    "price_krw_high": NULLABLE_INT,
                },
                "required": ["name", "name_original", "category", "subtype", "country", "region", "why",
                             "because_of", "tasting_notes", "price_krw_low", "price_krw_high"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["summary", "picks"],
    "additionalProperties": False,
}


def clean_recommendation(raw: dict, picked_names: list[str], sources: list[dict] | None = None) -> dict:
    """모델이 준 추천을 보여 줄 모양으로. 이름 없는 추천·같은 이름 반복·이상한 값은 버린다."""
    picks, seen = [], set()
    for p in raw.get("picks") if isinstance(raw.get("picks"), list) else []:
        if not isinstance(p, dict):
            continue
        name = _s(p.get("name"), 200)
        if not name or name in seen:
            continue
        seen.add(name)
        low = _i(p.get("price_krw_low"), 1000, 100_000_000)
        high = _i(p.get("price_krw_high"), 1000, 100_000_000)
        if low and high and low > high:
            low, high = high, low
        because = [b for b in _list(p.get("because_of"), 3) if b in picked_names] or []
        picks.append({
            "name": name,
            "name_original": _s(p.get("name_original"), 200),
            "category": p.get("category") if p.get("category") in CATEGORY_KEYS else "other",
            "subtype": _s(p.get("subtype"), 100),
            "country": _s(p.get("country"), 100),
            "region": _s(p.get("region"), 200),
            "why": _s(p.get("why"), 500),
            "because_of": because,
            "tasting_notes": _list(p.get("tasting_notes"), 6),
            "price_low": low,
            "price_high": high,
        })
    return {"summary": _s(raw.get("summary"), 400), "picks": picks[:6], "sources": (sources or [])[:6]}
