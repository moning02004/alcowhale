"use client";

import {useQuery} from "@tanstack/react-query";
import {useState} from "react";
import {DrinkThumb} from "@/components/drink_bits";
import {Empty, Sheet, Spinner, inputClass} from "@/components/ui";
import {api} from "@/lib/api";
import {drinkSubtitle} from "@/lib/format";
import type {DrinkListItem} from "@/lib/types";

/** 캐비넷에 있는 술 고르기 ('또 마셨어요') */
export function DrinkPicker({groupId, open, onClose, onPick}:
                                {groupId: number; open: boolean; onClose: () => void; onPick: (d: DrinkListItem) => void}) {
    const [q, setQ] = useState("");
    const {data, isFetching} = useQuery({
        queryKey: ["drinks", groupId, "pick", q],
        queryFn: () => api<DrinkListItem[]>(`/groups/${groupId}/drinks?sort=recent&q=${encodeURIComponent(q)}`),
        enabled: open,
    });
    return (
        <Sheet open={open} onClose={onClose} title="캐비넷에서 고르기">
            <input className={inputClass} placeholder="이름으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} autoFocus/>
            <div className="mt-3 min-h-[200px]">
                {isFetching && !data ? <div className="flex justify-center py-10 text-ink3"><Spinner/></div> : null}
                {data && !data.length ? <Empty title="찾는 술이 없어요"/> : null}
                <ul className="flex flex-col">
                    {data?.map((d) => (
                        <li key={d.id}>
                            <button onClick={() => onPick(d)}
                                    className="w-full flex items-center gap-3 py-2.5 text-left rounded-2xl px-2 cursor-pointer sm:hover:bg-fill">
                                <DrinkThumb url={d.thumb_url} category={d.category} size={44} rounded="rounded-xl"/>
                                <span className="flex-1 min-w-0">
                                    <span className="block text-[14.5px] font-bold text-ink truncate">{d.name}</span>
                                    <span className="block text-[12px] text-ink3 truncate">{drinkSubtitle(d)} · {d.record_count}번 마심</span>
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
        </Sheet>
    );
}
