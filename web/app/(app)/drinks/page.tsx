"use client";

import {useQuery} from "@tanstack/react-query";
import Link from "next/link";
import {useState} from "react";
import {LuSearch} from "react-icons/lu";
import {DrinkThumb} from "@/components/drink_bits";
import {Chip, Empty, Loading, inputClass} from "@/components/ui";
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
    const {data, isLoading} = useQuery({
        queryKey: ["drinks", group.id, category, sort, q],
        queryFn: () => api<DrinkListItem[]>(`/groups/${group.id}/drinks?category=${category}&sort=${sort}&q=${encodeURIComponent(q)}`),
        placeholderData: (prev) => prev,
    });

    return (
        <div className="pt-[calc(env(safe-area-inset-top)+18px)]">
            <div className="px-5">
                <h1 className="text-[24px] font-extrabold tracking-tight text-ink">술장</h1>
                <p className="text-[13px] text-ink3 mt-1">{group.name}에서 마셔 본 술</p>
                <div className="relative mt-4">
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

            <div className="px-5 mt-3">
                {isLoading ? <Loading/> : !data?.length ? (
                    <Empty title={q || category ? "찾는 술이 없어요" : "술장이 비어 있어요"} desc="기록하면 술장에 하나씩 쌓여요."
                           action={<Link href="/record/new" className="text-accent-text font-bold text-[14px]">첫 술 기록하기</Link>}/>
                ) : (
                    <ul className="grid grid-cols-2 gap-x-3 gap-y-5">
                        {data.map((d) => {
                            const a = avgLabel(d.avg_rating);
                            return (
                                <li key={d.id}>
                                    <Link href={`/drinks/${d.id}`} className="block active:scale-[0.98] transition-transform">
                                        <div className="night relative aspect-square bg-fill rounded-3xl overflow-hidden">
                                            <DrinkThumb url={d.thumb_url} category={d.category} fill/>
                                            <span className="absolute inset-0" style={{background: "linear-gradient(to top, rgba(10,14,28,.85), transparent 55%)"}}/>
                                            {a ? <span className={`absolute top-2.5 left-2.5 h-6 px-2 rounded-full text-[11.5px] font-bold inline-flex items-center ${a.tone}`}>{a.label}</span> : null}
                                            <span className="absolute bottom-2.5 right-3 text-[12px] font-bold text-ink">{d.record_count}번</span>
                                        </div>
                                        <div className="pt-2.5 px-0.5">
                                            <p className="text-[14px] font-bold text-ink line-clamp-2 leading-snug">{d.name}</p>
                                            <p className="text-[11.5px] text-ink3 truncate mt-0.5">{drinkSubtitle(d)}</p>
                                        </div>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </div>
    );
}
