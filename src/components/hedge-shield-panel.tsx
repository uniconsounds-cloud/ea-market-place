'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Shield, Lock, Unlock, Scissors, Play, CheckCircle2, AlertTriangle, ChevronDown, RefreshCw, SlidersHorizontal, RotateCcw, TrendingUp, TrendingDown, Compass } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from '@/components/ui/dialog';
import type { ChartOrderItem, SmartChartData } from '@/components/smart-vortex-chart';

interface ExtendedOrderItem extends ChartOrderItem {
    tk?: number;
    h?: boolean;
}

type ConfirmHedgeState =
    | { kind: 'TRIGGER_NOW' }
    | { kind: 'RESUME_TRADING' }
    | { kind: 'CLOSE_ALL_BASKET' }
    | { kind: 'CLOSE_HEDGE_PCT'; pct: number; estLot: number; estPnl: number }
    | { kind: 'CLOSE_HEDGE_LOT'; lot: number; estPnl: number }
    | { kind: 'CUT_WORST'; order: ExtendedOrderItem | null; matchHedge: boolean }
    | { kind: 'CUT_TICKET'; order: ExtendedOrderItem; matchHedge: boolean }
    | {
          kind: 'DIRECTIONAL_UNWIND';
          dir: 'BUY' | 'SELL';
          trimLot: number;
          boosterLot: number;
          newNetLot: number;
          newTp: number;
          enableSl: boolean;
          newSl: number;
          tpPts: number | null;
          tpPrice: number;
          slPts: number | null;
          slPrice: number;
      };

interface HedgeShieldPanelProps {
    currency: string;
    balance: number;
    cyclePnl: number;
    openPos: number;
    hedgeActive: boolean;
    hedgeSide: string;
    hedgeLot: number;
    hedgePnl: number;
    hedgeEntryPx: number;
    hedgeCycleLocked: boolean;
    enableAutoHedge: boolean;
    hedgeDdPercent: number;
    pauseAfterHedge: boolean;
    chart?: SmartChartData | null;
    trendDir?: string;
    trendStrength?: number;
    sending?: boolean;
    isPendingAck?: boolean;
    onUpdateSettings: (enable: boolean, ddPct: number, pauseAfter: boolean) => void;
    onHedgeAction: (payload: Record<string, any>, successMsg: string) => void;
}

