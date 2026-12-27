"use client";

import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import Link from "next/link";
import {useEffect, useMemo, useState} from "react";
import {LuCheck, LuChevronDown, LuChevronLeft, LuChevronRight, LuRefreshCw, LuSearch, LuSparkles, LuX} from "react-icons/lu";
import {DrinkThumb} from "@/components/drink_bits";
import {Button, Card, Chip, Empty, Loading, SectionTitle, Spinner, inputClass} from "@/components/ui";
import {api, toastError} from "@/lib/api";
import {avgLabel, categoryOf, drinkSubtitle, priceRange, shortDate} from "@/lib/format";
import {useCurrentGroup} from "@/lib/group";
import type {Category, DrinkListItem, Recommendation, RecommendationList, RecommendPick, TasteFilter} from "@/lib/types";

// 추천: 마신 술(0~5개)과 원하는 맛(종류별 기준: 와인 당도·탄닌, 위스키 피트, 맥주 쓴맛 …)을 고르면,
// 우리 집 평가·메모를 보고 좋아할 만한 술을 AI 가 골라 준다 (api apps/drinks/recommend.py, 맛 기준은 taste.py).
// 추천은 뒤에서 돌고(로컬 AI 면 1분 안팎) 화면은 상태를 다시 묻는다. 지난 추천 10개가 아래에 남는다.

const MAX_PICK = 5;
const MODES = [
    {key: "similar", label: "같은 종류에서"},
    {key: "explore", label: "다른 종류도"},
] as const;
const WAIT_STEPS = ["고른 술의 맛을 살피는 중", "우리 집 평가와 메모를 읽는 중", "어울리는 술을 고르는 중", "추천 이유를 적는 중"];

const kstDate = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", {timeZone: "Asia/Seoul"});

export default function RecommendPage() {
    const group = useCurrentGroup()!;
    const [viewing, setViewing] = useState<number | null>(null);
    const {data: list} = useQuery({
        queryKey: ["recommendations", group.id],
        queryFn: () => api<RecommendationList>(`/groups/${group.id}/recommendations`),
    });

    // 다른 추천을 열거나 돌아오면 맨 위로
    useEffect(() => { window.scrollTo(0, 0); }, [viewing]);

    return (
        <div className="px-5 pt-[calc(env(safe-area-inset-top)+18px)]">
            {viewing ? (
                <RecommendationView id={viewing} onBack={() => setViewing(null)}/>
            ) : (
                <>
                    <h1 className="text-[26px] font-extrabold tracking-tight text-ink">추천</h1>
                    <p className="mt-1 text-[13.5px] text-ink3">마신 술이나 원하는 맛을 고르면 좋아할 만한 술을 찾아 드려요</p>
                    {!list ? <Loading/> : !list.enabled ? (
                        <Card className="mt-5">
                            <Empty title="AI 가 꺼져 있어요" desc="서버 설정(AI_PROVIDER)에서 AI 를 켜면 추천을 받을 수 있어요."/>
                        </Card>
                    ) : (
                        <Picker groupId={group.id} provider={list.provider} filters={list.filters} maxFlavors={list.max_flavors} onStarted={setViewing}/>
                    )}
                    {list?.items.length ? <History items={list.items} onOpen={setViewing}/> : null}
                    <div className="h-4"/>
                </>
            )}
        </div>
    );
}

type TasteState = {category: Category | null; axes: Record<string, string>; flavors: string[]}
const NO_TASTE: TasteState = {category: null, axes: {}, flavors: []};

