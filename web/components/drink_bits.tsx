"use client";

import Link from "next/link";
import {categoryOf, drinkSubtitle, shortDate, won} from "@/lib/format";
import type {Category, DrinkRecord} from "@/lib/types";
import {RatingBadge, VerdictBadge} from "@/components/ui";

export function DrinkThumb({url, category, size = 56, rounded = "rounded-2xl", fill}:
                               {url: string | null; category: Category; size?: number; rounded?: string; fill?: boolean}) {
    if (fill) {
        return url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover"/>
        ) : (
            <span className="absolute inset-0 flex items-center justify-center text-[56px]" aria-hidden>{categoryOf(category).emoji}</span>
        );
    }
    return url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" width={size} height={size} loading="lazy"
             className={`shrink-0 object-cover bg-fill ${rounded}`} style={{width: size, height: size}}/>
    ) : (
        <span className={`shrink-0 flex items-center justify-center bg-fill ${rounded}`}
              style={{width: size, height: size, fontSize: size * 0.45}} aria-hidden>
            {categoryOf(category).emoji}
        </span>
    );
}

export function RecordRow({r, showDate = true}: {r: DrinkRecord; showDate?: boolean}) {
    const thumb = r.photos[0]?.thumb_url ?? r.drink.thumb_url;
    return (
        <Link href={`/records/${r.id}`}
              className="flex gap-3.5 items-center px-5 py-3.5 border-b border-line/70 last:border-0 sm:hover:bg-surface-2 transition-colors">
            <DrinkThumb url={thumb} category={r.drink.category}/>
            <div className="flex-1 min-w-0">
                <p className="text-[15px] font-bold text-ink truncate">{r.drink.name}</p>
                <p className="text-[12.5px] text-ink3 truncate mt-0.5">
                    {drinkSubtitle(r.drink)}{showDate ? ` · ${shortDate(r.drank_on)}` : ""} · {r.user.name}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <RatingBadge rating={r.rating} size="sm"/>
                    {!r.finished_on ? <span className="h-6 px-2 rounded-full bg-accent-soft text-accent-text text-[11.5px] font-bold inline-flex items-center">마시는 중</span> : null}
                    {r.purchase_price ? <span className="text-[12px] font-semibold text-gold">{won(r.purchase_price)}</span> : null}
                    {r.price_verdict ? <VerdictBadge verdict={r.price_verdict}/> : null}
                </div>
            </div>
        </Link>
    );
}
