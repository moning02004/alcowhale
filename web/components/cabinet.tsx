"use client";

// 술장: 책장에 책을 꽂듯 마신 술을 병 모양으로 한 칸씩 세운다 (가로 5칸 × 세로 4단 = 한 장에 20병).
// 병 모양은 종류(와인·위스키·맥주·소주·막걸리·사케 …)로, 병 색은 세부 종류(레드·화이트·IPA …)로 정하고
// 병에 작은 라벨(이름)을 붙인다. 20병이 넘으면 옆으로 넘겨 다음 장을 본다.
import Link from "next/link";
import {useRef, useState} from "react";
import type {Category, DrinkListItem} from "@/lib/types";

export const SLOTS_PER_CABINET = 20;
const COLS = 5;

type Shape = {
    /** viewBox 40 × 120 안의 병 윤곽 (바닥이 y=120) */
    path: string
    /** 병마개 · 호일 */
    cap: string
    /** 라벨 자리 (viewBox 좌표) */
    label: {x: number; y: number; w: number; h: number; round?: boolean}
    /** 칸 높이에 대한 병 높이 (병마다 키가 달라 책장처럼 들쭉날쭉하게) */
    height: number
}

const SHAPES: Record<string, Shape> = {
    // 어깨가 각진 보르도 병
    bordeaux: {
        path: "M16 4h8v28c0 6 12 8 12 18v64a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6V50c0-10 12-12 12-18z",
        cap: "M15.5 2h9v16h-9z", label: {x: 7, y: 70, w: 26, h: 30}, height: 0.96,
    },
    // 어깨가 흘러내리는 부르고뉴 병 (화이트·로제)
    burgundy: {
        path: "M16 4h8v22c0 12 12 20 12 32v56a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6V58c0-12 12-20 12-32z",
        cap: "M15.5 2h9v14h-9z", label: {x: 7, y: 72, w: 26, h: 28}, height: 0.94,
    },
    // 샴페인 (넓은 몸통 + 금박)
    sparkling: {
        path: "M15.5 6h9v20c0 12 13 18 13 32v56a6 6 0 0 1-6 6H8.5a6 6 0 0 1-6-6V58c0-14 13-20 13-32z",
        cap: "M14 2h12v24c-2 2-10 2-12 0z", label: {x: 6, y: 74, w: 28, h: 26}, height: 0.95,
    },
    // 위스키 (네모 몸통, 짧은 목, 코르크)
    whisky: {
        path: "M14.5 16h11v14c0 2 10 3 10 9v75a6 6 0 0 1-6 6h-19a6 6 0 0 1-6-6V39c0-6 10-7 10-9z",
        cap: "M13 6h14v12H13z", label: {x: 7, y: 58, w: 26, h: 34}, height: 0.86,
    },
    // 맥주 (긴 목 갈색 병)
    beer: {
        path: "M16.5 8h7v26c0 10 9 14 9 26v54a6 6 0 0 1-6 6h-13a6 6 0 0 1-6-6V60c0-12 9-16 9-26z",
        cap: "M15.5 4h9v6h-9z", label: {x: 9, y: 76, w: 22, h: 24}, height: 0.8,
    },
    // 소주 (초록 병, 짧은 목)
    soju: {
        path: "M16.5 18h7v12c0 8 9 10 9 20v64a6 6 0 0 1-6 6h-13a6 6 0 0 1-6-6V50c0-10 9-12 9-20z",
        cap: "M16 10h8v9h-8z", label: {x: 9, y: 66, w: 22, h: 30}, height: 0.76,
    },
    // 막걸리 (흰 페트병, 마디)
    makgeolli: {
        path: "M15 18h10v8c0 4 10 6 10 14v74a6 6 0 0 1-6 6H11a6 6 0 0 1-6-6V40c0-8 10-10 10-14z",
        cap: "M14 8h12v11H14z", label: {x: 7, y: 58, w: 26, h: 32}, height: 0.84,
    },
    // 사케 (긴 병, 둥근 어깨)
    sake: {
        path: "M16 6h8v24c0 6 11 9 11 18v66a6 6 0 0 1-6 6H11a6 6 0 0 1-6-6V48c0-9 11-12 11-18z",
        cap: "M15 2h10v10H15z", label: {x: 8, y: 62, w: 24, h: 38}, height: 0.98,
    },
    // 진·보드카 (어깨 넓은 네모 병)
    spirits: {
        path: "M15 14h10v12c0 3 11 3 11 9v79a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6V35c0-6 11-6 11-9z",
        cap: "M14 4h12v11H14z", label: {x: 7, y: 56, w: 26, h: 36}, height: 0.9,
    },
    // 리큐르·기타 (둥근 병)
    round: {
        path: "M16 20h8v14c0 4 14 10 14 30v44a12 12 0 0 1-12 12H14A12 12 0 0 1 2 108V64c0-20 14-26 14-30z",
        cap: "M15 10h10v11H15z", label: {x: 8, y: 72, w: 24, h: 24, round: true}, height: 0.82,
    },
};

