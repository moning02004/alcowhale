"use client";

// 술장: 책장에 책을 꽂듯 마신 술을 병으로 한 칸씩 세운다 (가로 5칸 × 세로 4단 = 한 장에 20병).
// 병은 그 제품의 실제 병 모양과 색으로 그린다 (AI 가 알아볼 때 함께 고른 drink.bottle, api/apps/drinks/bottle.py).
// 모르면 술 종류에 맞는 병으로. 병에는 글씨를 쓰지 않고, 이름은 선반 앞에 이름표로 단다.
import Link from "next/link";
import {useId} from "react";
import type {Category, DrinkBrief, DrinkListItem} from "@/lib/types";

export const SLOTS_PER_CABINET = 20;
const COLS = 5;

// ---- 병 모양 ----------------------------------------------------------------------
// 40 × 120 상자 안에서 병의 오른쪽 반만 위(입구)에서 아래(바닥)로 그리고 좌우를 뒤집어 붙인다. x 는 가운데에서의 거리.
type Seg = ["L", number, number] | ["C", number, number, number, number, number, number] | ["Q", number, number, number, number];
type Shape = {
    start: [number, number]       // 입구 (반폭, y)
    segs: Seg[]                    // 바닥 오른쪽 끝(y=120)까지
    cap: number                    // 마개·호일이 덮는 아래 끝 y
    label?: {y: number; h: number; w: number; round?: boolean}   // 라벨 자리 (w = 반폭)
    fill?: number                  // 투명한 병일 때 술이 차 있는 높이(y)
    wax?: boolean                  // 녹아 흐른 왁스 마개
    crown?: boolean                // 맥주 병뚜껑
    stopper?: boolean              // 디캔터 마개 (둥근 유리 마개)
};
const base = (w: number): Seg[] => [["L", w, 117.5], ["Q", w, 120, w - 2.5, 120]];

