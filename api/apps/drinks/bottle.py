"""술병 모양과 색 (술장에 병을 그리는 데 쓴다, web/components/cabinet.tsx 의 SHAPES 와 이름을 맞춘다).

AI 가 사진을 알아볼 때 그 제품의 실제 병에 가장 가까운 모양과 유리·마개·술 색을 고른다
(라벨만 찍혀도 아는 제품이면 그 제품의 병으로). 사람이 술 정보에서 고칠 수도 있다.
"""
import re

# (이름, 설명 — AI 와 사람이 고를 때 보는 말)
SHAPES = [
    ("bordeaux", "보르도 와인병 (각진 어깨)"),
    ("burgundy", "부르고뉴 와인병 (흘러내리는 어깨)"),
    ("champagne", "샴페인병 (두꺼운 몸통, 금박)"),
    ("flute", "길쭉한 와인병 (리슬링·알자스)"),
    ("whisky_square", "네모 위스키병 (조니워커)"),
    ("whisky_tall", "어깨가 둥근 긴 위스키병 (맥캘란·글렌피딕)"),
    ("flagon", "둥근 도자기 플라곤 (로얄살루트)"),
    ("decanter", "넓적한 디캔터·각진 유리 (히비키·조니워커 블루)"),
    ("wax", "짧은 병 + 왁스 마개 (메이커스 마크)"),
    ("square", "어깨가 각진 네모병 (잭다니엘)"),
    ("flask", "납작한 플라스크"),
    ("slim", "어깨가 긴 늘씬한 병 (그레이구스·보드카)"),
    ("apothecary", "약병 같은 짙은 병 (헨드릭스)"),
    ("spirits", "어깨 넓은 투명 네모병 (진·증류식 소주)"),
    ("longneck", "목이 긴 맥주병"),
    ("stubby", "짧은 맥주병 (스타우트·에일)"),
    ("can", "캔"),
    ("soju", "초록 소주병"),
    ("pet", "막걸리 페트병"),
    ("sake", "사케병 (둥근 어깨)"),
    ("gourd", "호리병·도자기 전통주병"),
    ("round", "둥근 리큐르병 (베일리스)"),
]
SHAPE_KEYS = [k for k, _ in SHAPES]
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
COLORS = ("glass", "cap", "liquid", "label")
SOURCES = ("ai", "web", "user")  # 사진 분석 때 AI 가 짐작 · 웹 사진을 보고 읽음 · 사람이 고름

SCHEMA = {
    "type": "object",
    "description": "이 술의 실제 병. 라벨만 찍혀도 아는 제품이면 그 제품의 병 모양과 색으로",
    "properties": {
        "shape": {"type": "string", "enum": SHAPE_KEYS,
                  "description": "가장 가까운 병 모양: " + ", ".join(f"{k}={v}" for k, v in SHAPES)},
        "glass": {"type": "string", "description": "병 몸통(유리·도자기) 색 #RRGGBB"},
        "cap": {"type": "string", "description": "마개·호일·왁스 색 #RRGGBB"},
        "liquid": {"type": ["string", "null"], "description": "투명한 병이면 비쳐 보이는 술 색 #RRGGBB, 아니면 null"},
        "label": {"type": ["string", "null"], "description": "라벨 바탕 색 #RRGGBB, 라벨이 없으면 null"},
    },
    "required": ["shape", "glass", "cap", "liquid", "label"],
    "additionalProperties": False,
}


def clean(raw) -> dict:
    """모르는 모양·이상한 색은 버린다 (그러면 술 종류에 맞는 기본 병으로 그린다)"""
    if not isinstance(raw, dict):
        return {}
    out = {}
    if raw.get("shape") in SHAPE_KEYS:
        out["shape"] = raw["shape"]
    for k in COLORS:
        v = raw.get(k)
        if isinstance(v, str) and HEX.match(v.strip()):
            out[k] = v.strip().upper()
        elif v is None and k in ("liquid", "label") and k in raw:
            out[k] = None
    if out and raw.get("src") in SOURCES:
        out["src"] = raw["src"]
    return out


INSTRUCTIONS = """너는 술병을 알아보는 사람이다. 아래 사진들은 웹 이미지 검색으로 찾은 '{name}' 제품 사진이다.
사진 중 이 제품의 병이 잘 보이는 것을 기준으로(다른 제품·잔·상자만 찍힌 사진은 무시) 술장에 그릴 병을 고른다.
- shape: 목록에서 실루엣이 가장 가까운 것 하나.
- glass: 병 몸통 색(유리·도자기). 투명한 병이면 유리색(옅은 회색빛)을 쓰고 liquid 에 비쳐 보이는 술 색을 쓴다.
- cap: 마개·호일·왁스 색. label: 라벨 바탕 색(라벨이 없거나 병에 바로 인쇄면 null).
- 색은 모두 #RRGGBB. 결과는 반드시 record_bottle 도구 한 번으로 저장한다. 글로 따로 답하지 않는다."""
