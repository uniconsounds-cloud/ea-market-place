'use client';

import React from 'react';
import { Shield, Lock, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { SmartChartData } from '@/components/smart-vortex-chart';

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
    onUpdateSettings?: (enable: boolean, ddPct: number, pauseAfter: boolean) => void;
    onHedgeAction?: (payload: Record<string, any>, successMsg: string) => void;
}

export default function HedgeShieldPanel({
    currency,
    balance,
    cyclePnl,
    hedgeActive,
    hedgeSide,
    hedgeLot,
    hedgePnl,
    hedgeEntryPx,
    hedgeCycleLocked,
    enableAutoHedge,
    hedgeDdPercent,
    chart,
    sending = false,
    isPendingAck = false,
}: HedgeShieldPanelProps) {
    const isWaitingEa = sending || isPendingAck;
    const digits = chart?.digits ?? 2;
    const ddTriggerMoney = balance > 0 ? -(balance * (hedgeDdPercent / 100)) : 0;
    const currentDdPct = balance > 0 && cyclePnl < 0 ? (Math.abs(cyclePnl) / balance) * 100 : 0;

    return (
        <div
            className={`rounded-xl border transition-all duration-300 ${
                isWaitingEa
                    ? 'border-amber-400/60 bg-amber-500/10 opacity-85 animate-pulse'
                    : hedgeActive
                    ? 'border-fuchsia-500/60 bg-fuchsia-500/10'
                    : hedgeCycleLocked
                    ? 'border-cyan-400/60 bg-cyan-500/10'
                    : 'border-slate-700/70 bg-slate-900/60'
            }`}
        >
            <div className="w-full px-2.5 py-2 sm:px-3 sm:py-2.5 flex flex-wrap items-center justify-between gap-2">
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
                    </span>

                    {hedgeActive ? (
                        <Badge className="bg-fuchsia-500/25 border border-fuchsia-400/60 text-fuchsia-200 font-mono text-[10px]">
                            <Lock className="w-2.5 h-2.5 mr-1" />
                            HEDGED {hedgeSide} {hedgeLot.toFixed(2)} ({hedgePnl >= 0 ? '+' : ''}{hedgePnl.toFixed(1)})
                            {hedgeEntryPx > 0 ? ` @ ${hedgeEntryPx.toFixed(digits)}` : ''}
                        </Badge>
                    ) : hedgeCycleLocked ? (
                        <Badge className="bg-cyan-500/25 border border-cyan-400/60 text-cyan-200 font-mono text-[10px]">
                            ปลด Hedge แล้ว • พักรอคำสั่ง
                        </Badge>
                    ) : enableAutoHedge ? (
                        <Badge className="bg-emerald-500/15 border border-emerald-500/45 text-emerald-300 font-mono text-[10px]">
                            ON • ล็อกที่ -{hedgeDdPercent}%
                        </Badge>
                    ) : (
                        <Badge className="bg-slate-800 border border-slate-700 text-slate-400 font-mono text-[10px]">
                            OFF
                        </Badge>
                    )}
                </div>

                <div className="flex items-center gap-2 shrink-0 ml-auto font-mono text-[10px] sm:text-[11px]">
                    {isWaitingEa ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 font-bold text-amber-300">
                            <RefreshCw className="w-3 h-3 animate-spin" />
                            รอ EA ตอบกลับ...
                        </span>
                    ) : hedgeActive ? (
                        <span className="text-fuchsia-200 font-bold">
                            พอร์ตรวม:{' '}
                            <span className={cyclePnl >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                                {cyclePnl >= 0 ? '+' : ''}{cyclePnl.toFixed(0)} {currency}
                            </span>
                            <span className="text-slate-400 font-normal ml-1.5">• Net Lot ≈ 0</span>
                        </span>
                    ) : enableAutoHedge && ddTriggerMoney < 0 ? (
                        <span className="text-slate-400">
                            จุดทำงาน: <strong className="text-slate-200">{ddTriggerMoney.toFixed(0)} {currency}</strong>{' '}
                            <span>(ตอนนี้ -{currentDdPct.toFixed(1)}%)</span>
                        </span>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