const SHAPES: Record<string, Shape> = {
    bordeaux: {start: [3.2, 0], segs: [["L", 3.4, 33], ["C", 3.6, 41, 11, 40, 11, 49], ...base(11)], cap: 17,
        label: {y: 72, h: 30, w: 10.6}},
    burgundy: {start: [3.3, 0], segs: [["L", 3.5, 28], ["C", 3.8, 46, 12.5, 50, 12.5, 68], ...base(12.5)], cap: 16,
        label: {y: 78, h: 26, w: 12.1}},
    champagne: {start: [4.1, 4], segs: [["L", 4.1, 30], ["C", 4.4, 48, 13, 50, 13, 66], ...base(13)], cap: 42,
        label: {y: 80, h: 20, w: 11, round: true}},
    flute: {start: [2.8, 0], segs: [["L", 3, 30], ["C", 3.2, 50, 9.3, 52, 9.3, 70], ...base(9.3)], cap: 17,
        label: {y: 82, h: 24, w: 9}},
    whisky_square: {start: [4.2, 16], segs: [["L", 4.2, 34], ["C", 4.2, 41, 14.5, 38, 14.5, 46], ...base(14.5)], cap: 28,
        label: {y: 66, h: 30, w: 13.5}, fill: 46},
    whisky_tall: {start: [4, 4], segs: [["L", 4, 34], ["C", 4, 47, 12.5, 43, 12.5, 57], ...base(12.5)], cap: 22,
        label: {y: 72, h: 28, w: 12}, fill: 54},
    flagon: {start: [4.2, 24], segs: [["L", 4.2, 44], ["C", 4.2, 50, 15.6, 52, 15.6, 80], ["C", 15.6, 104, 13.5, 120, 10, 120]], cap: 37,
        label: {y: 74, h: 24, w: 11, round: true}},
    decanter: {start: [3.6, 34], segs: [["L", 3.6, 48], ["C", 3.6, 56, 15.5, 54, 15.5, 62], ...base(15.5)], cap: 40,
        label: {y: 88, h: 12, w: 7}, fill: 60, stopper: true},
    wax: {start: [4.3, 32], segs: [["L", 4.3, 52], ["C", 4.3, 60, 12.8, 58, 12.8, 68], ...base(12.8)], cap: 54,
        label: {y: 80, h: 26, w: 12.2}, fill: 64, wax: true},
    square: {start: [4, 22], segs: [["L", 4, 44], ["C", 4, 49, 13.5, 48, 13.5, 54], ...base(13.5)], cap: 34,
        label: {y: 64, h: 38, w: 13}, fill: 52},
    flask: {start: [3.8, 30], segs: [["L", 3.8, 48], ["C", 3.8, 55, 13, 54, 13, 62], ["L", 12, 117.5], ["Q", 12, 120, 9.5, 120]], cap: 42,
        label: {y: 70, h: 32, w: 11}, fill: 60},
    slim: {start: [3.5, 0], segs: [["L", 3.5, 20], ["C", 3.5, 44, 10, 42, 10, 62], ...base(10)], cap: 14,
        label: {y: 76, h: 30, w: 9.6}},
    apothecary: {start: [4.6, 22], segs: [["L", 4.6, 40], ["C", 4.6, 47, 13, 45, 13, 54], ...base(13)], cap: 36,
        label: {y: 66, h: 34, w: 10}},
    spirits: {start: [4.4, 22], segs: [["L", 4.4, 42], ["C", 4.4, 47, 14, 44, 14, 52], ...base(14)], cap: 34,
        label: {y: 66, h: 36, w: 11}, fill: 50},
    longneck: {start: [3.2, 12], segs: [["L", 3.4, 48], ["C", 3.6, 62, 10, 60, 10, 75], ...base(10)], cap: 16,
        label: {y: 86, h: 22, w: 9.8, round: true}, crown: true},
    stubby: {start: [4, 42], segs: [["L", 4.2, 58], ["C", 4.4, 68, 11.5, 66, 11.5, 78], ...base(11.5)], cap: 46,
        label: {y: 86, h: 24, w: 11.2, round: true}, crown: true},
    can: {start: [8.6, 50], segs: [["C", 8.6, 54, 10.6, 54, 10.6, 58], ["L", 10.6, 116], ["C", 10.6, 119, 9.5, 120, 8.6, 120]], cap: 52.5,
        label: {y: 60, h: 54, w: 10.6}},
    soju: {start: [4, 26], segs: [["L", 4, 46], ["C", 4, 57, 10.5, 55, 10.5, 66], ...base(10.5)], cap: 34,
        label: {y: 76, h: 28, w: 10.3}},
    pet: {start: [4.6, 30], segs: [["L", 4.6, 42], ["C", 4.6, 50, 11.8, 48, 11.8, 58], ["L", 11.8, 88], ["C", 11, 90, 11, 92, 11.8, 94], ...base(11.8)],
        cap: 41, label: {y: 62, h: 24, w: 11.8}, fill: 50},
    sake: {start: [4, 8], segs: [["L", 4, 28], ["C", 4, 41, 13, 39, 13, 54], ...base(13)], cap: 18,
        label: {y: 58, h: 46, w: 6.5}},
    gourd: {start: [3.4, 30], segs: [["L", 3.4, 40], ["C", 3.4, 44, 9.5, 45, 9.5, 54], ["C", 9.5, 62, 6, 63, 6, 68],
        ["C", 6, 76, 14, 79, 14, 96], ["C", 14, 112, 12, 120, 9, 120]], cap: 38},
    round: {start: [4.6, 36], segs: [["L", 4.6, 52], ["C", 4.6, 58, 15, 60, 15, 86], ["C", 15, 110, 12.5, 120, 10, 120]], cap: 48,
        label: {y: 78, h: 22, w: 10, round: true}},
};