/** 라벨 꾸밈: 와인(테두리·문장) · 검정 금박 · 타원 · 띠 · 세로 라벨(사케) · 단정한 줄 */
type LabelStyle = "classic" | "black" | "oval" | "band" | "tall" | "minimal"
type Look = {shape: Shape; glass: string; cap: string; label: string; ink: string; style: LabelStyle; liquid?: string}

const PAPER = "#F3EADB";
const INK = "#2A1A14";
const GOLD = "#D9AE62";

/** 종류·세부 종류 → 병 모양, 색, 라벨 꾸밈 */
function lookOf(category: Category, subtype: string): Look {
    const t = subtype || "";
    const paper = {label: PAPER, ink: INK};
    switch (category) {
        case "wine":
            if (t.includes("스파클링")) return {shape: SHAPES.sparkling, glass: "#1F3A28", cap: "#C9A24A", label: "#F6F1E4", ink: "#1F3A28", style: "classic"};
            if (t.includes("화이트")) return {shape: SHAPES.burgundy, glass: "#B9BE7A", cap: "#C9A24A", ...paper, style: "classic"};
            if (t.includes("로제")) return {shape: SHAPES.burgundy, glass: "#E7A3A6", cap: "#B03A55", label: "#FFFFFF", ink: "#8E2A44", style: "minimal"};
            if (t.includes("디저트") || t.includes("주정")) return {shape: SHAPES.bordeaux, glass: "#5B2A12", cap: "#C9A24A", ...paper, style: "classic"};
            return {shape: SHAPES.bordeaux, glass: "#3B0F1E", cap: "#7E1730", ...paper, style: "classic"};
        case "whisky":
            return {shape: SHAPES.whisky, glass: "#D8CBB0", liquid: t.includes("버번") ? "#A8501A" : "#C27A26", cap: "#6B4423",
                label: "#17151D", ink: GOLD, style: "black"};
        case "beer":
            if (t.includes("스타우트")) return {shape: SHAPES.beer, glass: "#1E140E", cap: "#C9A24A", label: "#E9D7A8", ink: INK, style: "oval"};
            if (t.includes("밀")) return {shape: SHAPES.beer, glass: "#8A5A1A", cap: "#E2E2E2", label: "#FFFFFF", ink: "#2C4A8A", style: "oval"};
            return {shape: SHAPES.beer, glass: "#5B3413", cap: "#C9A24A", label: "#F4F1E8", ink: "#B0283C", style: "oval"};
        case "soju":
            return {shape: SHAPES.soju, glass: "#3E9A5C", cap: "#1F6B3A", label: "#F4F7F2", ink: "#1F6B3A", style: "band"};
        case "traditional":
            if (t.includes("막걸리")) return {shape: SHAPES.makgeolli, glass: "#EFEADF", cap: "#2F7D4A", label: "#2F7D4A", ink: "#F4F7F2", style: "band"};
            if (t.includes("과실")) return {shape: SHAPES.round, glass: "#8E2A44", cap: "#C9A24A", ...paper, style: "oval"};
            if (t.includes("소주")) return {shape: SHAPES.spirits, glass: "#DCE3E6", cap: "#2A2A2A", label: "#FBFAF6", ink: "#1A1A1A", style: "tall"};
            return {shape: SHAPES.sake, glass: "#C9A24A", cap: "#6B4423", ...paper, style: "tall"};
        case "sake":
            return {shape: SHAPES.sake, glass: "#DDE6EA", cap: "#B0283C", label: "#FBFAF6", ink: "#1A1A1A", style: "tall"};
        case "spirits":
            return {shape: SHAPES.spirits, glass: "#D6E4EA", cap: "#1F2A44", label: "#FFFFFF", ink: "#1F2A44", style: "minimal"};
        case "liqueur":
            return {shape: SHAPES.round, glass: "#7A3A16", cap: "#C9A24A", label: "#17151D", ink: GOLD, style: "oval"};
        case "cocktail":
            return {shape: SHAPES.round, glass: "#C2405A", cap: "#2A2A2A", label: "#FFFFFF", ink: "#C2405A", style: "oval"};
        default:
            return {shape: SHAPES.spirits, glass: "#6B6B7A", cap: "#2A2A2A", label: "#FFFFFF", ink: INK, style: "minimal"};
    }
}