/** 마신 술 고르기 + 원하는 맛 + 바라는 점 + 추천받기 */
function Picker({groupId, provider, filters, maxFlavors, onStarted}: {
    groupId: number; provider: string; filters: TasteFilter[]; maxFlavors: number; onStarted: (id: number) => void
}) {
    const qc = useQueryClient();
    const [picked, setPicked] = useState<DrinkListItem[]>([]);
    const [mode, setMode] = useState<"similar" | "explore">("similar");
    const [note, setNote] = useState("");
    const [q, setQ] = useState("");
    const [cat, setCat] = useState<string | null>(null);
    const [more, setMore] = useState(false);
    const [taste, setTaste] = useState<TasteState>(NO_TASTE);

    // 좋았던 순으로 한 번에 받아 화면에서 거른다 (가족 술장은 많아야 수백 개)
    const {data: drinks} = useQuery({
        queryKey: ["drinks", groupId, "recommend"],
        queryFn: () => api<DrinkListItem[]>(`/groups/${groupId}/drinks?sort=rating`),
    });
    const cats = useMemo(() => [...new Set((drinks ?? []).map((d) => d.category))], [drinks]);
    const shown = useMemo(() => {
        const key = q.trim().toLowerCase();
        return (drinks ?? []).filter((d) => d.record_count > 0 && (!cat || d.category === cat) &&
            (!key || `${d.name} ${d.producer ?? ""} ${d.subtype}`.toLowerCase().includes(key)));
    }, [drinks, q, cat]);
    const visible = more || q ? shown : shown.slice(0, 8);

    const start = useMutation({
        mutationFn: () => api<Recommendation>(`/groups/${groupId}/recommendations`, {
            method: "POST", body: {drink_ids: picked.map((d) => d.id), mode, note: note.trim(),
                taste: taste.category ? taste : null},
        }),
        onSuccess: (r) => {
            qc.invalidateQueries({queryKey: ["recommendations", groupId]});
            onStarted(r.id);
        },
        onError: toastError,
    });

    const toggle = (d: DrinkListItem) => setPicked((ps) =>
        ps.some((p) => p.id === d.id) ? ps.filter((p) => p.id !== d.id) : ps.length >= MAX_PICK ? ps : [...ps, d]);

    if (!drinks) return <Loading/>;
    const hasDrunk = drinks.some((d) => d.record_count > 0);
    const ready = picked.length > 0 || !!taste.category;

    return (
        <>
            <SectionTitle right={<span className="text-[12.5px] text-ink3">{picked.length}/{MAX_PICK}</span>}>
                1. 마신 술 고르기 <span className="font-medium text-ink4">(선택)</span>
            </SectionTitle>
            {!hasDrunk ? (
                <Card>
                    <Empty title="아직 마신 술이 없어요" desc="아래에서 원하는 맛만 골라도 추천받을 수 있어요."
                           action={<Link href="/record/new" className="text-accent-text font-bold">첫 술 기록하기</Link>}/>
                </Card>
            ) : <>
            <div className="relative">
                <LuSearch className="absolute left-4 top-1/2 -translate-y-1/2 text-ink4" size={18}/>
                <input className={`${inputClass} pl-11`} placeholder="이름·생산자로 찾기" value={q} onChange={(e) => setQ(e.target.value)}/>
            </div>
            {cats.length > 1 ? (
                <div className="mt-2.5 flex gap-1.5 overflow-x-auto no-scrollbar -mx-5 px-5">
                    <Chip active={!cat} onClick={() => setCat(null)}>전체</Chip>
                    {cats.map((c) => (
                        <Chip key={c} active={cat === c} onClick={() => setCat(c)}>{categoryOf(c).emoji} {categoryOf(c).label}</Chip>
                    ))}
                </div>
            ) : null}
            <Card className="mt-3 overflow-hidden">
                {visible.length ? visible.map((d) => {
                    const on = picked.some((p) => p.id === d.id);
                    const full = !on && picked.length >= MAX_PICK;
                    const a = avgLabel(d.avg_rating);
                    return (
                        <button key={d.id} onClick={() => toggle(d)} disabled={full} aria-pressed={on}
                                className={`w-full flex items-center gap-3 px-5 py-2.5 text-left border-b border-line/70 last:border-0
                                            cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-default
                                            ${on ? "bg-accent-soft" : "sm:hover:bg-surface-2"}`}>
                            <DrinkThumb url={d.thumb_url} category={d.category} size={44} rounded="rounded-xl"/>
                            <span className="flex-1 min-w-0">
                                <span className="block text-[14.5px] font-bold text-ink truncate">{d.name}</span>
                                <span className="block text-[12px] text-ink3 truncate">{drinkSubtitle(d)} · {d.record_count}번</span>
                            </span>
                            {a ? <span className={`shrink-0 h-6 px-2 rounded-full text-[11.5px] font-bold inline-flex items-center ${a.tone}`}>{a.label}</span> : null}
                            <span className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center border-2
                                              ${on ? "bg-accent border-accent text-on-accent" : "border-line-strong"}`}>
                                {on ? <LuCheck size={14} strokeWidth={3}/> : null}
                            </span>
                        </button>
                    );
                }) : <Empty title="찾는 술이 없어요"/>}
                {!more && !q && shown.length > 8 ? (
                    <button onClick={() => setMore(true)}
                            className="w-full h-11 text-[13.5px] font-semibold text-ink2 inline-flex items-center justify-center gap-1 cursor-pointer sm:hover:bg-surface-2">
                        더 보기 ({shown.length - 8}) <LuChevronDown size={16}/>
                    </button>
                ) : null}
            </Card>
            </>}

            <SectionTitle>2. 원하는 맛 <span className="font-medium text-ink4">(선택)</span></SectionTitle>
            <TastePicker filters={filters} maxFlavors={maxFlavors} value={taste} onChange={setTaste}/>

            <SectionTitle>3. 더 바라는 점</SectionTitle>
            {/* 맛에서 종류를 골랐으면 그 종류 안에서만 찾으므로 이 선택은 숨긴다 */}
            {!taste.category ? <div className="grid grid-cols-2 gap-2 mb-2.5">
                {MODES.map((m) => (
                    <button key={m.key} onClick={() => setMode(m.key)} aria-pressed={mode === m.key}
                            className={`h-12 rounded-2xl text-[14px] font-bold border-2 cursor-pointer transition-colors
                                        ${mode === m.key ? "border-accent bg-accent-soft text-accent-text" : "border-line bg-surface text-ink2"}`}>
                        {m.label}
                    </button>
                ))}
            </div> : null}
            <input className={inputClass} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)}
                   placeholder="바라는 점 (선택) — 예: 5만원 이하, 선물용, 하이볼"/>

            {/* 고르고 나서 스크롤하지 않아도 누를 수 있게 하단 메뉴 바로 위에 붙인다 */}
            <div className="sticky z-20 bottom-[calc(max(var(--safe-bottom),10px)+70px)] -mx-5 px-5 pt-6 pb-2
                            bg-gradient-to-t from-bg via-bg/95 to-transparent">
                {picked.length ? (
                    <div className="mb-2 flex gap-1.5 overflow-x-auto no-scrollbar">
                        {picked.map((d) => (
                            <button key={d.id} onClick={() => toggle(d)}
                                    className="shrink-0 h-8 pl-3 pr-2 rounded-full bg-surface border border-line text-[12.5px] font-semibold text-ink inline-flex items-center gap-1 cursor-pointer">
                                {d.name}<LuX size={14} className="text-ink3"/>
                            </button>
                        ))}
                    </div>
                ) : null}
                <Button className="w-full h-14" disabled={!ready} busy={start.isPending} onClick={() => start.mutate()}>
                    <LuSparkles size={19}/>
                    {picked.length ? `${picked.length}개${taste.category ? " + 원하는 맛" : ""}으로 추천받기`
                        : taste.category ? "이 맛으로 추천받기" : "마신 술이나 원하는 맛을 골라 주세요"}
                </Button>
                {provider ? <p className="mt-1.5 text-center text-[11.5px] text-ink4">{provider}가 골라요</p> : null}
            </div>
        </>
    );
}

/** 추천 하나: 기다리는 중 → 결과 (또는 실패) */
function RecommendationView({id, onBack}: {id: number; onBack: () => void}) {
    const group = useCurrentGroup()!;
    const qc = useQueryClient();
    const {data: r} = useQuery({
        queryKey: ["recommendation", id],
        queryFn: () => api<Recommendation>(`/recommendations/${id}`),
        refetchInterval: (query) => {
            const s = query.state.data?.status;
            return s === "pending" || s === "running" ? 2000 : false;
        },
    });
    const waiting = !r || r.status === "pending" || r.status === "running";
    const [step, setStep] = useState(0);
    useEffect(() => {
        if (!waiting) return;
        const t = setInterval(() => setStep((s) => (s + 1) % WAIT_STEPS.length), 3500);
        return () => clearInterval(t);
    }, [waiting]);
    // 끝나면 지난 추천 목록도 새로
    useEffect(() => {
        if (r && !waiting) qc.invalidateQueries({queryKey: ["recommendations", group.id]});
    }, [r, waiting, qc, group.id]);

    return (
        <>
            <header className="flex items-center h-12 -ml-2">
                <button onClick={onBack} aria-label="추천으로"
                        className="w-10 h-10 rounded-full flex items-center justify-center text-ink2 cursor-pointer sm:hover:bg-fill">
                    <LuChevronLeft size={24}/>
                </button>
            </header>

            {r ? (
                <div className="mb-3 flex flex-wrap gap-1.5">
                    {r.picked.map((p) => (
                        <span key={p.id} className="h-7 px-2.5 rounded-full bg-fill text-[12.5px] font-semibold text-ink2 inline-flex items-center">
                            {categoryOf(p.category).emoji} {p.name}
                        </span>
                    ))}
                    {r.taste_summary ? (
                        <span className="h-7 px-2.5 rounded-full bg-accent-soft text-[12.5px] font-semibold text-accent-text inline-flex items-center">
                            {r.taste ? `${categoryOf(r.taste.category).emoji} ` : ""}{r.taste_summary}
                        </span>
                    ) : null}
                    {r.note ? <span className="h-7 px-2.5 rounded-full bg-gold-soft text-[12.5px] font-semibold text-gold inline-flex items-center">{r.note}</span> : null}
                </div>
            ) : null}

            {waiting ? (
                <div className="rounded-[28px] hero-card p-7 text-center">
                    <div className="mx-auto w-16 h-16 rounded-full bg-black/25 flex items-center justify-center text-ink">
                        <Spinner className="w-7 h-7 text-accent-text"/>
                    </div>
                    <p className="mt-4 text-[18px] font-extrabold text-ink">{WAIT_STEPS[step]}</p>
                    <p className="mt-1.5 text-[13px] text-ink2">AI 가 고르는 동안 잠시만요. 1분쯤 걸릴 수 있어요.</p>
                </div>
            ) : r.status === "failed" ? (
                <Card className="p-6 text-center">
                    <p className="text-[16px] font-bold text-ink">추천을 받지 못했어요</p>
                    <p className="mt-1.5 text-[13.5px] text-ink3">{r.error ?? "잠시 뒤에 다시 해 주세요."}</p>
                    <Button variant="secondary" className="mt-5" onClick={onBack}><LuRefreshCw size={17}/>다시 고르기</Button>
                </Card>
            ) : r.result ? (
                <>
                    {r.result.summary ? (
                        <div className="rounded-[28px] hero-card p-5">
                            <p className="text-[12.5px] font-semibold text-ink3 flex items-center gap-1.5"><LuSparkles size={14}/>우리 집 취향</p>
                            <p className="mt-2 text-[16px] font-bold text-ink leading-relaxed">{r.result.summary}</p>
                        </div>
                    ) : null}
                    <SectionTitle>이런 술은 어때요</SectionTitle>
                    <Card>
                        {r.result.picks.map((p, i) => <PickCard key={`${p.name}-${i}`} p={p}/>)}
                    </Card>
                    {r.result.sources.length ? (
                        <div className="mt-4 px-1 text-[12px] text-ink4">
                            참고: {r.result.sources.map((s, i) => (
                                <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="underline">{i ? ", " : ""}{s.title}</a>
                            ))}
                        </div>
                    ) : null}
                    <p className="mt-4 px-1 text-[11.5px] text-ink4 leading-relaxed">
                        AI 추천이라 실제와 다를 수 있어요. 가격은 대략이에요.{r.model ? ` · ${r.model}` : ""}
                    </p>
                    <Button variant="secondary" className="w-full mt-5" onClick={onBack}><LuRefreshCw size={17}/>다른 술로 다시 추천받기</Button>
                </>
            ) : null}
            <div className="h-4"/>
        </>
    );
}

function PickCard({p}: {p: RecommendPick}) {
    const c = categoryOf(p.category);
    const where = [p.country, p.region].filter(Boolean).join(" ");
    const price = priceRange(p.price_low, p.price_high);
    return (
        <article className="p-5 border-b border-line/70 last:border-0">
            <p className="text-[12.5px] font-semibold text-accent-text">
                {c.emoji} {[p.subtype || c.label, where].filter(Boolean).join(" · ")}
            </p>
            <h3 className="mt-1 text-[18px] font-extrabold tracking-tight text-ink leading-snug">{p.name}</h3>
            {p.name_original && p.name_original !== p.name ? <p className="text-[12.5px] text-ink3">{p.name_original}</p> : null}
            <p className="mt-2.5 text-[14px] text-ink2 leading-relaxed">{p.why}</p>
            {p.tasting_notes.length ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                    {p.tasting_notes.map((t) => (
                        <span key={t} className="h-7 px-2.5 rounded-full bg-fill text-[12.5px] text-ink2 inline-flex items-center">{t}</span>
                    ))}
                </div>
            ) : null}
            {p.because_of.length || price ? (
                <div className="mt-3.5 flex items-center justify-between gap-3">
                    <p className="text-[12px] text-ink3 min-w-0 truncate">
                        {p.because_of.length ? <>💡 닮은 술 · {p.because_of.join(", ")}</> : null}
                    </p>
                    {price ? <span className="shrink-0 text-[13.5px] font-bold text-gold">{price}</span> : null}
                </div>
            ) : null}
        </article>
    );
}

/** 원하는 맛: 종류 하나 → 그 종류의 기준(하나씩)과 향(여러 개) */
function TastePicker({filters, maxFlavors, value, onChange}: {
    filters: TasteFilter[]; maxFlavors: number; value: TasteState; onChange: (v: TasteState) => void
}) {
    const spec = filters.find((f) => f.category === value.category);
    const pickCategory = (c: Category) => onChange(value.category === c ? NO_TASTE : {category: c, axes: {}, flavors: []});
    const pickAxis = (key: string, option: string) => {
        const axes = {...value.axes};
        if (axes[key] === option) delete axes[key];
        else axes[key] = option;
        onChange({...value, axes});
    };
    const pickFlavor = (f: string) => onChange({
        ...value,
        flavors: value.flavors.includes(f) ? value.flavors.filter((x) => x !== f)
            : value.flavors.length >= maxFlavors ? value.flavors : [...value.flavors, f],
    });
    return (
        <>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-5 px-5">
                {filters.map((f) => (
                    <Chip key={f.category} active={value.category === f.category} onClick={() => pickCategory(f.category)}>
                        {categoryOf(f.category).emoji} {f.label}
                    </Chip>
                ))}
            </div>
            {spec ? (
                <Card className="mt-3 px-5 py-4">
                    {spec.axes.map((a) => (
                        <div key={a.key} className="py-2.5 border-b border-line/70 last:border-0">
                            <p className="text-[12.5px] font-semibold text-ink3 mb-2">{a.label}</p>
                            <div className="flex flex-wrap gap-1.5">
                                {a.options.map((o) => {
                                    const on = value.axes[a.key] === o;
                                    return (
                                        <button key={o} type="button" onClick={() => pickAxis(a.key, o)} aria-pressed={on}
                                                className={`h-9 px-3.5 rounded-full text-[13.5px] font-semibold cursor-pointer transition-colors border
                                                            ${on ? "bg-accent border-accent text-on-accent" : "bg-surface border-line-strong text-ink2"}`}>
                                            {o}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                    <div className="pt-2.5">
                        <p className="text-[12.5px] font-semibold text-ink3 mb-2">
                            좋아하는 향·맛 <span className="font-normal text-ink4">({value.flavors.length}/{maxFlavors})</span>
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            {spec.flavors.map((f) => {
                                const on = value.flavors.includes(f);
                                const full = !on && value.flavors.length >= maxFlavors;
                                return (
                                    <button key={f} type="button" onClick={() => pickFlavor(f)} disabled={full} aria-pressed={on}
                                            className={`h-9 px-3.5 rounded-full text-[13.5px] font-semibold cursor-pointer transition-colors border
                                                        disabled:opacity-40 disabled:cursor-default
                                                        ${on ? "bg-gold-soft border-gold text-gold" : "bg-surface border-line-strong text-ink2"}`}>
                                        {on ? "✓ " : ""}{f}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </Card>
            ) : (
                <p className="mt-2 px-1 text-[12.5px] text-ink4">종류를 고르면 당도·탄닌·피트·쓴맛 같은 기준이 나와요.</p>
            )}
        </>
    );
}

const STATUS_LABEL: Record<Recommendation["status"], string> = {pending: "고르는 중", running: "고르는 중", done: "", failed: "실패"};

function History({items, onOpen}: {items: Recommendation[]; onOpen: (id: number) => void}) {
    return (
        <>
            <SectionTitle>지난 추천</SectionTitle>
            <Card className="overflow-hidden">
                {items.map((r) => (
                    <button key={r.id} onClick={() => onOpen(r.id)}
                            className="w-full flex items-center gap-3 px-5 py-3 text-left border-b border-line/70 last:border-0 cursor-pointer sm:hover:bg-surface-2">
                        <span className="flex-1 min-w-0">
                            <span className="block text-[14px] font-bold text-ink truncate">
                                {r.result?.picks.length ? r.result.picks.map((p) => p.name).join(" · ")
                                    : r.picked.map((p) => p.name).join(" · ") || r.taste_summary}
                            </span>
                            <span className="block text-[12px] text-ink3 truncate">
                                {[r.picked.map((p) => p.name).join(", "), r.taste_summary].filter(Boolean).join(" + ")}로 · {shortDate(kstDate(r.created_at))}
                                {r.requested_by ? ` · ${r.requested_by}` : ""}
                                {STATUS_LABEL[r.status] ? ` · ${STATUS_LABEL[r.status]}` : ""}
                            </span>
                        </span>
                        <LuChevronRight size={18} className="shrink-0 text-ink4"/>
                    </button>
                ))}
            </Card>
        </>
    );
}