/** 오른쪽 반의 마디들 → 병 외곽선 전체 (오른쪽 내려가기 + 왼쪽 거슬러 올라가기) */
function outline(s: Shape): string {
    const X = (x: number) => +(20 + x).toFixed(2);
    const L = (x: number) => +(20 - x).toFixed(2);
    const pts: [number, number][] = [s.start];
    let d = `M${X(s.start[0])} ${s.start[1]}`;
    for (const g of s.segs) {
        if (g[0] === "L") d += `L${X(g[1])} ${g[2]}`;
        else if (g[0] === "C") d += `C${X(g[1])} ${g[2]} ${X(g[3])} ${g[4]} ${X(g[5])} ${g[6]}`;
        else d += `Q${X(g[1])} ${g[2]} ${X(g[3])} ${g[4]}`;
        pts.push(g[0] === "C" ? [g[5], g[6]] : [g[3] as number, g[4] as number]);
        if (g[0] === "L") pts[pts.length - 1] = [g[1], g[2]];
    }
    const end = pts[pts.length - 1];
    d += `L${L(end[0])} ${end[1]}`;
    for (let i = s.segs.length - 1; i >= 0; i--) {
        const g = s.segs[i];
        const p = pts[i];
        if (g[0] === "L") d += `L${L(p[0])} ${p[1]}`;
        else if (g[0] === "C") d += `C${L(g[3])} ${g[4]} ${L(g[1])} ${g[2]} ${L(p[0])} ${p[1]}`;
        else d += `Q${L(g[1])} ${g[2]} ${L(p[0])} ${p[1]}`;
    }
    return d + "Z";
}

const PATHS = Object.fromEntries(Object.entries(SHAPES).map(([k, s]) => [k, outline(s)]));

// ---- 모르는 술은 종류대로 ----------------------------------------------------------
const PAPER = "#EFE6D3";
function fallback(category: Category, subtype: string): {shape: string; glass: string; cap: string; liquid: string | null; label: string | null} {
    const t = subtype || "";
    switch (category) {
        case "wine":
            if (t.includes("스파클링")) return {shape: "champagne", glass: "#1F3A28", cap: "#C9A24A", liquid: null, label: "#F6F1E4"};
            if (t.includes("화이트")) return {shape: "burgundy", glass: "#A9B06A", cap: "#C9A24A", liquid: null, label: PAPER};
            if (t.includes("로제")) return {shape: "flute", glass: "#E7A3A6", cap: "#B03A55", liquid: null, label: "#FFFFFF"};
            return {shape: "bordeaux", glass: "#2E0C17", cap: "#7E1730", liquid: null, label: PAPER};
        case "whisky":
            if (t.includes("버번") || t.includes("라이")) return {shape: "square", glass: "#E4DCCB", cap: "#1A1A1A", liquid: "#9A4515", label: "#1A1714"};
            if (t.includes("블렌디드")) return {shape: "whisky_square", glass: "#E4DCCB", cap: "#1A1A1A", liquid: "#B8681E", label: "#1A1714"};
            return {shape: "whisky_tall", glass: "#E4DCCB", cap: "#5A3A20", liquid: "#C27A26", label: PAPER};
        case "beer":
            if (t.includes("스타우트") || t.includes("에일")) return {shape: "stubby", glass: "#2A1A0E", cap: "#C9A24A", liquid: null, label: "#E9D7A8"};
            return {shape: "longneck", glass: "#5B3413", cap: "#C9A24A", liquid: null, label: "#F4F1E8"};
        case "soju":
            return {shape: "soju", glass: "#3E9A5C", cap: "#1F6B3A", liquid: null, label: "#F4F7F2"};
        case "traditional":
            if (t.includes("막걸리")) return {shape: "pet", glass: "#EFEADF", cap: "#2F7D4A", liquid: null, label: "#2F7D4A"};
            if (t.includes("소주")) return {shape: "spirits", glass: "#DCE3E6", cap: "#2A2A2A", liquid: "#F4F2EA", label: "#FBFAF6"};
            return {shape: "gourd", glass: "#B98A4A", cap: "#6B4423", liquid: null, label: null};
        case "sake":
            return {shape: "sake", glass: "#DDE6EA", cap: "#B0283C", liquid: null, label: "#FBFAF6"};
        case "spirits":
            if (t.includes("보드카")) return {shape: "slim", glass: "#E6EEF2", cap: "#1F2A44", liquid: null, label: "#F6F8FA"};
            if (t.includes("진")) return {shape: "apothecary", glass: "#2A2E2A", cap: "#1A1A1A", liquid: null, label: "#EDE6D3"};
            return {shape: "spirits", glass: "#D6E4EA", cap: "#1F2A44", liquid: "#E9D9A8", label: "#FFFFFF"};
        case "liqueur":
            return {shape: "round", glass: "#5A2A10", cap: "#C9A24A", liquid: null, label: "#17151D"};
        case "cocktail":
            return {shape: "can", glass: "#C2405A", cap: "#C8C8C8", liquid: null, label: "#C2405A"};
        default:
            return {shape: "spirits", glass: "#6B6B7A", cap: "#2A2A2A", liquid: null, label: "#FFFFFF"};
    }
}

