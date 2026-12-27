"""산 값이 싼지 비싼지: AI 가 찾은 한국 소매가 범위와 비교하고, 없으면 우리 그룹이 전에 산 값과 비교한다."""
from statistics import median

CHEAP, FAIR, PRICEY = "cheap", "fair", "pricey"
TOLERANCE = 0.05   # 범위 끝에서 5% 안쪽은 '보통'
HISTORY_TOLERANCE = 0.10


def _won(n: int) -> str:
    if n >= 10000:
        man = n / 10000
        return f"{man:.1f}".rstrip("0").rstrip(".") + "만원"
    return f"{n:,}원"


def verdict(price: int | None, low: int | None, high: int | None, history: list[int] | None = None) -> dict | None:
    """{level, diff_pct(기준 가운데 값 대비 %), basis(market|history), reference, message} — 비교할 것이 없으면 None"""
    if not price:
        return None
    if low and high:
        mid = (low + high) / 2
        if price < low * (1 - TOLERANCE):
            level = CHEAP
        elif price > high * (1 + TOLERANCE):
            level = PRICEY
        else:
            level = FAIR
        reference = f"보통 {_won(low)}~{_won(high)}" if low != high else f"보통 {_won(low)}"
        basis = "market"
    elif history:
        mid = median(history)
        ratio = price / mid
        level = CHEAP if ratio < 1 - HISTORY_TOLERANCE else PRICEY if ratio > 1 + HISTORY_TOLERANCE else FAIR
        reference = f"전에 산 값 {_won(int(mid))}"
        basis = "history"
    else:
        return None
    diff = round((price - mid) / mid * 100)
    message = {
        CHEAP: f"{reference}보다 {abs(diff)}% 싸게 샀어요",
        PRICEY: f"{reference}보다 {abs(diff)}% 비싸게 샀어요",
        FAIR: f"{reference} — 제값에 샀어요",
    }[level]
    return {"level": level, "diff_pct": diff, "basis": basis, "reference": reference, "message": message}
