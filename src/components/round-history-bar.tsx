'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';

export type RoundHistoryTuple = [number, number, number, number?, string?]; // [closeTimeUnix, tradesCount, netProfit, durationSec, closeType]
export type PeriodPnlTuple = [number, number, number]; // [key (YYYYMMDD or hourUnix), tradesCount, netProfit]

interface RoundHistoryBarProps {
    rounds?: RoundHistoryTuple[] | null;
    dailyPnl?: PeriodPnlTuple[] | null;
    hourlyPnl?: PeriodPnlTuple[] | null;
    currency?: string;
}

type CloseType = 'GRID' | 'RTP' | 'RSL' | 'BANK' | 'FCUT' | 'TRIM' | 'HEDGE' | 'HEDGE_ALL';
type HistoryTab = '50R' | '48H' | '30D';
type FilterCat = 'ALL' | 'WIN' | 'BANK' | 'FCUT' | 'RSL' | 'TRIM';

interface ParsedRound {
    idx: number; // 1 = newest (rightmost)
    time: number;
    trades: number;
    pnl: number;
    durationSec: number;
    closeType: CloseType;
}

const CAT_META: Record<
    CloseType,
    { label: string; badge: string; dot: string; bar: string; barSel: string }
> = {
    GRID: {
        label: 'ปิดรวบรอบ',
        badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
        dot: 'bg-emerald-400',
        bar: 'bg-gradient-to-t from-cyan-600/80 to-emerald-400/90 group-hover:from-cyan-500 group-hover:to-emerald-300',
        barSel: 'bg-gradient-to-t from-cyan-500 to-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.55)]',
    },
    RTP: {
        label: 'กู้ภัยกำไร',
        badge: 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200',
        dot: 'bg-cyan-400',
        bar: 'bg-gradient-to-t from-sky-700/85 to-cyan-400/90 group-hover:from-sky-600 group-hover:to-cyan-300',
        barSel: 'bg-gradient-to-t from-sky-500 to-cyan-300 shadow-[0_0_10px_rgba(34,211,238,0.6)]',
    },
    RSL: {
        label: 'Rescue SL',
        badge: 'border-amber-400/65 bg-amber-500/15 text-amber-200',
        dot: 'bg-amber-400',
        bar: 'bg-gradient-to-t from-amber-700/85 to-amber-400/90 group-hover:from-amber-600 group-hover:to-amber-300',
        barSel: 'bg-gradient-to-t from-amber-600 to-yellow-300 shadow-[0_0_10px_rgba(251,191,36,0.55)]',
    },
    BANK: {
        label: 'ProfitBank',
        badge: 'border-orange-400/60 bg-orange-500/15 text-orange-200',
        dot: 'bg-orange-400',
        bar: 'bg-gradient-to-t from-orange-700/85 to-orange-400/90 group-hover:from-orange-600 group-hover:to-orange-300',
        barSel: 'bg-gradient-to-t from-orange-600 to-amber-300 shadow-[0_0_10px_rgba(251,146,60,0.55)]',
    },
    FCUT: {
        label: 'ForceCut',
        badge: 'border-rose-400/70 bg-rose-500/20 text-rose-200',
        dot: 'bg-rose-400',
        bar: 'bg-gradient-to-t from-rose-800/90 to-rose-400/95 group-hover:from-rose-700 group-hover:to-rose-300',
        barSel: 'bg-gradient-to-t from-rose-600 to-pink-300 shadow-[0_0_10px_rgba(244,63,94,0.6)]',
    },
    TRIM: {
        label: 'Early/Emerg',
        badge: 'border-purple-400/65 bg-purple-500/15 text-purple-200',
        dot: 'bg-purple-400',
        bar: 'bg-gradient-to-t from-purple-800/85 to-purple-400/90 group-hover:from-purple-700 group-hover:to-purple-300',
        barSel: 'bg-gradient-to-t from-purple-600 to-fuchsia-300 shadow-[0_0_10px_rgba(192,132,252,0.55)]',
    },
    HEDGE: {
        label: 'ปิด Hedge',
        badge: 'border-fuchsia-400/60 bg-fuchsia-500/15 text-fuchsia-200',
        dot: 'bg-fuchsia-400',
        bar: 'bg-gradient-to-t from-fuchsia-700/85 to-fuchsia-400/90',
        barSel: 'bg-gradient-to-t from-fuchsia-500 to-pink-300',
    },
    HEDGE_ALL: {
        label: 'ปิดรวบ + Hedge',
        badge: 'border-amber-400/60 bg-amber-500/15 text-amber-200',
        dot: 'bg-amber-400',
        bar: 'bg-gradient-to-t from-amber-700/85 to-amber-400/90',
        barSel: 'bg-gradient-to-t from-amber-500 to-yellow-300',
    },
};