/** 그릴 병: AI 가 고른 모양·색이 있으면 그것, 빈 칸은 종류대로 */
export function lookOf(d: Pick<DrinkBrief, "category" | "subtype" | "bottle">) {
    const f = fallback(d.category, d.subtype);
    const b = d.bottle ?? {};
    const shape = b.shape && SHAPES[b.shape] ? b.shape : f.shape;
    // 모양을 AI 가 골랐으면 비치는 술·라벨도 AI 값을 따른다 (null = 없음)
    const own = !!b.glass; // 색까지 받은 병이면 비치는 술·라벨도 그 값대로 (null = 없음)
    return {
        shape,
        glass: b.glass ?? f.glass,
        cap: b.cap ?? f.cap,
        liquid: own ? (b.liquid ?? null) : f.liquid,
        label: own ? (b.label ?? null) : f.label,
    };
}

export const SHAPE_KEYS = Object.keys(SHAPES);

/**
 * 병 하나 (글씨 없이): 유리 몸통 → 비치는 술 → 라벨 → 둥근 유리 음영 → 마개 → 반사광.
 * 높이는 감싸는 칸에 맞추고(h-full) 너비는 비율대로.
 */
export function Bottle({drink, className = ""}: {drink: Pick<DrinkBrief, "category" | "subtype" | "bottle">; className?: string}) {
    const id = useId().replace(/:/g, "");
    const look = lookOf(drink);
    const s = SHAPES[look.shape];
    const path = PATHS[look.shape];
    const lab = s.label && look.label ? s.label : null;
    const clip = `url(#${id}c)`;
    const top = s.start[1];
    return (
        <svg viewBox="0 0 40 120" className={`h-full w-auto overflow-visible ${className}`} aria-hidden>
            <defs>
                <clipPath id={`${id}c`}><path d={path}/></clipPath>
                {/* 둥근 몸통: 가장자리는 어둡게, 왼쪽 가운데는 밝게 */}
                <linearGradient id={`${id}r`} x1="0" x2="1">
                    <stop offset="0" stopColor="#000" stopOpacity=".55"/>
                    <stop offset=".18" stopColor="#000" stopOpacity=".12"/>
                    <stop offset=".34" stopColor="#fff" stopOpacity=".16"/>
                    <stop offset=".52" stopColor="#fff" stopOpacity="0"/>
                    <stop offset=".8" stopColor="#000" stopOpacity=".22"/>
                    <stop offset="1" stopColor="#000" stopOpacity=".62"/>
                </linearGradient>
                <linearGradient id={`${id}h`} x1="0" x2="1">
                    <stop offset="0" stopColor="#fff" stopOpacity="0"/>
                    <stop offset=".5" stopColor="#fff" stopOpacity=".75"/>
                    <stop offset="1" stopColor="#fff" stopOpacity="0"/>
                </linearGradient>
                <linearGradient id={`${id}m`} x1="0" x2="1">
                    <stop offset="0" stopColor="#000" stopOpacity=".35"/>
                    <stop offset=".35" stopColor="#fff" stopOpacity=".35"/>
                    <stop offset=".6" stopColor="#fff" stopOpacity="0"/>
                    <stop offset="1" stopColor="#000" stopOpacity=".45"/>
                </linearGradient>
            </defs>

            <g clipPath={clip}>
                {/* 유리 (술이 비치는 병은 유리를 옅게) */}
                <rect x="0" y="0" width="40" height="120" fill={look.glass} opacity={look.liquid ? 0.55 : 1}/>
                {look.liquid ? (
                    <>
                        <rect x="0" y={s.fill ?? 60} width="40" height="120" fill={look.liquid} opacity=".92"/>
                        <rect x="0" y={s.fill ?? 60} width="40" height=".8" fill="#fff" opacity=".35"/>
                    </>
                ) : null}
                {/* 라벨 (글씨 없이 바탕과 테두리만) */}
                {lab ? (
                    lab.round ? (
                        <ellipse cx="20" cy={lab.y + lab.h / 2} rx={lab.w} ry={lab.h / 2} fill={look.label!}/>
                    ) : (
                        <>
                            <rect x={20 - lab.w} y={lab.y} width={lab.w * 2} height={lab.h} fill={look.label!}/>
                            <rect x={20 - lab.w} y={lab.y + 1.6} width={lab.w * 2} height=".5" fill={look.cap} opacity=".7"/>
                            <rect x={20 - lab.w} y={lab.y + lab.h - 2.1} width={lab.w * 2} height=".5" fill={look.cap} opacity=".7"/>
                        </>
                    )
                ) : null}
                {/* 마개·호일 */}
                <rect x="0" y="0" width="40" height={s.cap} fill={look.cap}/>
                <rect x="0" y={s.cap - 0.8} width="40" height=".8" fill="#000" opacity=".25"/>
                {s.crown ? <rect x="0" y={top} width="40" height="1.6" fill="#fff" opacity=".35"/> : null}
                {/* 둥근 유리 음영 (라벨·마개 위로도) */}
                <rect x="0" y="0" width="40" height="120" fill={`url(#${id}r)`}/>
                {/* 바닥의 두꺼운 유리 */}
                <rect x="0" y="116.5" width="40" height="3.5" fill="#000" opacity=".25"/>
            </g>

            {/* 녹아 흐른 왁스 */}
            {s.wax ? (
                <path d={`M${20 - 5} ${top - 0.5}H${20 + 5}V${s.cap}c0 3-1.2 3-1.2 0v-2c0 4-1.6 4-1.6 0c0 2-1.3 6-2.6 1c-.6 3-1.6 3-1.6-1c-.4 5-2 5-2 0z`}
                      fill={look.cap}/>
            ) : null}
            {/* 디캔터의 둥근 유리 마개 */}
            {s.stopper ? (
                <g>
                    <ellipse cx="20" cy={top - 7} rx="8" ry="7.5" fill={look.glass} opacity=".9"/>
                    <ellipse cx="20" cy={top - 7} rx="8" ry="7.5" fill={`url(#${id}m)`}/>
                    <rect x="17.5" y={top - 1} width="5" height="3" fill={look.cap}/>
                </g>
            ) : null}
            {/* 반사광: 왼쪽 긴 빛 + 어깨의 짧은 빛 */}
            <g clipPath={clip}>
                <rect x={20 - (lab?.w ?? 10) * 0.62} y={top + 4} width="2.2" height={112 - top} rx="1.1" fill={`url(#${id}h)`} opacity=".55"/>
                <rect x={20 + (lab?.w ?? 10) * 0.55} y={Math.max(top + 8, (s.fill ?? 60) - 4)} width="1" height="40" rx=".5" fill="#fff" opacity=".18"/>
            </g>
            {/* 테두리를 아주 살짝 (어두운 선반 위에서 실루엣이 보이게) */}
            <path d={path} fill="none" stroke="#000" strokeOpacity=".35" strokeWidth=".5"/>
        </svg>
    );
}

