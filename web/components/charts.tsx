"use client";

// 막대는 한 가지 색(버건디 계열)만 쓴다 — 크기를 보여 줄 뿐 종류를 색으로 나누지 않는다.
// 숫자·이름은 글자 색(ink)으로 직접 붙이고, 막대마다 title 로 마우스를 올리면 값을 보여 준다.

export function TrendBars({data, selected}: {data: {month: string; count: number}[]; selected: string}) {
    const valueOf = (d: {count: number}) => d.count;
    const format = (n: number) => `${n}번`;
    const max = Math.max(1, ...data.map(valueOf));
    return (
        <div className="flex items-end gap-2 h-[132px]" role="img"
             aria-label={data.map((d) => `${Number(d.month.slice(5))}월 ${format(valueOf(d))}`).join(", ")}>
            {data.map((d) => {
                const v = valueOf(d);
                const on = d.month === selected;
                return (
                    <div key={d.month} className="flex-1 h-full flex flex-col items-center justify-end gap-1.5"
                         title={`${Number(d.month.slice(5))}월 · ${format(v)}`}>
                        <span className={`text-[11px] font-bold ${on ? "text-ink" : "text-ink4"}`}>{v ? format(v) : ""}</span>
                        <div className="w-full max-w-[30px] rounded-t-[4px] transition-all"
                             style={{height: `${Math.max(v ? 4 : 2, (v / max) * 88)}px`,
                                 background: on ? "var(--accent-text)" : "var(--line-strong)"}}/>
                        <span className={`text-[11px] ${on ? "text-ink font-bold" : "text-ink3"}`}>{Number(d.month.slice(5))}월</span>
                    </div>
                );
            })}
        </div>
    );
}

export function ShareBars({rows}: {rows: {label: string; count: number}[]}) {
    const max = Math.max(1, ...rows.map((r) => r.count));
    const total = rows.reduce((s, r) => s + r.count, 0) || 1;
    return (
        <ul className="flex flex-col gap-2.5">
            {rows.map((r) => (
                <li key={r.label} title={`${r.label} ${r.count}번 (${Math.round((r.count / total) * 100)}%)`}>
                    <div className="flex items-baseline justify-between text-[13px] mb-1">
                        <span className="text-ink font-semibold truncate">{r.label}</span>
                        <span className="text-ink2 shrink-0 ml-2">{r.count}번 · {Math.round((r.count / total) * 100)}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-fill overflow-hidden">
                        <div className="h-full rounded-full" style={{width: `${(r.count / max) * 100}%`, background: "var(--accent-text)"}}/>
                    </div>
                </li>
            ))}
        </ul>
    );
}

/** 한 달 달력: 마신 날에 점 (진할수록 여러 번) */
export function MonthDots({month, days}: {month: string; days: {day: number; count: number}[]}) {
    const [y, m] = month.split("-").map(Number);
    const first = new Date(y, m - 1, 1).getDay();
    const last = new Date(y, m, 0).getDate();
    const byDay = new Map(days.map((d) => [d.day, d.count]));
    const cells = [...Array(first).fill(null), ...Array.from({length: last}, (_, i) => i + 1)];
    return (
        <div>
            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] text-ink4 mb-1.5">
                {"일월화수목금토".split("").map((d) => <span key={d}>{d}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
                {cells.map((d, i) => {
                    const n = d ? byDay.get(d) ?? 0 : 0;
                    return (
                        <div key={i} title={d ? `${m}월 ${d}일 ${n ? `${n}번` : "안 마심"}` : undefined}
                             className={`aspect-square rounded-lg flex items-center justify-center text-[11.5px]
                                         ${!d ? "" : n ? "font-bold text-on-accent" : "bg-fill/60 text-ink4"}`}
                             style={n ? {background: n > 1 ? "var(--accent-hover)" : "var(--accent)"} : undefined}>
                            {d ?? ""}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
