"use client";

// 캐비넷에 찍어서 넣기: 캐비넷 오른쪽 아래 + 로 찍으면 기록이 바로 남고, 어떤 술인지·병 모양은 서버가 뒤에서 알아낸다.
// 진행(올리는 중 → 알아보는 중 → 웹에서 병 찾는 중 → 추가했어요)은 서버(GET /groups/:id/captures)에 있어서
// 다른 화면으로 가거나 앱을 꺼도 이어 가고, 다시 열면 어느 화면에서든 아래 카드로 보인다. 넣는 동안에는 하나 더 넣을 수 없다.
// 다 되면 투게더 푸시로도 알려 준다 (api/apps/sso/together.py).
import {useQuery, useQueryClient} from "@tanstack/react-query";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useEffect, useRef, useState} from "react";
import toast from "react-hot-toast";
import {LuCheck, LuPlus, LuTrash2, LuX} from "react-icons/lu";
import {create} from "zustand";
import {Bottle} from "@/components/cabinet";
import {Spinner} from "@/components/ui";
import {api, toastError} from "@/lib/api";
import {RATINGS} from "@/lib/format";
import {useCurrentGroup} from "@/lib/group";
import {resizeToJpeg} from "@/lib/photo";
import type {Capture, Photo, Rating} from "@/lib/types";

/** 올리는 중(서버에 아직 없음)만 앱 안에 둔다 */
const useUploading = create<{preview: string | null; set: (p: string | null) => void}>((set) => ({
    preview: null,
    set: (preview) => set({preview}),
}));

const DISMISSED = "alcowhale-captures-seen";
function seen(): number[] {
    try {
        return JSON.parse(localStorage.getItem(DISMISSED) || "[]") as number[];
    } catch {
        return [];
    }
}
function markSeen(id: number) {
    try {
        localStorage.setItem(DISMISSED, JSON.stringify([id, ...seen()].slice(0, 30)));
    } catch { /* 이번만 */ }
}

function useCaptures() {
    const group = useCurrentGroup();
    const uploading = useUploading((s) => s.preview);
    return useQuery({
        queryKey: ["captures", group?.id],
        enabled: !!group,
        queryFn: () => api<{active: Capture | null; recent: Capture[]}>(`/groups/${group!.id}/captures`),
        refetchInterval: (q) => (q.state.data?.active || uploading ? 2000 : 30000),
        refetchOnWindowFocus: true,
    });
}

/** 캐비넷 오른쪽 아래 + : 찍으면 바로 캐비넷에 넣기 시작 (넣는 중이면 막힘) */
export function CaptureFab() {
    const group = useCurrentGroup()!;
    const qc = useQueryClient();
    const input = useRef<HTMLInputElement>(null);
    const {data} = useCaptures();
    const preview = useUploading((s) => s.preview);
    const setPreview = useUploading((s) => s.set);
    const busy = !!preview || !!data?.active;

    const onFile = async (file: File | undefined) => {
        if (!file) return;
        const url = URL.createObjectURL(file);
        setPreview(url);
        try {
            const blob = await resizeToJpeg(file);
            const form = new FormData();
            form.append("file", blob, "photo.jpg");
            const photo = await api<Photo>(`/groups/${group.id}/photos`, {method: "POST", form});
            await api(`/groups/${group.id}/quick-records`, {method: "POST", body: {photo_id: photo.id}});
            await qc.invalidateQueries({queryKey: ["captures", group.id]});
            void qc.invalidateQueries({queryKey: ["drinks", group.id]});
        } catch (e) {
            toastError(e);
        } finally {
            setPreview(null);
            URL.revokeObjectURL(url);
        }
    };

    return (
        <>
            <input ref={input} type="file" accept="image/*" capture="environment" hidden
                   onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }}/>
            <button aria-label={busy ? "캐비넷에 넣는 중" : "찍어서 캐비넷에 넣기"} disabled={busy} onClick={() => input.current?.click()}
                    className="fixed z-30 right-[max(16px,calc(50%-264px))] bottom-[calc(var(--safe-bottom)+8px+58px+14px)] w-14 h-14 rounded-full
                               bg-accent text-on-accent flex items-center justify-center cursor-pointer
                               shadow-[0_12px_28px_-8px_rgba(142,31,58,.85)] active:scale-95 transition disabled:opacity-60 disabled:cursor-default">
                {busy ? <Spinner/> : <LuPlus size={28}/>}
            </button>
        </>
    );
}

const STEPS = [
    {key: "upload", label: "사진 올리는 중"},
    {key: "analyzing", label: "어떤 술인지 알아보는 중"},
    {key: "bottle", label: "웹에서 병 모양 찾는 중"},
];