function formatDuration(sec: number): string {
    if (!sec || sec <= 0) return '<1m';
    const s = Math.round(sec);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const remS = s % 60;
    if (m < 60) return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
    const h = Math.floor(m / 60);
    const remM = m % 60;
    if (h < 24) return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
    const d = Math.floor(h / 24);
    const remH = h % 24;
    return remH > 0 ? `${d}d ${remH}h` : `${d}d`;
}

function formatTimeShort(unixSec: number): string {
    if (!unixSec) return '-';
    const d = new Date(unixSec * 1000);
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${mon} ${hh}:${mm}`;
}

function formatYMD(ymd: number): string {
    const s = String(ymd);
    if (s.length !== 8) return s;
    return `${s.slice(6, 8)}/${s.slice(4, 6)}`;
}

function formatHourShort(unixSec: number): string {
    const d = new Date(unixSec * 1000);
    const hh = String(d.getHours()).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${dd} ${hh}h`;
}

function normalizeType(raw: unknown): CloseType {
    const u = typeof raw === 'string' ? raw.toUpperCase() : 'GRID';
    if (u === 'CUT') return 'BANK';
    if (u === 'RTP' || u === 'RSL' || u === 'BANK' || u === 'FCUT' || u === 'TRIM' || u === 'HEDGE' || u === 'HEDGE_ALL') {
        return u;
    }
    return 'GRID';
}

