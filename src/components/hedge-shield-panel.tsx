'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Shield, Lock, Unlock, Scissors, Play, CheckCircle2, AlertTriangle, ChevronDown, RefreshCw, SlidersHorizontal, RotateCcw } from 'lucide-react';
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
    sending = false,
    isPendingAck = false,
    onUpdateSettings,
    onHedgeAction,
}: HedgeShieldPanelProps) {
    const [expanded, setExpanded] = useState(false);
    const [draftEnabled, setDraftEnabled] = useState<boolean>(enableAutoHedge);
    const [draftDd, setDraftDd] = useState<number>(hedgeDdPercent || 15);
    const [draftPauseAfter, setDraftPauseAfter] = useState<boolean>(pauseAfterHedge);
    const [confirmAction, setConfirmAction] = useState<'TRIGGER_NOW' | 'RESUME_TRADING' | 'CLOSE_ALL_BASKET' | null>(null);
    const [customLot, setCustomLot] = useState<string>('0.05');
    const [cutWithMatchHedge, setCutWithMatchHedge] = useState<boolean>(true);
    const [showOrderList, setShowOrderList] = useState<boolean>(false);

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

    const fmtMoney = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} ${currency}`;

    return (
        <div
            className={`rounded-xl border transition-all duration-300 ${
                isWaitingEa
                    ? 'border-amber-400/60 bg-amber-500/10 opacity-80 animate-pulse'
                    : hedgeActive
                    ? 'border-amber-400/60 bg-amber-500/10'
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
                                ? 'text-amber-400'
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
                        <Badge className="bg-amber-500/25 border border-amber-400/60 text-amber-200 font-mono text-[10px]">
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
                                        setConfirmAction('TRIGGER_NOW');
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
                        <div className="rounded-lg border border-amber-400/40 bg-slate-950/80 p-2.5 sm:p-3 space-y-3">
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
                                            onClick={() =>
                                                onHedgeAction(
                                                    { hedge_action: 'CLOSE_HEDGE_PARTIAL', hedge_action_pct: pct },
                                                    `สั่งปิดไม้ Hedge ${pct}% แล้ว`
                                                )
                                            }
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
                                            const lotVal = parseFloat(customLot) || 0;
                                            if (lotVal <= 0) return;
                                            onHedgeAction(
                                                { hedge_action: 'CLOSE_HEDGE_PARTIAL', hedge_action_lot: lotVal },
                                                `สั่งปิด Hedge จำนวน ${lotVal.toFixed(2)} lot แล้ว`
                                            );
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
                                            onHedgeAction(
                                                {
                                                    hedge_action: 'CUT_STUCK_ORDER',
                                                    hedge_action_ticket: 0,
                                                    hedge_close_match: cutWithMatchHedge,
                                                },
                                                'สั่งตัดไม้ที่ติดลบหนักที่สุดแล้ว'
                                            )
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
                                                            onHedgeAction(
                                                                {
                                                                    hedge_action: 'CUT_STUCK_ORDER',
                                                                    hedge_action_ticket: ord.tk,
                                                                    hedge_close_match: cutWithMatchHedge,
                                                                },
                                                                `สั่งตัดไม้ #${ord.tk} (${ord.l.toFixed(2)} lot) แล้ว`
                                                            )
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
                                    onClick={() => setConfirmAction('CLOSE_ALL_BASKET')}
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
                                    onClick={() => setConfirmAction('RESUME_TRADING')}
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
                                    onClick={() => setConfirmAction('CLOSE_ALL_BASKET')}
                                    className="h-9 text-xs font-bold"
                                >
                                    ปิดรวบทั้งหมดเริ่มรอบใหม่
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Unified Confirmation Modal for Critical Hedge Actions */}
            <Dialog open={confirmAction !== null} onOpenChange={(open) => !open && setConfirmAction(null)}>
                <DialogContent
                    className={`bg-[#060b16] text-slate-100 max-w-sm w-[94vw] p-4 rounded-2xl ${
                        confirmAction === 'CLOSE_ALL_BASKET'
                            ? 'border border-rose-500/50 shadow-[0_0_40px_rgba(244,63,94,0.2)]'
                            : confirmAction === 'RESUME_TRADING'
                            ? 'border border-emerald-500/50 shadow-[0_0_40px_rgba(16,185,129,0.2)]'
                            : 'border border-amber-500/40 shadow-[0_0_40px_rgba(245,158,11,0.2)]'
                    }`}
                >
                    <DialogHeader>
                        <DialogTitle
                            className={`flex items-center gap-2 font-mono text-sm ${
                                confirmAction === 'CLOSE_ALL_BASKET'
                                    ? 'text-rose-300'
                                    : confirmAction === 'RESUME_TRADING'
                                    ? 'text-emerald-300'
                                    : 'text-amber-300'
                            }`}
                        >
                            {confirmAction === 'CLOSE_ALL_BASKET' ? (
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                            ) : confirmAction === 'RESUME_TRADING' ? (
                                <Play className="w-4 h-4 shrink-0" />
                            ) : (
                                <Lock className="w-4 h-4 shrink-0" />
                            )}
                            {confirmAction === 'CLOSE_ALL_BASKET'
                                ? 'ยืนยันปิดรวบทั้งหมดเริ่มรอบใหม่'
                                : confirmAction === 'RESUME_TRADING'
                                ? 'ยืนยันเปิดระบบเทรดต่อ (Resume)'
                                : 'ยืนยันสั่งล็อก Hedge ทันที'}
                        </DialogTitle>
                        <DialogDescription className="text-xs text-slate-300">
                            {confirmAction === 'CLOSE_ALL_BASKET'
                                ? 'ระบบจะปิดออเดอร์ที่เปิดอยู่ทั้งหมดทันทีตามราคาตลาดปัจจุบัน รับรู้กำไร/ขาดทุนจริงของรอบ แล้วเริ่มรอบใหม่'
                                : confirmAction === 'RESUME_TRADING'
                                ? 'ระบบจะปลดล็อกสถานะพักและกลับมาเปิด/บริหารไม้กริดต่อจากจุดปัจจุบัน (หาก DD ยังเกินเกณฑ์ Auto Hedge ระบบอาจเข้า Hedge ใหม่ได้)'
                                : 'ระบบจะเปิดไม้ Hedge ทันทีเพื่อล็อก Net Lot ให้สมดุล (≈ 0) และหยุดความเสี่ยงชั่วคราว'}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3 font-mono text-center my-1">
                        <div>
                            <div className="text-[10px] text-slate-400">ราคาปัจจุบัน</div>
                            <div className="text-sm font-extrabold text-cyan-300 tabular-nums mt-0.5">
                                {currentBid > 0 ? currentBid.toFixed(digits) : '--'}
                            </div>
                        </div>
                        <div>
                            <div className="text-[10px] text-slate-400">PnL ปัจจุบัน</div>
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

                    <div className="text-[11px] font-mono text-slate-400 text-center">
                        ไม้ที่เปิดอยู่ตอนนี้: <strong className="text-slate-200">{openPos} ไม้</strong>
                    </div>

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
                                if (confirmAction === 'CLOSE_ALL_BASKET') {
                                    onHedgeAction(
                                        { hedge_action: 'CLOSE_ALL_BASKET' },
                                        'สั่งปิดรวบทั้งหมดเพื่อเริ่มรอบใหม่แล้ว'
                                    );
                                } else if (confirmAction === 'RESUME_TRADING') {
                                    onHedgeAction(
                                        { hedge_action: 'RESUME_TRADING' },
                                        'เปิดระบบกลับมาเทรดต่อเรียบร้อยแล้ว'
                                    );
                                } else if (confirmAction === 'TRIGGER_NOW') {
                                    onHedgeAction(
                                        { hedge_action: 'TRIGGER_NOW' },
                                        'สั่งล็อก Hedge Shield ทันทีแล้ว (Net Lot = 0)'
                                    );
                                }
                                setConfirmAction(null);
                            }}
                            className={`flex-1 sm:flex-none font-bold text-xs ${
                                confirmAction === 'CLOSE_ALL_BASKET'
                                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                    : confirmAction === 'RESUME_TRADING'
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                            }`}
                        >
                            {confirmAction === 'CLOSE_ALL_BASKET' ? (
                                <>
                                    <AlertTriangle className="w-3.5 h-3.5 mr-1" />
                                    ยืนยันปิดรวบทั้งหมด
                                </>
                            ) : confirmAction === 'RESUME_TRADING' ? (
                                <>
                                    <Play className="w-3.5 h-3.5 mr-1" />
                                    ยืนยันเปิดเทรดต่อ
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
            </Dialog>
        </div>
    );
}