// 술장 그림 (public/shelf): 4단 원목 술장 한 장 + 이어 붙이는 1단 선반.
// 병을 세울 자리는 그림 안의 칸 위치(%)로 둔다: top = 조명 아래, base = 선반 판 윗면
const CABINET = {src: "/shelf/cabinet.webp", ratio: 720 / 920, rows: [[9, 28.2], [32.3, 51], [55.3, 73], [77.9, 95.3]]};
const EXTRA = {src: "/shelf/shelf.webp", ratio: 720 / 209, rows: [[12, 86.5]]};
const SIDE = {left: "7.8%", right: "7.6%"};

/**
 * 술장: 처음 20병은 4단 술장에, 그 뒤로는 5병마다 1단 선반을 아래로 이어 붙인다.
 * 병은 왼쪽부터 차곡차곡 (책장에 책을 꽂듯).
 */
export function Cabinet({drinks}: {drinks: DrinkListItem[]}) {
    const first = drinks.slice(0, SLOTS_PER_CABINET);
    const rest: DrinkListItem[][] = [];
    for (let i = SLOTS_PER_CABINET; i < drinks.length; i += COLS) rest.push(drinks.slice(i, i + COLS));
    return (
        <div className="night flex flex-col gap-2.5">
            <Board art={CABINET} items={first}/>
            {rest.map((items, i) => <Board key={i} art={EXTRA} items={items}/>)}
        </div>
    );
}