/** 라벨 바탕과 장식 (SVG, viewBox 좌표) */
function LabelArt({look, clip}: {look: Look; clip: string}) {
    const {x, y, w, h} = look.shape.label;
    const c = `url(#${clip})`;
    const line = {fill: "none", stroke: look.ink, strokeWidth: 0.35};
    switch (look.style) {
        case "oval":
            return (
                <g clipPath={c}>
                    <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} fill={look.label}/>
                    <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2 - 1.4} ry={h / 2 - 1.4} {...line} opacity={0.6}/>
                </g>
            );
        case "band":
            return (
                <g clipPath={c}>
                    <rect x="0" y={y} width="40" height={h} fill={look.label}/>
                    <rect x="0" y={y + 1.2} width="40" height="0.4" fill={look.ink} opacity={0.5}/>
                    <rect x="0" y={y + h - 1.6} width="40" height="0.4" fill={look.ink} opacity={0.5}/>
                </g>
            );
        case "black":
            return (
                <g clipPath={c}>
                    <rect x={x} y={y} width={w} height={h} rx={1} fill={look.label}/>
                    <rect x={x + 1.2} y={y + 1.2} width={w - 2.4} height={h - 2.4} rx={0.6} {...line} stroke={GOLD} opacity={0.9}/>
                    <path d={`M${x + w / 2 - 3} ${y + 4.2}h6`} stroke={GOLD} strokeWidth={0.5}/>
                </g>
            );
        case "tall":
            return (
                <g clipPath={c}>
                    <rect x={x + 2} y={y} width={w - 4} height={h} fill={look.label}/>
                    <rect x={x + 3} y={y + 1} width={w - 6} height={h - 2} {...line} opacity={0.35}/>
                    <rect x={x + w / 2 - 1.8} y={y + h - 5.5} width="3.6" height="3.6" fill="#B0283C"/>
                </g>
            );
        case "minimal":
            return (
                <g clipPath={c}>
                    <rect x={x} y={y} width={w} height={h} rx={1} fill={look.label}/>
                    <rect x={x + 3} y={y + 3} width={w - 6} height="0.4" fill={look.ink} opacity={0.6}/>
                </g>
            );
        default: // classic: 두 줄 테두리 + 작은 문장
            return (
                <g clipPath={c}>
                    <rect x={x} y={y} width={w} height={h} rx={1} fill={look.label}/>
                    <rect x={x + 1.2} y={y + 1.2} width={w - 2.4} height={h - 2.4} {...line} opacity={0.55}/>
                    <rect x={x + 1.9} y={y + 1.9} width={w - 3.8} height={h - 3.8} {...line} strokeWidth={0.2} opacity={0.45}/>
                    <circle cx={x + w / 2} cy={y + 4.4} r="1.6" {...line} opacity={0.8}/>
                </g>
            );
    }
}

