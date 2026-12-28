"use client";

import {Bottle, SHAPE_KEYS, tagName} from "@/components/cabinet";
import {Chip, Field, inputClass} from "@/components/ui";
import {CATEGORIES, SUBTYPES} from "@/lib/format";
import type {DrinkFields} from "@/lib/types";

export const EMPTY_DRINK: DrinkFields = {
    name: "", name_original: "", category: "wine", subtype: "", producer: "", country: "", region: "",
    vintage: null, age_years: null, abv: null, volume_ml: null, ingredients: [], description: "",
    tasting_notes: [], food_pairing: [], serving: "", market_price_low: null, market_price_high: null, sources: [],
};

const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/[^\d.]/g, "")) || null);

/** 술 정보 고치기 (AI 결과를 사람이 바로잡거나, 사진 없이 직접 쓸 때) */
export function DrinkEditor({value, onChange, compact}: {value: DrinkFields; onChange: (v: DrinkFields) => void; compact?: boolean}) {
    const set = <K extends keyof DrinkFields>(k: K, v: DrinkFields[K]) => onChange({...value, [k]: v});
    const subtypes = SUBTYPES[value.category] ?? [];
    return (
        <div className="flex flex-col gap-4">
            <Field label="술 이름">
                <input className={inputClass} value={value.name} onChange={(e) => set("name", e.target.value)}
                       placeholder="예: 글렌피딕 12년" required maxLength={200}/>
            </Field>
            {compact ? null : (
                <Field label="이름표 (캐비넷 선반에 보이는 짧은 이름)">
                    <input className={inputClass} value={value.short_name ?? ""} maxLength={30} placeholder={tagName(value)}
                           onChange={(e) => set("short_name", e.target.value)}/>
                </Field>
            )}
            <div>
                <span className="block text-[13px] font-semibold text-ink3 mb-1.5 px-1">종류</span>
                <div className="flex flex-wrap gap-1.5">
                    {CATEGORIES.map((c) => (
                        <Chip key={c.key} active={value.category === c.key}
                              onClick={() => onChange({...value, category: c.key, subtype: c.key === value.category ? value.subtype : ""})}>
                            {c.emoji} {c.label}
                        </Chip>
                    ))}
                </div>
            </div>
            {subtypes.length ? (
                <div>
                    <span className="block text-[13px] font-semibold text-ink3 mb-1.5 px-1">세부 종류</span>
                    <div className="flex flex-wrap gap-1.5">
                        {subtypes.map((s) => (
                            <Chip key={s} active={value.subtype === s} onClick={() => set("subtype", value.subtype === s ? "" : s)}>{s}</Chip>
                        ))}
                    </div>
                </div>
            ) : (
                <Field label="세부 종류">
                    <input className={inputClass} value={value.subtype} onChange={(e) => set("subtype", e.target.value)} maxLength={100}/>
                </Field>
            )}
            {compact ? null : (
                <>
                    <div>
                        <span className="block text-[13px] font-semibold text-ink3 mb-1.5 px-1">캐비넷에 놓일 병</span>
                        <div className="night flex gap-1.5 overflow-x-auto no-scrollbar rounded-2xl p-2" style={{background: "linear-gradient(180deg, #5A341C, #2E1A0E)"}}>
                            {["", ...SHAPE_KEYS].map((k) => {
                                const active = (value.bottle?.shape ?? "") === k;
                                return (
                                    <button key={k || "auto"} type="button" aria-pressed={active} aria-label={k || "종류대로"}
                                            onClick={() => set("bottle", k ? {...value.bottle, shape: k, src: "user"} : {})}
                                            className={`shrink-0 w-11 h-[72px] rounded-xl flex flex-col items-center justify-end pb-1 cursor-pointer
                                                        ${active ? "bg-white/20 ring-2 ring-[#F1E6CF]" : ""}`}>
                                        <Bottle drink={{category: value.category, subtype: value.subtype, bottle: k ? {...value.bottle, shape: k} : {}}} className="!h-[52px]"/>
                                        {k ? null : <span className="text-[9px] font-bold text-[#F1E6CF] mt-0.5">기본</span>}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="생산자">
                            <input className={inputClass} value={value.producer} onChange={(e) => set("producer", e.target.value)}/>
                        </Field>
                        <Field label="나라·지역">
                            <input className={inputClass} value={[value.country, value.region].filter(Boolean).join(" ")}
                                   onChange={(e) => onChange({...value, country: e.target.value, region: ""})}/>
                        </Field>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                        <Field label="빈티지">
                            <input className={inputClass} inputMode="numeric" value={value.vintage ?? ""}
                                   onChange={(e) => set("vintage", num(e.target.value))} placeholder="2018"/>
                        </Field>
                        <Field label="숙성(년)">
                            <input className={inputClass} inputMode="numeric" value={value.age_years ?? ""}
                                   onChange={(e) => set("age_years", num(e.target.value))} placeholder="12"/>
                        </Field>
                        <Field label="도수(%)">
                            <input className={inputClass} inputMode="decimal" value={value.abv ?? ""}
                                   onChange={(e) => set("abv", num(e.target.value))} placeholder="40"/>
                        </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="보통 가격 (최저, 원)">
                            <input className={inputClass} inputMode="numeric" value={value.market_price_low ?? ""}
                                   onChange={(e) => set("market_price_low", num(e.target.value))}/>
                        </Field>
                        <Field label="보통 가격 (최고, 원)">
                            <input className={inputClass} inputMode="numeric" value={value.market_price_high ?? ""}
                                   onChange={(e) => set("market_price_high", num(e.target.value))}/>
                        </Field>
                    </div>
                    <Field label="설명">
                        <textarea className={`${inputClass} h-24 py-3 resize-none`} value={value.description}
                                  onChange={(e) => set("description", e.target.value)} maxLength={1000}/>
                    </Field>
                </>
            )}
        </div>
    );
}

/** 저장할 때 서버에 보낼 술 정보 (빈 값 정리) */
export function drinkPayload(d: DrinkFields) {
    return {...d, name: d.name.trim(), sources: d.sources.filter((s) => /^https?:\/\//.test(s.url))};
}
