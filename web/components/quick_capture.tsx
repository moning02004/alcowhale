"use client";

// 술장에서 '찍어서 바로 꽂기': 사진 한 장이면 기록이 바로 남고, 어떤 술인지는 AI 가 뒤에서 알아내 채운다.
// 방금 찍은 것은 카드로 보여 만족도를 고르거나, 잘못 찍었으면 바로 지울 수 있다.
// (api: POST /groups/:id/quick-records, 기록을 지우면 그 사진으로 들어온 술도 술장에서 빠진다)
import {useQueryClient} from "@tanstack/react-query";
import {useEffect, useRef, useState} from "react";
import toast from "react-hot-toast";
import {LuCamera, LuTrash2, LuX} from "react-icons/lu";
import {Spinner} from "@/components/ui";
import {api, toastError} from "@/lib/api";
import {RATINGS} from "@/lib/format";
import {resizeToJpeg} from "@/lib/photo";
import type {DrinkRecord, Photo, Rating} from "@/lib/types";

const KEY = "alcowhale-quick";

function load(groupId: number): DrinkRecord[] {
    try {
        const all = JSON.parse(sessionStorage.getItem(KEY) || "{}") as Record<string, DrinkRecord[]>;
        return all[groupId] ?? [];
    } catch {
        return [];
    }
}

function save(groupId: number, items: DrinkRecord[]) {
    try {
        const all = JSON.parse(sessionStorage.getItem(KEY) || "{}") as Record<string, DrinkRecord[]>;
        all[groupId] = items;
        sessionStorage.setItem(KEY, JSON.stringify(all));
    } catch { /* 못 남기면 이번 화면에서만 */ }
}

export function QuickCapture({groupId}: {groupId: number}) {
    const qc = useQueryClient();
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    // 술장 화면은 로그인 확인 뒤 브라우저에서만 그려지므로 처음부터 sessionStorage 를 읽는다
    const [items, setItems] = useState<DrinkRecord[]>(() => (typeof window === "undefined" ? [] : load(groupId)));
    const update = (next: DrinkRecord[]) => { setItems(next); save(groupId, next); };
    const refresh = () => {
        void qc.invalidateQueries({queryKey: ["drinks", groupId]});
        void qc.invalidateQueries({queryKey: ["home", groupId]});
    };

    // AI 가 알아보는 중인 것은 2초마다 다시 본다
    const waiting = items.filter((r) => r.drink.pending).map((r) => r.id).join(",");
    useEffect(() => {
        if (!waiting) return;
        const t = setInterval(async () => {
            const ids = waiting.split(",").map(Number);
            const fresh = await Promise.all(ids.map((id) => api<DrinkRecord>(`/records/${id}`).catch(() => null)));
            setItems((cur) => {
                const next = cur.map((r) => fresh.find((f) => f?.id === r.id) ?? r);
                save(groupId, next);
                return next;
            });
            if (fresh.some((f) => f && !f.drink.pending)) refresh();
        }, 2000);
        return () => clearInterval(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [waiting, groupId]);

    const capture = async (file: File) => {
        setBusy(true);
        try {
            const blob = await resizeToJpeg(file);
            const form = new FormData();
            form.append("file", blob, "photo.jpg");
            const photo = await api<Photo>(`/groups/${groupId}/photos`, {method: "POST", form});
            const rec = await api<DrinkRecord>(`/groups/${groupId}/quick-records`, {method: "POST", body: {photo_id: photo.id}});
            update([rec, ...items].slice(0, 5));
            refresh();
        } catch (e) {
            toastError(e, "기록하지 못했어요. 다시 찍어 주세요.");
        } finally {
            setBusy(false);
            if (input.current) input.current.value = "";
        }
    };

    const rate = async (r: DrinkRecord, rating: Rating) => {
        try {
            const next = await api<DrinkRecord>(`/records/${r.id}`, {method: "PATCH", body: {rating}});
            update(items.map((x) => (x.id === r.id ? {...next, drink: {...next.drink, pending: x.drink.pending && next.drink.pending}} : x)));
            refresh();
        } catch (e) {
            toastError(e);
        }
    };

    const remove = async (r: DrinkRecord) => {
        try {
            await api(`/records/${r.id}`, {method: "DELETE"});
            update(items.filter((x) => x.id !== r.id));
            refresh();
            toast("지웠어요");
        } catch (e) {
            toastError(e);
        }
    };

    return (
        <div>
            <input ref={input} type="file" accept="image/*" capture="environment" className="hidden"
                   onChange={(e) => { const f = e.target.files?.[0]; if (f) void capture(f); }}/>
            <button onClick={() => input.current?.click()} disabled={busy}
                    className="w-full h-12 rounded-2xl bg-accent text-on-accent font-bold text-[15px] inline-flex items-center justify-center gap-2
                               shadow-[0_10px_24px_-12px_rgba(142,31,58,.9)] active:scale-[0.99] transition-transform cursor-pointer disabled:opacity-70">
                {busy ? <Spinner/> : <LuCamera size={19}/>}
                {busy ? "꽂는 중…" : "찍어서 바로 꽂기"}
            </button>

            {items.length ? (
                <ul className="mt-3 flex flex-col gap-2">
                    {items.map((r) => {
                        const thumb = r.photos[0]?.thumb_url ?? r.drink.thumb_url;
                        return (
                            <li key={r.id} className="flex items-center gap-3 rounded-2xl bg-surface border border-line p-2.5 pr-2">
                                {thumb ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={thumb} alt="" className="w-12 h-14 rounded-xl object-cover bg-fill shrink-0"/>
                                ) : <span className="w-12 h-14 rounded-xl bg-fill shrink-0"/>}
                                <div className="flex-1 min-w-0">
                                    <p className="text-[14px] font-bold text-ink truncate inline-flex items-center gap-1.5 max-w-full">
                                        {r.drink.pending ? <Spinner/> : null}
                                        <span className="truncate">{r.drink.name}</span>
                                    </p>
                                    <div role="radiogroup" aria-label="만족도" className="mt-1.5 flex gap-1">
                                        {RATINGS.map((x) => (
                                            <button key={x.value} role="radio" aria-checked={r.rating === x.value}
                                                    onClick={() => void rate(r, x.value)}
                                                    className={`h-7 px-2.5 rounded-full text-[12px] font-bold cursor-pointer transition-colors
                                                                ${r.rating === x.value ? x.tone : "bg-fill text-ink3"}`}>
                                                {x.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div className="flex flex-col gap-1 shrink-0">
                                    <button aria-label="잘못 찍었어요 · 지우기" onClick={() => void remove(r)}
                                            className="w-9 h-9 rounded-full flex items-center justify-center text-bad bg-bad-soft cursor-pointer">
                                        <LuTrash2 size={16}/>
                                    </button>
                                    <button aria-label="닫기" onClick={() => update(items.filter((x) => x.id !== r.id))}
                                            className="w-9 h-9 rounded-full flex items-center justify-center text-ink3 cursor-pointer">
                                        <LuX size={16}/>
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            ) : null}
        </div>
    );
}