export default function HedgeShieldPanel({
    currency,
    balance,
    cyclePnl,
    openPos,
    hedgeActive,
    hedgeSide,
    hedgeLot,
    hedgePnl,
    hedgeEntryPx,
    hedgeCycleLocked,
    enableAutoHedge,
    hedgeDdPercent,
    pauseAfterHedge,
    chart,
    trendDir = 'NONE',
    trendStrength = 0,
    sending = false,
    isPendingAck = false,
    onUpdateSettings,
    onHedgeAction,
}: HedgeShieldPanelProps) {
    const [expanded, setExpanded] = useState(false);
    const [draftEnabled, setDraftEnabled] = useState<boolean>(enableAutoHedge);
    const [draftDd, setDraftDd] = useState<number>(hedgeDdPercent || 15);
    const [draftPauseAfter, setDraftPauseAfter] = useState<boolean>(pauseAfterHedge);
    const [confirmAction, setConfirmAction] = useState<ConfirmHedgeState | null>(null);
    const [customLot, setCustomLot] = useState<string>('0.05');
    const [cutWithMatchHedge, setCutWithMatchHedge] = useState<boolean>(true);
    const [showOrderList, setShowOrderList] = useState<boolean>(false);

    // Directional Unwind (Trim Opposite + Optional Booster + Negative TP / Optional SL)
    const [unwindDir, setUnwindDir] = useState<'BUY' | 'SELL'>(trendDir === 'SELL' ? 'SELL' : 'BUY');
    const [trimLotStr, setTrimLotStr] = useState<string>('0.00');
    const [boosterLotStr, setBoosterLotStr] = useState<string>('0.00');
    const [newTpStr, setNewTpStr] = useState<string>('-600');
    const [enableSl, setEnableSl] = useState<boolean>(false);
    const [newSlStr, setNewSlStr] = useState<string>('-3000');

    useEffect(() => {
        if (hedgeActive && cyclePnl < -100) {
            const suggestedTp = Math.round((cyclePnl * 0.4) / 50) * 50;
            setNewTpStr(String(Math.min(-100, suggestedTp)));
            const suggestedSl = Math.round((cyclePnl - Math.max(600, balance * 0.05)) / 100) * 100;
            setNewSlStr(String(suggestedSl));
            if (hedgeLot > 0 && trimLotStr === '0.00') {
                const half = Math.max(0.01, Math.round(hedgeLot * 0.5 * 100) / 100);
                setTrimLotStr(half.toFixed(2));
            }
        }
    }, [hedgeActive]);

    useEffect(() => {
        setDraftEnabled(enableAutoHedge);
        setDraftDd(hedgeDdPercent || 15);
        setDraftPauseAfter(pauseAfterHedge);
    }, [enableAutoHedge, hedgeDdPercent, pauseAfterHedge]);

    const isSettingsDirty =
        draftEnabled !== enableAutoHedge ||
        Math.round(draftDd) !== Math.round(hedgeDdPercent || 15) ||
        draftPauseAfter !== pauseAfterHedge;

    const isWaitingEa = sending || isPendingAck;
    const isOpen = expanded || hedgeActive || hedgeCycleLocked;
    const digits = chart?.digits ?? 2;
    const ddTriggerMoney = balance > 0 ? -(balance * (hedgeDdPercent / 100)) : 0;
    const draftDdTriggerMoney = balance > 0 ? -(balance * (draftDd / 100)) : 0;
    const currentDdPct = balance > 0 && cyclePnl < 0 ? (Math.abs(cyclePnl) / balance) * 100 : 0;
    const currentBid = chart?.bid ?? 0;

    // Open Grid/Rescue orders sorted from worst losing to best
    const stuckOrders = useMemo(() => {
        const list = ((chart?.orders || []) as ExtendedOrderItem[]).filter(
            (o) => (o.t === 'B' || o.t === 'S') && !o.h
        );
        return [...list].sort((a, b) => (a.u ?? 0) - (b.u ?? 0));
    }, [chart?.orders]);

    const directionalPreview = useMemo(() => {
        const orders = (chart?.orders || []) as ExtendedOrderItem[];
        let totalBuyLot = 0;
        let totalSellLot = 0;
        for (const o of orders) {
            if (o.t === 'B') totalBuyLot += Number(o.l || 0);
            else if (o.t === 'S') totalSellLot += Number(o.l || 0);
        }
        const oppositeLot = unwindDir === 'BUY' ? totalSellLot : totalBuyLot;
        const rawTrim = Math.max(0, parseFloat(trimLotStr) || 0);
        const trimLot = Math.min(oppositeLot, Math.round(rawTrim * 100) / 100);
        const boosterLot = Math.max(0, Math.round((parseFloat(boosterLotStr) || 0) * 100) / 100);
        const curNetSigned = totalBuyLot - totalSellLot;
        const newNetSigned =
            unwindDir === 'BUY'
                ? curNetSigned + trimLot + boosterLot
                : curNetSigned - trimLot - boosterLot;
        const newNetAbs = Math.abs(newNetSigned);
        const pointSize = Math.pow(10, -digits);
        const newTp = parseFloat(newTpStr);
        const validTp = Number.isFinite(newTp) ? newTp : -600;
        const newSl = parseFloat(newSlStr);
        const validSl = Number.isFinite(newSl) ? newSl : -3000;

        // XAUUSD standard/cent: 1.00 lot = 1.00 account currency per point
        const needForTp = validTp - cyclePnl;
        const tpPts = newNetAbs > 0.004 ? Math.round(needForTp / newNetAbs) : null;
        const tpPrice =
            currentBid > 0 && tpPts !== null
                ? newNetSigned >= 0
                    ? currentBid + tpPts * pointSize
                    : currentBid - tpPts * pointSize
                : 0;

        const slLossRoom = cyclePnl - validSl;
        const slPts =
            enableSl && newNetAbs > 0.004 && validSl < cyclePnl
                ? Math.round(slLossRoom / newNetAbs)
                : null;
        const slPrice =
            currentBid > 0 && slPts !== null
                ? newNetSigned >= 0
                    ? currentBid - slPts * pointSize
                    : currentBid + slPts * pointSize
                : 0;

        // Recommended total net lot to hit validTp within ~400 pts
        const targetDistPts = 400;
        const neededTotalNet = needForTp > 0 ? needForTp / targetDistPts : 0;
        const currentShift = Math.abs(newNetSigned) - boosterLot;
        const recBooster = Math.max(0, Math.round(Math.max(0, neededTotalNet - currentShift) * 100) / 100);

        return {
            totalBuyLot,
            totalSellLot,
            oppositeLot,
            trimLot,
            boosterLot,
            newNetSigned,
            newNetAbs,
            validTp,
            validSl,
            tpPts,
            tpPrice,
            slPts,
            slPrice,
            recBooster,
        };
    }, [chart?.orders, unwindDir, trimLotStr, boosterLotStr, newTpStr, enableSl, newSlStr, cyclePnl, currentBid, digits]);

    const fmtMoney = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} ${currency}`;

    return (
        <div
            className={`rounded-xl border transition-all duration-300 ${
                isWaitingEa
                    ? 'border-amber-400/60 bg-amber-500/10 opacity-80 animate-pulse'
                    : hedgeActive
                    ? 'border-fuchsia-500/60 bg-fuchsia-500/10'
                    : hedgeCycleLocked
                    ? 'border-cyan-400/60 bg-cyan-500/10'
                    : 'border-slate-700/70 bg-slate-900/60'
            }`}
        >
            {/* Compact Rectangular Header (Mobile-First Touch Target) */}
            <div
                onClick={() => setExpanded((prev) => !prev)}
                className="w-full text-left p-2.5 sm:p-3 flex flex-wrap items-center justify-between gap-2 cursor-pointer hover:bg-white/[0.02] rounded-xl transition-colors"
            >
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <Shield
                        className={`w-4 h-4 shrink-0 ${
                            hedgeActive
                                ? 'text-fuchsia-400'
                                : hedgeCycleLocked
                                ? 'text-cyan-400'
                                : enableAutoHedge
                                ? 'text-emerald-400'
                                : 'text-slate-500'
                        }`}
                    />
                    <span className="font-bold text-xs sm:text-sm text-slate-100">
                        Hedge Shield
                        <span className="hidden sm:inline text-slate-400 font-normal ml-1">(เกราะกันพอร์ต DD)</span>
                    </span>
                    {hedgeActive ? (
                        <Badge className="bg-fuchsia-500/25 border border-fuchsia-400/60 text-fuchsia-200 font-mono text-[10px]">
                            <Lock className="w-2.5 h-2.5 mr-1" />
                            HEDGED {hedgeSide} {hedgeLot.toFixed(2)} ({hedgePnl >= 0 ? '+' : ''}{hedgePnl.toFixed(1)})
                        </Badge>
                    ) : hedgeCycleLocked ? (
                        <Badge className="bg-cyan-500/25 border border-cyan-400/60 text-cyan-200 font-mono text-[10px]">
                            ปลด Hedge แล้ว • พักรอผู้ใช้สั่งต่อ
                        </Badge>
                    ) : null}
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
                    {isWaitingEa && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                            <RefreshCw className="w-3 h-3 animate-spin" />
                            รอ EA ตอบกลับ...
                        </span>
                    )}
                    {!isWaitingEa && !hedgeActive && !hedgeCycleLocked && (
                        <>
                            {enableAutoHedge && ddTriggerMoney < 0 && (
                                <span className="text-[10px] font-mono text-slate-400 hidden md:inline mr-1">
                                    จุดทำงาน: {ddTriggerMoney.toFixed(0)} {currency} (ตอนนี้ -{currentDdPct.toFixed(1)}%)
                                </span>
                            )}
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setExpanded((prev) => (enableAutoHedge ? !prev : true));
                                }}
                                className={`h-7 px-2.5 font-mono text-[10px] sm:text-[11px] font-bold ${
                                    enableAutoHedge
                                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                        : 'border-cyan-500/45 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                                }`}
                            >
                                {enableAutoHedge ? (
                                    `ON • ล็อกที่ -${hedgeDdPercent}%`
                                ) : (
                                    <>
                                        <SlidersHorizontal className="w-3 h-3 mr-1" />
                                        ตั้งค่า Hedge
                                    </>
                                )}
                            </Button>

                            {openPos > 0 && (
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={sending}
                                    variant="outline"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setConfirmAction({ kind: 'TRIGGER_NOW' });
                                    }}
                                    className="h-7 px-2.5 font-mono text-[10px] sm:text-[11px] font-bold border-amber-500/55 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                                >
                                    <Lock className="w-3 h-3 mr-1" />
                                    Hedge ทันที
                                </Button>
                            )}
                        </>
                    )}
                    <ChevronDown
                        className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-cyan-300' : ''
                        }`}
                    />
                </div>
            </div>

            {/* Waiting for EA ACK Banner */}
            {isWaitingEa && (
                <div className="mx-2.5 sm:mx-3 mb-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 font-mono text-[10px] sm:text-[11px] text-amber-300">
                    <div className="flex items-center gap-1.5">
                        <RefreshCw className="w-3 h-3 animate-spin text-amber-400 shrink-0" />
                        <span className="font-bold">กำลังส่งคำสั่ง & รอ EA ตอบรับ (Sync)...</span>
                    </div>
                </div>
            )}

            {/* Expandable Body */}
            {isOpen && (
                <div className={`px-2.5 sm:px-3 pb-3 pt-2 border-t border-slate-700/50 space-y-3 ${isWaitingEa ? 'pointer-events-none opacity-65' : ''}`}>
                    {/* 1. Draft Auto-Hedge Settings + Explicit Save Confirmation */}
                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-slate-200">1. เปิดใช้งาน Auto Hedge Shield</span>
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={sending}
                                    variant={draftEnabled ? 'default' : 'outline'}
                                    onClick={() => setDraftEnabled((prev) => !prev)}
                                    className={`h-7 px-3 text-xs font-bold ${
                                        draftEnabled
                                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                            : 'border-slate-600 text-slate-300'
                                    }`}
                                >
                                    {draftEnabled ? 'เปิด (ON)' : 'ปิด (OFF)'}
                                </Button>
                            </div>
                            {isSettingsDirty && (
                                <span className="text-[10px] font-mono text-amber-300 bg-amber-500/10 border border-amber-400/40 px-1.5 py-0.5 rounded">
                                    ยังไม่บันทึก
                                </span>
                            )}
                        </div>

                        {/* DD% Preset Pills (Draft only until confirmed) */}
                        <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                                <span className="text-slate-300 font-semibold">
                                    2. หยุด DD ที่ (% ของ Balance): <strong className="text-amber-300">{draftDd}%</strong>
                                    {draftDdTriggerMoney < 0 && (
                                        <span className="text-slate-400 ml-1">({draftDdTriggerMoney.toFixed(0)} {currency})</span>
                                    )}
                                </span>
                            </div>
                            <div className="grid grid-cols-5 gap-1.5">
                                {[10, 15, 20, 25, 30].map((pct) => (
                                    <button
                                        key={`dd-pct-${pct}`}
                                        type="button"
                                        disabled={sending}
                                        onClick={() => setDraftDd(pct)}
                                        className={`h-8 rounded-lg border font-mono text-xs font-bold transition-colors ${
                                            Math.round(draftDd) === pct
                                                ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                                                : 'border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500'
                                        }`}
                                    >
                                        {pct}%
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Post-Hedge Behavior Toggle (Draft only until confirmed) */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                            <span className="text-slate-300">หลังปลด Hedge หมดแล้ว:</span>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    disabled={sending}
                                    onClick={() => setDraftPauseAfter(true)}
                                    className={`px-2.5 py-1 rounded-md border font-bold transition-colors ${
                                        draftPauseAfter
                                            ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                                            : 'border-slate-700 bg-slate-900 text-slate-400'
                                    }`}
                                >
                                    หยุดเทรดก่อน (แนะนำ)
                                </button>
                                <button
                                    type="button"
                                    disabled={sending}
                                    onClick={() => setDraftPauseAfter(false)}
                                    className={`px-2.5 py-1 rounded-md border font-bold transition-colors ${
                                        !draftPauseAfter
                                            ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                                            : 'border-slate-700 bg-slate-900 text-slate-400'
                                    }`}
                                >
                                    ทำงานต่อเลย
                                </button>
                            </div>
                        </div>

                        {/* Confirm / Reset Settings Footer */}
                        <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-slate-800/80">
                            {isSettingsDirty && (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={sending}
                                    onClick={() => {
                                        setDraftEnabled(enableAutoHedge);
                                        setDraftDd(hedgeDdPercent || 15);
                                        setDraftPauseAfter(pauseAfterHedge);
                                    }}
                                    className="h-8 px-2.5 text-xs text-slate-400 hover:text-slate-200"
                                >
                                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                                    รีเซ็ต
                                </Button>
                            )}
                            <Button
                                type="button"
                                size="sm"
                                disabled={sending || !isSettingsDirty}
                                onClick={() => onUpdateSettings(draftEnabled, draftDd, draftPauseAfter)}
                                className={`h-8 px-3.5 text-xs font-bold ${
                                    isSettingsDirty
                                        ? 'bg-gradient-to-r from-cyan-500 to-emerald-500 text-slate-950 hover:opacity-95 shadow-[0_0_12px_rgba(34,211,238,0.3)]'
                                        : 'bg-slate-800 text-slate-400'
                                }`}
                            >
                                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                                ยืนยันการตั้งค่า Hedge
                            </Button>
                        </div>
                    </div>

                    {/* 2. Active Hedge Unwind Panel (shown when Hedge is open) */}
                    {hedgeActive && (
                        <div className="rounded-lg border border-fuchsia-400/45 bg-slate-950/80 p-2.5 sm:p-3 space-y-3">
                            {/* Live Hedge Metrics */}
                            <div className="grid grid-cols-3 gap-2 text-center font-mono">
                                <div className="rounded-lg bg-slate-900/90 border border-slate-800 p-1.5">
                                    <div className="text-[10px] text-slate-400">ฝั่ง Hedge</div>
                                    <div className={`text-xs sm:text-sm font-extrabold ${hedgeSide === 'BUY' ? 'text-sky-300' : 'text-orange-300'}`}>
                                        {hedgeSide} {hedgeLot.toFixed(2)}
                                    </div>
                                    {hedgeEntryPx > 0 && (
                                        <div className="text-[9px] text-slate-500">@ {hedgeEntryPx.toFixed(digits)}</div>
                                    )}
                                </div>
                                <div className="rounded-lg bg-slate-900/90 border border-slate-800 p-1.5">
                                    <div className="text-[10px] text-slate-400">กำไรไม้ Hedge</div>
                                    <div className={`text-xs sm:text-sm font-extrabold ${hedgePnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                        {hedgePnl >= 0 ? '+' : ''}{hedgePnl.toFixed(1)}
                                    </div>
                                    <div className="text-[9px] text-slate-500">{currency}</div>
                                </div>
                                <div className="rounded-lg bg-slate-900/90 border border-slate-800 p-1.5">
                                    <div className="text-[10px] text-slate-400">พอร์ตรวม</div>
                                    <div className={`text-xs sm:text-sm font-extrabold ${cyclePnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                        {cyclePnl >= 0 ? '+' : ''}{cyclePnl.toFixed(0)}
                                    </div>
                                    <div className="text-[9px] text-slate-500">Net Lot ≈ 0</div>
                                </div>
                            </div>

                            {/* Method 0: Directional Unwind Card (Trim Opposite + Optional Booster + Custom TP/SL) */}
                            <div className="rounded-lg border border-indigo-400/45 bg-gradient-to-b from-indigo-950/35 to-slate-950/85 p-2.5 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-indigo-200">
                                        <Compass className="w-3.5 h-3.5 text-indigo-400" />
                                        เลือกทางปลด Hedge (ลดลอตฝั่งตรงข้าม / เพิ่มไม้เสริม + ตั้ง TP ใหม่)
                                    </div>
                                    {(trendDir === 'BUY' || trendDir === 'SELL') && trendStrength > 0 && (
                                        <span className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${
                                            trendDir === 'BUY'
                                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                                : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                                        }`}>
                                            เทรนแนะนำ: {trendDir} ({trendStrength}/5)
                                        </span>
                                    )}
                                </div>

                                {/* 1. Choose Direction */}
                                <div className="grid grid-cols-2 gap-1.5">
                                    <button
                                        type="button"
                                        disabled={sending}
                                        onClick={() => setUnwindDir('BUY')}
                                        className={`h-8 rounded-lg border font-mono text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                            unwindDir === 'BUY'
                                                ? 'border-sky-400 bg-sky-500/25 text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.2)]'
                                                : 'border-slate-700 bg-slate-900/70 text-slate-400 hover:border-slate-500'
                                        }`}
                                    >
                                        <TrendingUp className="w-3.5 h-3.5" />
                                        เลือกทาง BUY (ขึ้น)
                                    </button>
                                    <button
                                        type="button"
                                        disabled={sending}
                                        onClick={() => setUnwindDir('SELL')}
                                        className={`h-8 rounded-lg border font-mono text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                            unwindDir === 'SELL'
                                                ? 'border-orange-400 bg-orange-500/25 text-orange-200 shadow-[0_0_10px_rgba(251,146,60,0.2)]'
                                                : 'border-slate-700 bg-slate-900/70 text-slate-400 hover:border-slate-500'
                                        }`}
                                    >
                                        <TrendingDown className="w-3.5 h-3.5" />
                                        เลือกทาง SELL (ลง)
                                    </button>
                                </div>

                                {/* 2. Trim Opposite + Add Booster */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                                    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 space-y-1.5">
                                        <div className="flex items-center justify-between text-slate-300">
                                            <span>ลดลอตฝั่ง{unwindDir === 'BUY' ? 'SELL' : 'BUY'}:</span>
                                            <span className="text-[10px] text-slate-400">มี {directionalPreview.oppositeLot.toFixed(2)}</span>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                max={directionalPreview.oppositeLot}
                                                value={trimLotStr}
                                                onChange={(e) => setTrimLotStr(e.target.value)}
                                                className="h-7 w-full rounded border border-slate-700 bg-slate-950 px-2 text-xs text-slate-100"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setTrimLotStr((Math.round(directionalPreview.oppositeLot * 0.5 * 100) / 100).toFixed(2))}
                                                className="h-7 px-2 rounded border border-slate-700 bg-slate-800 text-[10px] text-slate-300 hover:text-white shrink-0"
                                            >
                                                50%
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setTrimLotStr(directionalPreview.oppositeLot.toFixed(2))}
                                                className="h-7 px-2 rounded border border-slate-700 bg-slate-800 text-[10px] text-slate-300 hover:text-white shrink-0"
                                            >
                                                100%
                                            </button>
                                        </div>
                                    </div>

                                    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 space-y-1.5">
                                        <div className="flex items-center justify-between text-slate-300">
                                            <span>เพิ่มไม้เสริม {unwindDir}:</span>
                                            <button
                                                type="button"
                                                onClick={() => setBoosterLotStr(directionalPreview.recBooster.toFixed(2))}
                                                className="text-[10px] text-indigo-300 hover:text-indigo-200 underline"
                                                title="แนะนำลอตเพิ่มเพื่อให้ถึง TP ใน ~400 จุด"
                                            >
                                                แนะนำ ({directionalPreview.recBooster.toFixed(2)})
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={boosterLotStr}
                                                onChange={(e) => setBoosterLotStr(e.target.value)}
                                                className="h-7 w-full rounded border border-slate-700 bg-slate-950 px-2 text-xs text-slate-100"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setBoosterLotStr('0.00')}
                                                className="h-7 px-2 rounded border border-slate-700 bg-slate-800 text-[10px] text-slate-300 hover:text-white shrink-0"
                                            >
                                                0
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* 3. New TP & Optional SL */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                                    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 space-y-1">
                                        <div className="flex items-center justify-between text-slate-300">
                                            <span>เป้า TP ใหม่ ({currency}):</span>
                                            <span className="text-[10px] text-slate-400">ใส่ลบได้</span>
                                        </div>
                                        <input
                                            type="number"
                                            step="50"
                                            value={newTpStr}
                                            onChange={(e) => setNewTpStr(e.target.value)}
                                            className="h-7 w-full rounded border border-slate-700 bg-slate-950 px-2 text-xs text-emerald-300 font-bold"
                                        />
                                    </div>

                                    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 space-y-1">
                                        <div className="flex items-center justify-between text-slate-300">
                                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={enableSl}
                                                    onChange={(e) => setEnableSl(e.target.checked)}
                                                    className="rounded border-slate-600 bg-slate-950"
                                                />
                                                <span>ตั้ง SL กันพอร์ต ({currency})</span>
                                            </label>
                                        </div>
                                        {enableSl ? (
                                            <input
                                                type="number"
                                                step="100"
                                                value={newSlStr}
                                                onChange={(e) => setNewSlStr(e.target.value)}
                                                className="h-7 w-full rounded border border-rose-500/40 bg-slate-950 px-2 text-xs text-rose-300 font-bold"
                                            />
                                        ) : (
                                            <div className="h-7 flex items-center px-2 rounded border border-slate-800 bg-slate-950/60 text-[10px] text-slate-400">
                                                ไม่ตั้ง SL — รอลุ้นต่อได้
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* 4. Live Calculation Preview */}
                                <div className="rounded-lg border border-indigo-500/30 bg-slate-950/90 p-2 font-mono text-[10px] sm:text-[11px] space-y-1">
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-400">Net Lot ใหม่หลังปรับ:</span>
                                        <span className={`font-bold ${
                                            directionalPreview.newNetSigned > 0.004
                                                ? 'text-sky-300'
                                                : directionalPreview.newNetSigned < -0.004
                                                ? 'text-orange-300'
                                                : 'text-slate-400'
                                        }`}>
                                            {directionalPreview.newNetSigned > 0.004
                                                ? `+${directionalPreview.newNetAbs.toFixed(2)} BUY`
                                                : directionalPreview.newNetSigned < -0.004
                                                ? `+${directionalPreview.newNetAbs.toFixed(2)} SELL`
                                                : '0.00 (ยังสมดุล)'}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-400">จุดปิด TP ({directionalPreview.validTp >= 0 ? '+' : ''}{directionalPreview.validTp}):</span>
                                        <span className="font-bold text-emerald-300">
                                            {directionalPreview.tpPts !== null && directionalPreview.tpPrice > 0
                                                ? `@ ${directionalPreview.tpPrice.toFixed(digits)} (${directionalPreview.tpPts >= 0 ? '+' : ''}${directionalPreview.tpPts} จุด)`
                                                : 'ต้องเพิ่ม Net Lot ก่อน'}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-400">จุดชน SL:</span>
                                        {!enableSl ? (
                                            <span className="text-slate-400">ไม่ตั้ง SL (รอลุ้นต่อ)</span>
                                        ) : directionalPreview.slPts !== null && directionalPreview.slPrice > 0 ? (
                                            <span className={`font-bold ${directionalPreview.slPts < 250 ? 'text-rose-400' : 'text-amber-300'}`}>
                                                @ {directionalPreview.slPrice.toFixed(digits)} (ทนได้ {directionalPreview.slPts} จุด)
                                            </span>
                                        ) : (
                                            <span className="text-rose-400">ค่า SL ต้องต่ำกว่า PnL ปัจจุบัน</span>
                                        )}
                                    </div>
                                    {enableSl && directionalPreview.slPts !== null && directionalPreview.slPts < 250 && (
                                        <div className="text-[10px] text-rose-400 pt-0.5 flex items-center gap-1">
                                            <AlertTriangle className="w-3 h-3 shrink-0" />
                                            ระยะทน SL แคบกว่า 250 จุด เสี่ยงโดนสวิงกิน SL เร็ว แนะนำลดลอตหรือขยาย SL ครับ
                                        </div>
                                    )}
                                </div>

                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={sending || (directionalPreview.trimLot <= 0 && directionalPreview.boosterLot <= 0)}
                                    onClick={() =>
                                        setConfirmAction({
                                            kind: 'DIRECTIONAL_UNWIND',
                                            dir: unwindDir,
                                            trimLot: directionalPreview.trimLot,
                                            boosterLot: directionalPreview.boosterLot,
                                            newNetLot: directionalPreview.newNetSigned,
                                            newTp: directionalPreview.validTp,
                                            enableSl,
                                            newSl: directionalPreview.validSl,
                                            tpPts: directionalPreview.tpPts,
                                            tpPrice: directionalPreview.tpPrice,
                                            slPts: directionalPreview.slPts,
                                            slPrice: directionalPreview.slPrice,
                                        })
                                    }
                                    className="w-full h-8 font-bold text-xs bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 hover:opacity-95"
                                >
                                    <Compass className="w-3.5 h-3.5 mr-1.5" />
                                    ยืนยันเลือกทาง {unwindDir} & ตั้ง TP ใหม่
                                </Button>
                            </div>

                            {/* Method A: Partial / Full Close Hedge */}
                            <div className="space-y-1.5">
                                <div className="text-[11px] font-bold text-slate-200 flex items-center gap-1">
                                    <Unlock className="w-3.5 h-3.5 text-cyan-300" />
                                    วิธีที่ 1: ทยอยปิดไม้ Hedge (เก็บกำไร / ปลดล็อก)
                                </div>
                                <div className="grid grid-cols-3 gap-1.5">
                                    {[25, 50, 100].map((pct) => (
                                        <Button
                                            key={`close-h-${pct}`}
                                            type="button"
                                            size="sm"
                                            disabled={sending}
                                            variant="outline"
                                            onClick={() => {
                                                const estLot = Math.max(0.01, Math.round(hedgeLot * (pct / 100) * 100) / 100);
                                                const ratio = hedgeLot > 0 ? Math.min(1, estLot / hedgeLot) : pct / 100;
                                                setConfirmAction({
                                                    kind: 'CLOSE_HEDGE_PCT',
                                                    pct,
                                                    estLot: Math.min(hedgeLot, estLot),
                                                    estPnl: hedgePnl * ratio,
                                                });
                                            }}
                                            className="h-9 text-xs font-bold border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
                                        >
                                            ปิด {pct}%
                                        </Button>
                                    ))}
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0.01"
                                        max={hedgeLot}
                                        value={customLot}
                                        onChange={(e) => setCustomLot(e.target.value)}
                                        className="h-9 w-24 rounded-lg border border-slate-700 bg-slate-900 px-2 font-mono text-xs text-white"
                                        placeholder="Lot"
                                    />
                                    <Button
                                        type="button"
                                        size="sm"
                                        disabled={sending}
                                        variant="outline"
                                        onClick={() => {
                                            const rawLot = parseFloat(customLot) || 0;
                                            if (rawLot <= 0) return;
                                            const lot = Math.min(hedgeLot, rawLot);
                                            const ratio = hedgeLot > 0 ? Math.min(1, lot / hedgeLot) : 1;
                                            setConfirmAction({
                                                kind: 'CLOSE_HEDGE_LOT',
                                                lot,
                                                estPnl: hedgePnl * ratio,
                                            });
                                        }}
                                        className="h-9 flex-1 text-xs font-bold border-slate-600 text-slate-200"
                                    >
                                        ปิดตาม Lot ที่ระบุ
                                    </Button>
                                </div>
                            </div>

                            {/* Method B: Cut Stuck Order(s) */}
                            <div className="space-y-2 pt-2 border-t border-slate-800">
                                <div className="flex flex-wrap items-center justify-between gap-1">
                                    <span className="text-[11px] font-bold text-slate-200 flex items-center gap-1">
                                        <Scissors className="w-3.5 h-3.5 text-amber-300" />
                                        วิธีที่ 2: ตัดไม้ที่ค้างอยู่ (ใช้กำไร Hedge หักล้าง)
                                    </span>
                                    <label className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={cutWithMatchHedge}
                                            onChange={(e) => setCutWithMatchHedge(e.target.checked)}
                                            className="rounded border-slate-600"
                                        />
                                        ปิด Hedge ตาม Lot ไม้นั้นด้วย
                                    </label>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    <Button
                                        type="button"
                                        size="sm"
                                        disabled={sending}
                                        variant="outline"
                                        onClick={() =>
                                            setConfirmAction({
                                                kind: 'CUT_WORST',
                                                order: stuckOrders[0] || null,
                                                matchHedge: cutWithMatchHedge,
                                            })
                                        }
                                        className="h-9 text-xs font-bold border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                                    >
                                        ตัดไม้ที่ติดลบหนักที่สุด
                                    </Button>
                                    <Button
                                        type="button"
                                        size="sm"
                                        disabled={sending}
                                        variant="outline"
                                        onClick={() => setShowOrderList((p) => !p)}
                                        className="h-9 text-xs font-bold border-slate-600 text-slate-200"
                                    >
                                        {showOrderList ? 'ซ่อนรายการไม้ค้าง' : `เลือกตัดเองทีละไม้ (${stuckOrders.length})`}
                                    </Button>
                                </div>

                                {showOrderList && stuckOrders.length > 0 && (
                                    <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                                        {stuckOrders.map((ord, idx) => {
                                            const pnl = ord.u ?? 0;
                                            return (
                                                <div
                                                    key={`stuck-${ord.tk || idx}`}
                                                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 text-[11px] font-mono"
                                                >
                                                    <div className="min-w-0 flex items-center gap-2">
                                                        <span className={`font-bold ${ord.t === 'B' ? 'text-sky-300' : 'text-orange-300'}`}>
                                                            {ord.t === 'B' ? 'BUY' : 'SELL'} {ord.l.toFixed(2)}
                                                        </span>
                                                        <span className="text-slate-400">@ {ord.p.toFixed(digits)}</span>
                                                        <span className={pnl >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                                                            {fmtMoney(pnl)}
                                                        </span>
                                                    </div>
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        disabled={sending || !ord.tk}
                                                        variant="outline"
                                                        onClick={() =>
                                                            setConfirmAction({
                                                                kind: 'CUT_TICKET',
                                                                order: ord,
                                                                matchHedge: cutWithMatchHedge,
                                                            })
                                                        }
                                                        className="h-7 px-2 text-[10px] border-rose-500/40 text-rose-200 hover:bg-rose-500/20 shrink-0"
                                                    >
                                                        ตัดไม้นี้
                                                    </Button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Method C: Close All Basket + Hedge */}
                            <div className="pt-2 border-t border-slate-800">
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={sending}
                                    variant="destructive"
                                    onClick={() => setConfirmAction({ kind: 'CLOSE_ALL_BASKET' })}
                                    className="w-full h-9 text-xs font-bold"
                                >
                                    <AlertTriangle className="w-3.5 h-3.5 mr-1.5" />
                                    วิธีที่ 3: ปิดรวบทั้งหมดทันที ({cyclePnl >= 0 ? '+' : ''}{cyclePnl.toFixed(1)} {currency})
                                </Button>
                            </div>
                        </div>
                    )}

                    {/* 3. Post-Hedge Pause Banner (after Hedge is completely unwound) */}
                    {!hedgeActive && hedgeCycleLocked && (
                        <div className="rounded-lg border border-cyan-400/50 bg-cyan-500/15 p-3 space-y-2.5">
                            <div className="flex items-start gap-2 text-xs text-cyan-100">
                                <CheckCircle2 className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                                <div>
                                    <div className="font-bold">ปลด Hedge ครบแล้ว — ระบบกำลังหยุดเปิดไม้ใหม่ชั่วคราว</div>
                                    <div className="text-[11px] text-cyan-200/80">
                                        เลือกเปิดให้ EA กลับมาเทรดต่อบนกริดเดิม หรือปิดรวบทั้งหมดเพื่อเริ่มรอบใหม่ได้เลยครับ
                                    </div>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={sending}
                                    onClick={() => setConfirmAction({ kind: 'RESUME_TRADING' })}
                                    className="h-9 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white"
                                >
                                    <Play className="w-3.5 h-3.5 mr-1.5" />
                                    เปิดระบบเทรดต่อ (Resume)
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={sending}
                                    variant="destructive"
                                    onClick={() => setConfirmAction({ kind: 'CLOSE_ALL_BASKET' })}
                                    className="h-9 text-xs font-bold"
                                >
                                    ปิดรวบทั้งหมดเริ่มรอบใหม่
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Unified Confirmation Modal for All Critical Hedge & Unwind Actions */}
            <Dialog open={confirmAction !== null} onOpenChange={(open) => !open && setConfirmAction(null)}>
                {confirmAction && (() => {
                    const kind = confirmAction.kind;
                    const isDanger = kind === 'CLOSE_ALL_BASKET';
                    const isResume = kind === 'RESUME_TRADING';
                    const isCloseHedge = kind === 'CLOSE_HEDGE_PCT' || kind === 'CLOSE_HEDGE_LOT';
                    const isCut = kind === 'CUT_WORST' || kind === 'CUT_TICKET';

                    const cutOrder = isCut ? confirmAction.order : null;
                    const cutMatch = isCut ? confirmAction.matchHedge : false;
                    const matchHedgeLot = cutOrder && cutMatch ? Math.min(hedgeLot, cutOrder.l) : 0;
                    const matchHedgeRatio = hedgeLot > 0 ? Math.min(1, matchHedgeLot / hedgeLot) : 0;
                    const matchHedgePnl = hedgePnl * matchHedgeRatio;

                    return (
                        <DialogContent
                            className={`bg-[#060b16] text-slate-100 max-w-sm w-[94vw] p-4 rounded-2xl ${
                                isDanger
                                    ? 'border border-rose-500/50 shadow-[0_0_40px_rgba(244,63,94,0.2)]'
                                    : isResume
                                    ? 'border border-emerald-500/50 shadow-[0_0_40px_rgba(16,185,129,0.2)]'
                                    : isCloseHedge
                                    ? 'border border-cyan-500/50 shadow-[0_0_40px_rgba(6,182,212,0.2)]'
                                    : 'border border-amber-500/40 shadow-[0_0_40px_rgba(245,158,11,0.2)]'
                            }`}
                        >
                            <DialogHeader>
                                <DialogTitle
                                    className={`flex items-center gap-2 font-mono text-sm ${
                                        isDanger
                                            ? 'text-rose-300'
                                            : isResume
                                            ? 'text-emerald-300'
                                            : isCloseHedge
                                            ? 'text-cyan-300'
                                            : 'text-amber-300'
                                    }`}
                                >
                                    {isDanger ? (
                                        <AlertTriangle className="w-4 h-4 shrink-0" />
                                    ) : isResume ? (
                                        <Play className="w-4 h-4 shrink-0" />
                                    ) : isCloseHedge ? (
                                        <Unlock className="w-4 h-4 shrink-0" />
                                    ) : isCut ? (
                                        <Scissors className="w-4 h-4 shrink-0" />
                                    ) : (
                                        <Lock className="w-4 h-4 shrink-0" />
                                    )}
                                    {kind === 'CLOSE_ALL_BASKET'
                                        ? 'ยืนยันปิดรวบทั้งหมดเริ่มรอบใหม่'
                                        : kind === 'RESUME_TRADING'
                                        ? 'ยืนยันเปิดระบบเทรดต่อ (Resume)'
                                        : kind === 'CLOSE_HEDGE_PCT'
                                        ? `ยืนยันปิดไม้ Hedge ${confirmAction.pct}%`
                                        : kind === 'CLOSE_HEDGE_LOT'
                                        ? `ยืนยันปิดไม้ Hedge ${confirmAction.lot.toFixed(2)} Lot`
                                        : kind === 'CUT_WORST'
                                        ? 'ยืนยันตัดไม้ที่ติดลบหนักที่สุด'
                                        : kind === 'CUT_TICKET'
                                        ? `ยืนยันตัดไม้ #${confirmAction.order.tk}`
                                        : kind === 'DIRECTIONAL_UNWIND'
                                        ? `ยืนยันเลือกทาง ${confirmAction.dir} ปลด Hedge`
                                        : 'ยืนยันสั่งล็อก Hedge ทันที'}
                                </DialogTitle>
                                <DialogDescription className="text-xs text-slate-300">
                                    {kind === 'CLOSE_ALL_BASKET'
                                        ? 'ระบบจะปิดออเดอร์ที่เปิดอยู่ทั้งหมดทันทีตามราคาตลาดปัจจุบัน รับรู้กำไร/ขาดทุนจริงของรอบ แล้วเริ่มรอบใหม่'
                                        : kind === 'RESUME_TRADING'
                                        ? 'ระบบจะปลดล็อกสถานะพักและกลับมาเปิด/บริหารไม้กริดต่อจากจุดปัจจุบัน (หาก DD ยังเกินเกณฑ์ Auto Hedge ระบบอาจเข้า Hedge ใหม่ได้)'
                                        : isCloseHedge
                                        ? 'ปิดทำกำไร/ลดขนาดไม้ Hedge บางส่วนหรือทั้งหมด (ความสมดุล Net Lot จะเปลี่ยนตาม Lot ที่ปิด)'
                                        : isCut
                                        ? 'ตัดปิดไม้ที่ติดลบออกจากกริดเพื่อลดภาระพอร์ต'
                                        : kind === 'DIRECTIONAL_UNWIND'
                                        ? `ระบบจะปรับพอร์ตให้วิ่งฝั่ง ${confirmAction.dir} (ลดฝั่งตรงข้าม ${confirmAction.trimLot.toFixed(2)} lot${confirmAction.boosterLot > 0 ? `, เพิ่มไม้ ${confirmAction.boosterLot.toFixed(2)} lot` : ''}) พร้อมตั้ง TP ใหม่ที่ ${confirmAction.newTp} ${currency}${confirmAction.enableSl ? ` และ SL ที่ ${confirmAction.newSl} ${currency}` : ' (ไม่ตั้ง SL)'}`
                                        : 'ระบบจะเปิดไม้ Hedge ทันทีเพื่อล็อก Net Lot ให้สมดุล (≈ 0) และหยุดความเสี่ยงชั่วคราว'}
                                </DialogDescription>
                            </DialogHeader>

                            {/* Market & PnL Snapshot */}
                            <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-2.5 font-mono text-center">
                                <div>
                                    <div className="text-[10px] text-slate-400">ราคาปัจจุบัน</div>
                                    <div className="text-sm font-extrabold text-cyan-300 tabular-nums mt-0.5">
                                        {currentBid > 0 ? currentBid.toFixed(digits) : '--'}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[10px] text-slate-400">PnL พอร์ตรวม</div>
                                    <div
                                        className={`text-sm font-extrabold tabular-nums mt-0.5 ${
                                            cyclePnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                        }`}
                                    >
                                        {cyclePnl >= 0 ? '+' : ''}
                                        {cyclePnl.toFixed(2)} {currency}
                                    </div>
                                </div>
                            </div>

                            {/* Action-Specific Breakdown */}
                            {isCloseHedge && (() => {
                                const closeLot = kind === 'CLOSE_HEDGE_PCT' ? confirmAction.estLot : confirmAction.lot;
                                const closePnl = confirmAction.estPnl;
                                const remainLot = Math.max(0, hedgeLot - closeLot);
                                return (
                                    <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-2.5 space-y-1.5 font-mono text-[11px]">
                                        <div className="flex justify-between">
                                            <span className="text-slate-400">ไม้ Hedge ที่จะปิด:</span>
                                            <strong className={hedgeSide === 'BUY' ? 'text-sky-300' : 'text-orange-300'}>
                                                {hedgeSide} {closeLot.toFixed(2)} lot
                                            </strong>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-400">กำไร/ขาดทุนส่วนที่ปิด (~):</span>
                                            <strong className={closePnl >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                                                {fmtMoney(closePnl)}
                                            </strong>
                                        </div>
                                        <div className="flex justify-between pt-1 border-t border-cyan-500/20">
                                            <span className="text-slate-400">Hedge คงเหลือหลังปิด:</span>
                                            <strong className="text-slate-100">{remainLot.toFixed(2)} lot</strong>
                                        </div>
                                    </div>
                                );
                            })()}

                            {isCut && cutOrder && (
                                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 space-y-1.5 font-mono text-[11px]">
                                    <div className="flex justify-between">
                                        <span className="text-slate-400">ไม้ค้างที่จะตัด:</span>
                                        <strong className={cutOrder.t === 'B' ? 'text-sky-300' : 'text-orange-300'}>
                                            {cutOrder.t === 'B' ? 'BUY' : 'SELL'} {cutOrder.l.toFixed(2)} lot @ {cutOrder.p.toFixed(digits)}
                                        </strong>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-slate-400">PnL ของไม้นี้:</span>
                                        <strong className={(cutOrder.u ?? 0) >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                                            {fmtMoney(cutOrder.u ?? 0)}
                                        </strong>
                                    </div>
                                    <div className="flex justify-between pt-1 border-t border-amber-500/20">
                                        <span className="text-slate-400">ไม้ Hedge คู่กัน:</span>
                                        <strong className={cutMatch ? 'text-cyan-200' : 'text-slate-400'}>
                                            {cutMatch
                                                ? `ปิด ${hedgeSide} ${matchHedgeLot.toFixed(2)} lot (${fmtMoney(matchHedgePnl)})`
                                                : 'ไม่ปิด Hedge (ตัดเฉพาะไม้ค้าง)'}
                                        </strong>
                                    </div>
                                </div>
                            )}

                            {(kind === 'TRIGGER_NOW' || kind === 'RESUME_TRADING' || kind === 'CLOSE_ALL_BASKET') && (
                                <div className="text-[11px] font-mono text-slate-400 text-center">
                                    ไม้ที่เปิดอยู่ตอนนี้: <strong className="text-slate-200">{openPos} ไม้</strong>
                                </div>
                            )}

                            <DialogFooter className="flex-row gap-2 sm:justify-end mt-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setConfirmAction(null)}
                                    className="flex-1 sm:flex-none border-slate-700 text-slate-300 text-xs"
                                >
                                    ยกเลิก
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={sending}
                                    onClick={() => {
                                        if (kind === 'CLOSE_ALL_BASKET') {
                                            onHedgeAction(
                                                { hedge_action: 'CLOSE_ALL_BASKET' },
                                                'สั่งปิดรวบทั้งหมดเพื่อเริ่มรอบใหม่แล้ว'
                                            );
                                        } else if (kind === 'RESUME_TRADING') {
                                            onHedgeAction(
                                                { hedge_action: 'RESUME_TRADING' },
                                                'เปิดระบบกลับมาเทรดต่อเรียบร้อยแล้ว'
                                            );
                                        } else if (kind === 'TRIGGER_NOW') {
                                            onHedgeAction(
                                                { hedge_action: 'TRIGGER_NOW' },
                                                'สั่งล็อก Hedge Shield ทันทีแล้ว (Net Lot = 0)'
                                            );
                                        } else if (kind === 'CLOSE_HEDGE_PCT') {
                                            onHedgeAction(
                                                { hedge_action: 'CLOSE_HEDGE_PARTIAL', hedge_action_pct: confirmAction.pct },
                                                `สั่งปิดไม้ Hedge ${confirmAction.pct}% แล้ว`
                                            );
                                        } else if (kind === 'CLOSE_HEDGE_LOT') {
                                            onHedgeAction(
                                                { hedge_action: 'CLOSE_HEDGE_PARTIAL', hedge_action_lot: confirmAction.lot },
                                                `สั่งปิด Hedge จำนวน ${confirmAction.lot.toFixed(2)} lot แล้ว`
                                            );
                                        } else if (kind === 'CUT_WORST') {
                                            onHedgeAction(
                                                {
                                                    hedge_action: 'CUT_STUCK_ORDER',
                                                    hedge_action_ticket: 0,
                                                    hedge_close_match: confirmAction.matchHedge,
                                                },
                                                'สั่งตัดไม้ที่ติดลบหนักที่สุดแล้ว'
                                            );
                                        } else if (kind === 'CUT_TICKET') {
                                            onHedgeAction(
                                                {
                                                    hedge_action: 'CUT_STUCK_ORDER',
                                                    hedge_action_ticket: confirmAction.order.tk,
                                                    hedge_close_match: confirmAction.matchHedge,
                                                },
                                                `สั่งตัดไม้ #${confirmAction.order.tk} (${confirmAction.order.l.toFixed(2)} lot) แล้ว`
                                            );
                                        } else if (kind === 'DIRECTIONAL_UNWIND') {
                                            onHedgeAction(
                                                {
                                                    hedge_action: 'DIRECTIONAL_UNWIND',
                                                    hedge_unwind_dir: confirmAction.dir,
                                                    hedge_action_lot: confirmAction.trimLot,
                                                    hedge_booster_lot: confirmAction.boosterLot,
                                                    target_profit: confirmAction.newTp,
                                                    freeze_stop_loss: confirmAction.enableSl ? confirmAction.newSl : 0,
                                                    exit_override_active: true,
                                                },
                                                `เลือกทาง ${confirmAction.dir} ปลด Hedge แล้ว (TP ใหม่: ${confirmAction.newTp} ${currency})`
                                            );
                                        }
                                        setConfirmAction(null);
                                    }}
                                    className={`flex-1 sm:flex-none font-bold text-xs ${
                                        isDanger
                                            ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                            : isResume
                                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                            : isCloseHedge
                                            ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                                            : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                    }`}
                                >
                                    {isDanger ? (
                                        <>
                                            <AlertTriangle className="w-3.5 h-3.5 mr-1" />
                                            ยืนยันปิดรวบทั้งหมด
                                        </>
                                    ) : isResume ? (
                                        <>
                                            <Play className="w-3.5 h-3.5 mr-1" />
                                            ยืนยันเปิดเทรดต่อ
                                        </>
                                    ) : isCloseHedge ? (
                                        <>
                                            <Unlock className="w-3.5 h-3.5 mr-1" />
                                            ยืนยันปิด Hedge
                                        </>
                                    ) : isCut ? (
                                        <>
                                            <Scissors className="w-3.5 h-3.5 mr-1" />
                                            ยืนยันตัดไม้นี้
                                        </>
                                    ) : (
                                        <>
                                            <Lock className="w-3.5 h-3.5 mr-1" />
                                            ยืนยัน Hedge ทันที
                                        </>
                                    )}
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    );
                })()}
            </Dialog>
        </div>
    );
}
