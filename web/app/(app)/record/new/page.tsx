"use client";

// 사진 찍기 또는 술장에서 고르기 → (찍었으면 AI 가 알아보고, 술장에 있는 술이면 그 술을 꺼내 온다) → 기간·만족도·첫 메모
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {useRouter, useSearchParams} from "next/navigation";
import {type ChangeEvent, Suspense, useCallback, useEffect, useRef, useState} from "react";
import toast from "react-hot-toast";
import {LuCamera, LuImage, LuPencil, LuPlus, LuRefreshCw, LuSparkles, LuWine, LuX} from "react-icons/lu";
import {DrinkThumb} from "@/components/drink_bits";
import {DrinkEditor, EMPTY_DRINK, drinkPayload} from "@/components/drink_editor";
import {DrinkInfo} from "@/components/drink_info";
import {DrinkPicker} from "@/components/drink_picker";
import {Button, Card, Field, Loading, PageHeader, Spinner, inputClass} from "@/components/ui";
import {api, errorText, toastError} from "@/lib/api";
import {ONE_GO, RATINGS, drinkSubtitle, previewVerdict, priceRange, todayKst, verdictTone, won} from "@/lib/format";
import {useCurrentGroup} from "@/lib/group";
import {resizeToJpeg} from "@/lib/photo";
import type {Analysis, AnalysisResult, DrinkBrief, DrinkDetail, DrinkFields, DrinkRecord, Photo, Rating} from "@/lib/types";

type Choice = {kind: "existing"; drink: DrinkBrief & Partial<DrinkFields>} | {kind: "new"; fields: DrinkFields};
type Stage = "pick" | "uploading" | "analyzing" | "form";

const POLL_MS = 2000;
// Claude 는 웹 검색까지, 로컬 AI(Ollama 등)는 모델이 아는 만큼
const ANALYZE_STEPS = ["라벨을 읽는 중", "어떤 술인지 알아보는 중", "웹에서 특징을 찾는 중", "보통 가격을 확인하는 중"];
const LOCAL_STEPS = ["라벨을 읽는 중", "어떤 술인지 알아보는 중", "특징을 정리하는 중", "보통 가격을 떠올리는 중"];

export default function RecordNewPage() {
    return <Suspense fallback={<Loading/>}><RecordNew/></Suspense>;
}