/**
 * 병 하나. 사진이 있으면 그 사진(라벨만 찍었든 병째 찍었든 가운데)을 라벨 자리에 붙이고,
 * 없으면 종류에 맞게 꾸민 라벨에 이름을 작게 쓴다.
 */
export function Bottle({drink, className = ""}: {
    drink: Pick<DrinkListItem, "id" | "name" | "category" | "subtype"> & {thumb_url?: string | null}; className?: string
}) {
    const look = lookOf(drink.category, drink.subtype);
    const {shape} = look;
    const clip = `bottle-${drink.id}`;
    const {label} = shape;
    const photo = drink.thumb_url;
    const box = {
        left: `${(label.x / 40) * 100}%`, width: `${(label.w / 40) * 100}%`,
        top: `${(label.y / 120) * 100}%`, height: `${(label.h / 120) * 100}%`,
    };
    return (
        <span className={`relative block ${className}`} style={{height: `${shape.height * 100}%`, aspectRatio: "40 / 120"}}>
            <svg viewBox="0 0 40 120" className="absolute inset-0 w-full h-full overflow-visible" aria-hidden>
                <defs>
                    <clipPath id={clip}><path d={shape.path}/></clipPath>
                </defs>
                <path d={shape.path} fill={look.glass}/>
                {look.liquid ? <rect x="0" y="34" width="40" height="86" fill={look.liquid} clipPath={`url(#${clip})`} opacity="0.92"/> : null}
                <path d={shape.cap} fill={look.cap}/>
                {photo ? null : <LabelArt look={look} clip={clip}/>}
            </svg>
            {photo ? (
                // 찍은 사진을 라벨로 (가운데를 라벨 크기로)
                // 병째 찍은 사진도 가운데(라벨)가 보이게 조금 확대한다
                <span className="absolute overflow-hidden rounded-[2px] shadow-[0_0_0_0.5px_rgba(0,0,0,.35)] bg-[#F3EADB]" style={box}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo} alt="" loading="lazy" className="w-full h-full object-cover scale-[1.45]"/>
                </span>
            ) : (
                <span className={`absolute flex justify-center text-center overflow-hidden px-[2px]
                                  ${look.style === "classic" ? "items-end pb-[12%]" : "items-center"}`}
                      style={{...box, color: look.ink}}>
                    <span className={`font-bold break-keep line-clamp-2 [overflow-wrap:anywhere] text-[6.5px] leading-[1.2]
                                      ${look.style === "classic" || look.style === "black" ? "font-serif" : ""}`}>
                        {drink.name}
                    </span>
                </span>
            )}
            {/* 유리 빛 (라벨·사진 위로도 살짝) */}
            <svg viewBox="0 0 40 120" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden>
                <defs><clipPath id={`${clip}-g`}><path d={shape.path}/></clipPath></defs>
                <rect x="7" y="36" width="3.5" height="76" rx="1.75" fill="#fff" opacity="0.2" clipPath={`url(#${clip}-g)`}/>
                <rect x="31" y="40" width="2" height="70" rx="1" fill="#000" opacity="0.2" clipPath={`url(#${clip}-g)`}/>
            </svg>
        </span>
    );
}

