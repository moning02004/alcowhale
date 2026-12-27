"use client";

import {useQuery} from "@tanstack/react-query";
import Link from "next/link";
import {useState} from "react";
import {LuChevronLeft, LuChevronRight} from "react-icons/lu";
import {MonthDots, ShareBars, TrendBars} from "@/components/charts";
import {DrinkThumb} from "@/components/drink_bits";
import {Card, Chip, Empty, Loading, PageHeader, SectionTitle} from "@/components/ui";
import {api} from "@/lib/api";
import {avgLabel, drinkSubtitle, monthLabel, shiftMonth, todayKst, won} from "@/lib/format";
import {useCurrentGroup} from "@/lib/group";
import type {Focus, Member, Stats} from "@/lib/types";

export default function StatsPage() {
    const group = useCurrentGroup()!;
    const thisMonth = todayKst().slice(0, 7);
    const [month, setMonth] = useState(thisMonth);
    const [user, setUser] = useState<number | null>(null);
    const {data: members} = useQuery({queryKey: ["members", group.id], queryFn: () => api<Member[]>(`/groups/${group.id}/members`)});
    const {data: s, isLoading} = useQuery({
        queryKey: ["stats", group.id, month, user],
        queryFn: () => api<Stats>(`/groups/${group.id}/stats?month=${month}${user ? `&user=${user}` : ""}`),
        placeholderData: (prev) => prev,
    });

    return (
        <div>
            <PageHeader back="/home" title={`${monthLabel(month)} 통계`} right={
                <div className="flex">
                    <button aria-label="이전 달" onClick={() => setMonth(shiftMonth(month, -1))}
                            className="w-10 h-10 rounded-full flex items-center justify-center text-ink2 cursor-pointer sm:hover:bg-fill">
                        <LuChevronLeft size={22}/>
                    </button>
                    <button aria-label="다음 달" disabled={month >= thisMonth} onClick={() => setMonth(shiftMonth(month, 1))}
                            className="w-10 h-10 rounded-full flex items-center justify-center text-ink2 cursor-pointer sm:hover:bg-fill disabled:opacity-25">
                        <LuChevronRight size={22}/>
                    </button>
                </div>
            }/>
            <div className="px-5 pt-1">            {members && members.length > 1 ? (
                <div className="mt-3 flex gap-1.5 overflow-x-auto no-scrollbar -mx-5 px-5">
                    <Chip active={user === null} onClick={() => setUser(null)}>모두</Chip>
                    {members.map((m) => <Chip key={m.user_id} active={user === m.user_id} onClick={() => setUser(m.user_id)}>{m.name}</Chip>)}
                </div>
            ) : null}

            {isLoading || !s ? <Loading/> : !s.total ? (
                <Card className="mt-5"><Empty title={`${monthLabel(month)}엔 기록이 없어요`} desc="다른 달을 보거나 오늘 마신 술을 기록해 보세요."/></Card>
            ) : (
                <>
                    <div className="mt-4 rounded-[28px] hero-card p-5">
                        <div className="grid grid-cols-2 gap-y-4">
                            <Big label="마신 횟수" value={`${s.total}번`}/>
                            <Big label="마신 날" value={`${s.drinking_days}일`}/>
                            <Big label="마신 술" value={`${s.distinct_drinks}종`}/>
                            <Big label="최고였어요" value={`${s.good_count}번`} gold/>
                        </div>
                    </div>

                    <SectionTitle>최근 6개월 · 마신 횟수</SectionTitle>
                    <Card className="p-5"><TrendBars data={s.trend} selected={s.month}/></Card>

                    <SectionTitle>마신 날</SectionTitle>
                    <Card className="p-5"><MonthDots month={s.month} days={s.days}/></Card>

                    <SectionTitle>어떤 술을 마셨나</SectionTitle>
                    <Card className="p-5"><ShareBars rows={s.by_category.map((c) => ({label: c.label, count: c.count}))}/></Card>

                    {s.focus.wine ? <FocusSection title="🍷 와인" f={s.focus.wine}/> : null}
                    {s.focus.whisky ? <FocusSection title="🥃 위스키" f={s.focus.whisky}/> : null}

                    {s.best.length ? (
                        <>
                            <SectionTitle>또 마시고 싶은 술</SectionTitle>
                            <Card className="overflow-hidden">{s.best.map((d) => <DrinkLine key={d.id} d={d}/>)}</Card>
                        </>
                    ) : null}
                    {s.worst.length ? (
                        <>
                            <SectionTitle>영 아니었던 술</SectionTitle>
                            <Card className="overflow-hidden">{s.worst.map((d) => <DrinkLine key={d.id} d={d}/>)}</Card>
                        </>
                    ) : null}

                    {s.deals.cheap + s.deals.fair + s.deals.pricey > 0 ? (
                        <>
                            <SectionTitle>잘 샀나</SectionTitle>
                            <Card className="p-5">
                                <div className="grid grid-cols-3 gap-2 text-center">
                                    <DealTile label="싸게 샀다" n={s.deals.cheap} tone="bg-good-soft text-good"/>
                                    <DealTile label="제값" n={s.deals.fair} tone="bg-fill text-ink2"/>
                                    <DealTile label="비쌌다" n={s.deals.pricey} tone="bg-bad-soft text-bad"/>
                                </div>
                                {s.deals.best ? (
                                    <p className="mt-4 text-[13.5px] text-ink2 leading-relaxed">
                                        👍 <Link href={`/drinks/${s.deals.best.drink.id}`} className="font-bold text-ink">{s.deals.best.drink.name}</Link>
                                        {" "}— {won(s.deals.best.price)}, {s.deals.best.verdict.message}
                                    </p>
                                ) : null}
                                {s.deals.worst ? (
                                    <p className="mt-2 text-[13.5px] text-ink2 leading-relaxed">
                                        💸 <Link href={`/drinks/${s.deals.worst.drink.id}`} className="font-bold text-ink">{s.deals.worst.drink.name}</Link>
                                        {" "}— {won(s.deals.worst.price)}, {s.deals.worst.verdict.message}
                                    </p>
                                ) : null}
                            </Card>
                        </>
                    ) : null}

                    {!user && s.members.length > 1 ? (
                        <>
                            <SectionTitle>누가 많이 마셨나</SectionTitle>
                            <Card className="p-5"><ShareBars rows={s.members.map((m) => ({label: m.name, count: m.count}))}/></Card>
                        </>
                    ) : null}
                    <div className="h-4"/>
                </>
            )}
            </div>
        </div>
    );
}