function Board({art, items}: {art: typeof CABINET; items: DrinkListItem[]}) {
    return (
        <div className="relative w-full select-none drop-shadow-[0_18px_24px_rgba(40,20,10,.35)]" style={{aspectRatio: art.ratio}}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={art.src} alt="" className="absolute inset-0 w-full h-full" draggable={false}/>
            {art.rows.map(([top, base], r) => {
                const row = items.slice(r * COLS, r * COLS + COLS);
                return (
                    <ul key={r} className="absolute grid grid-cols-5" style={{...SIDE, top: `${top}%`, height: `${base - top}%`}}>
                        {row.map((d) => (
                            <li key={d.id} className="relative flex items-end justify-center min-w-0 h-full">
                                <Link href={`/drinks/${d.id}`} aria-label={`${d.name} · ${d.record_count}번 마심`} title={d.name}
                                      className={`relative h-[94%] flex items-end justify-center active:scale-95 transition-transform ${d.pending ? "animate-pulse" : ""}
                                                 drop-shadow-[2px_3px_3px_rgba(0,0,0,.55)]`}>
                                    <Bottle drink={d}/>
                                    {d.record_count > 1 ? (
                                        <span className="absolute -top-1 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-accent text-on-accent
                                                         text-[9.5px] font-bold leading-none inline-flex items-center justify-center ring-2 ring-[#4A2A16]">
                                            {d.record_count}
                                        </span>
                                    ) : null}
                                </Link>
                                {/* 선반 앞 이름표 */}
                                <span className="absolute left-[3px] right-[3px] top-[calc(100%+2px)] h-[11px] rounded-[2px] bg-[#F1E6CF] text-[#3A2414]
                                                 shadow-[0_1px_1.5px_rgba(0,0,0,.45)] text-[7.5px] font-bold leading-[11px] text-center truncate px-[2px] pointer-events-none">
                                    {d.pending ? "알아보는 중" : d.name}
                                </span>
                            </li>
                        ))}
                    </ul>
                );
            })}
        </div>
    );
}