/** 어느 화면에서든 아래에 뜨는 진행 카드 (넣는 중 하나 + 방금 끝난 것) */
export function CaptureStatus() {
    const qc = useQueryClient();
    const group = useCurrentGroup();
    const path = usePathname();
    const {data} = useCaptures();
    const preview = useUploading((s) => s.preview);
    const [hidden, setHidden] = useState<number[]>(() => (typeof window === "undefined" ? [] : seen()));
    const wasActive = useRef<number | null>(null);

    // 넣는 중이던 것이 끝나면 캐비넷·홈을 새로
    const activeId = data?.active?.id ?? null;
    useEffect(() => {
        if (wasActive.current && wasActive.current !== activeId && group) {
            void qc.invalidateQueries({queryKey: ["drinks", group.id]});
            void qc.invalidateQueries({queryKey: ["home", group.id]});
        }
        wasActive.current = activeId;
    }, [activeId, group, qc]);

    if (!group || path.startsWith("/record")) return null;
    const done = (data?.recent ?? []).find((c) => !hidden.includes(c.id) && c.drink);
    const active = data?.active;
    if (!preview && !active && !done) return null;
    const hide = (id: number) => { markSeen(id); setHidden((h) => [id, ...h]); };
    const step = preview ? 0 : active?.stage === "bottle" ? 2 : 1;
    const withFab = path === "/drinks";

    return (
        <div className={`fixed z-30 left-[max(16px,calc(50%-264px))] bottom-[calc(var(--safe-bottom)+8px+58px+14px)]
                         ${withFab ? "right-[calc(max(16px,calc(50%-264px))+68px)]" : "right-[max(16px,calc(50%-264px))]"}`}>
            {preview || active ? (
                <div className="night night-bar rounded-2xl border border-line px-3 py-2.5 flex items-center gap-3 shadow-[0_14px_30px_-12px_rgba(0,0,0,.6)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={preview ?? active?.thumb_url ?? ""} alt="" className="w-10 h-12 rounded-lg object-cover bg-fill shrink-0"/>
                    <div className="flex-1 min-w-0">
                        <p className="text-[13.5px] font-bold text-ink flex items-center gap-1.5"><Spinner/>{STEPS[step].label}</p>
                        <div className="mt-1.5 flex gap-1" aria-hidden>
                            {STEPS.map((s, i) => <span key={s.key} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-accent" : "bg-white/15"}`}/>)}
                        </div>
                    </div>
                </div>
            ) : done && done.drink ? (
                <DoneCard c={done} onHide={() => hide(done.id)}/>
            ) : null}
        </div>
    );
}

function DoneCard({c, onHide}: {c: Capture; onHide: () => void}) {
    const qc = useQueryClient();
    const [rating, setRating] = useState<Rating | null>(null);
    const d = c.drink!;
    const rate = async (v: Rating) => {
        setRating(v);
        try {
            await api(`/records/${c.record_id}`, {method: "PATCH", body: {rating: v}});
            void qc.invalidateQueries({predicate: (q) => q.queryKey[0] !== "captures"});
        } catch (e) {
            toastError(e);
        }
    };
    const remove = async () => {
        try {
            await api(`/records/${c.record_id}`, {method: "DELETE"});
            toast("지웠어요");
            onHide();
            void qc.invalidateQueries();
        } catch (e) {
            toastError(e);
        }
    };
    return (
        <div className="night night-bar rounded-2xl border border-line pl-2 pr-2 py-2 flex items-center gap-2.5 shadow-[0_14px_30px_-12px_rgba(0,0,0,.6)]">
            <Link href={`/drinks/${d.id}`} onClick={onHide} className="shrink-0 w-10 h-14 flex items-end justify-center">
                <Bottle drink={d} className="!h-[52px]"/>
            </Link>
            <Link href={`/drinks/${d.id}`} onClick={onHide} className="flex-1 min-w-0">
                <p className="text-[12px] font-semibold text-good flex items-center gap-1"><LuCheck size={13}/>추가했어요</p>
                <p className="text-[14px] font-bold text-ink truncate">{d.name}</p>
            </Link>
            <div className="flex gap-0.5 shrink-0">
                {RATINGS.map((x) => (
                    <button key={x.value} aria-label={x.label} aria-pressed={rating === x.value} onClick={() => void rate(x.value)}
                            className={`w-8 h-8 rounded-full text-[16px] cursor-pointer ${rating === x.value ? x.tone : "opacity-60"}`}>{x.emoji}</button>
                ))}
            </div>
            <button aria-label="잘못 찍었어요 — 지우기" onClick={() => void remove()} className="w-8 h-8 rounded-full text-ink3 flex items-center justify-center cursor-pointer">
                <LuTrash2 size={16}/>
            </button>
            <button aria-label="닫기" onClick={onHide} className="w-7 h-8 text-ink4 flex items-center justify-center cursor-pointer"><LuX size={15}/></button>
        </div>
    );
}
