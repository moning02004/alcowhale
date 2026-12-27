"use client";

import {useQuery} from "@tanstack/react-query";
import Link from "next/link";
import {useState} from "react";
import {LuLibrary, LuList, LuSearch} from "react-icons/lu";
import {Bottle, Cabinet} from "@/components/cabinet";
import {QuickCapture} from "@/components/quick_capture";
import {Card, Chip, Empty, Loading, PageHeader, inputClass} from "@/components/ui";
import {api} from "@/lib/api";
import {CATEGORIES, avgLabel, drinkSubtitle} from "@/lib/format";
import {useCurrentGroup} from "@/lib/group";
import type {Category, DrinkListItem} from "@/lib/types";

const SORTS = [
    {key: "recent", label: "최근 마신"},
    {key: "count", label: "많이 마신"},
    {key: "rating", label: "좋았던"},
    {key: "name", label: "이름"},
];

export default function DrinksPage() {
    const group = useCurrentGroup()!;
    const [category, setCategory] = useState<Category | "">("");
    const [sort, setSort] = useState("recent");
    const [q, setQ] = useState("");
    const [view, setView] = useState<"shelf" | "list">("shelf");
    const {data, isLoading} = useQuery({
        queryKey: ["drinks", group.id, category, sort, q],
        queryFn: () => api<DrinkListItem[]>(`/groups/${group.id}/drinks?category=${category}&sort=${sort}&q=${encodeURIComponent(q)}`),
        placeholderData: (prev) => prev,
    });

    return (
        <div>
            <PageHeader title="술장" right={
                <div role="group" aria-label="보기" className="flex p-0.5 rounded-full bg-fill">
                    {([["shelf", "선반", LuLibrary], ["list", "목록", LuList]] as const).map(([key, label, Icon]) => (
                        <button key={key} onClick={() => setView(key)} aria-label={`${label}으로 보기`} aria-pressed={view === key}
                                className={`h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[12px] font-semibold cursor-pointer
                                            ${view === key ? "bg-surface text-ink shadow-sm" : "text-ink3"}`}>
                            <Icon size={15}/>{label}
                        </button>
                    ))}
                </div>
            }/>
            <div className="px-5 pt-4">
                <p className="text-[13px] text-ink3">{group.name}에서 마셔 본 술{data?.length ? ` · ${data.length}병` : ""}</p>
                <div className="mt-3"><QuickCapture groupId={group.id}/></div>
                <div className="relative mt-3">
                    <LuSearch className="absolute left-4 top-1/2 -translate-y-1/2 text-ink4" size={18}/>
                    <input className={`${inputClass} pl-11`} placeholder="이름·생산자로 찾기" value={q} onChange={(e) => setQ(e.target.value)}/>
                </div>
            </div>
            <div className="mt-3 flex gap-1.5 overflow-x-auto no-scrollbar px-5">
                <Chip active={!category} onClick={() => setCategory("")}>전체</Chip>
                {CATEGORIES.map((c) => (
                    <Chip key={c.key} active={category === c.key} onClick={() => setCategory(c.key)}>{c.emoji} {c.label}</Chip>
                ))}
            </div>
            <div className="mt-2 flex gap-3 px-6 text-[12.5px]">
                {SORTS.map((s) => (
                    <button key={s.key} onClick={() => setSort(s.key)}
                            className={`cursor-pointer ${sort === s.key ? "text-ink font-bold" : "text-ink4"}`}>{s.label}</button>
                ))}
            </div>

            <div className="px-5 mt-4">
                {isLoading ? <Loading/> : !data?.length ? (
                    <Empty title={q || category ? "찾는 술이 없어요" : "술장이 비어 있어요"} desc="기록하면 술장에 한 병씩 꽂혀요."
                           action={<Link href="/record/new" className="text-accent-text font-bold text-[14px]">첫 술 기록하기</Link>}/>
                ) : view === "shelf" ? <Cabinet drinks={data}/> : (
                    <Card>
                        <ul className="divide-y divide-line">
                            {data.map((d) => {
                                const a = avgLabel(d.avg_rating);
                                return (
                                    <li key={d.id}>
                                        <Link href={`/drinks/${d.id}`} className="flex items-center gap-3.5 px-5 py-3 active:bg-fill">
                                            <span className="night shrink-0 w-12 h-14 rounded-xl flex items-end justify-center pb-1"
                                                  style={{background: "linear-gradient(180deg, #6A3F22, #3A2212)"}}>
                                                <Bottle drink={d} className="!h-[46px]"/>
                                            </span>
                                            <span className="flex-1 min-w-0">
                                                <span className="block text-[14.5px] font-bold text-ink truncate">{d.name}</span>
                                                <span className="block text-[12px] text-ink3 truncate mt-0.5">{drinkSubtitle(d)}</span>
                                            </span>
                                            <span className="flex flex-col items-end gap-1 shrink-0">
                                                {a ? <span className={`h-6 px-2 rounded-full text-[11.5px] font-bold inline-flex items-center ${a.tone}`}>{a.label}</span> : null}
                                                <span className="text-[11.5px] text-ink3">{d.record_count}번</span>
                                            </span>
                                        </Link>
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>
                )}
            </div>
        </div>
    );
}
