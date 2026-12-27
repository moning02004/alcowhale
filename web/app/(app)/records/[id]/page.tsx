"use client";

// 기록 한 건: 기간(딴 날 ~ 다 마신 날), 만족도, 그리고 마시면서 날짜별로 남기는 메모.
// 예) 12-01 땄을 때 알코올이 독함 → 12-10 부드러워짐 → 1년 뒤 향이 날아가 아쉬움. 메모는 아래에서 바로 쓴다.
import {useQuery, useQueryClient} from "@tanstack/react-query";
import Link from "next/link";
import {useParams, useRouter} from "next/navigation";
import {useState} from "react";
import toast from "react-hot-toast";
import {LuCheck, LuChevronRight, LuSend, LuTrash2, LuX} from "react-icons/lu";
import {Bottle} from "@/components/cabinet";
import {Card, Loading, PageHeader, SectionTitle, Spinner, VerdictBadge, inputClass} from "@/components/ui";
import {api, toastError} from "@/lib/api";
import {useAuth} from "@/lib/auth";
import {RATINGS, dayIndex, drinkSubtitle, periodLabel, shortDate, todayKst, won} from "@/lib/format";
import type {DrinkRecord, Rating, RecordNote} from "@/lib/types";

export default function RecordPage() {
    const {id} = useParams<{id: string}>();
    const router = useRouter();
    const qc = useQueryClient();
    const me = useAuth((s) => s.user);
    const key = ["record", id];
    const {data: r, isLoading} = useQuery({
        queryKey: key,
        queryFn: () => api<DrinkRecord>(`/records/${id}`),
        refetchInterval: (q) => (q.state.data?.drink.pending ? 2000 : false), // 찍어서 바로 기록 → AI 가 알아보는 중
    });
    const [noteOn, setNoteOn] = useState(todayKst());
    const [text, setText] = useState("");
    const [sending, setSending] = useState(false);

    if (isLoading || !r) return <><PageHeader back/><Loading/></>;

    const set = (next: DrinkRecord) => {
        qc.setQueryData(key, next);
        void qc.invalidateQueries({predicate: (q) => q.queryKey[0] !== "record"});
    };
    const patch = async (body: Partial<{drank_on: string; finished_on: string | null; rating: Rating}>) => {
        try {
            set(await api<DrinkRecord>(`/records/${r.id}`, {method: "PATCH", body}));
        } catch (e) {
            toastError(e);
        }
    };
    const send = async () => {
        if (!text.trim()) return;
        setSending(true);
        try {
            const n = await api<RecordNote>(`/records/${r.id}/notes`, {method: "POST", body: {noted_on: noteOn, text}});
            set({...r, notes: [...r.notes, n].sort((a, b) => a.noted_on.localeCompare(b.noted_on) || a.created_at.localeCompare(b.created_at))});
            setText("");
            setNoteOn(todayKst());
        } catch (e) {
            toastError(e);
        } finally {
            setSending(false);
        }
    };
    const removeNote = async (n: RecordNote) => {
        try {
            await api(`/notes/${n.id}`, {method: "DELETE"});
            set({...r, notes: r.notes.filter((x) => x.id !== n.id)});
        } catch (e) {
            toastError(e);
        }
    };
    const removeRecord = async () => {
        if (!window.confirm("이 기록을 지울까요?")) return;
        try {
            await api(`/records/${r.id}`, {method: "DELETE"});
            await qc.invalidateQueries();
            toast("지웠어요");
            router.replace("/drinks");
        } catch (e) {
            toastError(e);
        }
    };

    const drinking = !r.finished_on;
    return (
        <div className="pb-[calc(var(--safe-bottom)+150px)]">
            <PageHeader back title="기록" right={
                <button aria-label="기록 지우기" onClick={removeRecord}
                        className="w-9 h-9 rounded-full flex items-center justify-center text-ink3 cursor-pointer sm:hover:bg-fill">
                    <LuTrash2 size={18}/>
                </button>
            }/>
            <div className="px-5 pt-3">
                {/* 어떤 술 */}
                <Link href={`/drinks/${r.drink.id}`} className="flex items-center gap-4 active:opacity-80">
                    <span className="night shrink-0 w-[72px] h-[104px] rounded-2xl flex items-end justify-center pb-2"
                          style={{background: "linear-gradient(180deg, #6A3F22, #3A2212)"}}>
                        <Bottle drink={r.drink} className="!h-[88px]"/>
                    </span>
                    <span className="flex-1 min-w-0">
                        <span className="block text-[12.5px] font-semibold text-accent-text">{r.drink.category_label}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[20px] font-extrabold text-ink leading-tight">
                            {r.drink.pending ? <Spinner/> : null}<span className="truncate">{r.drink.name}</span>
                        </span>
                        <span className="block text-[12.5px] text-ink3 truncate mt-0.5">{drinkSubtitle(r.drink)} · {r.user.name}</span>
                    </span>
                    <LuChevronRight className="text-ink4 shrink-0" size={18}/>
                </Link>

                {/* 기간 */}
                <SectionTitle>기간</SectionTitle>
                <Card className="p-5 flex flex-col gap-3">
                    <p className="text-[15px] font-bold text-ink">{periodLabel(r.drank_on, r.finished_on)}</p>
                    <div className="grid grid-cols-2 gap-2.5">
                        <label className="flex flex-col gap-1">
                            <span className="text-[12px] text-ink3 px-1">딴 날</span>
                            <input type="date" className={inputClass} value={r.drank_on} max={r.finished_on ?? todayKst()}
                                   onChange={(e) => e.target.value && void patch({drank_on: e.target.value})}/>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="text-[12px] text-ink3 px-1">다 마신 날</span>
                            {drinking ? (
                                <button onClick={() => void patch({finished_on: todayKst()})}
                                        className="h-[52px] rounded-2xl bg-accent-soft text-accent-text font-bold text-[14px] cursor-pointer inline-flex items-center justify-center gap-1">
                                    <LuCheck size={16}/>오늘 다 마셨어요
                                </button>
                            ) : (
                                <div className="relative">
                                    <input type="date" className={`${inputClass} pr-10`} value={r.finished_on ?? ""} min={r.drank_on}
                                           onChange={(e) => e.target.value && void patch({finished_on: e.target.value})}/>
                                    <button aria-label="아직 마시는 중으로" onClick={() => void patch({finished_on: null})}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-ink3 cursor-pointer">
                                        <LuX size={15}/>
                                    </button>
                                </div>
                            )}
                        </label>
                    </div>
                </Card>

                {/* 만족도 */}
                <SectionTitle>어땠어요?</SectionTitle>
                <div className="grid grid-cols-3 gap-2">
                    {RATINGS.map((x) => (
                        <button key={x.value} onClick={() => void patch({rating: x.value})} aria-pressed={r.rating === x.value}
                                className={`h-12 rounded-2xl inline-flex items-center justify-center gap-1.5 text-[14px] font-bold cursor-pointer border transition-colors
                                            ${r.rating === x.value ? `${x.tone} border-current` : "bg-surface text-ink3 border-line"}`}>
                            <span aria-hidden>{x.emoji}</span>{x.label}
                        </button>
                    ))}
                </div>

                {r.purchase_price || r.purchase_place ? (
                    <div className="mt-4 flex flex-wrap items-center gap-2 text-[13px]">
                        {r.purchase_price ? <span className="font-bold text-gold">{won(r.purchase_price)}</span> : null}
                        {r.purchase_place ? <span className="text-ink3">{r.purchase_place}</span> : null}
                        {r.price_verdict ? <VerdictBadge verdict={r.price_verdict}/> : null}
                    </div>
                ) : null}

                {r.photos.length ? (
                    <div className="flex gap-2 mt-4 overflow-x-auto no-scrollbar">
                        {r.photos.map((p) => (
                            <a key={p.id} href={p.url} target="_blank" rel="noreferrer">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={p.thumb_url} alt="" className="w-20 h-20 rounded-xl object-cover bg-fill"/>
                            </a>
                        ))}
                    </div>
                ) : null}

                {/* 마시면서 메모 */}
                <SectionTitle>마시면서 메모</SectionTitle>
                {r.notes.length ? (
                    <ol className="relative ml-2 border-l border-line-strong/70">
                        {r.notes.map((n) => (
                            <li key={n.id} className="relative pl-5 pb-5 last:pb-1">
                                <span className="absolute -left-[5px] top-1.5 w-[9px] h-[9px] rounded-full bg-accent ring-4 ring-bg"/>
                                <div className="flex items-center gap-2 text-[12.5px]">
                                    <span className="font-bold text-ink">{shortDate(n.noted_on)}</span>
                                    <span className="text-accent-text font-semibold">딴 지 {Math.max(1, dayIndex(r.drank_on, n.noted_on))}일째</span>
                                    <span className="text-ink4">· {n.user.name}</span>
                                    {n.user.id === me?.id ? (
                                        <button aria-label="메모 지우기" onClick={() => void removeNote(n)} className="ml-auto text-ink4 p-1 cursor-pointer">
                                            <LuX size={14}/>
                                        </button>
                                    ) : null}
                                </div>
                                <p className="mt-1 text-[14.5px] text-ink leading-relaxed whitespace-pre-line">{n.text}</p>
                            </li>
                        ))}
                    </ol>
                ) : (
                    <p className="text-[13.5px] text-ink3 leading-relaxed">
                        마실 때마다 느낀 걸 남겨 보세요.<br/>
                        <span className="text-ink4">예: 처음 땄을 땐 알코올이 독함 → 열흘 뒤 부드러워짐 → 1년 뒤 향이 날아가 아쉬움</span>
                    </p>
                )}
            </div>

            {/* 아래에 붙은 메모 쓰기 */}
            <div className="fixed inset-x-0 bottom-0 z-30 top-bar border-t border-line pb-[calc(var(--safe-bottom)+10px)] pt-2.5">
                <div className="max-w-[560px] mx-auto px-4 flex flex-col gap-2">
                    <div className="flex items-center gap-2 text-[12.5px] text-ink3">
                        <input type="date" value={noteOn} min={r.drank_on} max={todayKst()} onChange={(e) => e.target.value && setNoteOn(e.target.value)}
                               className="h-8 px-2.5 rounded-full bg-fill text-ink text-[12.5px] font-semibold"/>
                        <span>딴 지 {Math.max(1, dayIndex(r.drank_on, noteOn))}일째</span>
                    </div>
                    <div className="flex items-end gap-2">
                        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={text.split("\n").length > 1 ? 3 : 1} maxLength={1000}
                                  placeholder="지금 맛은 어때요?"
                                  className={`${inputClass} flex-1 min-h-[48px] py-3 resize-none`}/>
                        <button onClick={() => void send()} disabled={!text.trim() || sending} aria-label="메모 남기기"
                                className="w-12 h-12 shrink-0 rounded-2xl bg-accent text-on-accent flex items-center justify-center cursor-pointer disabled:opacity-40">
                            {sending ? <Spinner/> : <LuSend size={19}/>}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
