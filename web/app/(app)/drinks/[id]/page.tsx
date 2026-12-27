"use client";

import {useQuery, useQueryClient} from "@tanstack/react-query";
import Link from "next/link";
import {useParams, useRouter} from "next/navigation";
import {useState} from "react";
import toast from "react-hot-toast";
import {LuPencil, LuPlus, LuTrash2} from "react-icons/lu";
import {DrinkThumb} from "@/components/drink_bits";
import {DrinkEditor, drinkPayload} from "@/components/drink_editor";
import {DrinkInfo} from "@/components/drink_info";
import {Button, Card, Loading, PageHeader, RatingBadge, SectionTitle, Sheet, VerdictBadge} from "@/components/ui";
import {api, toastError} from "@/lib/api";
import {avgLabel, drinkSubtitle, shortDate, won} from "@/lib/format";
import type {DrinkDetail, DrinkFields} from "@/lib/types";

export default function DrinkPage() {
    const {id} = useParams<{id: string}>();
    const router = useRouter();
    const qc = useQueryClient();
    const {data: d, isLoading} = useQuery({queryKey: ["drink", id], queryFn: () => api<DrinkDetail>(`/drinks/${id}`)});
    const [editing, setEditing] = useState<DrinkFields | null>(null);
    const [busy, setBusy] = useState(false);

    if (isLoading || !d) return <><PageHeader back/><Loading/></>;
    const a = avgLabel(d.avg_rating);

    const saveEdit = async () => {
        if (!editing) return;
        setBusy(true);
        try {
            await api(`/drinks/${d.id}`, {method: "PATCH", body: drinkPayload(editing)});
            await qc.invalidateQueries();
            setEditing(null);
            toast.success("고쳤어요");
        } catch (e) {
            toastError(e);
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!window.confirm(`'${d.name}'와 기록 ${d.record_count}건을 모두 지울까요?`)) return;
        try {
            await api(`/drinks/${d.id}`, {method: "DELETE"});
            await qc.invalidateQueries();
            router.replace("/drinks");
        } catch (e) {
            toastError(e);
        }
    };

    const removeRecord = async (recordId: number) => {
        if (!window.confirm("이 기록을 지울까요?")) return;
        try {
            await api(`/records/${recordId}`, {method: "DELETE"});
            await qc.invalidateQueries();
        } catch (e) {
            toastError(e);
        }
    };

    return (
        <div>
            <PageHeader back title="" right={
                <button aria-label="고치기" onClick={() => setEditing({...d})}
                        className="w-10 h-10 rounded-full flex items-center justify-center text-ink2 cursor-pointer sm:hover:bg-fill">
                    <LuPencil size={19}/>
                </button>
            }/>
            <div className="px-5 pt-4">
                <div className="flex gap-4 items-center">
                    {d.photo_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.photo_url} alt="" className="w-28 h-36 rounded-3xl object-cover bg-fill shrink-0"/>
                    ) : <DrinkThumb url={null} category={d.category} size={112} rounded="rounded-3xl"/>}
                    <div className="min-w-0">
                        <p className="text-[12.5px] font-semibold text-accent-text">{d.category_label}</p>
                        <h1 className="mt-1 text-[23px] font-extrabold text-ink leading-tight">{d.name}</h1>
                        {d.name_original && d.name_original !== d.name ? <p className="text-[13px] text-ink3 mt-1">{d.name_original}</p> : null}
                        <p className="text-[13px] text-ink2 mt-1">{drinkSubtitle(d)}</p>
                    </div>
                </div>

                <div className="mt-5 grid grid-cols-3 gap-2">
                    <Tile label="마신 횟수" value={`${d.record_count}번`}/>
                    <Tile label="우리 평가" value={a?.label ?? "-"} tone={a?.tone}/>
                    <Tile label="산 값" value={d.price_history ? (d.price_history.min === d.price_history.max ? won(d.price_history.min)
                        : `${won(d.price_history.min)}~`) : "-"} gold/>
                </div>

                <Button onClick={() => router.push(`/record/new?drink=${d.id}`)} className="w-full mt-4">
                    <LuPlus size={18}/>또 마셨어요
                </Button>

                <SectionTitle>이런 술이에요</SectionTitle>
                <Card className="p-5"><DrinkInfo d={d}/>{!d.description && !d.tasting_notes.length ? <p className="text-[13px] text-ink3">아직 정보가 없어요. 고치기로 적어 둘 수 있어요.</p> : null}</Card>

                <SectionTitle>우리가 마신 기록</SectionTitle>
                <Card className="overflow-hidden">
                    {d.records.map((r) => (
                        <div key={r.id} className="px-5 py-3.5 border-b border-line/70 last:border-0">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-[13.5px] font-semibold text-ink">{shortDate(r.drank_on)} · {r.user.name}</p>
                                <button aria-label="기록 지우기" onClick={() => removeRecord(r.id)} className="text-ink4 cursor-pointer p-1">
                                    <LuTrash2 size={15}/>
                                </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                <RatingBadge rating={r.rating} size="sm"/>
                                {r.purchase_price ? <span className="text-[12.5px] font-semibold text-gold">{won(r.purchase_price)}</span> : null}
                                {r.purchase_place ? <span className="text-[12px] text-ink3">{r.purchase_place}</span> : null}
                                {r.price_verdict ? <VerdictBadge verdict={r.price_verdict}/> : null}
                            </div>
                            {r.price_verdict ? <p className="text-[12px] text-ink3 mt-1">{r.price_verdict.message}</p> : null}
                            {r.memo ? <p className="text-[13.5px] text-ink2 mt-2 leading-relaxed whitespace-pre-line">{r.memo}</p> : null}
                            {r.photos.length ? (
                                <div className="flex gap-2 mt-2.5 overflow-x-auto no-scrollbar">
                                    {r.photos.map((p) => (
                                        <a key={p.id} href={p.url} target="_blank" rel="noreferrer">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={p.thumb_url} alt="" className="w-20 h-20 rounded-xl object-cover bg-fill"/>
                                        </a>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    ))}
                    {!d.records.length ? <p className="p-5 text-[13px] text-ink3">아직 기록이 없어요.</p> : null}
                </Card>

                <button onClick={remove} className="mt-8 mb-4 w-full h-12 rounded-2xl text-bad text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                    <LuTrash2 size={16}/>술장에서 지우기
                </button>
                <p className="text-center text-[12px] text-ink4 mb-6"><Link href="/drinks">술장으로</Link></p>
            </div>

            <Sheet open={!!editing} onClose={() => setEditing(null)} title="술 정보 고치기">
                {editing ? <DrinkEditor value={editing} onChange={setEditing}/> : null}
                <Button onClick={saveEdit} busy={busy} className="w-full mt-5">저장</Button>
            </Sheet>
        </div>
    );
}

function Tile({label, value, tone, gold}: {label: string; value: string; tone?: string; gold?: boolean}) {
    return (
        <div className="rounded-2xl bg-surface border border-line/60 px-3 py-3 text-center">
            <p className="text-[11.5px] text-ink3 font-semibold">{label}</p>
            <p className={`mt-1 text-[15px] font-extrabold truncate ${gold ? "text-gold" : "text-ink"}`}>
                {tone ? <span className={`px-2 py-0.5 rounded-full text-[13px] ${tone}`}>{value}</span> : value}
            </p>
        </div>
    );
}
