"""한 달 통계: 무엇을 얼마나 마셨나, 와인·위스키는 무엇을 즐겼고 무엇이 영 아니었나, 싸게 샀나.
술값 합계는 보이지 않는다 (가족 통계는 즐긴 것 중심, 값은 '잘 샀나'로만).

가족 규모(한 달 수십~수백 건)라 그 달 기록을 한 번에 읽어 파이썬에서 묶는다.
"""
from collections import Counter, defaultdict
from datetime import date

from django.db.models import Count

from apps.drinks import pricing
from apps.drinks.models import CATEGORY_LABELS, Record
from apps.drinks.serializers import drink_brief

FOCUS = ("wine", "whisky")  # 따로 자세히 보는 종류
SUBTYPE_FALLBACK = {"wine": "기타 와인", "whisky": "기타 위스키"}


def _month_range(year: int, month: int) -> tuple[date, date]:
    start = date(year, month, 1)
    end = date(year + (month == 12), month % 12 + 1, 1)
    return start, end


def _shift(year: int, month: int, delta: int) -> tuple[int, int]:
    i = year * 12 + (month - 1) + delta
    return i // 12, i % 12 + 1


def _records(group_id: int, year: int, month: int, user_id: int | None = None):
    start, end = _month_range(year, month)
    qs = (Record.objects.filter(group_id=group_id, drank_on__gte=start, drank_on__lt=end)
          .select_related("drink", "drink__label_photo", "user"))
    if user_id:
        qs = qs.filter(user_id=user_id)
    return list(qs)


def _price_history(group_id: int, drink_ids) -> dict[int, list[tuple[int, int]]]:
    out = defaultdict(list)
    for rid, did, price in Record.objects.filter(group_id=group_id, drink_id__in=set(drink_ids),
                                                 purchase_price__isnull=False).values_list("id", "drink_id",
                                                                                            "purchase_price"):
        out[did].append((rid, price))
    return out


def _verdicts(group_id: int, records) -> dict[int, dict]:
    hist = _price_history(group_id, [r.drink_id for r in records if r.purchase_price])
    out = {}
    for r in records:
        v = pricing.verdict(r.purchase_price, r.drink.market_price_low, r.drink.market_price_high,
                            [p for i, p in hist.get(r.drink_id, []) if i != r.id])
        if v:
            out[r.id] = v
    return out


def _drink_rows(records) -> list[dict]:
    """술마다: 마신 횟수, 평균 만족도, 만족/실망 횟수"""
    by = defaultdict(list)
    for r in records:
        by[r.drink_id].append(r)
    rows = []
    for rs in by.values():
        d = rs[0].drink
        ratings = [r.rating for r in rs]
        rows.append({**drink_brief(d), "count": len(rs), "avg_rating": round(sum(ratings) / len(ratings), 2),
                     "good": ratings.count(Record.GOOD), "bad": ratings.count(Record.BAD)})
    return rows


def _focus(records, category: str) -> dict | None:
    rs = [r for r in records if r.drink.category == category]
    if not rs:
        return None
    subtypes = Counter((r.drink.subtype or SUBTYPE_FALLBACK[category]) for r in rs)
    countries = Counter((r.drink.country or "모름") for r in rs)
    rows = _drink_rows(rs)
    loved = sorted([x for x in rows if x["avg_rating"] > 0], key=lambda x: (-x["avg_rating"], -x["count"]))
    meh = sorted([x for x in rows if x["bad"] > 0], key=lambda x: (x["avg_rating"], -x["bad"]))
    top_subtype = subtypes.most_common(1)[0][0]
    return {
        "count": len(rs),
        "by_subtype": [{"label": k, "count": v} for k, v in subtypes.most_common()],
        "by_country": [{"label": k, "count": v} for k, v in countries.most_common(6)],
        "loved": loved[:5],
        "disappointed": meh[:5],
        "headline": f"{top_subtype}를 가장 많이 마셨어요" if len(subtypes) > 1 or len(rs) > 1 else None,
    }


def month_summary(group_id: int, year: int, month: int) -> dict:
    start, end = _month_range(year, month)
    qs = Record.objects.filter(group_id=group_id, drank_on__gte=start, drank_on__lt=end)
    agg = qs.aggregate(n=Count("id"), drinks=Count("drink", distinct=True), days=Count("drank_on", distinct=True))
    top = (qs.values("drink__category").annotate(n=Count("id")).order_by("-n").first())
    return {"count": agg["n"], "distinct_drinks": agg["drinks"], "drinking_days": agg["days"],
            "top_category": CATEGORY_LABELS.get(top["drink__category"]) if top else None}


def month_stats(group_id: int, year: int, month: int, user_id: int | None = None) -> dict:
    records = _records(group_id, year, month, user_id)
    verdicts = _verdicts(group_id, records)
    total = len(records)

    categories = Counter(r.drink.category for r in records)
    days = Counter(r.drank_on.day for r in records)
    members = Counter((r.user_id, (r.user.first_name or r.user.username) if r.user else "알 수 없음") for r in records)
    rows = _drink_rows(records)

    trend = []
    for back in range(5, -1, -1):
        y, m = _shift(year, month, -back)
        s, e = _month_range(y, m)
        qs = Record.objects.filter(group_id=group_id, drank_on__gte=s, drank_on__lt=e)
        if user_id:
            qs = qs.filter(user_id=user_id)
        trend.append({"month": f"{y:04d}-{m:02d}", "count": qs.count()})

    levels = Counter(v["level"] for v in verdicts.values())
    deals = [(r, verdicts[r.id]) for r in records if r.id in verdicts]
    best_deal = min(deals, key=lambda x: x[1]["diff_pct"], default=None)
    worst_deal = max(deals, key=lambda x: x[1]["diff_pct"], default=None)

    def deal_json(pair):
        if not pair:
            return None
        r, v = pair
        return {"record_id": r.id, "drank_on": r.drank_on.isoformat(), "price": r.purchase_price,
                "drink": drink_brief(r.drink), "verdict": v}

    ratings = [r.rating for r in records]
    return {
        "month": f"{year:04d}-{month:02d}",
        "user_id": user_id,
        "total": total,
        "distinct_drinks": len(rows),
        "drinking_days": len(days),
        "good_count": ratings.count(Record.GOOD),
        "avg_rating": round(sum(ratings) / total, 2) if total else None,
        "by_category": [{"category": k, "label": CATEGORY_LABELS.get(k, "기타"), "count": v,
                         "share": round(v / total, 3)} for k, v in categories.most_common()],
        "days": [{"day": d, "count": c} for d, c in sorted(days.items())],
        "trend": trend,
        "focus": {c: _focus(records, c) for c in FOCUS},
        "most_drunk": sorted(rows, key=lambda x: (-x["count"], -x["avg_rating"]))[:5],
        "best": sorted([x for x in rows if x["avg_rating"] >= 0.5], key=lambda x: (-x["avg_rating"], -x["count"]))[:5],
        "worst": sorted([x for x in rows if x["bad"] > 0], key=lambda x: (x["avg_rating"], -x["bad"]))[:5],
        "members": [{"user_id": uid, "name": name, "count": n} for (uid, name), n in members.most_common()],
        "deals": {"cheap": levels.get(pricing.CHEAP, 0), "fair": levels.get(pricing.FAIR, 0),
                  "pricey": levels.get(pricing.PRICEY, 0),
                  "best": deal_json(best_deal) if best_deal and best_deal[1]["level"] == pricing.CHEAP else None,
                  "worst": deal_json(worst_deal) if worst_deal and worst_deal[1]["level"] == pricing.PRICEY else None},
    }