/** 20병씩 한 장. 옆으로 넘긴다 */
export function Cabinet({drinks}: {drinks: DrinkListItem[]}) {
    const pages: DrinkListItem[][] = [];
    for (let i = 0; i < Math.max(drinks.length, 1); i += SLOTS_PER_CABINET) pages.push(drinks.slice(i, i + SLOTS_PER_CABINET));
    const scroller = useRef<HTMLDivElement>(null);
    const [page, setPage] = useState(0);

    return (
        <div>
            <div ref={scroller} onScroll={(e) => {
                const el = e.currentTarget;
                setPage(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
            }} className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-5">
                {pages.map((items, p) => (
                    <div key={p} className="w-full shrink-0 snap-center px-5">
                        <Shelves items={items}/>
                    </div>
                ))}
            </div>
            {pages.length > 1 ? (
                <div className="mt-3 flex items-center justify-center gap-1.5" aria-label={`${pages.length}장 중 ${page + 1}번째`}>
                    {pages.map((_, i) => (
                        <button key={i} aria-label={`${i + 1}번째 장`}
                                onClick={() => scroller.current?.scrollTo({left: i * scroller.current.clientWidth, behavior: "smooth"})}
                                className={`h-1.5 rounded-full transition-all cursor-pointer ${i === page ? "w-5 bg-accent" : "w-1.5 bg-line-strong"}`}/>
                    ))}
                </div>
            ) : null}
        </div>
    );
}

// 나무 색 (참고: 책장 앱의 짙은 호두나무 책장)
const WOOD = {
    frame: "linear-gradient(90deg, #4B2E1B, #6E4729 18%, #5A3820 50%, #6E4729 82%, #4B2E1B)",
    back: "repeating-linear-gradient(90deg, rgba(0,0,0,.07) 0 2px, transparent 2px 13px), "
        + "radial-gradient(80% 60% at 50% 0%, rgba(255,214,160,.10), transparent 70%), "
        + "linear-gradient(180deg, #3A2416, #2C1A10)",
    plank: "linear-gradient(180deg, #8B5E3A 0%, #6E4729 35%, #4E321D 100%)",
};

/** 술장 한 장: 호두나무 책장 테두리 안에 4단 선반, 단마다 5칸 */
function Shelves({items}: {items: DrinkListItem[]}) {
    const rows = Array.from({length: SLOTS_PER_CABINET / COLS}, (_, r) => items.slice(r * COLS, r * COLS + COLS));
    return (
        <div className="night rounded-[10px] p-[9px] pb-[12px] shadow-[0_22px_40px_-18px_rgba(40,20,10,.75)]"
             style={{background: WOOD.frame, boxShadow: "inset 0 1px 0 rgba(255,220,180,.25), 0 22px 40px -18px rgba(40,20,10,.75)"}}>
            {/* 위 몰딩 */}
            <div className="h-[6px] -mx-[9px] -mt-[9px] mb-[5px] rounded-t-[10px]"
                 style={{background: "linear-gradient(180deg, #8B5E3A, #5A3820)"}}/>
            <div className="rounded-[3px] overflow-hidden" style={{background: WOOD.back, boxShadow: "inset 0 6px 14px rgba(0,0,0,.45), inset 6px 0 10px rgba(0,0,0,.25), inset -6px 0 10px rgba(0,0,0,.25)"}}>
                {rows.map((row, r) => (
                    <div key={r} className="relative">
                        <ul className="relative grid grid-cols-5 h-[120px] px-1.5 pt-3">
                            {Array.from({length: COLS}, (_, c) => {
                                const d = row[c];
                                return (
                                    <li key={c} className="flex items-end justify-center min-w-0">
                                        {d ? (
                                            <Link href={`/drinks/${d.id}`} aria-label={`${d.name} · ${d.record_count}번 마심`} title={d.name}
                                                  className="relative h-full flex items-end justify-center active:scale-95 transition-transform
                                                             drop-shadow-[2px_3px_3px_rgba(0,0,0,.5)]">
                                                <Bottle drink={d}/>
                                                {d.record_count > 1 ? (
                                                    <span className="absolute -top-1 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-on-accent
                                                                     text-[10px] font-bold leading-none inline-flex items-center justify-center
                                                                     ring-2 ring-[#3A2416]">
                                                        {d.record_count}
                                                    </span>
                                                ) : null}
                                            </Link>
                                        ) : null}
                                    </li>
                                );
                            })}
                        </ul>
                        {/* 선반: 앞면 밝은 모서리 + 아래 그림자 */}
                        <div className="h-[10px]" style={{background: WOOD.plank,
                            boxShadow: "inset 0 1px 0 rgba(255,220,180,.35), 0 4px 7px rgba(0,0,0,.5)"}}/>
                    </div>
                ))}
            </div>
        </div>
    );
}
