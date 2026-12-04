'use client';

import React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Activity,
    AlertTriangle,
    ArrowRight,
    Bot,
    CheckCircle2,
    Hand,
    Lock,
    PauseCircle,
    PlayCircle,
    ShieldAlert,
    Snowflake,
    Sparkles,
} from 'lucide-react';

export interface UnwindStateData {
    state: 'NORMAL' | 'FREEZE' | 'RESCUE' | 'HEDGE_LOCKED' | 'AUTO_UNWIND' | string;
    auto_unwind_enabled: boolean;
    strategy: 'NONE' | 'UNWIND_WITH_TREND' | 'PAIR_CUT_HEDGE' | string;
    user_hedge_dd: number;
    effective_hedge_dd: number;
    hedge_dd_reason: 'BASE' | 'RC_HEADROOM' | 'HARD_CAP' | string;
    current_dd: number;
    grid_buy_count: number;
    grid_sell_count: number;
    grid_buy_lot: number;
    grid_sell_lot: number;
    rc_count: number;
    rc_lot: number;
    rc_pnl: number;
    hdg_count: number;
    hdg_lot: number;
    hdg_pnl: number;
    net_lot: number;
    realized_cycle_pnl: number;
    floating_pnl: number;
    basket_net_pnl: number;
    target_profit: number;
    steps_done: number;
    stage_cap_pct?: number;
    dd_guard_pct?: number;
    harvest_count?: number;
    harvest_armed?: boolean;
    relock_price: number;
    cooldown_sec: number;
    next_action: string;
    signals?: {
        trend_dir: 'BUY' | 'SELL' | 'NONE' | string;
        buy_w: number;
        sell_w: number;
        total_w: number;
        atr_pts: number;
        spread_pts: number;
    };
}

export interface CascadeTfItem {
    tf: string;
    dir: 'UP' | 'DOWN' | 'NEUTRAL' | string;
    up: number;
    down: number;
}

export interface CascadeStateData {
    enabled: boolean;
    up_count: number;
    down_count: number;
    m15_aligned: 'UP' | 'DOWN' | 'NONE' | string;
    wave_stage: 'IDLE' | 'EARLY' | 'MID' | 'FULL' | string;
    dom_dir: 'BUY' | 'SELL' | 'NONE' | string;
    sr5_dir: 'UP' | 'DOWN' | 'NONE' | string;
    sr15_dir: 'UP' | 'DOWN' | 'NONE' | string;
    tfs: CascadeTfItem[];
    radar?: {
        sr_zone: 'CLEAR' | 'AT_RES' | 'AT_SUP' | string;
        res_px: number;
        sup_px: number;
        compression: boolean;
        vol_climax: boolean;
        sweep: 'NONE' | 'BEAR' | 'BULL' | string;
    };
}

interface CycleStateCardProps {
    currency: string;
    unwindState?: UnwindStateData | null;
    cascade?: CascadeStateData | null;
    autoUnwindEnabled: boolean;
    frozenSide?: string;
    protectionFrozen?: boolean;
    hedgeActive?: boolean;
    openBuy: number;
    openSell: number;
    cyclePnl: number;
    targetProfit: number;
    userHedgeDdPct: number;
    voteScorePct?: number;
    votePassPct?: number;
    sending?: boolean;
    isPendingAck?: boolean;
    onToggleAutoUnwind: (nextEnabled: boolean) => void;
}

const STATE_STEPS = [
    { key: 'NORMAL', label: 'ปกติ', short: 'NORMAL' },
    { key: 'FREEZE', label: 'Freeze', short: 'FREEZE' },
    { key: 'RESCUE', label: 'Rescue (RC)', short: 'RESCUE' },
    { key: 'HEDGE_LOCKED', label: 'Hedge Lock', short: 'HEDGE' },
    { key: 'AUTO_UNWIND', label: 'ปลด Hedge', short: 'UNWIND' },
] as const;

function fmtMoney(val: number, currency: string) {
    const sign = val > 0 ? '+' : val < 0 ? '-' : '';
    return `${sign}${Math.abs(val).toFixed(2)} ${currency}`;
}

