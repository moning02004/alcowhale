"use client";

import {LuExternalLink} from "react-icons/lu";
import {priceRange} from "@/lib/format";
import type {DrinkFields} from "@/lib/types";

/** AI 가 찾아 온 술 정보 보기: 특징·맛·어울리는 음식·보통 가격·출처 */
export function DrinkInfo({d}: {d: DrinkFields}) {
    const facts = [
        ["생산자", d.producer],
        ["산지", [d.country, d.region].filter(Boolean).join(" · ")],
        ["품종·원료", d.ingredients.join(", ")],
        ["도수", d.abv ? `${d.abv}%` : ""],
        ["용량", d.volume_ml ? `${d.volume_ml}ml` : ""],
        ["보통 가격", priceRange(d.market_price_low, d.market_price_high)],
        ["마시는 법", d.serving],
    ].filter(([, v]) => v);

    return (
        <div className="flex flex-col gap-4">
            {d.description ? <p className="text-[14.5px] text-ink2 leading-relaxed">{d.description}</p> : null}
            {d.tasting_notes.length ? <Tags title="향과 맛" items={d.tasting_notes}/> : null}
            {d.food_pairing.length ? <Tags title="어울리는 음식" items={d.food_pairing}/> : null}
            {facts.length ? (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13.5px]">
                    {facts.map(([k, v]) => (
                        <div key={k} className="contents">
                            <dt className="text-ink3">{k}</dt>
                            <dd className={`text-ink ${k === "보통 가격" ? "font-bold text-gold" : ""}`}>{v}</dd>
                        </div>
                    ))}
                </dl>
            ) : null}
            {d.sources.length ? (
                <div>
                    <p className="text-[12px] font-semibold text-ink4 mb-1.5">참고한 웹 페이지</p>
                    <ul className="flex flex-col gap-1">
                        {d.sources.slice(0, 4).map((s) => (
                            <li key={s.url}>
                                <a href={s.url} target="_blank" rel="noreferrer noopener"
                                   className="inline-flex items-center gap-1 text-[12.5px] text-ink3 underline underline-offset-2 max-w-full">
                                    <span className="truncate">{s.title || s.url}</span><LuExternalLink size={12} className="shrink-0"/>
                                </a>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
        </div>
    );
}

function Tags({title, items}: {title: string; items: string[]}) {
    return (
        <div>
            <p className="text-[12px] font-semibold text-ink4 mb-1.5">{title}</p>
            <div className="flex flex-wrap gap-1.5">
                {items.map((t) => (
                    <span key={t} className="h-7 px-2.5 rounded-full bg-fill text-ink2 text-[12.5px] font-medium inline-flex items-center">{t}</span>
                ))}
            </div>
        </div>
    );
}