function RecordNew() {
    const group = useCurrentGroup()!;
    const router = useRouter();
    const params = useSearchParams();
    const qc = useQueryClient();
    const camera = useRef<HTMLInputElement>(null);
    const album = useRef<HTMLInputElement>(null);
    const more = useRef<HTMLInputElement>(null);

    const manual = !!params.get("manual") && !params.get("drink");
    const [stage, setStage] = useState<Stage>(manual ? "form" : "pick");
    const [photos, setPhotos] = useState<Photo[]>([]);
    const [preview, setPreview] = useState<string | null>(null);
    const [analysis, setAnalysis] = useState<Analysis | null>(null);
    const [aiError, setAiError] = useState<string | null>(null);
    const [choice, setChoice] = useState<Choice | null>(manual ? {kind: "new", fields: {...EMPTY_DRINK}} : null);
    const [editing, setEditing] = useState(manual);
    const [picking, setPicking] = useState(false);
    const [stepIdx, setStepIdx] = useState(0);
    const {data: aiInfo} = useQuery({
        queryKey: ["ai", group.id],
        queryFn: () => api<{enabled: boolean; provider: string}>(`/groups/${group.id}/analyses`),
        staleTime: 5 * 60_000,
    });
    const web = aiInfo?.provider === "Claude";
    const steps = web ? ANALYZE_STEPS : LOCAL_STEPS;

    const [drankOn, setDrankOn] = useState(todayKst());
    const [finished, setFinished] = useState<boolean | null>(null); // null = 술 종류로 (맥주·소주는 그날 다 마심)
    const [rating, setRating] = useState<Rating | null>(null);
    const [price, setPrice] = useState("");
    const [place, setPlace] = useState("");
    const [memo, setMemo] = useState("");
    const [saving, setSaving] = useState(false);

    // ?manual=1 → 사진 없이 직접 (위의 처음 값) · ?drink=<id> → 술장의 그 술로 '또 마셨어요'
    useEffect(() => {
        const drinkId = params.get("drink");
        if (!drinkId) return;
        api<DrinkDetail>(`/drinks/${drinkId}`).then((d) => {
            setChoice({kind: "existing", drink: d});
            setStage("form");
        }).catch(toastError);
    }, [params]);

    useEffect(() => {
        if (stage !== "analyzing") return;
        const t = setInterval(() => setStepIdx((i) => Math.min(i + 1, LOCAL_STEPS.length - 1)), 6000);
        return () => clearInterval(t);
    }, [stage]);

    const upload = async (file: File): Promise<Photo> => {
        const blob = await resizeToJpeg(file);
        const form = new FormData();
        form.append("file", blob, "photo.jpg");
        return api<Photo>(`/groups/${group.id}/photos`, {method: "POST", form});
    };

    const runAnalysis = useCallback(async (photo: Photo) => {
        setStage("analyzing");
        setStepIdx(0);
        setAiError(null);
        try {
            let a = await api<Analysis>(`/groups/${group.id}/analyses`, {method: "POST", body: {photo_id: photo.id}});
            while (a.status === "pending" || a.status === "running") {
                await new Promise((r) => setTimeout(r, POLL_MS));
                a = await api<Analysis>(`/analyses/${a.id}`);
            }
            setAnalysis(a);
            if (a.status === "failed" || !a.result) throw new Error(a.error || "분석하지 못했어요.");
            if (!a.result.is_drink) throw new Error("사진에서 술을 찾지 못했어요. 라벨이 잘 보이게 다시 찍어 주세요.");
            const fields = withoutMeta(a.result);
            setChoice(a.matched_drink ? {kind: "existing", drink: {...a.matched_drink, ...fields, id: a.matched_drink.id}}
                : {kind: "new", fields});
            setEditing(false);
        } catch (e) {
            setAiError(errorText(e, "분석하지 못했어요."));
            setChoice({kind: "new", fields: {...EMPTY_DRINK}});
            setEditing(true);
        }
        setStage("form");
    }, [group.id]);

    const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        setPreview(URL.createObjectURL(file));
        setStage("uploading");
        try {
            const p = await upload(file);
            setPhotos([p]);
            const ai = await api<{enabled: boolean}>(`/groups/${group.id}/analyses`);
            if (ai.enabled) await runAnalysis(p);
            else {
                setChoice({kind: "new", fields: {...EMPTY_DRINK}});
                setEditing(true);
                setStage("form");
            }
        } catch (err) {
            toastError(err);
            setStage("pick");
        }
    };

    const onMore = async (e: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []).slice(0, 6 - photos.length);
        e.target.value = "";
        for (const f of files) {
            try {
                const p = await upload(f);
                setPhotos((ps) => [...ps, p]);
            } catch (err) {
                toastError(err);
            }
        }
    };

    const category = choice?.kind === "new" ? choice.fields.category : choice?.drink.category;
    const finishedNow = finished ?? ONE_GO.has(category ?? "");
    const marketLow = choice?.kind === "new" ? choice.fields.market_price_low : choice?.drink.market_price_low ?? null;
    const marketHigh = choice?.kind === "new" ? choice.fields.market_price_high : choice?.drink.market_price_high ?? null;
    const priceNum = price ? Number(price.replace(/\D/g, "")) || null : null;
    const verdict = previewVerdict(priceNum, marketLow, marketHigh);

    const save = async () => {
        if (!choice) return;
        if (choice.kind === "new" && !choice.fields.name.trim()) return toast.error("술 이름을 적어 주세요.");
        if (rating === null) return toast.error("어땠는지 골라 주세요.");
        setSaving(true);
        try {
            const rec = await api<DrinkRecord>(`/groups/${group.id}/records`, {
                method: "POST",
                body: {
                    ...(choice.kind === "existing" ? {drink_id: choice.drink.id} : {drink: drinkPayload(choice.fields)}),
                    analysis_id: analysis?.id, photo_ids: photos.map((p) => p.id), drank_on: drankOn, rating,
                    finished_on: finishedNow ? drankOn : null,
                    memo, purchase_price: priceNum, purchase_place: place,
                },
            });
            await qc.invalidateQueries();
            toast.success(rec.price_verdict ? `기록했어요 · ${rec.price_verdict.message}` : "기록했어요", {duration: 4000});
            router.replace(`/records/${rec.id}`);
        } catch (err) {
            toastError(err);
            setSaving(false);
        }
    };

    return (
        <div className="pb-[calc(var(--safe-bottom)+32px)]">
            <PageHeader back="/home" title="술 기록"/>
            <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={onPick}/>
            <input ref={album} type="file" accept="image/*" hidden onChange={onPick}/>
            <input ref={more} type="file" accept="image/*" multiple hidden onChange={onMore}/>

            {stage === "pick" ? (
                <div className="px-5 pt-4">
                    <div className="rounded-[28px] hero-card p-6 text-center">
                        <div className="mx-auto w-16 h-16 rounded-full bg-black/25 flex items-center justify-center text-ink">
                            <LuSparkles size={28}/>
                        </div>
                        <p className="mt-4 text-[19px] font-extrabold text-ink">라벨이 보이게 찍어 주세요</p>
                        <p className="mt-1.5 text-[13.5px] text-ink2 leading-relaxed">
                            AI 가 어떤 술인지 알아보고<br/>{web ? "웹에서 특징과 보통 가격을 찾아 와요." : "특징과 보통 가격을 알려 드려요."}
                        </p>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                        <button onClick={() => camera.current?.click()}
                                className="h-[120px] rounded-3xl bg-accent text-on-accent p-4 flex flex-col justify-between text-left cursor-pointer
                                           shadow-[0_12px_30px_-12px_rgba(142,31,58,.9)] active:scale-[0.98] transition-transform">
                            <LuCamera size={26}/>
                            <span><span className="block text-[16px] font-extrabold">사진 찍기</span>
                                <span className="block text-[12px] opacity-80 mt-0.5">술장에 있으면 꺼내 와요</span></span>
                        </button>
                        <button onClick={() => setPicking(true)}
                                className="h-[120px] rounded-3xl bg-surface border border-line text-ink p-4 flex flex-col justify-between text-left cursor-pointer
                                           active:scale-[0.98] transition-transform">
                            <LuWine size={26} className="text-accent-text"/>
                            <span><span className="block text-[16px] font-extrabold">술장에서 고르기</span>
                                <span className="block text-[12px] text-ink3 mt-0.5">마시던 술 또 마실 때</span></span>
                        </button>
                    </div>
                    <div className="mt-4 flex justify-center gap-5 text-[13px] font-semibold text-ink3">
                        <button onClick={() => album.current?.click()} className="inline-flex items-center gap-1.5 cursor-pointer"><LuImage size={16}/>앨범에서</button>
                        <button onClick={() => {
                            setChoice({kind: "new", fields: {...EMPTY_DRINK}});
                            setEditing(true);
                            setStage("form");
                        }} className="inline-flex items-center gap-1.5 cursor-pointer"><LuPencil size={15}/>직접 쓰기</button>
                    </div>
                </div>
            ) : null}

            {stage === "uploading" || stage === "analyzing" ? (
                <div className="px-5 pt-4">
                    <div className="relative rounded-[28px] overflow-hidden bg-surface aspect-[4/5]">
                        {preview ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={preview} alt="" className="absolute inset-0 w-full h-full object-cover opacity-70"/>
                        ) : null}
                        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/30 to-transparent"/>
                        <div className="absolute inset-x-0 bottom-0 p-6 flex flex-col items-center text-center gap-3">
                            <Spinner className="text-accent-text w-7 h-7"/>
                            <p className="text-[17px] font-bold text-ink">
                                {stage === "uploading" ? "사진 올리는 중" : steps[stepIdx]}
                            </p>
                            {stage === "analyzing" ? (
                                <p className="text-[12.5px] text-ink3">{web ? "웹까지 찾아보느라 30초쯤 걸릴 수 있어요" : "1분쯤 걸릴 수 있어요"}</p>
                            ) : null}
                        </div>
                    </div>
                </div>
            ) : null}

            {stage === "form" && choice ? (
                <div className="px-5 pt-2 flex flex-col gap-4">
                    {photos.length || choice.kind === "existing" ? (
                        <div className="flex gap-2 overflow-x-auto no-scrollbar">
                            {photos.map((p) => (
                                <div key={p.id} className="relative shrink-0">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={p.thumb_url} alt="" className="w-24 h-24 rounded-2xl object-cover bg-fill"/>
                                    <button aria-label="사진 빼기" onClick={() => setPhotos((ps) => ps.filter((x) => x.id !== p.id))}
                                            className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer">
                                        <LuX size={14}/>
                                    </button>
                                </div>
                            ))}
                            {photos.length < 6 ? (
                                <button onClick={() => more.current?.click()} aria-label="사진 더하기"
                                        className="shrink-0 w-24 h-24 rounded-2xl border border-dashed border-line-strong text-ink3
                                                   flex flex-col items-center justify-center gap-1 text-[12px] cursor-pointer">
                                    <LuPlus size={20}/>사진
                                </button>
                            ) : null}
                        </div>
                    ) : null}

                    {aiError ? (
                        <div className="rounded-2xl bg-bad-soft text-bad px-4 py-3 text-[13.5px] flex items-start gap-2">
                            <span className="flex-1">{aiError} 아래에 직접 적어 주세요.</span>
                            {photos[0] ? (
                                <button onClick={() => runAnalysis(photos[0])} className="shrink-0 inline-flex items-center gap-1 font-bold cursor-pointer">
                                    <LuRefreshCw size={14}/>다시
                                </button>
                            ) : null}
                        </div>
                    ) : null}

                    {analysis?.matched_drink && choice.kind === "existing" ? (
                        <div className="rounded-2xl bg-good-soft text-good px-4 py-3 text-[13.5px] font-semibold">
                            술장에 있는 술이라 꺼내 왔어요
                        </div>
                    ) : null}
                    <DrinkSection choice={choice} setChoice={setChoice} editing={editing} setEditing={setEditing}
                                  analysis={analysis} onPickExisting={() => setPicking(true)}/>

                    <Card className="p-5 flex flex-col gap-5">
                        <div>
                            <span className="block text-[13px] font-semibold text-ink3 mb-2 px-1">어땠어요?</span>
                            <div className="grid grid-cols-3 gap-2">
                                {RATINGS.map((r) => (
                                    <button key={r.value} onClick={() => setRating(r.value)} aria-pressed={rating === r.value}
                                            className={`h-[74px] rounded-2xl flex flex-col items-center justify-center gap-1 cursor-pointer
                                                        transition-all border ${rating === r.value ? `${r.tone} border-current scale-[1.02]`
                                                : "bg-fill text-ink2 border-transparent"}`}>
                                        <span className="text-[24px]" aria-hidden>{r.emoji}</span>
                                        <span className="text-[13px] font-bold">{r.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div>
                            <span className="block text-[13px] font-semibold text-ink3 mb-2 px-1">기간</span>
                            <div className="grid grid-cols-2 gap-2.5">
                                <label className="flex flex-col gap-1">
                                    <span className="text-[12px] text-ink4 px-1">딴 날 · 마신 날</span>
                                    <input type="date" className={inputClass} value={drankOn} max={todayKst()}
                                           onChange={(e) => e.target.value && setDrankOn(e.target.value)}/>
                                </label>
                                <div className="flex flex-col gap-1">
                                    <span className="text-[12px] text-ink4 px-1">다 마셨나요?</span>
                                    <div className="grid grid-cols-2 gap-1 p-1 h-[52px] rounded-2xl bg-fill">
                                        {([[true, "다 마심"], [false, "남았어요"]] as const).map(([v, label]) => (
                                            <button key={label} onClick={() => setFinished(v)} aria-pressed={finishedNow === v}
                                                    className={`rounded-xl text-[13px] font-bold cursor-pointer ${finishedNow === v ? "bg-surface text-ink shadow-sm" : "text-ink3"}`}>
                                                {label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            {!finishedNow ? <p className="mt-2 px-1 text-[12px] text-ink3">남은 술은 마실 때마다 기록에 메모를 더할 수 있어요.</p> : null}
                        </div>
                        <div className="grid grid-cols-[1fr_0.9fr] gap-3">
                            <Field label="산 값 (선택)">
                                <div className="relative">
                                    <input className={`${inputClass} pr-10`} inputMode="numeric" placeholder="0"
                                           value={price ? Number(price).toLocaleString("ko-KR") : ""}
                                           onChange={(e) => setPrice(e.target.value.replace(/\D/g, "").slice(0, 9))}/>
                                    <span className="absolute right-4 top-1/2 -translate-y-1/2 text-ink3 text-[14px]">원</span>
                                </div>
                            </Field>
                            <Field label="산 곳 (선택)">
                                <input className={inputClass} value={place} onChange={(e) => setPlace(e.target.value)}
                                       placeholder="예: 코스트코" maxLength={100}/>
                            </Field>
                        </div>
                        {marketLow || marketHigh || verdict ? (
                            <div className={`-mt-2 rounded-2xl px-4 py-3 text-[13px] ${verdict ? verdictTone[verdict.level] : "bg-fill text-ink3"}`}>
                                {verdict ? verdict.message : `보통 ${priceRange(marketLow, marketHigh)}에 팔아요`}
                            </div>
                        ) : null}
                        <Field label="마셔 보니 어때요? (선택)">
                            <textarea className={`${inputClass} h-20 py-3 resize-none`} value={memo} maxLength={1000}
                                      onChange={(e) => setMemo(e.target.value)} placeholder="예: 처음 땄더니 알코올이 독해요"/>
                        </Field>
                    </Card>

                    <Button onClick={save} busy={saving} className="w-full h-15 text-[16.5px]">
                        기록하기{priceNum ? ` · ${won(priceNum)}` : ""}
                    </Button>
                </div>
            ) : null}

            <DrinkPicker groupId={group.id} open={picking} onClose={() => setPicking(false)} onPick={(d) => {
                setPicking(false);
                setChoice({kind: "existing", drink: d});
                setEditing(false);
                setStage("form");
            }}/>
        </div>
    );
}

/** AI 결과에서 술 정보만 */
function withoutMeta(r: AnalysisResult): DrinkFields {
    const fields: Partial<AnalysisResult> = {...r};
    delete fields.is_drink;
    delete fields.confidence;
    return fields as DrinkFields;
}

function DrinkSection({choice, setChoice, editing, setEditing, analysis, onPickExisting}: {
    choice: Choice; setChoice: (c: Choice) => void; editing: boolean; setEditing: (v: boolean) => void
    analysis: Analysis | null; onPickExisting: () => void
}) {
    const fromAi = analysis?.result?.is_drink ? withoutMeta(analysis.result) : null;

    if (choice.kind === "existing") {
        const d = choice.drink;
        return (
            <Card className="p-5">
                {analysis?.matched_drink ? (
                    <p className="text-[12.5px] font-semibold text-accent-text mb-3">술장에 있는 술이에요 — 같은 술로 기록해요</p>
                ) : null}
                <div className="flex items-center gap-3.5">
                    <DrinkThumb url={d.thumb_url} category={d.category} size={60}/>
                    <div className="flex-1 min-w-0">
                        <p className="text-[17px] font-extrabold text-ink truncate">{d.name}</p>
                        <p className="text-[13px] text-ink3 truncate">{drinkSubtitle(d)}</p>
                    </div>
                </div>
                <div className="mt-4 flex gap-2">
                    {fromAi ? (
                        <button onClick={() => { setChoice({kind: "new", fields: fromAi}); setEditing(false); }}
                                className="text-[13px] text-ink3 underline underline-offset-4 cursor-pointer">다른 술이에요</button>
                    ) : null}
                    <button onClick={onPickExisting} className="text-[13px] text-ink3 underline underline-offset-4 cursor-pointer">술장에서 다시 고르기</button>
                </div>
            </Card>
        );
    }

    const f = choice.fields;
    const confidence = analysis?.result?.confidence;
    return (
        <Card className="p-5">
            {editing ? (
                <>
                    <DrinkEditor value={f} onChange={(fields) => setChoice({kind: "new", fields})}/>
                    {f.name ? (
                        <button onClick={() => setEditing(false)} className="mt-4 text-[13px] font-semibold text-accent-text cursor-pointer">다 고쳤어요</button>
                    ) : null}
                    <button onClick={onPickExisting} className="mt-4 ml-4 text-[13px] text-ink3 underline underline-offset-4 cursor-pointer">술장에서 고르기</button>
                </>
            ) : (
                <>
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-[12.5px] font-semibold text-accent-text inline-flex items-center gap-1">
                                <LuSparkles size={13}/>{analysis?.provider === "openai_compat" ? "로컬 AI" : "AI"}가 알아봤어요
                                {confidence && confidence !== "high" ? <span className="text-ink4"> · 확실하지 않아요</span> : null}
                            </p>
                            <p className="mt-1.5 text-[21px] font-extrabold text-ink leading-tight">{f.name}</p>
                            {f.name_original && f.name_original !== f.name ? <p className="text-[13px] text-ink3 mt-0.5">{f.name_original}</p> : null}
                            <p className="text-[13px] text-ink2 mt-1">{drinkSubtitle({...f, category_label: ""})}</p>
                        </div>
                        <button onClick={() => setEditing(true)} aria-label="고치기"
                                className="shrink-0 h-9 px-3 rounded-full bg-fill text-ink2 text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                            <LuPencil size={14}/>고치기
                        </button>
                    </div>
                    <div className="mt-4"><DrinkInfo d={f}/></div>
                </>
            )}
        </Card>
    );
}