export default function CycleStateCard({
    currency,
    unwindState,
    cascade,
    autoUnwindEnabled,
    frozenSide = 'NONE',
    protectionFrozen = false,
    hedgeActive = false,
    openBuy,
    openSell,
    cyclePnl,
    targetProfit,
    userHedgeDdPct,
    voteScorePct = 0,
    votePassPct = 70,
    sending = false,
    isPendingAck = false,
    onToggleAutoUnwind,
}: CycleStateCardProps) {
    // Fallback derivation if EA has not yet pushed unwind_state (backward-compatible)
    const activeState = unwindState?.state
        ? unwindState.state
        : hedgeActive
        ? 'HEDGE_LOCKED'
        : protectionFrozen
        ? 'FREEZE'
        : 'NORMAL';

    const effAutoOn = unwindState ? unwindState.auto_unwind_enabled : autoUnwindEnabled;
    const effHedgeDD = unwindState?.effective_hedge_dd ?? userHedgeDdPct;
    const baseUserDD = unwindState?.user_hedge_dd ?? userHedgeDdPct;
    const ddReason = unwindState?.hedge_dd_reason ?? 'BASE';
    const currDD = unwindState?.current_dd ?? 0;

    const sig = unwindState?.signals;
    const trendDir = sig?.trend_dir ?? 'NONE';
    const buyW = sig?.buy_w ?? 0;
    const sellW = sig?.sell_w ?? 0;
    const totalW = sig?.total_w ?? 5;
    const atrPts = sig?.atr_pts ?? 0;
    const spreadPts = sig?.spread_pts ?? 0;

    const stateMeta: Record<string, { title: string; badgeCls: string; borderCls: string; icon: React.ReactNode }> = {
        NORMAL: {
            title: 'ทำงานปกติ (Normal Grid)',
            badgeCls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
            borderCls: 'border-emerald-500/25',
            icon: <Activity className="w-4 h-4 text-emerald-400" />,
        },
        FREEZE: {
            title: `State Freeze (${frozenSide !== 'NONE' ? `ล็อกฝั่ง ${frozenSide}` : 'ล็อกฝั่งตรงข้าม'})`,
            badgeCls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
            borderCls: 'border-amber-500/35',
            icon: <Snowflake className="w-4 h-4 text-amber-400" />,
        },
        RESCUE: {
            title: 'State Rescue (ออกไม้ RC ช่วยพอร์ต)',
            badgeCls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
            borderCls: 'border-cyan-500/35',
            icon: <Sparkles className="w-4 h-4 text-cyan-400" />,
        },
        HEDGE_LOCKED: {
            title: 'State Hedge Lock (ล็อกพอร์ต 1:1)',
            badgeCls: 'bg-purple-500/15 text-purple-300 border-purple-500/40',
            borderCls: 'border-purple-500/40',
            icon: <Lock className="w-4 h-4 text-purple-400" />,
        },
        AUTO_UNWIND: {
            title: 'State ปลด Hedge อัตโนมัติ (Auto-Unwind)',
            badgeCls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50',
            borderCls: 'border-emerald-400/45',
            icon: <Bot className="w-4 h-4 text-emerald-300 animate-pulse" />,
        },
    };

    const meta = stateMeta[activeState] || stateMeta.NORMAL;
    const activeIdx = Math.max(0, STATE_STEPS.findIndex((s) => s.key === activeState));
    const isHedgedPhase = activeState === 'HEDGE_LOCKED' || activeState === 'AUTO_UNWIND' || hedgeActive;

    return (
        <div className={`rounded-2xl bg-[#0b101b]/95 border ${meta.borderCls} p-4 shadow-lg space-y-3`}>
            {/* Header + Auto-Unwind Master Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-slate-800/80 border border-slate-700/70">
                        {meta.icon}
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h3 className="text-sm font-bold text-slate-100">Cycle State & Auto-Unwind</h3>
                            <Badge variant="outline" className={`text-[10px] font-mono px-2 py-0.5 ${meta.badgeCls}`}>
                                {meta.title}
                            </Badge>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                            ติดตามสถานะรอบแบบเรียลไทม์ พร้อมระบบคำนวณจุด Hedge ยืดหยุ่นและปลด Hedge อัตโนมัติ
                        </p>
                    </div>
                </div>

                {/* Auto-Unwind Switch Button (Visible at all times, prominent when Hedged) */}
                <div className="flex items-center gap-2">
                    <Button
                        type="button"
                        size="sm"
                        disabled={sending || isPendingAck}
                        onClick={() => onToggleAutoUnwind(!effAutoOn)}
                        className={`h-8 px-3 text-xs font-semibold rounded-lg border transition-all ${
                            effAutoOn
                                ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border-emerald-500/50'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-600/70'
                        }`}
                    >
                        {effAutoOn ? (
                            <>
                                <PlayCircle className="w-3.5 h-3.5 mr-1.5 text-emerald-400" />
                                แก้ Hedge อัตโนมัติ: เปิด (AUTO)
                            </>
                        ) : (
                            <>
                                <Hand className="w-3.5 h-3.5 mr-1.5 text-amber-400" />
                                แก้ Hedge เอง: ปิดอัตโนมัติ (MANUAL)
                            </>
                        )}
                    </Button>
                </div>
            </div>

            {/* 5-State Progress Stepper */}
            <div className="grid grid-cols-5 gap-1.5">
                {STATE_STEPS.map((st, idx) => {
                    const isCurrent = idx === activeIdx;
                    const isPast = idx < activeIdx;
                    return (
                        <div
                            key={st.key}
                            className={`rounded-lg px-2 py-1.5 border text-center transition-all ${
                                isCurrent
                                    ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.15)]'
                                    : isPast
                                    ? 'bg-slate-800/70 border-slate-700 text-slate-300'
                                    : 'bg-slate-900/50 border-slate-800/80 text-slate-500'
                            }`}
                        >
                            <div className="text-[10px] font-mono font-bold tracking-wider">{st.short}</div>
                            <div className="text-[10px] truncate">{st.label}</div>
                        </div>
                    );
                })}
            </div>

            {/* Persistent Dynamic Hedge Gate Bar (Visible in ALL states) */}
            <div className="rounded-xl bg-slate-900/85 border border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1.5 text-slate-300">
                        <ShieldAlert className="w-3.5 h-3.5 text-purple-400" />
                        <span className="text-slate-400">Hedge ตั้งไว้:</span>
                        <b className="text-slate-100">{baseUserDD.toFixed(1)}%</b>
                    </span>
                    <span className="text-slate-600">→</span>
                    <span className="inline-flex items-center gap-1.5">
                        <span className="text-slate-400">ระบบคำนวณจริง:</span>
                        <b className="text-purple-300">{effHedgeDD.toFixed(1)}%</b>
                        {ddReason === 'RC_HEADROOM' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                                เผื่อระยะ RC (+{Math.max(0, effHedgeDD - baseUserDD).toFixed(1)}%)
                            </span>
                        )}
                        {ddReason === 'HARD_CAP' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                ชน Safety Cap
                            </span>
                        )}
                        {ddReason === 'BASE' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                                ตามค่าที่ตั้ง
                            </span>
                        )}
                    </span>
                </div>
                <div className="flex items-center gap-2">
                    <span className="text-slate-400">DD ปัจจุบัน:</span>
                    <b className={currDD >= effHedgeDD ? 'text-rose-400' : 'text-amber-300'}>
                        {currDD.toFixed(2)}%
                    </b>
                    <span className="text-[10px] text-slate-400">
                        {isHedgedPhase
                            ? '(ล็อก Hedge แล้ว)'
                            : `(เหลืออีก ${Math.max(0, effHedgeDD - currDD).toFixed(2)}%)`}
                    </span>
                </div>
            </div>

            {/* 5-TF Domino Cascade + SR Breakout Trigger Strip (v2.08+) */}
            {cascade && Array.isArray(cascade.tfs) && cascade.tfs.length > 0 && (
                <div className="rounded-xl bg-slate-900/90 border border-slate-800/90 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                        <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-200">5-TF Domino Cascade</span>
                            <Badge
                                variant="outline"
                                className={`text-[10px] px-1.5 py-0 ${
                                    cascade.dom_dir === 'BUY'
                                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                        : cascade.dom_dir === 'SELL'
                                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                                        : 'border-slate-700 bg-slate-800/70 text-slate-400'
                                }`}
                            >
                                {cascade.wave_stage === 'FULL'
                                    ? `FULL (${cascade.dom_dir} ${Math.max(cascade.up_count, cascade.down_count)}/5)`
                                    : cascade.wave_stage === 'MID'
                                    ? `MID M1→M15 (${cascade.dom_dir})`
                                    : cascade.wave_stage === 'EARLY'
                                    ? 'EARLY (M1-M5)'
                                    : 'IDLE (0-1/5)'}
                            </Badge>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <span
                                className={`text-[10px] px-1.5 py-0.5 rounded border ${
                                    cascade.sr5_dir === 'UP'
                                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                        : cascade.sr5_dir === 'DOWN'
                                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                                        : 'border-slate-800 bg-slate-950/60 text-slate-500'
                                }`}
                            >
                                SR5:{cascade.sr5_dir === 'UP' ? '▲' : cascade.sr5_dir === 'DOWN' ? '▼' : '•'}
                            </span>
                            <span
                                className={`text-[10px] px-1.5 py-0.5 rounded border ${
                                    cascade.sr15_dir === 'UP'
                                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                        : cascade.sr15_dir === 'DOWN'
                                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                                        : 'border-slate-800 bg-slate-950/60 text-slate-500'
                                }`}
                            >
                                SR15:{cascade.sr15_dir === 'UP' ? '▲' : cascade.sr15_dir === 'DOWN' ? '▼' : '•'}
                            </span>
                        </div>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5 font-mono">
                        {cascade.tfs.map((item) => {
                            const isUp = item.dir === 'UP';
                            const isDn = item.dir === 'DOWN';
                            return (
                                <div
                                    key={item.tf}
                                    className={`rounded-lg px-2 py-1 border text-center ${
                                        isUp
                                            ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                                            : isDn
                                            ? 'bg-rose-500/15 border-rose-500/45 text-rose-200'
                                            : 'bg-slate-950/70 border-slate-800 text-slate-500'
                                    }`}
                                >
                                    <div className="text-[10px] font-bold">{item.tf}</div>
                                    <div className="text-[11px] font-extrabold leading-tight">
                                        {isUp ? '▲ UP' : isDn ? '▼ DN' : '•'}
                                    </div>
                                    <div className="text-[9px] opacity-75">
                                        {isUp ? `${item.up}/3` : isDn ? `${item.down}/3` : '0'}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    {cascade.radar && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-800/70 text-[10px] font-mono">
                            <span className="text-slate-400">เรดาร์ M30/H1:</span>
                            <span
                                className={`px-1.5 py-0.5 rounded border ${
                                    cascade.radar.sr_zone === 'AT_RES'
                                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                                        : cascade.radar.sr_zone === 'AT_SUP'
                                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                        : 'border-slate-800 bg-slate-950/60 text-slate-400'
                                }`}
                            >
                                {cascade.radar.sr_zone === 'AT_RES'
                                    ? `ชนแนวต้าน ${cascade.radar.res_px.toFixed(2)}`
                                    : cascade.radar.sr_zone === 'AT_SUP'
                                    ? `ชนแนวรับ ${cascade.radar.sup_px.toFixed(2)}`
                                    : 'ทางโล่ง (CLEAR)'}
                            </span>
                            {cascade.radar.compression && (
                                <span className="px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/15 text-amber-300">
                                    Sideway บีบตัว
                                </span>
                            )}
                            {cascade.radar.vol_climax && (
                                <span className="px-1.5 py-0.5 rounded border border-cyan-500/40 bg-cyan-500/15 text-cyan-300">
                                    Volume Climax
                                </span>
                            )}
                            {cascade.radar.sweep !== 'NONE' && (
                                <span className="px-1.5 py-0.5 rounded border border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300">
                                    Sweep {cascade.radar.sweep}
                                </span>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Prominent Banner when Hedge is Active */}
            {isHedgedPhase && (
                <div
                    className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                        effAutoOn
                            ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                            : 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                    }`}
                >
                    <div className="flex items-center gap-2 text-xs">
                        {effAutoOn ? (
                            <Bot className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                            <PauseCircle className="w-4 h-4 text-amber-400 shrink-0" />
                        )}
                        <span>
                            {effAutoOn
                                ? 'ระบบกำลังเตรียม/ดำเนินการปลด Hedge แบบอัตโนมัติ (กดปุ่มด้านขวาเพื่อหยุดและไปคุมเองใน Model A)'
                                : 'ปิดการปลด Hedge อัตโนมัติอยู่ — พอร์ตจะคงล็อก 1:1 ไว้ให้คุณจัดการเองใน Model A'}
                        </span>
                    </div>
                    <Button
                        type="button"
                        size="sm"
                        disabled={sending || isPendingAck}
                        onClick={() => onToggleAutoUnwind(!effAutoOn)}
                        className={`h-7 px-2.5 text-[11px] font-bold rounded-md ${
                            effAutoOn
                                ? 'bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-500/50'
                                : 'bg-emerald-500/25 hover:bg-emerald-500/40 text-emerald-200 border border-emerald-500/50'
                        }`}
                    >
                        {effAutoOn ? 'หยุดแก้อัตโนมัติ (คุมเอง)' : 'เปิดแก้ Hedge อัตโนมัติ'}
                    </Button>
                </div>
            )}

            {/* State-Specific Details */}
            {activeState === 'NORMAL' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                    <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                        <div className="text-[10px] text-slate-400">จำนวนไม้เปิด</div>
                        <div className="text-slate-100 font-bold mt-0.5">
                            B:{unwindState?.grid_buy_count ?? openBuy} / S:{unwindState?.grid_sell_count ?? openSell}
                        </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                        <div className="text-[10px] text-slate-400">Net Lot</div>
                        <div className="text-cyan-300 font-bold mt-0.5">
                            {(unwindState?.net_lot ?? 0) >= 0 ? '+' : ''}
                            {(unwindState?.net_lot ?? 0).toFixed(2)} L
                        </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                        <div className="text-[10px] text-slate-400">Cycle PnL / เป้า</div>
                        <div className={`font-bold mt-0.5 ${cyclePnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {cyclePnl.toFixed(2)} / {targetProfit.toFixed(0)} {currency}
                        </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                        <div className="text-[10px] text-slate-400">DD ปัจจุบัน / Hedge</div>
                        <div className="text-slate-200 font-bold mt-0.5">
                            {currDD.toFixed(1)}% / {effHedgeDD.toFixed(1)}%
                        </div>
                    </div>
                </div>
            )}

            {activeState === 'FREEZE' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono">
                    <div className="rounded-lg bg-slate-900/80 border border-amber-500/25 p-2.5">
                        <div className="text-[10px] text-amber-300/80">ฝั่งที่โดน Freeze</div>
                        <div className="text-amber-200 font-bold mt-0.5">
                            {frozenSide} (B:{unwindState?.grid_buy_lot.toFixed(2) ?? '-'} / S:{unwindState?.grid_sell_lot.toFixed(2) ?? '-'})
                        </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                        <div className="text-[10px] text-slate-400">รอสัญญาณ Vote ออกไม้ RC</div>
                        <div className="text-cyan-300 font-bold mt-0.5">
                            {voteScorePct.toFixed(0)}% / {votePassPct.toFixed(0)}%
                        </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                        <div className="text-[10px] text-slate-400">จุดเข้า Hedge (Dynamic)</div>
                        <div className="text-slate-100 font-bold mt-0.5">
                            {effHedgeDD.toFixed(1)}% {ddReason !== 'BASE' ? `(ตั้งไว้ ${baseUserDD.toFixed(1)}%)` : ''}
                        </div>
                    </div>
                </div>
            )}

            {activeState === 'RESCUE' && (
                <div className="space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                        <div className="rounded-lg bg-slate-900/80 border border-cyan-500/30 p-2.5">
                            <div className="text-[10px] text-cyan-300/80">ไม้ RC ที่เปิดอยู่</div>
                            <div className="text-cyan-200 font-bold mt-0.5">
                                {unwindState?.rc_count ?? 0} ไม้ ({(unwindState?.rc_lot ?? 0).toFixed(2)} L)
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                            <div className="text-[10px] text-slate-400">กำไร/ขาดทุน RC</div>
                            <div className={`font-bold mt-0.5 ${(unwindState?.rc_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {fmtMoney(unwindState?.rc_pnl ?? 0, currency)}
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                            <div className="text-[10px] text-slate-400">DD ปัจจุบัน</div>
                            <div className="text-amber-300 font-bold mt-0.5">{currDD.toFixed(2)}%</div>
                        </div>
                        <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                            <div className="text-[10px] text-slate-400">จุดเข้า Hedge จริงรอบนี้</div>
                            <div className="text-purple-300 font-bold mt-0.5">{effHedgeDD.toFixed(1)}%</div>
                        </div>
                    </div>
                    {ddReason !== 'BASE' && (
                        <div className="flex items-center gap-2 text-[11px] rounded-lg bg-cyan-950/40 border border-cyan-500/30 px-3 py-1.5 text-cyan-200">
                            <ShieldAlert className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <span>
                                ค่า Hedge ที่ตั้งไว้: <b>{baseUserDD.toFixed(1)}%</b> → ระบบขยับจุดเข้า Hedge รอบนี้เป็น{' '}
                                <b>{effHedgeDD.toFixed(1)}%</b> ({ddReason === 'RC_HEADROOM' ? 'เผื่อระยะให้ไม้ RC ทำงาน' : 'ชนเพดาน Safety Cap'})
                            </span>
                        </div>
                    )}
                </div>
            )}

            {isHedgedPhase && (
                <div className="space-y-2.5">
                    {/* Basket & Hedge Summary */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                        <div className="rounded-lg bg-slate-900/80 border border-purple-500/30 p-2.5">
                            <div className="text-[10px] text-purple-300/80">ไม้ Hedge (HDG)</div>
                            <div className="text-purple-200 font-bold mt-0.5">
                                {unwindState?.hdg_count ?? 1} ไม้ ({(unwindState?.hdg_lot ?? 0).toFixed(2)} L)
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                            <div className="text-[10px] text-slate-400">Net Lot คงเหลือ</div>
                            <div className="text-cyan-300 font-bold mt-0.5">
                                {(unwindState?.net_lot ?? 0) >= 0 ? '+' : ''}
                                {(unwindState?.net_lot ?? 0).toFixed(2)} L
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                            <div className="text-[10px] text-slate-400">ปิดเก็บแล้ว (Realized)</div>
                            <div className={`font-bold mt-0.5 ${(unwindState?.realized_cycle_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {fmtMoney(unwindState?.realized_cycle_pnl ?? 0, currency)}
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
                            <div className="text-[10px] text-slate-400">รวมทั้งรอบ (Net / เป้า)</div>
                            <div className={`font-bold mt-0.5 ${(unwindState?.basket_net_pnl ?? cyclePnl) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {(unwindState?.basket_net_pnl ?? cyclePnl).toFixed(1)} / {(unwindState?.target_profit ?? targetProfit).toFixed(0)} {currency}
                            </div>
                        </div>
                    </div>

                    {/* Signal Checklist & Next Action Preview */}
                    <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                                <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />
                                <span>สัญญาณและเงื่อนไขปลด Hedge</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] font-mono">
                                <Badge variant="outline" className="border-slate-700 text-slate-300">
                                    Trend: {trendDir} (B:{buyW} / S:{sellW} จาก {totalW})
                                </Badge>
                                <Badge variant="outline" className="border-slate-700 text-slate-300">
                                    ATR: {atrPts.toFixed(0)}pt | Spread: {spreadPts}pt
                                </Badge>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                            <div className="rounded-lg bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5">
                                <span className="text-slate-400">กลยุทธ์: </span>
                                <span className="text-cyan-300 font-semibold">
                                    {unwindState?.strategy === 'HEDGE_HARVEST'
                                        ? `เก็บเกี่ยวกำไร Hedge (${unwindState?.harvest_count ?? 0}/2)`
                                        : unwindState?.strategy === 'UNWIND_WINNER' || unwindState?.strategy === 'UNWIND_WITH_TREND'
                                        ? 'ทยอยปิดฝั่งกำไร (Unwind Winner)'
                                        : 'คงล็อก 0.00 รอจังหวะ'}
                                </span>
                            </div>
                            <div className="rounded-lg bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5">
                                <span className="text-slate-400">ปลด / เพดาน: </span>
                                <span className="text-emerald-300 font-semibold">
                                    {unwindState?.steps_done ?? 0} ขั้น (Cap {unwindState?.stage_cap_pct ?? 50}%)
                                </span>
                            </div>
                            <div className="rounded-lg bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5">
                                <span className="text-slate-400">Trailing Re-Lock: </span>
                                <span className="text-rose-300 font-semibold">
                                    {(unwindState?.relock_price ?? 0) > 0 ? unwindState?.relock_price.toFixed(2) : '-'}
                                </span>
                            </div>
                            <div className="rounded-lg bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5">
                                <span className="text-slate-400">DD Guard 2-Tier: </span>
                                <span className="text-amber-300 font-semibold">
                                    +{(unwindState?.dd_guard_pct ?? 1.5).toFixed(1)}%
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 rounded-lg bg-cyan-950/30 border border-cyan-500/25 px-3 py-2 text-xs text-cyan-200">
                            <ArrowRight className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <span>
                                <b>ขั้นต่อไป:</b> {unwindState?.next_action || 'รอรับข้อมูลสัญญาณจาก EA...'}
                            </span>
                            {(unwindState?.cooldown_sec ?? 0) > 0 && (
                                <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-amber-300 font-mono">
                                    <AlertTriangle className="w-3 h-3" /> Cooldown {unwindState?.cooldown_sec}s
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