function Big({label, value, gold}: {label: string; value: string; gold?: boolean}) {
    return (
        <div>
            <p className="text-[12px] font-semibold text-ink3">{label}</p>
            <p className={`mt-0.5 text-[24px] font-extrabold tracking-tight ${gold ? "text-gold" : "text-ink"}`}>{value}</p>
        </div>
    );
}

function DealTile({label, n, tone}: {label: string; n: number; tone: string}) {
    return (
        <div className={`rounded-2xl py-3 ${tone}`}>
            <p className="text-[22px] font-extrabold">{n}</p>
            <p className="text-[12px] font-semibold">{label}</p>
        </div>
    );
}

function DrinkLine({d}: {d: Stats["best"][number]}) {
    const a = avgLabel(d.avg_rating);
    return (
        <Link href={`/drinks/${d.id}`} className="flex items-center gap-3 px-5 py-3 border-b border-line/70 last:border-0 sm:hover:bg-surface-2">
            <DrinkThumb url={d.thumb_url} category={d.category} size={44} rounded="rounded-xl"/>
            <div className="flex-1 min-w-0">
                <p className="text-[14.5px] font-bold text-ink truncate">{d.name}</p>
                <p className="text-[12px] text-ink3 truncate">{drinkSubtitle(d)} · {d.count}번{d.bad ? ` · 별로 ${d.bad}번` : ""}</p>
            </div>
            {a ? <span className={`shrink-0 h-6 px-2 rounded-full text-[11.5px] font-bold inline-flex items-center ${a.tone}`}>{a.label}</span> : null}
        </Link>
    );
}

function FocusSection({title, f}: {title: string; f: Focus}) {
    return (
        <>
            <SectionTitle>{title} · {f.count}번</SectionTitle>
            <Card className="p-5">
                {f.headline ? <p className="text-[15px] font-bold text-ink mb-4">{f.headline}</p> : null}
                <ShareBars rows={f.by_subtype}/>
                {f.by_country.length > 1 ? (
                    <p className="mt-4 text-[12.5px] text-ink3">나라: {f.by_country.map((c) => `${c.label} ${c.count}`).join(" · ")}</p>
                ) : null}
                {f.loved.length ? (
                    <div className="mt-5">
                        <p className="text-[12.5px] font-semibold text-good mb-1">😍 즐긴 것</p>
                        {f.loved.map((d) => <MiniLine key={d.id} d={d}/>)}
                    </div>
                ) : null}
                {f.disappointed.length ? (
                    <div className="mt-4">
                        <p className="text-[12.5px] font-semibold text-bad mb-1">😖 영 아니었던 것</p>
                        {f.disappointed.map((d) => <MiniLine key={d.id} d={d}/>)}
                    </div>
                ) : null}
            </Card>
        </>
    );
}

function MiniLine({d}: {d: Focus["loved"][number]}) {
    return (
        <Link href={`/drinks/${d.id}`} className="flex items-center justify-between py-1.5 text-[13.5px]">
            <span className="text-ink truncate">{d.name}<span className="text-ink4"> · {d.subtype || d.category_label}</span></span>
            <span className="shrink-0 text-ink3 ml-2">{d.count}번</span>
        </Link>
    );
}