export default function RoundHistoryBar({ rounds, dailyPnl, hourlyPnl, currency = 'USD' }: RoundHistoryBarProps) {
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const hasHourly = Array.isArray(hourlyPnl) && hourlyPnl.length > 0;
    const hasDaily = Array.isArray(dailyPnl) && dailyPnl.length > 0;
    const [tab, setTab] = useState<HistoryTab>('50R');
    const [filter, setFilter] = useState<FilterCat>('ALL');
    const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

    const allItems: ParsedRound[] = useMemo(() => {
        if (!Array.isArray(rounds) || rounds.length === 0) return [];
        const sorted = [...rounds]
            .filter((r) => Array.isArray(r) && r.length >= 3)
            .slice(-50)
            .sort((a, b) => Number(a[0]) - Number(b[0]));

        const total = sorted.length;
        return sorted.map((r, i) => ({
            idx: total - i,
            time: Number(r[0]) || 0,
            trades: Math.max(0, Math.round(Number(r[1]) || 0)),
            pnl: Number(r[2]) || 0,
            durationSec: Math.max(0, Math.round(Number(r[3]) || 0)),
            closeType: normalizeType(r[4]),
        }));
    }, [rounds]);

    const items = useMemo(() => {
        if (filter === 'ALL') return allItems;
        if (filter === 'WIN') return allItems.filter((x) => x.closeType === 'GRID' || x.closeType === 'RTP' || x.pnl > 0);
        return allItems.filter((x) => x.closeType === filter);
    }, [allItems, filter]);

    const breakdown = useMemo(() => {
        const b = { win: 0, bank: 0, fcut: 0, rsl: 0, trim: 0, net: 0 };
        for (const it of allItems) {
            b.net += it.pnl;
            if (it.closeType === 'BANK') b.bank += it.pnl;
            else if (it.closeType === 'FCUT') b.fcut += it.pnl;
            else if (it.closeType === 'RSL') b.rsl += it.pnl;
            else if (it.closeType === 'TRIM') b.trim += it.pnl;
            else if (it.pnl >= 0) b.win += it.pnl;
            else b.bank += it.pnl;
        }
        return b;
    }, [allItems]);

    const stats = useMemo(() => {
        const totalTrades = items.reduce((a, b) => a + b.trades, 0);
        const totalPnl = items.reduce((a, b) => a + b.pnl, 0);
        const maxAbsPnl = Math.max(10, ...items.map((x) => Math.abs(x.pnl)));
        const validDurs = items.filter((x) => x.durationSec > 0).map((x) => x.durationSec);
        const avgDurSec = validDurs.length > 0 ? validDurs.reduce((a, b) => a + b, 0) / validDurs.length : 0;
        return { totalTrades, totalPnl, maxAbsPnl, avgDurSec };
    }, [items]);

    const periodItems = useMemo(() => {
        const src = tab === '48H' ? (hourlyPnl || []) : (dailyPnl || []);
        return src
            .filter((r) => Array.isArray(r) && r.length >= 3)
            .slice(tab === '48H' ? -48 : -30)
            .map((r, i, arr) => ({
                idx: arr.length - i,
                key: Number(r[0]) || 0,
                trades: Math.max(0, Math.round(Number(r[1]) || 0)),
                pnl: Number(r[2]) || 0,
            }));
    }, [tab, hourlyPnl, dailyPnl]);

    const periodStats = useMemo(() => {
        const totalTrades = periodItems.reduce((a, b) => a + b.trades, 0);
        const totalPnl = periodItems.reduce((a, b) => a + b.pnl, 0);
        const maxAbsPnl = Math.max(10, ...periodItems.map((x) => Math.abs(x.pnl)));
        return { totalTrades, totalPnl, maxAbsPnl };
    }, [periodItems]);

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
        }
    }, [tab, filter, items.length, periodItems.length]);

    const activeItem =
        selectedIdx !== null ? items.find((x) => x.idx === selectedIdx) || items[items.length - 1] : items[items.length - 1];
    const activePeriod =
        selectedIdx !== null
            ? periodItems.find((x) => x.idx === selectedIdx) || periodItems[periodItems.length - 1]
            : periodItems[periodItems.length - 1];

    const displaySum = tab === '50R' ? stats.totalPnl : periodStats.totalPnl;
    const displayTrades = tab === '50R' ? stats.totalTrades : periodStats.totalTrades;

    return (
        <div className="rounded-xl border border-cyan-500/25 bg-[#070d1c]/95 p-3 shadow-[0_0_20px_rgba(0,0,0,0.45)]">
            {/* Header + Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                <div className="flex items-center gap-2">
                    <span className="inline-block h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
                    <span className="font-mono text-[11px] font-bold tracking-wider text-cyan-300">
                        CYCLE HISTORY
                    </span>
                    <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950/70 p-0.5 font-mono text-[9.5px]">
                        {(['50R', '48H', '30D'] as HistoryTab[]).map((t) => {
                            const disabled = (t === '48H' && !hasHourly) || (t === '30D' && !hasDaily);
                            return (
                                <button
                                    key={t}
                                    type="button"
                                    disabled={disabled}
                                    onClick={() => {
                                        setTab(t);
                                        setSelectedIdx(null);
                                    }}
                                    title={disabled ? 'รองรับตั้งแต่ Smart Ripple v1.15+' : undefined}
                                    className={`rounded px-1.5 py-0.5 font-bold transition-colors ${
                                        tab === t
                                            ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/50'
                                            : disabled
                                            ? 'text-slate-600 cursor-not-allowed'
                                            : 'text-slate-400 hover:text-slate-200'
                                    }`}
                                >
                                    {t}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                    {tab === '50R' && stats.avgDurSec > 0 && (
                        <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                            AVG {formatDuration(stats.avgDurSec)}
                        </span>
                    )}
                    <span className="rounded border border-slate-700/80 bg-slate-900/70 px-1.5 py-0.5 text-slate-300">
                        {displayTrades} ไม้
                    </span>
                    <span
                        className={`rounded border px-1.5 py-0.5 font-bold ${
                            displaySum >= 0
                                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                                : 'border-rose-500/35 bg-rose-500/10 text-rose-300'
                        }`}
                    >
                        SUM {displaySum >= 0 ? '+' : ''}
                        {displaySum.toFixed(2)} {currency}
                    </span>
                </div>
            </div>

            {tab === '50R' && (
                <>
                    {/* Filter Chips + Reconciliation Strip */}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 font-mono text-[9.5px]">
                        <div className="flex flex-wrap items-center gap-1">
                            {([
                                ['ALL', 'ทั้งหมด'],
                                ['WIN', 'กำไร'],
                                ['BANK', 'BANK'],
                                ['FCUT', 'FCUT'],
                                ['RSL', 'RSL'],
                                ['TRIM', 'TRIM'],
                            ] as [FilterCat, string][]).map(([key, label]) => (
                                <button
                                    key={key}
                                    type="button"
                                    onClick={() => {
                                        setFilter(key);
                                        setSelectedIdx(null);
                                    }}
                                    className={`rounded border px-1.5 py-0.5 font-bold transition-colors ${
                                        filter === key
                                            ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                                            : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        {allItems.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2 text-[9px] tabular-nums">
                                <span className="text-emerald-300">+{breakdown.win.toFixed(0)}</span>
                                {breakdown.bank !== 0 && <span className="text-orange-300">B:{breakdown.bank.toFixed(0)}</span>}
                                {breakdown.fcut !== 0 && <span className="text-rose-300">FC:{breakdown.fcut.toFixed(0)}</span>}
                                {breakdown.rsl !== 0 && <span className="text-amber-300">SL:{breakdown.rsl.toFixed(0)}</span>}
                                {breakdown.trim !== 0 && <span className="text-purple-300">TR:{breakdown.trim.toFixed(0)}</span>}
                            </div>
                        )}
                    </div>

                    {items.length === 0 ? (
                        <div className="py-4 text-center font-mono text-[11px] text-slate-400">
                            ยังไม่มีรายการในหมวดนี้
                        </div>
                    ) : (
                        <>
                            {activeItem && (() => {
                                const meta = CAT_META[activeItem.closeType];
                                return (
                                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/20 bg-slate-900/70 px-2.5 py-1.5 font-mono text-[11px]">
                                        <div className="flex items-center gap-2">
                                            <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-bold text-cyan-300">
                                                {activeItem.idx === 1 ? 'LATEST' : `-${activeItem.idx - 1}R`}
                                            </span>
                                            <span className={`rounded border px-1.5 py-0.5 text-[9.5px] font-bold ${meta.badge}`}>
                                                {meta.label}
                                            </span>
                                            <span className="text-slate-300">{formatTimeShort(activeItem.time)}</span>
                                        </div>
                                        <div className="flex items-center gap-2.5">
                                            {activeItem.durationSec > 0 && (
                                                <span className="text-amber-300/90">⏱ {formatDuration(activeItem.durationSec)}</span>
                                            )}
                                            <span className="text-sky-300">
                                                {activeItem.trades > 1 ? `กลุ่ม ×${activeItem.trades}` : 'เดี่ยว 1 ไม้'}
                                            </span>
                                            <span className={`font-bold ${activeItem.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                                {activeItem.pnl >= 0 ? '+' : ''}
                                                {activeItem.pnl.toFixed(2)} {currency}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })()}

                            <div
                                ref={scrollRef}
                                className="mt-2.5 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-cyan-500/30 scrollbar-track-transparent"
                            >
                                <div className={`flex items-end gap-1.5 min-w-max px-1 ${items.length < 18 ? 'justify-end w-full' : ''}`}>
                                    {items.map((item) => {
                                        const ratio = Math.max(0.12, Math.min(1, Math.abs(item.pnl) / stats.maxAbsPnl));
                                        const isSelected = activeItem?.idx === item.idx;
                                        const barHeightPx = Math.round(ratio * 44);
                                        const meta = CAT_META[item.closeType];
                                        return (
                                            <button
                                                key={`${item.time}-${item.idx}`}
                                                type="button"
                                                onClick={() => setSelectedIdx(item.idx)}
                                                onMouseEnter={() => setSelectedIdx(item.idx)}
                                                className={`group flex flex-col items-center justify-end w-[22px] sm:w-[24px] pt-1 pb-0.5 rounded transition-all focus:outline-none ${
                                                    isSelected ? 'bg-cyan-500/15 ring-1 ring-cyan-400/60' : 'hover:bg-slate-800/60'
                                                }`}
                                            >
                                                <span className={`font-mono text-[8px] leading-none mb-1 tabular-nums ${item.pnl >= 0 ? 'text-emerald-300/90' : 'text-rose-300/90'}`}>
                                                    {Math.abs(item.pnl) >= 100 ? Math.round(item.pnl) : item.pnl.toFixed(0)}
                                                </span>
                                                <div className="flex h-[46px] w-full items-end justify-center px-1">
                                                    <div
                                                        style={{ height: `${barHeightPx}px` }}
                                                        className={`w-full rounded-t-sm transition-all ${isSelected ? meta.barSel : meta.bar}`}
                                                    />
                                                </div>
                                                <span className="mt-1 inline-flex items-center gap-0.5 font-mono text-[8px] leading-none text-sky-300/85 tabular-nums">
                                                    <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                                                    {item.trades}
                                                </span>
                                                <span className={`mt-0.5 font-mono text-[7px] leading-none ${item.idx === 1 ? 'text-cyan-300 font-bold' : 'text-slate-500'}`}>
                                                    {item.idx === 1 ? 'NOW' : item.idx}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </>
                    )}
                </>
            )}

            {tab !== '50R' && (
                <>
                    {periodItems.length === 0 ? (
                        <div className="py-4 text-center font-mono text-[11px] text-slate-400">
                            รอข้อมูล {tab} จาก EA (รองรับ Smart Ripple v1.15+)
                        </div>
                    ) : (
                        <>
                            {activePeriod && (
                                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/20 bg-slate-900/70 px-2.5 py-1.5 font-mono text-[11px]">
                                    <div className="flex items-center gap-2">
                                        <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-bold text-cyan-300">
                                            {tab === '48H' ? formatHourShort(activePeriod.key) : formatYMD(activePeriod.key)}
                                        </span>
                                        <span className="text-[10px] text-slate-400">MT5 History จริง 100%</span>
                                    </div>
                                    <div className="flex items-center gap-2.5">
                                        <span className="text-sky-300">{activePeriod.trades} ไม้</span>
                                        <span className={`font-bold ${activePeriod.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                            {activePeriod.pnl >= 0 ? '+' : ''}
                                            {activePeriod.pnl.toFixed(2)} {currency}
                                        </span>
                                    </div>
                                </div>
                            )}

                            <div
                                ref={scrollRef}
                                className="mt-2.5 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-cyan-500/30 scrollbar-track-transparent"
                            >
                                <div className={`flex items-end gap-1.5 min-w-max px-1 ${periodItems.length < 18 ? 'justify-end w-full' : ''}`}>
                                    {periodItems.map((p) => {
                                        const ratio = Math.max(0.12, Math.min(1, Math.abs(p.pnl) / periodStats.maxAbsPnl));
                                        const isPos = p.pnl >= 0;
                                        const isSelected = activePeriod?.idx === p.idx;
                                        const barHeightPx = Math.round(ratio * 44);
                                        return (
                                            <button
                                                key={`${tab}-${p.key}`}
                                                type="button"
                                                onClick={() => setSelectedIdx(p.idx)}
                                                onMouseEnter={() => setSelectedIdx(p.idx)}
                                                className={`group flex flex-col items-center justify-end w-[24px] sm:w-[28px] pt-1 pb-0.5 rounded transition-all focus:outline-none ${
                                                    isSelected ? 'bg-cyan-500/15 ring-1 ring-cyan-400/60' : 'hover:bg-slate-800/60'
                                                }`}
                                            >
                                                <span className={`font-mono text-[7.5px] leading-none mb-1 tabular-nums ${isPos ? 'text-emerald-300/90' : 'text-rose-300/90'}`}>
                                                    {Math.abs(p.pnl) >= 100 ? Math.round(p.pnl) : p.pnl.toFixed(0)}
                                                </span>
                                                <div className="flex h-[46px] w-full items-end justify-center px-1">
                                                    <div
                                                        style={{ height: `${barHeightPx}px` }}
                                                        className={`w-full rounded-t-sm transition-all ${
                                                            isPos
                                                                ? isSelected
                                                                    ? 'bg-gradient-to-t from-cyan-500 to-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.55)]'
                                                                    : 'bg-gradient-to-t from-cyan-600/80 to-emerald-400/90'
                                                                : isSelected
                                                                    ? 'bg-gradient-to-t from-rose-600 to-amber-400 shadow-[0_0_10px_rgba(244,63,94,0.55)]'
                                                                    : 'bg-gradient-to-t from-rose-700/80 to-rose-400/90'
                                                        }`}
                                                    />
                                                </div>
                                                <span className="mt-1 font-mono text-[7px] leading-none text-slate-400 tabular-nums">
                                                    {tab === '48H' ? `${new Date(p.key * 1000).getHours()}h` : formatYMD(p.key).slice(0, 2)}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </>
                    )}
                </>
            )}
        </div>
    );
}
