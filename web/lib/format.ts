import type {Category, PriceVerdict, Rating} from "@/lib/types";

export const CATEGORIES: {key: Category; label: string; emoji: string}[] = [
    {key: "wine", label: "와인", emoji: "🍷"},
    {key: "whisky", label: "위스키", emoji: "🥃"},
    {key: "beer", label: "맥주", emoji: "🍺"},
    {key: "soju", label: "소주", emoji: "🍶"},
    {key: "traditional", label: "전통주", emoji: "🏺"},
    {key: "sake", label: "사케", emoji: "🍶"},
    {key: "spirits", label: "증류주", emoji: "🍸"},
    {key: "liqueur", label: "리큐르", emoji: "🍹"},
    {key: "cocktail", label: "칵테일", emoji: "🍸"},
    {key: "other", label: "기타", emoji: "🫗"},
];
export const categoryOf = (c: Category) => CATEGORIES.find((x) => x.key === c) ?? CATEGORIES[CATEGORIES.length - 1];

export const SUBTYPES: Partial<Record<Category, string[]>> = {
    wine: ["레드 와인", "화이트 와인", "스파클링 와인", "로제 와인", "디저트 와인", "주정강화 와인"],
    whisky: ["싱글몰트 스카치", "블렌디드 스카치", "버번", "라이", "아이리시", "재패니즈", "기타 위스키"],
    beer: ["라거", "에일", "IPA", "스타우트", "밀맥주"],
    traditional: ["막걸리", "약주·청주", "증류식 소주", "과실주"],
};

export const RATINGS: {value: Rating; label: string; emoji: string; tone: string}[] = [
    {value: 1, label: "최고", emoji: "😍", tone: "bg-good-soft text-good"},
    {value: 0, label: "괜찮음", emoji: "🙂", tone: "bg-ok-soft text-ok"},
    {value: -1, label: "영 아니었음", emoji: "😖", tone: "bg-bad-soft text-bad"},
];
export const ratingOf = (r: Rating) => RATINGS.find((x) => x.value === r) ?? RATINGS[1];

/** 평균 만족도(-1~1)를 한 마디로 */
export function avgLabel(avg: number | null): {label: string; tone: string} | null {
    if (avg === null || avg === undefined) return null;
    if (avg >= 0.6) return {label: "최애", tone: "bg-good-soft text-good"};
    if (avg >= 0.2) return {label: "좋음", tone: "bg-good-soft text-good"};
    if (avg > -0.2) return {label: "무난", tone: "bg-ok-soft text-ok"};
    if (avg > -0.6) return {label: "아쉬움", tone: "bg-bad-soft text-bad"};
    return {label: "별로", tone: "bg-bad-soft text-bad"};
}

export function won(n: number | null | undefined): string {
    if (n === null || n === undefined) return "";
    if (n >= 10000) {
        const man = n / 10000;
        return `${Number.isInteger(man) ? man : man.toFixed(1).replace(/\.0$/, "")}만원`;
    }
    return `${n.toLocaleString("ko-KR")}원`;
}

export const priceRange = (low: number | null, high: number | null) =>
    low && high ? (low === high ? won(low) : `${won(low)}~${won(high)}`) : low ? `${won(low)}~` : high ? `~${won(high)}` : "";

export const verdictTone: Record<PriceVerdict["level"], string> = {
    cheap: "bg-good-soft text-good",
    fair: "bg-fill text-ink2",
    pricey: "bg-bad-soft text-bad",
};
export const verdictLabel: Record<PriceVerdict["level"], string> = {cheap: "싸게 샀다", fair: "제값", pricey: "비쌌다"};

/** 저장 전에 미리 보여 주는 판정 (서버 apps/drinks/pricing.py 와 같은 규칙, 시세 범위만) */
export function previewVerdict(price: number | null, low: number | null, high: number | null): PriceVerdict | null {
    if (!price || !low || !high) return null;
    const mid = (low + high) / 2;
    const level = price < low * 0.95 ? "cheap" : price > high * 1.05 ? "pricey" : "fair";
    const diff = Math.round((price - mid) / mid * 100);
    const reference = `보통 ${priceRange(low, high)}`;
    const message = level === "cheap" ? `${reference}보다 ${Math.abs(diff)}% 싸게 샀어요`
        : level === "pricey" ? `${reference}보다 ${Math.abs(diff)}% 비싸게 샀어요` : `${reference} — 제값에 샀어요`;
    return {level, diff_pct: diff, basis: "market", reference, message};
}

export function todayKst(): string {
    return new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Seoul"}).format(new Date());
}

export function shortDate(iso: string): string {
    const [, m, d] = iso.split("-").map(Number);
    const day = new Date(`${iso}T00:00:00+09:00`).toLocaleDateString("ko-KR", {weekday: "short", timeZone: "Asia/Seoul"});
    return `${m}월 ${d}일 ${day}`;
}

export function monthLabel(ym: string): string {
    const [y, m] = ym.split("-").map(Number);
    return `${y}년 ${m}월`;
}

export function shiftMonth(ym: string, delta: number): string {
    const [y, m] = ym.split("-").map(Number);
    const i = y * 12 + (m - 1) + delta;
    return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

export function drinkSubtitle(d: {subtype?: string; vintage?: number | null; age_years?: number | null; category_label?: string}) {
    return [d.subtype || d.category_label, d.vintage ? `${d.vintage}` : null, d.age_years ? `${d.age_years}년` : null]
        .filter(Boolean).join(" · ");
}
