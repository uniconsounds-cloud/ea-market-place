'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from '@/components/ui/dialog';
import RoundHistoryBar, { RoundHistoryTuple } from '@/components/round-history-bar';
import { cn } from '@/lib/utils';
import { getGoldSessionRemainingPct, isGoldMarketOpen } from '@/lib/gold-market';
import { toast } from 'sonner';
import {
    Activity,
    AlertTriangle,
    Calendar,
    CheckCircle2,
    ChevronDown,
    Clock,
    Loader2,
    Lock,
    Pause,
    Play,
    RefreshCw,
    Rocket,
    ShieldAlert,
    Sliders,
    Unlock,
    Wifi,
    WifiOff,
    Zap,
} from 'lucide-react';

export interface RippleLegItem {
    leg: number;
    side: 'BUY' | 'SELL' | 'MIXED' | 'NONE';
    orders: number;
    profit: number;
}

export interface RippleActiveConfig {
    paused?: boolean;
    lot_size?: number;
    total_distance_pts?: number;
    spacing_mode?: number;
    profit_start?: number;
    profit_lock_start?: number;
    profit_trail_step?: number;
    close_by_side?: boolean;
    close_by_basket?: boolean;
    close_by_leg_sets?: boolean;
    close_pos_leg1?: boolean;
    rescue_sl_usd?: number;
    rescue_timeout_min?: number;
    trim_gate_mode?: number;
    early_start_usd?: number;
    early_stop_usd?: number;
    emerg_start_usd?: number;
    emerg_stop_usd?: number;
}

export type RipplePresetId = 'SAFE_STANDARD' | 'ULTRA_SAFE' | 'TURBO_MAX' | 'NEWS_GUARD' | 'CUSTOM';

export interface ScheduledPresetInfo {
    preset: 'TURBO_MAX' | 'NEWS_GUARD';
    start_at: string;
    end_at: string | null;
    duration_min: number | null;
    started: boolean;
    revert_config?: Partial<RippleActiveConfig>;
}

export interface RippleMarketRegimeWindow {
    adr: number;
    span: number;
    net: number;
    br: number;
    flips: number;
    n?: number;
}

export interface RippleMarketRegime {
    d7: RippleMarketRegimeWindow;
    d30: RippleMarketRegimeWindow;
    closes?: number[];
}

export interface RippleEAState {
    ea_type?: string;
    port_number: string;
    ea_name?: string;
    ea_version?: string;
    symbol?: string;
    currency?: string;
    balance: number;
    equity: number;
    margin_level?: number;
    bid?: number;
    ask?: number;
    open_buy: number;
    open_sell: number;
    open_pos: number;
    buy_profit: number;
    sell_profit: number;
    total_profit: number;
    current_leg: number;
    max_legs: number;
    active_side: string;
    active_leg_orders: number;
    buy_anchor: number;
    sell_anchor: number;
    profit_bank: number;
    fc_count?: number;
    fc_sum?: number;
    fc_win_spent?: number;
    fc_win_budget?: number;
    rescue_sl_streak: number;
    rescue_drain_usd: number;
    rescue_profit?: number;
    rescue_sl_eff?: number;
    rescue_tp_start?: number;
    early_active: boolean;
    early_signals: number;
    early_s1?: boolean;
    early_s2?: boolean;
    early_s3?: boolean;
    early_s4?: boolean;
    emerg_active: boolean;
    paused: boolean;
    last_ack_seq: number;
    sync_interval_sec?: number;
    legs?: RippleLegItem[];
    round_history?: RoundHistoryTuple[] | null;
    daily_pnl?: [number, number, number][] | null;
    hourly_pnl?: [number, number, number][] | null;
    active_config?: RippleActiveConfig;
    open_orders?: [string, number, number][];
    market_regime?: RippleMarketRegime | null;
    last_ping?: string;
}

interface RippleSciFiDashboardProps {
    port: string;
    onChangePort?: () => void;
    onDetectedState?: (state: RippleEAState | null) => void;
}

const SPACING_MODES = [
    { value: 0, label: '0: Geometric (Halving)' },
    { value: 1, label: '1: Exponential (e^-kx)' },
    { value: 2, label: '2: Linear Decay' },
    { value: 3, label: '3: Harmonic (1/n)' },
    { value: 4, label: '4: Fibonacci Reverse' },
];

function compareVersions(a: string, b: string): number {
    const pa = String(a || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const va = pa[i] || 0;
        const vb = pb[i] || 0;
        if (va > vb) return 1;
        if (va < vb) return -1;
    }
    return 0;
}

export default function RippleSciFiDashboard({
    port,
    onChangePort,
    onDetectedState,
}: RippleSciFiDashboardProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const ripplesRef = useRef<Array<{ r: number; alpha: number; color: string }>>([]);
    const prevOrdersRef = useRef<number>(-1);

    const [isOnline, setIsOnline] = useState(false);
    const [eaState, setEaState] = useState<RippleEAState | null>(null);
    const eaStateRef = useRef<RippleEAState | null>(null);
    useEffect(() => {
        eaStateRef.current = eaState;
    }, [eaState]);
    const [lastCmd, setLastCmd] = useState<any>(null);
    const [latestVersion, setLatestVersion] = useState<string>('1.12');
    const [regimeWindow, setRegimeWindow] = useState<'d7' | 'd30'>('d30');
    const [regimeExpanded, setRegimeExpanded] = useState<boolean>(false);
    const [hoveredVuOrder, setHoveredVuOrder] = useState<{ side: string; price: number; leg: number } | null>(null);
    const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
    const [minBalanceInfo, setMinBalanceInfo] = useState<{ min: number; acc: number; tolPct: number }>({ min: 0, acc: 0, tolPct: 25 });
    const [clockNow, setClockNow] = useState<Date>(() => new Date());
    const [liveJitter, setLiveJitter] = useState<{ buy: number; sell: number }>({ buy: 0, sell: 0 });
    const [activeDrawer, setActiveDrawer] = useState<'control' | 'preset' | 'setting' | null>(null);
    const [confirmAction, setConfirmAction] = useState<'PAUSE' | 'RESUME' | 'CLOSE_BUY' | 'CLOSE_SELL' | 'CLOSE_ALL' | null>(null);
    const [saving, setSaving] = useState(false);
    const [formInit, setFormInit] = useState(false);
    const [legViewMode, setLegViewMode] = useState<'chart' | 'table'>('chart');
    const [hoveredLeg, setHoveredLeg] = useState<number | null>(null);

    // Preset & Customize UI states
    const [selectedPresetDraft, setSelectedPresetDraft] = useState<'SAFE_STANDARD' | 'ULTRA_SAFE' | 'TURBO_MAX' | 'NEWS_GUARD'>('SAFE_STANDARD');
    const [presetTimingMode, setPresetTimingMode] = useState<'now' | 'schedule'>('now');
    const [presetDurationMin, setPresetDurationMin] = useState<number>(60); // 0 = unlimited (TURBO_MAX when balance >= 30,000)
    const [presetStartLocal, setPresetStartLocal] = useState<string>(() => {
        const d = new Date(Date.now() + 15 * 60000);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    });
    const [confirmPresetDialog, setConfirmPresetDialog] = useState<boolean>(false);
    const [showCustomize, setShowCustomize] = useState<boolean>(false);
    const [showRescueCustomize, setShowRescueCustomize] = useState<boolean>(false);
    const [confirmSaveCustom, setConfirmSaveCustom] = useState<boolean>(false);

    const localTimeZone = typeof Intl !== 'undefined'
        ? (Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local')
        : 'Local';
    // Editable remote settings (defaults aligned with v1.09)
    const [lotSize, setLotSize] = useState('0.01');
    const [totalDist, setTotalDist] = useState('350');
    const [spacingMode, setSpacingMode] = useState('2');
    const [profitStart, setProfitStart] = useState('20');
    const [profitLock, setProfitLock] = useState('18');
    const [profitTrail, setProfitTrail] = useState('2');
    const [closeBySide, setCloseBySide] = useState(true);
    const [closeByBasket, setCloseByBasket] = useState(true);
    const [closeByLegSets, setCloseByLegSets] = useState(true);
    const [rescueSL, setRescueSL] = useState('15');
    const [rescueTimeout, setRescueTimeout] = useState('180');
    const [trimGateMode, setTrimGateMode] = useState('2');
    const [earlyStartUSD, setEarlyStartUSD] = useState('2000');
    const [earlyStopUSD, setEarlyStopUSD] = useState('1400');
    const [emergStartUSD, setEmergStartUSD] = useState('4000');
    const [emergStopUSD, setEmergStopUSD] = useState('3200');

    const applyConfigToForm = useCallback((src: RippleActiveConfig | undefined | null) => {
        if (!src) return;
        if (src.lot_size !== undefined) setLotSize(String(src.lot_size));
        if (src.total_distance_pts !== undefined) setTotalDist(String(src.total_distance_pts));
        if (src.spacing_mode !== undefined) setSpacingMode(String(src.spacing_mode));
        if (src.profit_start !== undefined) setProfitStart(String(src.profit_start));
        if (src.profit_lock_start !== undefined) setProfitLock(String(src.profit_lock_start));
        if (src.profit_trail_step !== undefined) setProfitTrail(String(src.profit_trail_step));
        if (src.close_by_side !== undefined) setCloseBySide(Boolean(src.close_by_side));
        if (src.close_by_basket !== undefined) setCloseByBasket(Boolean(src.close_by_basket));
        if (src.close_by_leg_sets !== undefined) setCloseByLegSets(Boolean(src.close_by_leg_sets));
        if (src.rescue_sl_usd !== undefined) setRescueSL(String(Math.abs(Number(src.rescue_sl_usd) || 15)));
        if (src.rescue_timeout_min !== undefined) setRescueTimeout(String(src.rescue_timeout_min));
        if (src.trim_gate_mode !== undefined) setTrimGateMode(String(src.trim_gate_mode));
        if (src.early_start_usd !== undefined) setEarlyStartUSD(String(src.early_start_usd));
        if (src.early_stop_usd !== undefined) setEarlyStopUSD(String(src.early_stop_usd));
        if (src.emerg_start_usd !== undefined) setEmergStartUSD(String(src.emerg_start_usd));
        if (src.emerg_stop_usd !== undefined) setEmergStopUSD(String(src.emerg_stop_usd));
    }, []);

    const toggleDrawer = (d: 'control' | 'preset' | 'setting') => {
        setActiveDrawer((prev) => {
            const next = prev === d ? null : d;
            if (next === 'setting') {
                setShowCustomize(false);
                setShowRescueCustomize(false);
                const hasPending =
                    Boolean(lastCmd?.command_seq) &&
                    Number(lastCmd?.command_seq) > Number(eaState?.last_ack_seq || 0);
                const liveSrc = (hasPending ? lastCmd : eaState?.active_config) || lastCmd;
                applyConfigToForm(liveSrc);
            }
            return next;
        });
    };

    const fetchControl = useCallback(async () => {
        if (!port) return;
        try {
            const res = await fetch(`/api/ripple-ea/control?port=${encodeURIComponent(port)}`, {
                cache: 'no-store',
            });
            const data = await res.json();
            if (!data.success) return;

            setIsOnline(Boolean(data.is_online));
            const st: RippleEAState | null = data.state || null;
            setEaState(st);
            setLastCmd(data.command || null);
            if (data.latest_version) setLatestVersion(String(data.latest_version));
            if (data.download_url) setDownloadUrl(String(data.download_url));
            if (data.min_balance !== undefined) {
                setMinBalanceInfo({
                    min: Number(data.min_balance) || 0,
                    acc: Number(data.acceptable_min_balance) || 0,
                    tolPct: Number(data.min_balance_tolerance_pct ?? 25),
                });
            }
            onDetectedState?.(st);

            if (st) {
                if (prevOrdersRef.current !== -1 && prevOrdersRef.current !== st.open_pos) {
                    ripplesRef.current.push({
                        r: 42,
                        alpha: 0.9,
                        color: st.active_side === 'SELL' ? '#ff3b6b' : '#00f0ff',
                    });
                }
                prevOrdersRef.current = st.open_pos;
            }

            const hasPending =
                Boolean(data.command?.command_seq) &&
                Number(data.command.command_seq) > Number(st?.last_ack_seq || 0);

            if (!formInit || (activeDrawer !== 'setting' && !hasPending)) {
                const src: RippleActiveConfig | undefined =
                    (hasPending ? data.command : st?.active_config) || data.command;
                if (src) {
                    applyConfigToForm(src);
                    setFormInit(true);
                }
            }
        } catch {
            // silent retry on next interval
        }
    }, [port, formInit, activeDrawer, onDetectedState, applyConfigToForm]);

    useEffect(() => {
        fetchControl();
        const timer = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            fetchControl();
        }, 15000);
        const onVisibility = () => {
            if (typeof document !== 'undefined' && !document.hidden) {
                fetchControl();
            }
        };
        document.addEventListener('visibilitychange', onVisibility);
        const clockTimer = setInterval(() => setClockNow(new Date()), 1000);
        return () => {
            clearInterval(timer);
            clearInterval(clockTimer);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [fetchControl]);

    // Realistic micro-tick number movement ONLY while actively receiving 15s live signal with open orders
    const syncIntervalSec = eaState?.sync_interval_sec ?? 300;
    const isMarketOpenForLive = isGoldMarketOpen(clockNow);
    const isLive15sMode = Boolean(isOnline && isMarketOpenForLive && syncIntervalSec <= 30);

    useEffect(() => {
        // Snap back to exact broker figures on every real sync or whenever not in 15s live mode
        setLiveJitter({ buy: 0, sell: 0 });
        if (!isLive15sMode || !eaState || eaState.open_pos <= 0) return;

        const maxBuyStep = Math.max(0.05, Math.min(2.5, (eaState.open_buy || 0) * 0.06));
        const maxSellStep = Math.max(0.05, Math.min(2.5, (eaState.open_sell || 0) * 0.06));
        const jitterTimer = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            setLiveJitter((prev) => {
                const nextBuy = eaState.open_buy > 0
                    ? Math.max(-maxBuyStep * 2, Math.min(maxBuyStep * 2, prev.buy + (Math.random() - 0.5) * maxBuyStep))
                    : 0;
                const nextSell = eaState.open_sell > 0
                    ? Math.max(-maxSellStep * 2, Math.min(maxSellStep * 2, prev.sell + (Math.random() - 0.5) * maxSellStep))
                    : 0;
                return { buy: Number(nextBuy.toFixed(2)), sell: Number(nextSell.toFixed(2)) };
            });
        }, 1200);
        return () => clearInterval(jitterTimer);
    }, [isLive15sMode, eaState?.last_ping, eaState?.open_pos, eaState?.open_buy, eaState?.open_sell]);

    // Sci-Fi 16-Leg x 7-Segment Concentric Canvas Animation
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let animId = 0;
        let tick = 0;

        const render = () => {
            tick++;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const cx = canvas.width / 2;
            const cy = canvas.height / 2;

            // Radar sweep
            const sweepAngle = (tick * 0.022) % (Math.PI * 2);
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(sweepAngle);
            const grad = ctx.createRadialGradient(0, 0, 38, 0, 0, 168);
            grad.addColorStop(0, 'rgba(0, 240, 255, 0)');
            grad.addColorStop(1, 'rgba(0, 240, 255, 0.09)');
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, 168, -0.35, 0.35);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();
            ctx.restore();

            const st = eaStateRef.current;
            const maxLegs = Math.min(16, st?.max_legs || 16);
            const legs = st?.legs || [];
            const activeLeg = st?.current_leg || 0;
            const totalSegs = 7;
            const segSpan = (Math.PI * 2) / totalSegs;
            const gap = 0.09;

            for (let i = 0; i < maxLegs; i++) {
                const item = legs[i] || { leg: i + 1, side: 'NONE', orders: 0, profit: 0 };
                const radius = 48 + i * 7.0;
                const isActive = i + 1 === activeLeg;
                const dir =
                    item.side === 'BUY'
                        ? 1
                        : item.side === 'SELL'
                        ? -1
                        : i % 2 === 0
                        ? 1
                        : -1;
                const speed = st?.paused ? 0.001 : isActive ? 0.008 : 0.004;
                const rotOffset = -Math.PI / 2 + i * 0.14 + tick * speed * dir;

                for (let o = 0; o < totalSegs; o++) {
                    const startA = rotOffset + o * segSpan + gap / 2;
                    const endA = rotOffset + (o + 1) * segSpan - gap / 2;
                    const isFilled = o < (item.orders || 0);

                    let stroke = 'rgba(100, 116, 139, 0.14)';
                    if (item.side === 'BUY') {
                        stroke = isFilled
                            ? isActive
                                ? '#00f0ff'
                                : 'rgba(0, 240, 255, 0.78)'
                            : 'rgba(0, 240, 255, 0.14)';
                    } else if (item.side === 'SELL') {
                        stroke = isFilled
                            ? isActive
                                ? '#ff3b6b'
                                : 'rgba(255, 59, 107, 0.78)'
                            : 'rgba(255, 59, 107, 0.14)';
                    } else if (isFilled) {
                        // Mixed BUY+SELL leg after partial close / compaction
                        stroke = isActive ? '#fbbf24' : 'rgba(245, 158, 11, 0.82)';
                    }

                    ctx.save();
                    ctx.beginPath();
                    ctx.arc(cx, cy, radius, startA, endA);
                    ctx.strokeStyle = stroke;
                    ctx.lineCap = 'round';
                    ctx.lineWidth = isFilled ? (isActive ? 3.2 : 2.3) : 1.3;
                    if (isFilled && isActive) {
                        ctx.shadowColor = item.side === 'BUY' ? '#00f0ff' : '#ff3b6b';
                        ctx.shadowBlur = 9;
                    }
                    ctx.stroke();
                    ctx.restore();
                }
            }

            // Rescue Leg 17 outer ring (brighter, thicker, side-colored accent)
            const rescueItem = legs[maxLegs];
            const rescueActive = activeLeg > maxLegs || (rescueItem && rescueItem.orders > 0);
            if (rescueActive) {
                const r17 = 163;
                const rOrd = rescueItem?.orders || 0;
                const rSide = rescueItem?.side || (activeLeg > maxLegs ? st?.active_side : 'NONE');
                const rAccent = rSide === 'BUY' ? '#38bdf8' : rSide === 'SELL' ? '#fb7185' : '#ffb800';
                const rescueRot = -Math.PI / 2 - tick * 0.01;
                // Subtle side-tinted outer halo
                ctx.save();
                ctx.beginPath();
                ctx.arc(cx, cy, r17 + 5, 0, Math.PI * 2);
                ctx.strokeStyle = rSide === 'BUY'
                    ? 'rgba(56, 189, 248, 0.24)'
                    : rSide === 'SELL'
                    ? 'rgba(251, 113, 133, 0.24)'
                    : 'rgba(255, 184, 0, 0.20)';
                ctx.lineWidth = 1;
                ctx.setLineDash([4, 5]);
                ctx.stroke();
                ctx.restore();
                for (let o = 0; o < totalSegs; o++) {
                    const startA = rescueRot + o * segSpan + gap / 2;
                    const endA = rescueRot + (o + 1) * segSpan - gap / 2;
                    const isFilled = o < rOrd;
                    ctx.save();
                    ctx.beginPath();
                    ctx.arc(cx, cy, r17, startA, endA);
                    ctx.strokeStyle = isFilled ? '#fbbf24' : 'rgba(251, 191, 36, 0.30)';
                    ctx.lineCap = 'round';
                    ctx.lineWidth = isFilled ? 4.2 : 1.9;
                    if (isFilled) {
                        ctx.shadowColor = rAccent;
                        ctx.shadowBlur = 11;
                    }
                    ctx.stroke();
                    ctx.restore();
                }
            }

            // Expanding water-wave ripples
            const ripples = ripplesRef.current;
            for (let i = ripples.length - 1; i >= 0; i--) {
                const rp = ripples[i];
                rp.r += 1.4;
                rp.alpha -= 0.014;
                if (rp.alpha <= 0 || rp.r > 172) {
                    ripples.splice(i, 1);
                    continue;
                }
                ctx.beginPath();
                ctx.arc(cx, cy, rp.r, 0, Math.PI * 2);
                ctx.strokeStyle = rp.color;
                ctx.globalAlpha = rp.alpha;
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.globalAlpha = 1;
            }

            // Inner Core Ring
            ctx.beginPath();
            ctx.arc(cx, cy, 40, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(7, 14, 30, 0.92)';
            ctx.fill();
            ctx.strokeStyle =
                (st?.total_profit || 0) >= 0
                    ? 'rgba(0, 255, 157, 0.5)'
                    : 'rgba(255, 59, 107, 0.5)';
            ctx.lineWidth = 2;
            ctx.stroke();

            animId = requestAnimationFrame(render);
        };

        animId = requestAnimationFrame(render);
        return () => cancelAnimationFrame(animId);
    }, []);

    const sendCommand = async (payload: Record<string, any>, successMsg: string) => {
        setSaving(true);
        try {
            const res = await fetch('/api/ripple-ea/control', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ port_number: port, ...payload }),
            });
            const data = await res.json();
            if (data.success) {
                setLastCmd(data.command);
                toast.success(successMsg);
                fetchControl();
            } else {
                toast.error(data.error || 'ส่งคำสั่งไม่สำเร็จ');
            }
        } catch {
            toast.error('เกิดข้อผิดพลาดในการเชื่อมต่อ');
        } finally {
            setSaving(false);
        }
    };

    const handleSaveSettings = () => {
        const safeRescueSL = Math.max(1, Math.abs(Number(rescueSL) || 15));
        const safeEarlyStart = Math.max(100, Math.abs(Number(earlyStartUSD) || 2000));
        const safeEarlyStop = Math.max(50, Math.abs(Number(earlyStopUSD) || 1400));
        const safeEmergStart = Math.max(200, Math.abs(Number(emergStartUSD) || 4000));
        const safeEmergStop = Math.max(100, Math.abs(Number(emergStopUSD) || 3200));
        setRescueSL(String(safeRescueSL));
        setEarlyStartUSD(String(safeEarlyStart));
        setEarlyStopUSD(String(safeEarlyStop));
        setEmergStartUSD(String(safeEmergStart));
        setEmergStopUSD(String(safeEmergStop));

        sendCommand(
            {
                lot_size: Math.max(0.01, Math.abs(Number(lotSize) || 0.01)),
                total_distance_pts: Math.max(50, Math.abs(Number(totalDist) || 350)),
                spacing_mode: Number(spacingMode),
                profit_start: Math.max(1, Math.abs(Number(profitStart) || 20)),
                profit_lock_start: Math.max(0, Math.abs(Number(profitLock) || 18)),
                profit_trail_step: Math.max(0.1, Math.abs(Number(profitTrail) || 2)),
                close_by_side: closeBySide,
                close_by_basket: closeByBasket,
                close_by_leg_sets: closeByLegSets,
                rescue_sl_usd: safeRescueSL,
                rescue_timeout_min: Math.max(5, Math.round(Math.abs(Number(rescueTimeout) || 180))),
                trim_gate_mode: Number(trimGateMode),
                early_start_usd: safeEarlyStart,
                early_stop_usd: safeEarlyStop,
                emerg_start_usd: safeEmergStart,
                emerg_stop_usd: safeEmergStop,
                active_preset: 'CUSTOM',
                scheduled_preset: null,
                action: '',
            },
            'บันทึกค่า Customize ส่งไปยัง MT5 แล้ว (โหมดเปลี่ยนเป็น CUSTOM)'
        );
        setConfirmSaveCustom(false);
        setShowCustomize(false);
        setShowRescueCustomize(false);
        setActiveDrawer(null);
    };

    const isV110OrHigher = Boolean(eaState?.ea_version && compareVersions(eaState.ea_version, '1.10') >= 0);
    const isV114OrHigher = Boolean(eaState?.ea_version && compareVersions(eaState.ea_version, '1.14') >= 0);

    const TURBO_ALWAYS_ON_MIN_BAL = 30000;
    const canTurboAlwaysOn = (eaState?.balance ?? 0) >= TURBO_ALWAYS_ON_MIN_BAL;

    const activePresetId: RipplePresetId = (() => {
        if (lastCmd?.active_preset) {
            if (lastCmd.active_preset === 'SWING_BOOST' || lastCmd.active_preset === 'TURBO_VOLATILITY') return 'CUSTOM';
            return lastCmd.active_preset as RipplePresetId;
        }
        if (eaState?.paused) return 'NEWS_GUARD';
        if (eaState?.active_config?.close_pos_leg1 && Number(eaState?.active_config?.lot_size || 0.01) >= 0.02) {
            return 'TURBO_MAX';
        }
        if (
            Number((eaState?.active_config as any)?.overlap_mode || 0) === 1 &&
            Number((eaState?.active_config as any)?.bank_boost_streak || 0) >= 3
        ) {
            return 'ULTRA_SAFE';
        }
        return 'SAFE_STANDARD';
    })();

    const scheduledPreset: ScheduledPresetInfo | null = lastCmd?.scheduled_preset || null;

    const formatLocalTime = (iso: string | null | undefined) => {
        if (!iso) return '-';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '-';
        return d.toLocaleString('th-TH', {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        });
    };

    const formatCountdownMs = (targetIso: string | null | undefined) => {
        if (!targetIso) return null;
        const diffSec = Math.max(0, Math.floor((new Date(targetIso).getTime() - clockNow.getTime()) / 1000));
        if (diffSec <= 0) return 'กำลังคืนค่า...';
        const h = Math.floor(diffSec / 3600);
        const m = Math.floor((diffSec % 3600) / 60);
        const s = diffSec % 60;
        const pad = (n: number) => String(n).padStart(2, '0');
        return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
    };

    const getPresetLabel = (p: string) => {
        if (p === 'ULTRA_SAFE') return 'ULTRA SAFE';
        if (p === 'TURBO_MAX') return 'TURBO MAX';
        if (p === 'NEWS_GUARD') return 'NEWS GUARD';
        if (p === 'CUSTOM') return 'CUSTOM';
        return 'SAFE STANDARD';
    };

    const handleApplyPresetConfirmed = () => {
        const safeRevertConfig = {
            paused: false,
            lot_size: 0.01,
            close_pos_leg1: false,
            spacing_mode: 2,
            total_distance_pts: 350,
            profit_start: 20,
            profit_lock_start: 18,
            profit_trail_step: 2,
            rescue_sl_usd: 15,
            rescue_timeout_min: 180,
            trim_gate_mode: 2,
            overlap_mode: 0,
            overlap_radius_pts: 500,
            overlap_max_legs: 2,
            overlap_min_orders: 6,
            bank_boost_streak: 0,
            bank_boost_ratio: 0.95,
        };

        if (selectedPresetDraft === 'SAFE_STANDARD') {
            sendCommand(
                {
                    ...safeRevertConfig,
                    active_preset: 'SAFE_STANDARD',
                    scheduled_preset: null,
                    action: eaState?.paused ? 'RESUME' : '',
                },
                'สลับเป็นโหมด SAFE STANDARD เรียบร้อยแล้ว'
            );
            setConfirmPresetDialog(false);
            setActiveDrawer(null);
            return;
        }

        if (selectedPresetDraft === 'ULTRA_SAFE') {
            sendCommand(
                {
                    ...safeRevertConfig,
                    overlap_mode: 1,
                    overlap_radius_pts: 500,
                    overlap_max_legs: 2,
                    overlap_min_orders: 6,
                    bank_boost_streak: 3,
                    bank_boost_ratio: 0.95,
                    active_preset: 'ULTRA_SAFE',
                    scheduled_preset: null,
                    action: eaState?.paused ? 'RESUME' : '',
                },
                'สลับเป็นโหมด ULTRA SAFE (Low-DD) เรียบร้อยแล้ว'
            );
            setConfirmPresetDialog(false);
            setActiveDrawer(null);
            return;
        }

        const allowUnlimited = selectedPresetDraft === 'TURBO_MAX' && canTurboAlwaysOn;
        const maxMin = selectedPresetDraft === 'NEWS_GUARD' ? 480 : (allowUnlimited ? 1440 : 240);
        const isUnlimited = allowUnlimited && presetDurationMin === 0;
        const minDur = selectedPresetDraft === 'TURBO_MAX' ? 30 : 15;
        const clampedMin = isUnlimited ? null : Math.max(minDur, Math.min(maxMin, Math.round(presetDurationMin || 60)));

        const nowMs = Date.now();
        let startMs = nowMs;
        if (presetTimingMode === 'schedule' && presetStartLocal) {
            const parsed = new Date(presetStartLocal).getTime();
            if (Number.isFinite(parsed) && parsed > nowMs + 30000) {
                startMs = parsed;
            }
        }
        const isImmediate = startMs <= nowMs + 30000;
        const startIso = new Date(startMs).toISOString();
        const endIso = clampedMin ? new Date(startMs + clampedMin * 60000).toISOString() : null;

        const scheduleObj: ScheduledPresetInfo | null =
            (!isImmediate || endIso !== null)
                ? {
                      preset: selectedPresetDraft,
                      start_at: startIso,
                      end_at: endIso,
                      duration_min: clampedMin,
                      started: isImmediate,
                      revert_config: safeRevertConfig,
                  }
                : null;

        if (!isImmediate) {
            sendCommand(
                {
                    scheduled_preset: scheduleObj,
                    action: '',
                },
                `ตั้งเวลาล่วงหน้า ${getPresetLabel(selectedPresetDraft)} เรียบร้อยแล้ว`
            );
        } else if (selectedPresetDraft === 'TURBO_MAX') {
            sendCommand(
                {
                    ...safeRevertConfig,
                    lot_size: 0.02,
                    close_pos_leg1: true,
                    rescue_sl_usd: 25,
                    active_preset: 'TURBO_MAX',
                    scheduled_preset: scheduleObj,
                    action: eaState?.paused ? 'RESUME' : '',
                },
                isUnlimited
                    ? 'เปิดโหมด TURBO MAX (เปิดยาว 24 ชม. — ทุน ≥ 30,000) แล้ว'
                    : 'เปิดโหมด TURBO MAX (Lot 0.02 / SL 25) แล้ว — จะคืนค่า SAFE อัตโนมัติเมื่อครบเวลา'
            );
        } else {
            sendCommand(
                {
                    paused: true,
                    active_preset: 'NEWS_GUARD',
                    scheduled_preset: scheduleObj,
                    action: 'PAUSE',
                },
                'เปิดโหมด NEWS GUARD (หยุดออกไม้ใหม่ชั่วคราว) แล้ว'
            );
        }

        setConfirmPresetDialog(false);
        setActiveDrawer(null);
    };

    const rawTotalP = eaState?.total_profit ?? 0;
    const rawBuyP = eaState?.buy_profit ?? 0;
    const rawSellP = eaState?.sell_profit ?? 0;
    const jitterTotal = isLive15sMode ? (liveJitter.buy + liveJitter.sell) : 0;
    const buyP = isLive15sMode ? Number((rawBuyP + liveJitter.buy).toFixed(2)) : rawBuyP;
    const sellP = isLive15sMode ? Number((rawSellP + liveJitter.sell).toFixed(2)) : rawSellP;
    const totalP = isLive15sMode ? Number((rawTotalP + jitterTotal).toFixed(2)) : rawTotalP;
    const curLoss = rawTotalP < 0 ? -rawTotalP : 0;
    const earlyTarget = Number(earlyStartUSD) || 2000;
    const emergTarget = Number(emergStartUSD) || 4000;
    const isSynced =
        !lastCmd?.command_seq ||
        Number(eaState?.last_ack_seq || 0) >= Number(lastCmd.command_seq);
    const legsArr = eaState?.legs || [];
    const maxLegs = eaState?.max_legs || 16;
    const isMarketOpenNow = isMarketOpenForLive;
    const isWaitingForLive = Boolean(isOnline && isMarketOpenNow && syncIntervalSec > 30);
    const lastPingMs = eaState?.last_ping ? new Date(eaState.last_ping).getTime() : 0;
    const elapsedSincePingSec = lastPingMs > 0 ? Math.max(0, Math.floor((clockNow.getTime() - lastPingMs) / 1000)) : 0;
    const waitRemainingSec = Math.max(0, syncIntervalSec - elapsedSincePingSec);
    const waitProgressPct = syncIntervalSec > 0 ? Math.min(100, Math.max(4, Math.round((elapsedSincePingSec / syncIntervalSec) * 100))) : 50;
    const waitCountdownLabel = waitRemainingSec > 0
        ? `${String(Math.floor(waitRemainingSec / 60)).padStart(2, '0')}:${String(waitRemainingSec % 60).padStart(2, '0')}`
        : 'SYNCING...';
    const remainingMarketPct = getGoldSessionRemainingPct(clockNow);
    const needsUpdate = Boolean(
        eaState?.ea_version && compareVersions(latestVersion, eaState.ea_version) > 0
    );

    const balanceVal = eaState?.balance ?? 0;
    const equityVal = isLive15sMode && eaState ? Number((eaState.equity + jitterTotal).toFixed(2)) : (eaState?.equity ?? 0);
    const safeBalance = balanceVal > 0 ? balanceVal : 1;
    const floatingPnlPct = (totalP / safeBalance) * 100;
    const effectiveCapital = Math.max(balanceVal, equityVal);
    const unitMult = eaState?.currency === 'USC' ? 100 : 1;
    const dispMinCap = minBalanceInfo.min * unitMult;
    const accMinCap = minBalanceInfo.acc * unitMult;
    const nearStopCap = accMinCap > 0 ? accMinCap * 1.1 : 0;
    const isBelowAcceptable = Boolean(eaState && accMinCap > 0 && effectiveCapital > 0 && effectiveCapital < accMinCap);
    const isNearAcceptable = Boolean(eaState && nearStopCap > 0 && effectiveCapital >= accMinCap && effectiveCapital <= nearStopCap);
    const isBelowRecommended = Boolean(eaState && dispMinCap > 0 && effectiveCapital > 0 && effectiveCapital < dispMinCap);
    const showCapitalBadge = isBelowAcceptable || isNearAcceptable || isBelowRecommended;

    const secAngle = clockNow.getSeconds() * 6;
    const minAngle = clockNow.getMinutes() * 6 + clockNow.getSeconds() * 0.1;
    const hrAngle = (clockNow.getHours() % 12) * 30 + clockNow.getMinutes() * 0.5;

    return (
        <div className="space-y-3 text-slate-100">
            {/* Unified Top Cockpit Card (Matched to Vortex Layout) */}
            <div className="rounded-xl border border-cyan-500/30 bg-gradient-to-r from-[#070d1c] via-[#061224] to-[#070d1c] p-2.5 sm:p-3 shadow-[0_0_24px_rgba(6,182,212,0.12)] space-y-2 transition-all duration-500">
                {/* 1. CLOCK & TELEMETRY ROW */}
                <div className="flex items-center gap-2.5 sm:gap-3.5">
                    <svg viewBox="0 0 60 60" className="w-11 h-11 sm:w-13 sm:h-13 shrink-0">
                        <circle cx="30" cy="30" r="27" fill="#050811" stroke="#22d3ee" strokeWidth="1.5" opacity="0.85" />
                        <circle cx="30" cy="30" r="23" fill="none" stroke="#1e293b" strokeWidth="1" />
                        <text x="30" y="13" textAnchor="middle" fontSize="6.5" fill="#22d3ee" fontFamily="monospace">12</text>
                        <text x="30" y="52" textAnchor="middle" fontSize="6.5" fill="#22d3ee" fontFamily="monospace">6</text>
                        <line x1="30" y1="30" x2="30" y2="16" stroke="#22d3ee" strokeWidth="2" strokeLinecap="round" transform={`rotate(${hrAngle} 30 30)`} />
                        <line x1="30" y1="30" x2="30" y2="11" stroke="#94a3b8" strokeWidth="1.4" strokeLinecap="round" transform={`rotate(${minAngle} 30 30)`} />
                        <line x1="30" y1="30" x2="30" y2="9" stroke="#f43f5e" strokeWidth="0.9" strokeLinecap="round" transform={`rotate(${secAngle} 30 30)`} />
                        <circle cx="30" cy="30" r="2.2" fill="#22d3ee" />
                    </svg>

                    <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-start justify-between gap-2 font-mono">
                            <div className="min-w-0">
                                <div className="text-xs sm:text-sm font-bold tracking-wider text-cyan-300 truncate">
                                    {eaState?.symbol || 'XAUUSD'} | {port} | {eaState?.currency || 'USD'}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-slate-400">
                                    <span>
                                        EQUITY{' '}
                                        <strong className="text-sky-400 tabular-nums">
                                            {eaState ? equityVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '---'}
                                        </strong>
                                    </span>
                                    {eaState && (
                                        <span className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/80 px-1.5 py-0 text-[9.5px] sm:text-[10px] tabular-nums">
                                            <span className="text-slate-400">ORDERS</span>
                                            <strong className="text-sky-400">B:{eaState.open_buy}</strong>
                                            <span className="text-slate-600">/</span>
                                            <strong className="text-rose-400">S:{eaState.open_sell}</strong>
                                        </span>
                                    )}
                                </div>
                            </div>

                            <div className="text-right shrink-0">
                                <div className="text-[10px] sm:text-xs text-slate-400 tabular-nums">
                                    BALANCE{' '}
                                    <strong className="text-slate-100">
                                        {eaState ? balanceVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '---'}
                                    </strong>
                                </div>
                                <div className={`text-xs sm:text-sm font-bold tabular-nums ${totalP >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                    {eaState ? `${totalP >= 0 ? '+' : ''}${totalP.toFixed(2)} (${floatingPnlPct >= 0 ? '+' : ''}${floatingPnlPct.toFixed(2)}%)` : '---'}
                                </div>
                            </div>
                        </div>

                        {/* Balance as Anchor (75% mark) */}
                        <div className="relative h-2 sm:h-2.5 w-full bg-black/50 rounded-full border border-cyan-500/25 p-0.5 overflow-hidden shadow-inner">
                            <div className="absolute left-[75%] top-0 bottom-0 w-[1px] bg-white/60 z-20" />
                            {totalP < 0 ? (
                                <>
                                    <div
                                        className="h-full bg-gradient-to-r from-[#0284c7] to-[#0ea5e9] rounded-l-full transition-all duration-1000"
                                        style={{ width: `${Math.max(0, 75 + (totalP / safeBalance) * 75)}%` }}
                                    />
                                    <div
                                        className="absolute bottom-0.5 h-1 sm:h-1.5 bg-gradient-to-r from-red-600/60 to-red-400 transition-all duration-1000"
                                        style={{
                                            left: `${Math.max(0, 75 + (totalP / safeBalance) * 75)}%`,
                                            width: `${Math.min(75, Math.abs((totalP / safeBalance) * 75))}%`,
                                        }}
                                    />
                                </>
                            ) : (
                                <>
                                    <div
                                        className="h-full bg-gradient-to-r from-[#0284c7] to-[#38bdf8] rounded-l-full transition-all duration-1000"
                                        style={{ width: '75%' }}
                                    />
                                    <div
                                        className="absolute bottom-0.5 h-1 sm:h-1.5 bg-gradient-to-r from-[#4de180] to-green-300 shadow-[0_0_8px_rgba(77,225,128,0.3)] transition-all duration-1000"
                                        style={{
                                            left: '75%',
                                            width: `${Math.min(25, (totalP / safeBalance) * 75)}%`,
                                        }}
                                    />
                                </>
                            )}
                        </div>
                    </div>
                </div>

                {/* 2. 1-Day Trading Timeline Bar */}
                <div className="relative w-full bg-black/40 border-y border-cyan-500/20 py-0.5 sm:py-1 rounded">
                    <div className="px-2 relative">
                        <div className="h-1 sm:h-1.5 w-full bg-white/5 rounded-full relative overflow-hidden">
                            <div
                                className="absolute top-0 right-0 h-full bg-gradient-to-r from-cyan-300/30 via-cyan-400/60 to-cyan-500/90 transition-all duration-1000 rounded-full"
                                style={{ width: `${remainingMarketPct}%` }}
                            />
                        </div>
                        <div className="absolute inset-0 px-2 flex justify-between items-center pointer-events-none">
                            {Array.from({ length: 24 }).map((_, i) => (
                                <div key={`rh_${i}`} className={`h-1.5 sm:h-2 w-[1px] ${i % 6 === 0 ? 'bg-white/40' : 'bg-white/10'}`} />
                            ))}
                        </div>
                    </div>
                </div>

                {/* 3. INTEGRATED SUB-BAR */}
                <div className="pt-1.5 border-t border-cyan-500/20 space-y-1.5 font-mono text-[11px] sm:text-xs">
                    <div className="flex items-center justify-between gap-1.5 min-w-0">
                        {needsUpdate ? (
                            <div className="flex items-center gap-1.5 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded text-amber-200">
                                <Badge className="bg-amber-500 text-slate-950 font-bold text-[9px] px-1 py-0 h-3.5">
                                    UPDATE v{latestVersion}
                                </Badge>
                                <span className="text-[10px] sm:text-[11px] truncate">
                                    Smart Ripple v{eaState?.ea_version || '1.07'}
                                </span>
                                {downloadUrl && (
                                    <a
                                        href={downloadUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="ml-1 text-[10px] text-amber-300 hover:text-white underline font-bold"
                                    >
                                        โหลด
                                    </a>
                                )}
                            </div>
                        ) : (
                            <div className="flex items-center gap-1.5 text-emerald-300">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                <span className="font-bold">Smart Ripple v{eaState?.ea_version || latestVersion}</span>
                                <span className="text-[10px] text-slate-400">(เวอร์ชันล่าสุด)</span>
                            </div>
                        )}
                        <div className="flex items-center gap-1.5 shrink-0">
                            {showCapitalBadge && (
                                <span
                                    title={
                                        isBelowAcceptable
                                            ? `ทุนต่ำกว่าเกณฑ์ที่ระบบยอมรับได้ (${accMinCap.toLocaleString()} ${eaState?.currency || 'USD'}) — กรุณาเติมทุนเพื่อให้ EA ทำงานต่อ`
                                            : isNearAcceptable
                                            ? `ทุนกำลังเข้าใกล้เกณฑ์หยุดทำงาน (${accMinCap.toLocaleString()} ${eaState?.currency || 'USD'}) — แนะนำเติมทุนล่วงหน้า`
                                            : `ทุนต่ำกว่าเกณฑ์แนะนำ (${dispMinCap.toLocaleString()} ${eaState?.currency || 'USD'}) แต่ยังอยู่ในช่วงผ่อนผันถึง ${accMinCap.toLocaleString()} ${eaState?.currency || 'USD'} (-${minBalanceInfo.tolPct}%)`
                                    }
                                    className={cn(
                                        'rounded px-1.5 py-0.5 text-[10px] font-bold border',
                                        isBelowAcceptable
                                            ? 'bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse'
                                            : isNearAcceptable
                                            ? 'bg-orange-500/20 border-orange-500/50 text-orange-300 animate-pulse'
                                            : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                    )}
                                >
                                    {isBelowAcceptable ? 'ทุนต่ำกว่าเกณฑ์หยุด' : isNearAcceptable ? 'ใกล้ถึงเกณฑ์หยุด' : 'ทุนต่ำกว่าเกณฑ์'}
                                </span>
                            )}
                            {isMarketOpenNow ? (
                                isWaitingForLive ? (
                                    <div
                                        title={`Switching to 15s live feed on next EA ping (${waitCountdownLabel})`}
                                        className="flex flex-col gap-0.5 rounded bg-cyan-950/60 border border-cyan-500/40 px-2 py-0.5 min-w-[116px]"
                                    >
                                        <div className="flex items-center justify-between gap-2 text-[9.5px] font-bold leading-none">
                                            <span className="text-cyan-300 tracking-wide">LIVE SYNC</span>
                                            <span className="text-cyan-200 tabular-nums">{waitCountdownLabel}</span>
                                        </div>
                                        <div className="h-1 w-full rounded-full bg-slate-800/90 overflow-hidden">
                                            <div
                                                className="h-full rounded-full bg-gradient-to-r from-cyan-500 via-sky-300 to-emerald-400 transition-all duration-1000 animate-pulse"
                                                style={{ width: `${waitProgressPct}%` }}
                                            />
                                        </div>
                                    </div>
                                ) : isLive15sMode ? (
                                    <span
                                        title="เชื่อมต่อสัญญาณสดแล้ว — อัปเดตจาก EA ทุก 15 วินาที"
                                        className="inline-flex items-center gap-1.5 rounded bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 text-[10px] font-bold text-emerald-300"
                                    >
                                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                        LIVE 15s
                                    </span>
                                ) : (
                                    <span className="text-[10px] text-slate-500">
                                        SYNC {syncIntervalSec}s
                                    </span>
                                )
                            ) : (
                                <span
                                    title="ตลาดทองคำ (XAUUSD) ปิดทำการ — หยุดการขยับราคาเสมือน"
                                    className="rounded bg-amber-500/15 border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-300"
                                >
                                    ตลาดปิด
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 w-full">
                        <div className="rounded-lg px-2 py-1 bg-black/45 border border-slate-800 flex items-center justify-between gap-1 text-[10px] sm:text-[11px] min-w-0">
                            <span className="text-slate-400 shrink-0">LINK:</span>
                            {isOnline ? (
                                <span className="text-emerald-400 flex items-center gap-1 font-bold truncate">
                                    <Wifi className="w-2.5 h-2.5 shrink-0" />
                                    <span className="truncate">เชื่อมต่อปกติ</span>
                                </span>
                            ) : (
                                <span className="text-rose-400 flex items-center gap-1 font-bold truncate">
                                    <WifiOff className="w-2.5 h-2.5 shrink-0" />
                                    <span className="truncate">ขาดการเชื่อมต่อ</span>
                                </span>
                            )}
                        </div>

                        <div className="rounded-lg px-2 py-1 bg-black/45 border border-slate-800 flex items-center justify-between gap-1 text-[10px] sm:text-[11px] min-w-0">
                            <span className="text-slate-400 shrink-0">CFG:</span>
                            {!isSynced ? (
                                <span className="text-amber-400 font-bold flex items-center gap-1 truncate">
                                    <RefreshCw className="w-2.5 h-2.5 animate-spin shrink-0" />
                                    <span className="truncate">กำลังส่งค่า</span>
                                </span>
                            ) : Number(eaState?.last_ack_seq || 0) > 0 ? (
                                <span className="text-cyan-400 font-bold truncate">ใช้ค่าจากเว็บ</span>
                            ) : (
                                <span className="text-slate-300 font-bold truncate">ใช้ค่าใน MT5</span>
                            )}
                        </div>

                        <div className="rounded-lg px-2 py-1 bg-black/45 border border-slate-800 flex items-center justify-between gap-1 text-[10px] sm:text-[11px] min-w-0">
                            <span className="text-slate-400 shrink-0">PRESET:</span>
                            <span
                                className={cn(
                                    'font-bold truncate',
                                    activePresetId === 'TURBO_MAX'
                                        ? 'text-orange-400'
                                        : activePresetId === 'ULTRA_SAFE'
                                        ? 'text-cyan-300'
                                        : activePresetId === 'NEWS_GUARD'
                                        ? 'text-rose-300'
                                        : activePresetId === 'CUSTOM'
                                        ? 'text-purple-300'
                                        : 'text-emerald-400'
                                )}
                            >
                                {activePresetId === 'TURBO_MAX'
                                    ? 'TURBO MAX'
                                    : activePresetId === 'ULTRA_SAFE'
                                    ? 'ULTRA SAFE'
                                    : activePresetId === 'NEWS_GUARD'
                                    ? 'NEWS GUARD'
                                    : activePresetId === 'CUSTOM'
                                    ? 'CUSTOM'
                                    : 'SAFE STD'}
                                {scheduledPreset?.started && scheduledPreset.end_at
                                    ? ` (${formatCountdownMs(scheduledPreset.end_at)})`
                                    : ''}
                            </span>
                        </div>
                    </div>

                    {/* Scheduled Preset Queue Banner (Local Timezone) */}
                    {scheduledPreset && !scheduledPreset.started && (
                        <div className="rounded-lg px-2.5 py-1.5 bg-cyan-950/50 border border-cyan-500/40 flex items-center justify-between gap-2 text-[10px] sm:text-[11px]">
                            <span className="text-cyan-200 flex items-center gap-1.5 truncate">
                                <Calendar className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                                <span className="truncate">
                                    ตั้งเวลาไว้:{' '}
                                    <strong className="text-amber-300">
                                        {getPresetLabel(scheduledPreset.preset)}
                                    </strong>{' '}
                                    เริ่ม {formatLocalTime(scheduledPreset.start_at)}
                                    {scheduledPreset.end_at ? ` – ${formatLocalTime(scheduledPreset.end_at)}` : ' (เปิดยาว)'}
                                </span>
                            </span>
                            <button
                                type="button"
                                onClick={() => {
                                    setSelectedPresetDraft('SAFE_STANDARD');
                                    setConfirmPresetDialog(true);
                                }}
                                className="shrink-0 text-[10px] text-rose-300 hover:text-rose-200 underline font-bold"
                            >
                                ยกเลิก
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* 3-Button Action Bar (Control | Preset | Setting) */}
            <div className="rounded-xl border border-cyan-500/30 bg-[#060c1a]/90 shadow-[0_0_20px_rgba(6,182,212,0.08)] overflow-hidden">
                <div className="grid grid-cols-3 gap-1.5 p-1.5 sm:p-2">
                    {/* Button 1: Control */}
                    <button
                        type="button"
                        onClick={() => toggleDrawer('control')}
                        className={cn(
                            'flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-mono text-xs sm:text-sm font-bold transition-all border',
                            activeDrawer === 'control'
                                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.25)] active:scale-95'
                                : 'bg-slate-900/80 hover:bg-slate-800/80 border-slate-800 text-slate-300 active:scale-95'
                        )}
                    >
                        <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span className="truncate">Control</span>
                        <ChevronDown
                            className={cn(
                                'w-3.5 h-3.5 text-cyan-400/80 transition-transform duration-200 shrink-0',
                                activeDrawer === 'control' && 'rotate-180'
                            )}
                        />
                    </button>

                    {/* Button 2: Preset */}
                    <button
                        type="button"
                        onClick={() => toggleDrawer('preset')}
                        className={cn(
                            'flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-mono text-xs sm:text-sm font-bold transition-all border',
                            activeDrawer === 'preset'
                                ? 'bg-amber-500/20 border-amber-400 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.25)] active:scale-95'
                                : 'bg-slate-900/80 hover:bg-slate-800/80 border-slate-800 text-slate-300 active:scale-95'
                        )}
                    >
                        <Rocket className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="truncate">Preset</span>
                        <ChevronDown
                            className={cn(
                                'w-3.5 h-3.5 text-amber-400/80 transition-transform duration-200 shrink-0',
                                activeDrawer === 'preset' && 'rotate-180'
                            )}
                        />
                    </button>

                    {/* Button 3: Setting (Customize) */}
                    <button
                        type="button"
                        onClick={() => toggleDrawer('setting')}
                        className={cn(
                            'flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-mono text-xs sm:text-sm font-bold transition-all border',
                            activeDrawer === 'setting'
                                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.25)] active:scale-95'
                                : 'bg-slate-900/80 hover:bg-slate-800/80 border-slate-800 text-slate-300 active:scale-95'
                        )}
                    >
                        <Sliders className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span className="truncate">Setting</span>
                        <ChevronDown
                            className={cn(
                                'w-3.5 h-3.5 text-cyan-400/80 transition-transform duration-200 shrink-0',
                                activeDrawer === 'setting' && 'rotate-180'
                            )}
                        />
                    </button>
                </div>

                {/* Collapsible Panel 1: Control */}
                {activeDrawer === 'control' && (
                    <div className="p-2.5 sm:p-3 border-t border-cyan-500/20 space-y-2 font-mono">
                        <Button
                            className={cn(
                                'w-full justify-between font-bold text-xs',
                                eaState?.paused
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                    : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40'
                            )}
                            disabled={saving}
                            onClick={() => setConfirmAction(eaState?.paused ? 'RESUME' : 'PAUSE')}
                        >
                            <span className="flex items-center gap-2">
                                {eaState?.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                                <span>{eaState?.paused ? 'เริ่มรัน EA ต่อ (RESUME)' : 'หยุดออกไม้ใหม่ชั่วคราว (PAUSE)'}</span>
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-black/30">
                                {eaState?.paused ? 'START' : 'PAUSE'}
                            </span>
                        </Button>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                            <Button
                                variant="outline"
                                disabled={saving || (eaState?.open_buy ?? 0) === 0}
                                onClick={() => setConfirmAction('CLOSE_BUY')}
                                className="justify-between border-sky-500/40 bg-sky-950/30 text-sky-300 hover:bg-sky-900/40 text-xs"
                            >
                                <span>ปิดฝั่ง BUY ({eaState?.open_buy ?? 0})</span>
                                <span className={buyP >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                    {buyP >= 0 ? '+' : '-'}{Math.abs(buyP).toFixed(2)}
                                </span>
                            </Button>

                            <Button
                                variant="outline"
                                disabled={saving || (eaState?.open_sell ?? 0) === 0}
                                onClick={() => setConfirmAction('CLOSE_SELL')}
                                className="justify-between border-rose-500/40 bg-rose-950/30 text-rose-300 hover:bg-rose-900/40 text-xs"
                            >
                                <span>ปิดฝั่ง SELL ({eaState?.open_sell ?? 0})</span>
                                <span className={sellP >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                    {sellP >= 0 ? '+' : '-'}{Math.abs(sellP).toFixed(2)}
                                </span>
                            </Button>

                            <Button
                                variant="destructive"
                                disabled={saving || (eaState?.open_pos ?? 0) === 0}
                                onClick={() => setConfirmAction('CLOSE_ALL')}
                                className="justify-between text-xs font-bold"
                            >
                                <span className="flex items-center gap-1.5">
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                    <span>ปิดทั้งหมด ({eaState?.open_pos ?? 0})</span>
                                </span>
                                <span>
                                    {totalP >= 0 ? '+' : '-'}{Math.abs(totalP).toFixed(2)}
                                </span>
                            </Button>
                        </div>
                    </div>
                )}

                {/* Collapsible Panel 2: Smart Presets (with Timed & Scheduled Local Timezone) */}
                {activeDrawer === 'preset' && (
                    <div className="p-3 sm:p-4 border-t border-amber-500/25 space-y-3 font-mono bg-[#081022]">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
                            <span className="text-xs sm:text-sm font-bold text-amber-300 flex items-center gap-1.5">
                                <Rocket className="w-4 h-4" /> SMART PRESET MODES
                            </span>
                            <span className="text-[10px] text-slate-400">
                                โหมดปัจจุบัน:{' '}
                                <strong className="text-cyan-300">{activePresetId}</strong>
                            </span>
                        </div>

                        {/* Trading Presets + NEWS GUARD Utility */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                            {/* Preset 1: SAFE STANDARD */}
                            <button
                                type="button"
                                onClick={() => setSelectedPresetDraft('SAFE_STANDARD')}
                                className={cn(
                                    'text-left rounded-xl p-3 border transition-all space-y-1',
                                    selectedPresetDraft === 'SAFE_STANDARD'
                                        ? 'bg-emerald-950/40 border-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.2)]'
                                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                                )}
                            >
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-bold text-emerald-300">1. SAFE STANDARD</span>
                                    {activePresetId === 'SAFE_STANDARD' && (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                            ใช้งานอยู่
                                        </span>
                                    )}
                                </div>
                                <p className="text-[10px] font-sans text-slate-400 leading-relaxed">
                                    ค่ามาตรฐาน v1.13.1/1.14 (Lot 0.01 + LINEAR 350 + TP 12/10 + FC -25/100) กำไรสูงสุดสายเซฟ
                                </p>
                            </button>

                            {/* Preset 2: ULTRA SAFE (LOW DD - v1.14+) */}
                            <button
                                type="button"
                                disabled={!isV114OrHigher}
                                onClick={() => setSelectedPresetDraft('ULTRA_SAFE')}
                                className={cn(
                                    'text-left rounded-xl p-3 border transition-all space-y-1',
                                    !isV114OrHigher
                                        ? 'bg-slate-900/40 border-slate-800 opacity-60 cursor-not-allowed'
                                        : selectedPresetDraft === 'ULTRA_SAFE'
                                        ? 'bg-cyan-950/45 border-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.22)]'
                                        : 'bg-slate-900/70 border-slate-800 hover:border-cyan-500/40'
                                )}
                            >
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-bold text-cyan-300">2. ULTRA SAFE</span>
                                    {!isV114OrHigher ? (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                            ต้อง v1.14+
                                        </span>
                                    ) : activePresetId === 'ULTRA_SAFE' ? (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                                            ใช้งานอยู่
                                        </span>
                                    ) : (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/35">
                                            Low DD
                                        </span>
                                    )}
                                </div>
                                <p className="text-[10px] font-sans text-slate-400 leading-relaxed">
                                    เน้นปลอดภัยสุด (HoldSide 2x6 + BankBoost 3x→95%) กด DD 5M เหลือ ~$3,408 เหมาะกับทุนน้อย
                                </p>
                            </button>

                            {/* Preset 2: TURBO MAX (Capital-Gated Always-On >= 30,000 USC) */}
                            <button
                                type="button"
                                disabled={!isV110OrHigher}
                                onClick={() => {
                                    setSelectedPresetDraft('TURBO_MAX');
                                    if (!canTurboAlwaysOn && (presetDurationMin === 0 || presetDurationMin > 240)) {
                                        setPresetDurationMin(60);
                                    }
                                }}
                                className={cn(
                                    'text-left rounded-xl p-3 border transition-all space-y-1',
                                    !isV110OrHigher
                                        ? 'bg-slate-900/40 border-slate-800 opacity-60 cursor-not-allowed'
                                        : selectedPresetDraft === 'TURBO_MAX'
                                        ? 'bg-orange-950/45 border-orange-400 shadow-[0_0_14px_rgba(249,115,22,0.28)]'
                                        : 'bg-slate-900/70 border-slate-800 hover:border-orange-500/40'
                                )}
                            >
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-bold text-orange-400 flex items-center gap-1">
                                        <Zap className="w-3.5 h-3.5" /> 3. TURBO MAX
                                    </span>
                                    {!isV110OrHigher ? (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                            ต้อง v1.10+
                                        </span>
                                    ) : activePresetId === 'TURBO_MAX' ? (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300 border border-orange-500/40">
                                            ใช้งานอยู่
                                        </span>
                                    ) : canTurboAlwaysOn ? (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                                            เปิดยาวได้
                                        </span>
                                    ) : (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-300 border border-orange-500/35">
                                            จำกัด 30m–4h
                                        </span>
                                    )}
                                </div>
                                <p className="text-[10px] font-sans text-slate-400 leading-relaxed">
                                    ตัวซิ่งกำไรแรง (Lot 0.02 + LINEAR 350 + PosLeg1 + 20/18 + SL 25) ปลดล็อกเปิดยาว 24 ชม. เมื่อทุน ≥ 30,000
                                </p>
                            </button>

                            {/* Preset 3: NEWS GUARD */}
                            <button
                                type="button"
                                onClick={() => {
                                    setSelectedPresetDraft('NEWS_GUARD');
                                    if (presetDurationMin === 0 || presetDurationMin > 480) setPresetDurationMin(60);
                                }}
                                className={cn(
                                    'text-left rounded-xl p-3 border transition-all space-y-1',
                                    selectedPresetDraft === 'NEWS_GUARD'
                                        ? 'bg-rose-950/40 border-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.2)]'
                                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                                )}
                            >
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-bold text-rose-300">4. NEWS GUARD</span>
                                    {activePresetId === 'NEWS_GUARD' && (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                            ใช้งานอยู่
                                        </span>
                                    )}
                                </div>
                                <p className="text-[10px] font-sans text-slate-400 leading-relaxed">
                                    หยุดออกไม้ใหม่ชั่วคราวช่วงข่าวแรง (ยังปิดรวบไม้เดิมปกติ) แล้ว Auto-Resume อัตโนมัติ
                                </p>
                            </button>
                        </div>

                        {/* Capital-Gated Info / Warning Banner for TURBO MAX */}
                        {selectedPresetDraft === 'TURBO_MAX' && (
                            <div
                                className={cn(
                                    'rounded-lg border px-3 py-2 text-[10.5px] font-sans flex items-start gap-2',
                                    canTurboAlwaysOn
                                        ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                                        : 'bg-orange-950/40 border-orange-500/40 text-orange-200'
                                )}
                            >
                                {canTurboAlwaysOn ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                                ) : (
                                    <AlertTriangle className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
                                )}
                                <span>
                                    {canTurboAlwaysOn ? (
                                        <>
                                            <strong>ปลดล็อกเปิดยาว 24 ชม. แล้ว</strong> (Balance ปัจจุบัน {balanceVal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} ≥ 30,000) — เลือกเปิดยาวหรือตั้งเวลาทำงานได้ตามต้องการ (Lot 0.02 / SL 25 / PosLeg1)
                                        </>
                                    ) : (
                                        <>
                                            <strong>คำเตือนความเสี่ยงสูง (TURBO MAX):</strong> ทุนปัจจุบัน ({balanceVal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}) ยังต่ำกว่า <strong>30,000 USC</strong> จึงจำกัดให้เปิดได้ครั้งละ <strong>30 นาที – 4 ชม.</strong> และคืนค่า SAFE STANDARD อัตโนมัติเมื่อครบเวลา (เมื่อทุน ≥ 30,000 จะปลดล็อกเปิดยาว 24 ชม. ให้อัตโนมัติ)
                                        </>
                                    )}
                                </span>
                            </div>
                        )}

                        {/* Rescue Leg 17 Guard Banner for TURBO MAX */}
                        {selectedPresetDraft === 'TURBO_MAX' && (eaState?.current_leg ?? 0) > (eaState?.max_legs ?? 16) && (
                            <div className="rounded-lg border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-[10.5px] font-sans text-amber-200 flex items-start gap-2">
                                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                                <span>
                                    <strong>ขณะนี้มีไม้ RESCUE LEG 17 ค้างอยู่:</strong> ยังไม่สามารถเปิด <strong>TURBO MAX แบบเริ่มทันที</strong> ได้ เพราะจะขยาย SL ไม้กู้ภัยเดิมและยังถูกล็อกฝั่งตรงข้าม — กรุณารอให้ขา 17 ปิดก่อน (หรือเลือก <strong>ตั้งเวลาล่วงหน้า</strong> แทน)
                                </span>
                            </div>
                        )}

                        {/* Timing & Duration Controls (for TURBO_MAX or NEWS_GUARD) */}
                        {selectedPresetDraft !== 'SAFE_STANDARD' && selectedPresetDraft !== 'ULTRA_SAFE' && (
                            <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-3 text-xs">
                                {/* Start Timing: Now vs Schedule */}
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] text-slate-300 flex items-center gap-1.5">
                                        <Clock className="w-3.5 h-3.5 text-cyan-400" /> เวลาเริ่มต้น ({localTimeZone}):
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => setPresetTimingMode('now')}
                                            className={cn(
                                                'px-2.5 py-1 rounded-md text-[11px] font-bold border',
                                                presetTimingMode === 'now'
                                                    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400'
                                                    : 'bg-slate-950 text-slate-400 border-slate-700'
                                            )}
                                        >
                                            เริ่มทันที
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPresetTimingMode('schedule')}
                                            className={cn(
                                                'px-2.5 py-1 rounded-md text-[11px] font-bold border',
                                                presetTimingMode === 'schedule'
                                                    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400'
                                                    : 'bg-slate-950 text-slate-400 border-slate-700'
                                            )}
                                        >
                                            ตั้งเวลาล่วงหน้า
                                        </button>
                                    </div>
                                </div>

                                {presetTimingMode === 'schedule' && (
                                    <div className="space-y-1.5">
                                        <Input
                                            type="datetime-local"
                                            value={presetStartLocal}
                                            onChange={(e) => setPresetStartLocal(e.target.value)}
                                            className="bg-slate-950 border-slate-700 text-slate-100 h-8 text-xs"
                                        />
                                        <p className="text-[10px] font-sans text-amber-300/90">
                                            * ใช้เวลาท้องถิ่นของเครื่องคุณ ({localTimeZone}) — แนะนำตั้งเริ่มก่อนข่าวอย่างน้อย 10–15 นาที (เผื่อรอบซิงค์ EA สูงสุด 5 นาที)
                                        </p>
                                    </div>
                                )}

                                {/* Duration Picker */}
                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between text-[11px] text-slate-300">
                                        <span>ระยะเวลาทำงาน (ครบแล้ว Server คืนค่า SAFE STANDARD อัตโนมัติ):</span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {(selectedPresetDraft === 'TURBO_MAX' && canTurboAlwaysOn
                                            ? [
                                                  { label: '1 ชม.', min: 60 },
                                                  { label: '2 ชม.', min: 120 },
                                                  { label: '4 ชม.', min: 240 },
                                                  { label: '8 ชม.', min: 480 },
                                                  { label: 'เปิดยาว (24 ชม.)', min: 0 },
                                              ]
                                            : [
                                                  { label: '30 นาที', min: 30 },
                                                  { label: '1 ชม.', min: 60 },
                                                  { label: '2 ชม.', min: 120 },
                                                  { label: '4 ชม.', min: 240 },
                                              ]
                                        ).map((opt) => (
                                            <button
                                                key={opt.min}
                                                type="button"
                                                onClick={() => setPresetDurationMin(opt.min)}
                                                className={cn(
                                                    'px-2.5 py-1 rounded-md text-[11px] font-bold border',
                                                    presetDurationMin === opt.min
                                                        ? selectedPresetDraft === 'TURBO_MAX'
                                                            ? 'bg-orange-500/25 text-orange-200 border-orange-400'
                                                            : 'bg-amber-500/20 text-amber-200 border-amber-400'
                                                        : 'bg-slate-950 text-slate-400 border-slate-700 hover:text-slate-200'
                                                )}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                        <div className="flex items-center gap-1 ml-auto">
                                            <Input
                                                type="number"
                                                min={selectedPresetDraft === 'TURBO_MAX' ? 30 : 15}
                                                max={selectedPresetDraft === 'TURBO_MAX' ? (canTurboAlwaysOn ? 1440 : 240) : 480}
                                                value={presetDurationMin === 0 ? '' : presetDurationMin}
                                                placeholder={presetDurationMin === 0 ? '∞' : 'นาที'}
                                                onChange={(e) => {
                                                    const mn = selectedPresetDraft === 'TURBO_MAX' ? 30 : 15;
                                                    const mx = selectedPresetDraft === 'TURBO_MAX' ? (canTurboAlwaysOn ? 1440 : 240) : 480;
                                                    setPresetDurationMin(Math.max(mn, Math.min(mx, Number(e.target.value) || 60)));
                                                }}
                                                className="w-20 h-7 bg-slate-950 border-slate-700 text-slate-100 text-xs px-2"
                                            />
                                            <span className="text-[10px] text-slate-400">
                                                นาที (สูงสุด {selectedPresetDraft === 'TURBO_MAX' ? (canTurboAlwaysOn ? 'เปิดยาว' : '4 ชม.') : '8 ชม.'})
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {(() => {
                            const isRescueLegActive = (eaState?.current_leg ?? 0) > (eaState?.max_legs ?? 16);
                            const isAlreadyActive =
                                selectedPresetDraft === activePresetId &&
                                !scheduledPreset &&
                                (selectedPresetDraft === 'SAFE_STANDARD' || presetTimingMode === 'now');
                            const isTurboBlockedByRescue =
                                selectedPresetDraft === 'TURBO_MAX' &&
                                isRescueLegActive &&
                                presetTimingMode === 'now';
                            const isBtnBlocked = isAlreadyActive || isTurboBlockedByRescue;
                            return (
                                <Button
                                    disabled={
                                        saving ||
                                        isBtnBlocked ||
                                        (selectedPresetDraft === 'ULTRA_SAFE' && !isV114OrHigher) ||
                                        (selectedPresetDraft === 'TURBO_MAX' && !isV110OrHigher)
                                    }
                                    onClick={() => setConfirmPresetDialog(true)}
                                    className={cn(
                                        'w-full font-bold text-xs',
                                        isBtnBlocked
                                            ? 'bg-slate-800 border border-slate-700 text-slate-400 cursor-not-allowed hover:bg-slate-800'
                                            : selectedPresetDraft === 'TURBO_MAX'
                                            ? 'bg-orange-500 hover:bg-orange-400 text-slate-950'
                                            : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                    )}
                                >
                                    {saving ? (
                                        <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                                    ) : isAlreadyActive ? (
                                        <CheckCircle2 className="w-4 h-4 mr-1.5 text-emerald-400" />
                                    ) : isTurboBlockedByRescue ? (
                                        <ShieldAlert className="w-4 h-4 mr-1.5 text-amber-400" />
                                    ) : (
                                        <Rocket className="w-4 h-4 mr-1.5" />
                                    )}
                                    {isAlreadyActive
                                        ? `กำลังใช้งาน ${getPresetLabel(selectedPresetDraft)} อยู่แล้ว`
                                        : isTurboBlockedByRescue
                                        ? 'รอไม้ RESCUE LEG 17 ปิดก่อนเปิด TURBO MAX'
                                        : selectedPresetDraft === 'SAFE_STANDARD'
                                        ? 'สลับกลับเป็น SAFE STANDARD'
                                        : selectedPresetDraft === 'ULTRA_SAFE'
                                        ? 'เปิดใช้งาน ULTRA SAFE (Low-DD)'
                                        : presetTimingMode === 'schedule'
                                        ? `ตั้งเวลาล่วงหน้า ${getPresetLabel(selectedPresetDraft)}`
                                        : `เปิดใช้งาน ${getPresetLabel(selectedPresetDraft)}`}
                                </Button>
                            );
                        })()}
                    </div>
                )}

                {/* Collapsible Panel 3: Setting (Read-Only Summary + Locked Customize) */}
                {activeDrawer === 'setting' && (
                    <div className="p-3 sm:p-4 border-t border-cyan-500/20 space-y-3 font-mono bg-[#081022]">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                            <span className="text-xs sm:text-sm font-bold text-cyan-300 flex items-center gap-1.5">
                                <Sliders className="w-4 h-4" /> ACTIVE CONFIGURATION
                            </span>
                            <span className="text-[10px] text-slate-400">
                                โหมด: <strong className="text-emerald-300">{activePresetId}</strong>
                            </span>
                        </div>

                        {/* Read-Only Summary of Running EA Config */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                            <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-2.5 py-1.5">
                                <div className="text-slate-400 text-[10px]">Lot / Dist</div>
                                <div className="text-slate-100 font-bold">{lotSize} / {totalDist} pts</div>
                            </div>
                            <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-2.5 py-1.5">
                                <div className="text-slate-400 text-[10px]">Spacing</div>
                                <div className="text-cyan-300 font-bold">
                                    {SPACING_MODES.find((m) => String(m.value) === spacingMode)?.label.split(':')[1]?.trim() || spacingMode}
                                </div>
                            </div>
                            <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-2.5 py-1.5">
                                <div className="text-slate-400 text-[10px]">Profit / Lock</div>
                                <div className="text-emerald-300 font-bold">{profitStart} / {profitLock} (+{profitTrail})</div>
                            </div>
                            <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-2.5 py-1.5">
                                <div className="text-slate-400 text-[10px]">Rescue SL / TO</div>
                                <div className="text-amber-300 font-bold">{rescueSL} / {rescueTimeout}m</div>
                            </div>
                        </div>

                        {/* Customize Unlock Toggle */}
                        {!showCustomize ? (
                            <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                                <div className="text-[11px] font-sans text-slate-400">
                                    แนะนำใช้ปุ่ม <strong className="text-amber-300">Preset</strong> เพื่อความปลอดภัย — หากต้องการปรับแต่งค่าเองกด Customize (จะไม่กระทบค่ามาตรฐานใน Preset)
                                </div>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setShowCustomize(true)}
                                    className="shrink-0 border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/15 text-xs gap-1.5"
                                >
                                    <Unlock className="w-3.5 h-3.5" />
                                    Customize (ตั้งค่าเอง)
                                </Button>
                            </div>
                        ) : (
                            <div className="space-y-3 pt-1">
                                <div className="flex items-center justify-between text-[11px] text-purple-300 bg-purple-950/30 border border-purple-500/30 rounded-lg px-2.5 py-1.5">
                                    <span>โหมดปรับแต่งเอง (CUSTOM) — ไม่มีผลต่อค่ามาตรฐานใน Preset</span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowCustomize(false);
                                            setShowRescueCustomize(false);
                                        }}
                                        className="text-slate-400 hover:text-slate-200 underline text-[10px]"
                                    >
                                        ซ่อน
                                    </button>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                                    <div>
                                        <Label className="text-[11px] text-slate-400">Lot Size</Label>
                                        <Input type="number" step="0.01" min="0.01" value={lotSize} onChange={(e) => setLotSize(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                    </div>
                                    <div>
                                        <Label className="text-[11px] text-slate-400">Total Dist (pts)</Label>
                                        <Input type="number" min="50" value={totalDist} onChange={(e) => setTotalDist(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                    </div>
                                    <div className="col-span-2">
                                        <Label className="text-[11px] text-slate-400">Spacing Mode</Label>
                                        <select value={spacingMode} onChange={(e) => setSpacingMode(e.target.value)} className="w-full h-8 rounded-md bg-slate-950 border border-slate-700 text-slate-100 px-2 mt-1 text-xs">
                                            {SPACING_MODES.map((m) => (
                                                <option key={m.value} value={m.value}>{m.label}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <Label className="text-[11px] text-slate-400">Profit Start</Label>
                                        <Input type="number" min="1" value={profitStart} onChange={(e) => setProfitStart(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                    </div>
                                    <div>
                                        <Label className="text-[11px] text-slate-400">Profit Lock</Label>
                                        <Input type="number" min="0" value={profitLock} onChange={(e) => setProfitLock(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                    </div>
                                    <div>
                                        <Label className="text-[11px] text-slate-400">Trail Step</Label>
                                        <Input type="number" step="0.5" min="0.1" value={profitTrail} onChange={(e) => setProfitTrail(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                    </div>
                                </div>

                                <div className="flex flex-wrap gap-4 text-xs pt-1">
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input type="checkbox" checked={closeBySide} onChange={(e) => setCloseBySide(e.target.checked)} />
                                        Close by Side
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input type="checkbox" checked={closeByBasket} onChange={(e) => setCloseByBasket(e.target.checked)} />
                                        Close by Basket
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input type="checkbox" checked={closeByLegSets} onChange={(e) => setCloseByLegSets(e.target.checked)} />
                                        Close by Leg Sets
                                    </label>
                                </div>

                                {/* Nested Rescue & Trim Settings (Extra Locked Layer) */}
                                <div className="rounded-xl border border-amber-500/30 bg-amber-950/15 p-2.5 space-y-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setShowRescueCustomize((v) => !v)}
                                        className="w-full flex items-center justify-between text-xs font-bold text-amber-300"
                                    >
                                        <span className="flex items-center gap-1.5">
                                            {showRescueCustomize ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                                            ตั้งค่า Rescue &amp; Smart Trim (ขั้นสูง — ระวังการปรับแก้)
                                        </span>
                                        <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', showRescueCustomize && 'rotate-180')} />
                                    </button>

                                    {showRescueCustomize && (
                                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs pt-1 border-t border-amber-500/20">
                                            <div>
                                                <Label className="text-[11px] text-slate-400">Rescue SL (ค่าบวก)</Label>
                                                <Input type="number" min="1" value={rescueSL} onChange={(e) => setRescueSL(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                            </div>
                                            <div>
                                                <Label className="text-[11px] text-slate-400">Rescue Timeout (min)</Label>
                                                <Input type="number" min="5" value={rescueTimeout} onChange={(e) => setRescueTimeout(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                            </div>
                                            <div>
                                                <Label className="text-[11px] text-slate-400">Trim Gate Mode</Label>
                                                <select value={trimGateMode} onChange={(e) => setTrimGateMode(e.target.value)} className="w-full h-8 rounded-md bg-slate-950 border border-slate-700 text-slate-100 px-2 mt-1 text-xs">
                                                    <option value="2">2: Hybrid Min (แนะนำ)</option>
                                                    <option value="0">0: Fixed Dollar</option>
                                                    <option value="1">1: % of Balance</option>
                                                </select>
                                            </div>
                                            <div>
                                                <Label className="text-[11px] text-slate-400">Early Start</Label>
                                                <Input type="number" min="100" value={earlyStartUSD} onChange={(e) => setEarlyStartUSD(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                            </div>
                                            <div>
                                                <Label className="text-[11px] text-slate-400">Early Stop</Label>
                                                <Input type="number" min="50" value={earlyStopUSD} onChange={(e) => setEarlyStopUSD(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                            </div>
                                            <div>
                                                <Label className="text-[11px] text-slate-400">Emerg Start</Label>
                                                <Input type="number" min="200" value={emergStartUSD} onChange={(e) => setEmergStartUSD(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                            </div>
                                            <div>
                                                <Label className="text-[11px] text-slate-400">Emerg Stop</Label>
                                                <Input type="number" min="100" value={emergStopUSD} onChange={(e) => setEmergStopUSD(e.target.value)} className="bg-slate-950 border-slate-700 text-slate-100 mt-1 h-8" />
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <Button disabled={saving} onClick={() => setConfirmSaveCustom(true)} className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs">
                                    {saving ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <CheckCircle2 className="w-4 h-4 mr-1.5" />}
                                    บันทึกค่า Customize ส่งไปยัง MT5
                                </Button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Main Grid: Sci-Fi Concentric Ring + Telemetry Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                {/* Left: Compact Left-Edge VU-Meter Ladder + 16-Leg Concentric Ripple Core */}
                <Card className="lg:col-span-5 border-cyan-500/25 bg-[#070d1c]/95 text-slate-100">
                    <CardContent className="p-2 sm:p-3 flex flex-col items-center">
                        <div className="relative w-full flex items-center justify-center">
                            {/* Compact Left-Edge Order Price VU-Meter Ladder (Zero ring shrink on mobile) */}
                            {Array.isArray(eaState?.open_orders) && (() => {
                                const oo = eaState.open_orders;
                                const isResActive = (eaState?.current_leg || 0) > maxLegs;
                                const showBuyAnc = (eaState?.buy_anchor ?? 0) > 0 && !(isResActive && eaState?.active_side === 'SELL');
                                const showSellAnc = (eaState?.sell_anchor ?? 0) > 0 && !(isResActive && eaState?.active_side === 'BUY');
                                const curMid =
                                    eaState?.bid && eaState?.ask
                                        ? (eaState.bid + eaState.ask) / 2
                                        : eaState?.bid || eaState?.ask || 0;
                                const ptsList: number[] = [];
                                if (curMid > 0) ptsList.push(curMid);
                                oo.forEach((o) => {
                                    if (o[1] > 0) ptsList.push(o[1]);
                                });
                                if (showBuyAnc) ptsList.push(eaState!.buy_anchor);
                                if (showSellAnc) ptsList.push(eaState!.sell_anchor);
                                const rawMax = ptsList.length > 0 ? Math.max(...ptsList) : 100;
                                const rawMin = ptsList.length > 0 ? Math.min(...ptsList) : 0;
                                const rawSpan = Math.max(2, rawMax - rawMin);
                                const pad = rawSpan * 0.08;
                                const maxP = rawMax + pad;
                                const minP = rawMin - pad;
                                const toPct = (p: number) => Math.max(0, Math.min(100, ((maxP - p) / (maxP - minP)) * 100));
                                const upperDistPts = curMid > 0 ? Math.max(0, Math.round((rawMax - curMid) * 100)) : 0;
                                const lowerDistPts = curMid > 0 ? Math.max(0, Math.round((curMid - rawMin) * 100)) : 0;
                                const maxPct = toPct(rawMax);
                                const minPct = toPct(rawMin);
                                const curPct = curMid > 0 ? toPct(curMid) : 50;
                                const upperSpanPct = Math.max(0, curPct - maxPct);
                                const lowerSpanPct = Math.max(0, minPct - curPct);
                                return (
                                    <div
                                        className="absolute left-0 top-1 bottom-1 w-[34px] sm:w-[40px] z-10 rounded-lg border border-cyan-500/25 bg-[#040a16]/95 flex flex-col px-0.5 py-1 shadow-[inset_0_0_12px_rgba(6,182,212,0.08)]"
                                        title={`VU Ladder: ${oo.length} ไม้ (Span ${(rawSpan * 100).toFixed(0)} pts | High +${upperDistPts} / Low -${lowerDistPts})`}
                                    >
                                        <span className="text-[6.5px] font-mono tracking-tighter text-slate-500 text-center leading-none tabular-nums">
                                            {maxP.toFixed(1)}
                                        </span>
                                        <div className="relative flex-1 my-1 border-x border-slate-700/40 bg-[repeating-linear-gradient(to_bottom,rgba(148,163,184,0.07)_0px,rgba(148,163,184,0.07)_1px,transparent_1px,transparent_14px)]">
                                            {oo.map((o, idx) => {
                                                const sd = o[0];
                                                const pr = o[1];
                                                const lg = o[2];
                                                const isRes = sd === 'R';
                                                const isBuy = sd === 'B';
                                                return (
                                                    <div
                                                        key={`${sd}-${pr}-${idx}`}
                                                        style={{ top: `${toPct(pr).toFixed(2)}%` }}
                                                        onMouseEnter={() => setHoveredVuOrder({ side: sd, price: pr, leg: lg })}
                                                        onClick={() => setHoveredVuOrder({ side: sd, price: pr, leg: lg })}
                                                        className={cn(
                                                            'absolute -translate-y-1/2 cursor-pointer transition-all hover:brightness-125',
                                                            isRes
                                                                ? 'left-[1px] right-[1px] h-[2px] bg-amber-400 z-[3]'
                                                                : isBuy
                                                                ? 'left-[2px] right-[2px] h-[1px] bg-cyan-400/95'
                                                                : 'left-[2px] right-[2px] h-[1px] bg-rose-400/95'
                                                        )}
                                                    />
                                                );
                                            })}
                                            {showBuyAnc && (
                                                <span
                                                    style={{ top: `${toPct(eaState!.buy_anchor).toFixed(2)}%` }}
                                                    className="absolute -left-[2px] -translate-y-1/2 text-[8px] leading-none text-sky-400 font-black pointer-events-none z-[4]"
                                                >
                                                    ▸
                                                </span>
                                            )}
                                            {showSellAnc && (
                                                <span
                                                    style={{ top: `${toPct(eaState!.sell_anchor).toFixed(2)}%` }}
                                                    className="absolute -right-[2px] -translate-y-1/2 text-[8px] leading-none text-rose-400 font-black pointer-events-none z-[4]"
                                                >
                                                    ◂
                                                </span>
                                            )}
                                            {curMid > 0 && (
                                                <div
                                                    style={{ top: `${curPct.toFixed(2)}%` }}
                                                    className="absolute left-0 right-0 h-[1.5px] bg-slate-100 shadow-[0_0_5px_rgba(241,245,249,0.9)] -translate-y-1/2 pointer-events-none z-[5]"
                                                >
                                                    <span className="absolute right-[1px] -top-[9px] text-[6px] tracking-tighter leading-tight font-mono font-extrabold bg-slate-100 text-slate-950 px-0.5 rounded-[2px] tabular-nums">
                                                        {curMid.toFixed(0)}
                                                    </span>
                                                </div>
                                            )}
                                            {/* Vertical distance dimension lines (High <-> Current <-> Low) */}
                                            {curMid > 0 && (upperDistPts > 0 || lowerDistPts > 0) && (
                                                <div className="absolute top-0 bottom-0 left-[calc(100%+5px)] w-[30px] pointer-events-none z-[6]">
                                                    {upperDistPts > 0 && (
                                                        <div
                                                            style={{
                                                                top: `${maxPct.toFixed(2)}%`,
                                                                height: `${upperSpanPct.toFixed(2)}%`,
                                                            }}
                                                            className="absolute left-0 w-[1px] bg-sky-400/60"
                                                        >
                                                            <span className="absolute top-0 left-0 w-[4px] h-[1px] bg-sky-400/80" />
                                                            <span className="absolute bottom-0 left-0 w-[4px] h-[1px] bg-sky-400/80" />
                                                            <span
                                                                className={cn(
                                                                    'absolute left-[4px] text-[6.5px] font-mono leading-none font-bold text-sky-300 bg-[#040a16]/85 px-0.5 py-[1px] rounded-[2px] tabular-nums whitespace-nowrap',
                                                                    upperSpanPct >= 10
                                                                        ? 'top-1/2 -translate-y-1/2'
                                                                        : '-top-[9px]'
                                                                )}
                                                            >
                                                                +{upperDistPts}
                                                            </span>
                                                        </div>
                                                    )}
                                                    {lowerDistPts > 0 && (
                                                        <div
                                                            style={{
                                                                top: `${curPct.toFixed(2)}%`,
                                                                height: `${lowerSpanPct.toFixed(2)}%`,
                                                            }}
                                                            className="absolute left-0 w-[1px] bg-rose-400/60"
                                                        >
                                                            <span className="absolute top-0 left-0 w-[4px] h-[1px] bg-rose-400/80" />
                                                            <span className="absolute bottom-0 left-0 w-[4px] h-[1px] bg-rose-400/80" />
                                                            <span
                                                                className={cn(
                                                                    'absolute left-[4px] text-[6.5px] font-mono leading-none font-bold text-rose-300 bg-[#040a16]/85 px-0.5 py-[1px] rounded-[2px] tabular-nums whitespace-nowrap',
                                                                    lowerSpanPct >= 10
                                                                        ? 'top-1/2 -translate-y-1/2'
                                                                        : '-bottom-[9px]'
                                                                )}
                                                            >
                                                                -{lowerDistPts}
                                                            </span>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        <span className="text-[6.5px] font-mono tracking-tighter text-slate-500 text-center leading-none tabular-nums">
                                            {minP.toFixed(1)}
                                        </span>
                                        <div className="flex justify-between text-[6px] font-mono leading-none mt-0.5 px-0.5">
                                            <span className="text-sky-400">B</span>
                                            <span className="text-amber-400">R</span>
                                            <span className="text-rose-400">S</span>
                                        </div>
                                    </div>
                                );
                            })()}

                            <canvas
                                ref={canvasRef}
                                width={360}
                                height={360}
                                className="max-w-full h-auto"
                            />
                            {/* Core Overlay */}
                            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
                                <span
                                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border mb-1 ${
                                        (eaState?.current_leg || 0) > maxLegs
                                            ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                                            : eaState?.active_side === 'BUY'
                                            ? 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                                            : eaState?.active_side === 'SELL'
                                            ? 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                                            : 'bg-slate-800/80 text-slate-300 border-slate-600'
                                    }`}
                                >
                                    {(eaState?.current_leg || 0) > maxLegs
                                        ? `RESCUE ${eaState?.current_leg}${
                                              eaState?.active_side && eaState.active_side !== 'NONE' && eaState.active_side !== 'WAIT'
                                                  ? ` • ${eaState.active_side}`
                                                  : ''
                                          }`
                                        : `LEG ${eaState?.current_leg || 0}/${maxLegs} • ${
                                              eaState?.active_side || 'WAIT'
                                          }`}
                                </span>
                                <div
                                    className={`text-xl font-mono font-extrabold ${
                                        totalP >= 0 ? 'text-emerald-300' : 'text-rose-400'
                                    }`}
                                >
                                    {totalP >= 0 ? '+' : '-'}{Math.abs(totalP).toFixed(2)}
                                </div>
                                <span className="text-[10px] font-mono text-slate-400 mt-0.5">
                                    Ord {eaState?.active_leg_orders ?? 0}/7
                                </span>
                                {(() => {
                                    const rItem = eaState?.legs?.[maxLegs];
                                    const isRes = (eaState?.current_leg || 0) > maxLegs || Boolean(rItem && rItem.orders > 0);
                                    if (!isRes) return null;
                                    const rPnl =
                                        eaState?.rescue_profit !== undefined
                                            ? Number(eaState.rescue_profit)
                                            : Number(rItem?.profit ?? 0);
                                    const rSl = Math.max(1, Number(eaState?.rescue_sl_eff || 15));
                                    const rTp = Math.max(1, Number(eaState?.rescue_tp_start || 12));
                                    const pct = Math.max(0, Math.min(100, ((rPnl + rSl) / (rSl + rTp)) * 100));
                                    const zeroPct = (rSl / (rSl + rTp)) * 100;
                                    return (
                                        <div className="mt-1 flex flex-col items-center w-[108px]">
                                            <span
                                                className={`text-[9px] font-mono font-bold tabular-nums ${
                                                    rPnl >= 0 ? 'text-cyan-300' : 'text-amber-300'
                                                }`}
                                            >
                                                R17: {rPnl >= 0 ? '+' : '-'}{Math.abs(rPnl).toFixed(2)}
                                            </span>
                                            <div className="relative w-full h-[4px] mt-0.5 rounded-full bg-slate-800/90 overflow-hidden border border-slate-700/60">
                                                <div
                                                    style={{ left: `${zeroPct.toFixed(1)}%` }}
                                                    className="absolute top-0 bottom-0 w-[1px] bg-slate-400/70"
                                                />
                                                <div
                                                    style={{
                                                        left: `${pct.toFixed(1)}%`,
                                                        transform: 'translateX(-50%)',
                                                    }}
                                                    className={`absolute -top-[1px] w-[6px] h-[6px] rounded-full ${
                                                        rPnl >= 0
                                                            ? 'bg-cyan-300 shadow-[0_0_6px_rgba(34,211,238,0.9)]'
                                                            : 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]'
                                                    }`}
                                                />
                                            </div>
                                            <div className="w-full flex justify-between text-[6.5px] font-mono text-slate-500 mt-[1px] tabular-nums">
                                                <span>-{rSl.toFixed(0)}</span>
                                                <span>+{rTp.toFixed(0)}</span>
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>
                        </div>

                        {hoveredVuOrder && Array.isArray(eaState?.open_orders) && (
                            <div className="w-full mt-1.5 rounded-md border border-slate-800 bg-slate-900/80 px-2.5 py-1 flex items-center justify-between text-[10px] font-mono">
                                <span className={hoveredVuOrder.side === 'R' ? 'text-amber-300 font-bold' : hoveredVuOrder.side === 'B' ? 'text-sky-300 font-bold' : 'text-rose-300 font-bold'}>
                                    {hoveredVuOrder.side === 'R' ? 'RESCUE' : hoveredVuOrder.side === 'B' ? 'BUY' : 'SELL'} L{hoveredVuOrder.leg} @ {hoveredVuOrder.price.toFixed(2)}
                                </span>
                                <button type="button" onClick={() => setHoveredVuOrder(null)} className="text-slate-500 hover:text-slate-300">
                                    ×
                                </button>
                            </div>
                        )}

                        {/* Anchors */}
                        <div className="w-full grid grid-cols-2 gap-2 mt-2 font-mono text-xs">
                            <div className="rounded-lg bg-sky-950/30 border border-sky-500/25 px-3 py-1.5 flex justify-between">
                                <span className="text-sky-400">BUY ANCHOR</span>
                                <span className="font-bold text-slate-100">
                                    {(eaState?.buy_anchor ?? 0).toFixed(2)}
                                </span>
                            </div>
                            <div className="rounded-lg bg-rose-950/30 border border-rose-500/25 px-3 py-1.5 flex justify-between">
                                <span className="text-rose-400">SELL ANCHOR</span>
                                <span className="font-bold text-slate-100">
                                    {(eaState?.sell_anchor ?? 0).toFixed(2)}
                                </span>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                {/* Right: Profit Groups, Protection HUD, 16-Leg Equalizer */}
                <div className="lg:col-span-7 space-y-3">
                    {/* Profit Groups */}
                    <div className="grid grid-cols-3 gap-2 font-mono">
                        <div className="rounded-xl border border-sky-500/25 bg-[#081226] p-3">
                            <div className="text-[10px] text-sky-400">BUY TOTAL ({eaState?.open_buy ?? 0})</div>
                            <div
                                className={`text-base font-extrabold mt-0.5 ${
                                    buyP >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                            >
                                {buyP >= 0 ? '+' : '-'}{Math.abs(buyP).toFixed(2)}
                            </div>
                        </div>
                        <div className="rounded-xl border border-rose-500/25 bg-[#081226] p-3">
                            <div className="text-[10px] text-rose-400">SELL TOTAL ({eaState?.open_sell ?? 0})</div>
                            <div
                                className={`text-base font-extrabold mt-0.5 ${
                                    sellP >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                            >
                                {sellP >= 0 ? '+' : '-'}{Math.abs(sellP).toFixed(2)}
                            </div>
                        </div>
                        <div className="rounded-xl border border-cyan-500/25 bg-[#081226] p-3">
                            <div className="text-[10px] text-cyan-300">ALL BASKET ({eaState?.open_pos ?? 0})</div>
                            <div
                                className={`text-base font-extrabold mt-0.5 ${
                                    totalP >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                            >
                                {totalP >= 0 ? '+' : '-'}{Math.abs(totalP).toFixed(2)}
                            </div>
                        </div>
                    </div>

                    {/* v1.06 Fixed-Dollar Protection & Recovery HUD */}
                    <Card className="border-cyan-500/25 bg-[#070d1c]/95 text-slate-100">
                        <CardContent className="p-3.5 space-y-3 font-mono">
                            <div className="flex items-center justify-between text-xs">
                                <span className="text-cyan-300 font-bold flex items-center gap-1.5">
                                    <ShieldAlert className="w-4 h-4 text-cyan-400" />
                                    PROTECTION &amp; RECOVERY HUD (v1.12 Hybrid)
                                </span>
                                <span className="text-[11px] text-emerald-300">
                                    ProfitBank: {(eaState?.profit_bank ?? 0).toFixed(2)}
                                </span>
                            </div>

                            {/* Early Smart Trim + S1-S4 LEDs */}
                            <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-2.5 space-y-2">
                                <div className="flex items-center justify-between text-xs">
                                    <span
                                        className={
                                            eaState?.early_active
                                                ? 'text-amber-300 font-bold'
                                                : 'text-slate-300'
                                        }
                                    >
                                        Early Smart Trim:{' '}
                                        {eaState?.early_active ? 'ACTIVE' : 'READY'} (S:
                                        {eaState?.early_signals ?? 0}/4)
                                    </span>
                                    <span className="text-slate-400">
                                        -{curLoss.toFixed(0)} / -{earlyTarget}
                                    </span>
                                </div>
                                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                                    <div
                                        className={`h-full transition-all duration-300 ${
                                            eaState?.early_active ? 'bg-amber-400' : 'bg-cyan-400'
                                        }`}
                                        style={{
                                            width: `${Math.min(100, (curLoss / earlyTarget) * 100)}%`,
                                        }}
                                    />
                                </div>
                                <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                                    {[
                                        { label: 'S1 Imbal', on: eaState?.early_s1 },
                                        { label: 'S2 Cluster', on: eaState?.early_s2 },
                                        { label: 'S3 Drain', on: eaState?.early_s3 },
                                        { label: 'S4 Stuck', on: eaState?.early_s4 },
                                    ].map((sig) => (
                                        <div
                                            key={sig.label}
                                            className={`px-2 py-1 rounded border text-center ${
                                                sig.on
                                                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-300 font-bold'
                                                    : 'bg-slate-950/60 border-slate-800 text-slate-500'
                                            }`}
                                        >
                                            {sig.label}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Emergency Trim + Rescue Drain */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-2.5">
                                    <div className="flex justify-between">
                                        <span
                                            className={
                                                eaState?.emerg_active
                                                    ? 'text-rose-400 font-bold'
                                                    : 'text-slate-300'
                                            }
                                        >
                                            Emerg Trim: {eaState?.emerg_active ? 'ACTIVE' : 'READY'}
                                        </span>
                                        <span className="text-slate-400">
                                            -{curLoss.toFixed(0)} / -{emergTarget}
                                        </span>
                                    </div>
                                    <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden mt-1.5">
                                        <div
                                            className="h-full bg-rose-500 transition-all duration-300"
                                            style={{
                                                width: `${Math.min(100, (curLoss / emergTarget) * 100)}%`,
                                            }}
                                        />
                                    </div>
                                </div>
                                <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-2.5 flex items-center justify-between">
                                    <span className="text-slate-300">Rescue Drain / Streak</span>
                                    <span className="text-amber-300 font-bold">
                                        -{(eaState?.rescue_drain_usd ?? 0).toFixed(2)} ({eaState?.rescue_sl_streak ?? 0}x)
                                    </span>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* 16-Leg Cumulative Equalizer (Mode A: Bar + Cum Curve, Mode B: Compact EA Table) */}
                    {(() => {
                        const clampedLegs = Math.min(16, Math.max(1, maxLegs));
                        const legByNum = new Map<number, RippleLegItem>();
                        legsArr.forEach((l) => {
                            if (l && l.leg >= 1 && l.leg <= clampedLegs) {
                                legByNum.set(l.leg, l);
                            }
                        });

                        let runOrd = 0;
                        let runPnl = 0;
                        const legRows = Array.from({ length: clampedLegs }, (_, idx) => {
                            const legNum = idx + 1;
                            const item = legByNum.get(legNum);
                            const ord = item?.orders || 0;
                            const legPnl = item?.profit || 0;
                            const rawSide = item?.side || 'NONE';
                            const sideTag =
                                ord === 0
                                    ? 'L'
                                    : rawSide === 'BUY'
                                    ? 'B'
                                    : rawSide === 'SELL'
                                    ? 'S'
                                    : 'M';
                            runOrd += ord;
                            runPnl += legPnl;
                            return {
                                leg: legNum,
                                sideTag,
                                ord,
                                cumOrd: runOrd,
                                legPnl,
                                setPnl: runPnl,
                            };
                        });

                        const maxAbsLeg = Math.max(10, ...legRows.map((r) => Math.abs(r.legPnl)));
                        const maxAbsSet = Math.max(20, ...legRows.map((r) => Math.abs(r.setPnl)));
                        const activeReadoutRow =
                            legRows.find((r) => r.leg === hoveredLeg) ||
                            legRows.find((r) => r.leg === (eaState?.current_leg || 1)) ||
                            legRows[0];

                        const getPalette = (r: (typeof legRows)[number]) => {
                            if (r.ord === 0) {
                                return { bar: '#1e293b', hex: '#64748b', textCls: 'text-slate-500' };
                            }
                            if (r.legPnl > 0) {
                                return { bar: '#10b981', hex: '#34d399', textCls: 'text-emerald-300' };
                            }
                            if (r.sideTag === 'S') {
                                return { bar: '#e11d48', hex: '#fb7185', textCls: 'text-rose-300' };
                            }
                            if (r.sideTag === 'B') {
                                return { bar: '#0891b2', hex: '#22d3ee', textCls: 'text-cyan-300' };
                            }
                            return { bar: '#d97706', hex: '#fbbf24', textCls: 'text-amber-300' };
                        };

                        const fmtSigned = (n: number) => {
                            const rounded = Math.round(n);
                            return rounded > 0 ? `+${rounded}` : `${rounded}`;
                        };

                        const totalRow = legRows[legRows.length - 1];
                        const svgW = 720;
                        const svgH = 128;
                        const barTop = 18;
                        const barH = 72;
                        const colW = svgW / clampedLegs;
                        const pts: string[] = [];

                        legRows.forEach((r, idx) => {
                            const cx = idx * colW + colW / 2;
                            const normSet = Math.abs(r.setPnl) / maxAbsSet;
                            const py =
                                r.setPnl >= 0
                                    ? barTop + 6
                                    : barTop + 8 + Math.round(normSet * (barH - 12));
                            pts.push(`${cx.toFixed(1)},${py.toFixed(1)}`);
                        });

                        const half = Math.ceil(clampedLegs / 2);
                        const leftRows = legRows.slice(0, half);
                        const rightRows = legRows.slice(half);

                        return (
                            <Card className="border-cyan-500/25 bg-[#070d1c]/95 text-slate-100">
                                <CardContent className="p-3.5 space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-mono text-slate-300 font-semibold">
                                                CUMULATIVE LEG SETS (1–{clampedLegs})
                                            </span>
                                            <span
                                                className={cn(
                                                    'text-[11px] font-mono px-1.5 py-0.5 rounded border',
                                                    totalRow.setPnl >= 0
                                                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                                        : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                                )}
                                            >
                                                {totalRow.cumOrd} Ord · Set {totalRow.setPnl >= 0 ? `+$${totalRow.setPnl.toFixed(0)}` : `-$${Math.abs(totalRow.setPnl).toFixed(0)}`}
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-1.5">
                                            {activeReadoutRow && (
                                                <span className="text-[11px] font-mono text-cyan-300 bg-cyan-950/40 border border-cyan-500/30 px-2 py-0.5 rounded tabular-nums">
                                                    {activeReadoutRow.sideTag}
                                                    {String(activeReadoutRow.leg).padStart(2, '0')} [{activeReadoutRow.ord}|{activeReadoutRow.cumOrd}] Leg {fmtSigned(activeReadoutRow.legPnl)} | Set {fmtSigned(activeReadoutRow.setPnl)}
                                                </span>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setLegViewMode((m) => (m === 'chart' ? 'table' : 'chart'))
                                                }
                                                className="text-[11px] font-mono px-2 py-0.5 rounded border border-cyan-500/40 bg-slate-900/90 text-cyan-300 hover:bg-cyan-500/15 transition cursor-pointer"
                                                title="สลับรูปแบบการแสดงผล (กราฟ / ตารางรายขา)"
                                            >
                                                {legViewMode === 'chart' ? 'แบบ A: กราฟ ⇄' : 'แบบ B: ตาราง ⇄'}
                                            </button>
                                        </div>
                                    </div>

                                    {legViewMode === 'chart' ? (
                                        <div className="space-y-1.5">
                                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                                                <div className="flex flex-wrap items-center gap-2.5">
                                                    <span className="flex items-center gap-1">
                                                        <span className="w-2 h-2 rounded-xs bg-rose-500 inline-block" /> S
                                                    </span>
                                                    <span className="flex items-center gap-1">
                                                        <span className="w-2 h-2 rounded-xs bg-cyan-400 inline-block" /> B
                                                    </span>
                                                    <span className="flex items-center gap-1">
                                                        <span className="w-2 h-2 rounded-xs bg-amber-400 inline-block" /> M
                                                    </span>
                                                    <span className="flex items-center gap-1">
                                                        <span className="w-2 h-2 rounded-xs bg-emerald-400 inline-block" /> +Profit
                                                    </span>
                                                    <span className="flex items-center gap-1">
                                                        <span className="w-3 h-0.5 bg-sky-300 inline-block" /> Cum Set
                                                    </span>
                                                </div>
                                                <span className="text-slate-500">บน = Ord | ล่าง = Leg PnL</span>
                                            </div>

                                            <div className="w-full overflow-x-auto">
                                                <svg
                                                    viewBox={`0 0 ${svgW} ${svgH}`}
                                                    className="w-full min-w-[520px] h-auto select-none"
                                                    onMouseLeave={() => setHoveredLeg(null)}
                                                >
                                                    {legRows.map((r, idx) => {
                                                        const cx = idx * colW + colW / 2;
                                                        const barW = colW - 8;
                                                        const x = idx * colW + 4;
                                                        const pal = getPalette(r);
                                                        const h =
                                                            r.ord === 0
                                                                ? 4
                                                                : Math.max(
                                                                      10,
                                                                      Math.round(
                                                                          (Math.abs(r.legPnl) / maxAbsLeg) * barH
                                                                      )
                                                                  );
                                                        const y = barTop + (barH - h);
                                                        const pad = String(r.leg).padStart(2, '0');
                                                        const isHov = hoveredLeg === r.leg;

                                                        return (
                                                            <g
                                                                key={r.leg}
                                                                className="cursor-pointer"
                                                                onMouseEnter={() => setHoveredLeg(r.leg)}
                                                            >
                                                                <rect
                                                                    x={x}
                                                                    y={barTop}
                                                                    width={barW}
                                                                    height={barH}
                                                                    rx={4}
                                                                    fill={isHov ? '#13233d' : '#0b1628'}
                                                                    stroke={isHov ? '#22d3ee' : 'none'}
                                                                    strokeWidth={isHov ? 1 : 0}
                                                                />
                                                                <rect
                                                                    x={x}
                                                                    y={y}
                                                                    width={barW}
                                                                    height={h}
                                                                    rx={4}
                                                                    fill={pal.bar}
                                                                    opacity={r.ord === 0 ? 0.35 : 0.9}
                                                                />
                                                                <text
                                                                    x={cx}
                                                                    y={12}
                                                                    textAnchor="middle"
                                                                    fill={r.ord === 0 ? '#64748b' : '#cbd5e1'}
                                                                    fontSize="11"
                                                                    fontFamily="monospace"
                                                                >
                                                                    {r.ord > 0 ? r.ord : '-'}
                                                                </text>
                                                                <text
                                                                    x={cx}
                                                                    y={barTop + barH + 13}
                                                                    textAnchor="middle"
                                                                    fill={pal.hex}
                                                                    fontSize="11"
                                                                    fontFamily="monospace"
                                                                    fontWeight="600"
                                                                >
                                                                    {r.sideTag}
                                                                    {pad}
                                                                </text>
                                                                <text
                                                                    x={cx}
                                                                    y={barTop + barH + 27}
                                                                    textAnchor="middle"
                                                                    fill="#94a3b8"
                                                                    fontSize="10.5"
                                                                    fontFamily="monospace"
                                                                >
                                                                    {fmtSigned(r.legPnl)}
                                                                </text>
                                                            </g>
                                                        );
                                                    })}
                                                    <polyline
                                                        fill="none"
                                                        stroke="#7dd3fc"
                                                        strokeWidth="2"
                                                        strokeLinejoin="round"
                                                        points={pts.join(' ')}
                                                        className="pointer-events-none"
                                                    />
                                                    {pts.map((pt, idx) => {
                                                        const [cx, cy] = pt.split(',');
                                                        const r = legRows[idx];
                                                        return (
                                                            <circle
                                                                key={r.leg}
                                                                cx={cx}
                                                                cy={cy}
                                                                r={hoveredLeg === r.leg ? 4 : 2.8}
                                                                fill={r.setPnl >= 0 ? '#34d399' : '#7dd3fc'}
                                                                stroke="#060d18"
                                                                strokeWidth="1.5"
                                                                className="pointer-events-none"
                                                            />
                                                        );
                                                    })}
                                                </svg>
                                            </div>
                                        </div>
                                    ) : (
                                        <div
                                            className="grid grid-cols-1 md:grid-cols-2 gap-x-3 gap-y-0.5"
                                            onMouseLeave={() => setHoveredLeg(null)}
                                        >
                                            {[leftRows, rightRows].map((colRows, colIdx) => (
                                                <div key={colIdx} className="space-y-0.5">
                                                    {colRows.map((r) => {
                                                        const pal = getPalette(r);
                                                        const pad = String(r.leg).padStart(2, '0');
                                                        const pct =
                                                            r.ord === 0
                                                                ? 0
                                                                : Math.max(
                                                                      6,
                                                                      Math.round(
                                                                          (Math.abs(r.legPnl) / maxAbsLeg) * 100
                                                                      )
                                                                  );
                                                        return (
                                                            <div
                                                                key={r.leg}
                                                                onMouseEnter={() => setHoveredLeg(r.leg)}
                                                                className={cn(
                                                                    'grid grid-cols-[36px_54px_1fr_84px] items-center gap-1.5 px-1.5 py-0.5 rounded font-mono text-[11px] cursor-pointer transition',
                                                                    hoveredLeg === r.leg
                                                                        ? 'bg-slate-800/80'
                                                                        : 'hover:bg-slate-800/50'
                                                                )}
                                                            >
                                                                <span className={cn('font-semibold', pal.textCls)}>
                                                                    {r.sideTag}
                                                                    {pad}
                                                                </span>
                                                                <span className="text-slate-400 tabular-nums">
                                                                    [{String(r.ord).padStart(2, ' ')}|{String(r.cumOrd).padStart(2, ' ')}]
                                                                </span>
                                                                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                                                                    <div
                                                                        className="h-full rounded-full transition-all duration-300"
                                                                        style={{
                                                                            width: `${pct}%`,
                                                                            backgroundColor: pal.bar,
                                                                        }}
                                                                    />
                                                                </div>
                                                                <span className="text-right tabular-nums">
                                                                    <span className={pal.textCls}>
                                                                        {fmtSigned(r.legPnl)}
                                                                    </span>
                                                                    <span className="text-slate-600"> | </span>
                                                                    <span
                                                                        className={
                                                                            r.setPnl >= 0
                                                                                ? 'text-emerald-300'
                                                                                : 'text-slate-300'
                                                                        }
                                                                    >
                                                                        {fmtSigned(r.setPnl)}
                                                                    </span>
                                                                </span>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </CardContent>
                            </Card>
                        );
                    })()}
                </div>
            </div>

            {/* Market Regime Indicator (7D / 30D + R1-R5 + 3 Green Signals) */}
            {(() => {
                const mr = eaState?.market_regime;
                if (!mr) {
                    return (
                        <div className="rounded-xl border border-slate-800 bg-[#060c1a]/80 px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                            <span className="flex items-center gap-1.5">
                                <Activity className="w-3.5 h-3.5 text-slate-500" />
                                MARKET REGIME (7D/30D)
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">
                                อัปเดต v1.12 เพื่อเปิดใช้
                            </span>
                        </div>
                    );
                }
                const w = regimeWindow === 'd7' ? mr.d7 : mr.d30;
                const eqGap = Math.max(0, (eaState?.balance ?? 0) - (eaState?.equity ?? 0));
                const sigClean = eqGap < 500;
                const sigSwing = (w?.br ?? 1) <= 0.50;
                const sigAdr = (w?.adr ?? 0) >= 8000;
                const greenCnt = (sigClean ? 1 : 0) + (sigSwing ? 1 : 0) + (sigAdr ? 1 : 0);

                // Pattern-based 5-regime classification (R1-R5)
                const profiles = [
                    { id: 'R1', name: 'POWER TREND', th: 'เทรนด์แรงต่อเนื่อง', adr: 10340, span: 67717, br: 0.56, hint: 'SAFE / TURBO MAX', cls: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/35' },
                    { id: 'R2', name: 'BOUNCE WAVE', th: 'คลื่นลงสลับเด้ง', adr: 9628, span: 39969, br: 0.48, hint: 'SAFE / TURBO MAX', cls: 'text-cyan-300 border-cyan-500/40 bg-cyan-950/35' },
                    { id: 'R3', name: 'WIDE RANGE', th: 'ไซด์เวย์กรอบกว้าง', adr: 8736, span: 24206, br: 0.42, hint: 'เน้น SAFE', cls: 'text-sky-300 border-sky-500/40 bg-sky-950/35' },
                    { id: 'R4', name: 'SLOW DRIFT', th: 'ซึมช้า แรงเหวี่ยงต่ำ', adr: 6928, span: 35679, br: 0.54, hint: 'เน้น SAFE รอจังหวะ', cls: 'text-amber-300 border-amber-500/40 bg-amber-950/35' },
                    { id: 'R5', name: 'WHIPSAW STORM', th: 'ลากแรง–ทุบสวนหนัก', adr: 10404, span: 72147, br: 0.70, hint: 'ระวัง DD สูง • ค้าง SAFE', cls: 'text-rose-300 border-rose-500/40 bg-rose-950/35' },
                ];
                const scaleSpan = regimeWindow === 'd7' ? 2.5 : 1;
                let best = profiles[2];
                let bestDist = Infinity;
                for (const p of profiles) {
                    const da = ((w?.adr ?? 0) - p.adr) / 3500;
                    const ds = ((w?.span ?? 0) * scaleSpan - p.span) / 40000;
                    const db = ((w?.br ?? 0.5) - p.br) / 0.25;
                    const dist = Math.sqrt(da * da * 1.4 + ds * ds + db * db * 1.2);
                    if (dist < bestDist) {
                        bestDist = dist;
                        best = p;
                    }
                }
                const matchPct = Math.max(45, Math.min(98, Math.round(100 - bestDist * 22)));
                const closes = Array.isArray(mr.closes) ? (regimeWindow === 'd7' ? mr.closes.slice(-7) : mr.closes) : [];
                const cMin = closes.length > 1 ? Math.min(...closes) : 0;
                const cMax = closes.length > 1 ? Math.max(...closes) : 1;
                const cSpan = Math.max(1, cMax - cMin);
                const sparkPts = closes
                    .map((c, i) => `${((i / Math.max(1, closes.length - 1)) * 220).toFixed(1)},${(38 - ((c - cMin) / cSpan) * 32).toFixed(1)}`)
                    .join(' ');

                return (
                    <div className="rounded-xl border border-cyan-500/25 bg-[#060c1a]/95 overflow-hidden font-mono">
                        <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <button
                                type="button"
                                onClick={() => setRegimeExpanded((v) => !v)}
                                className="flex flex-wrap items-center gap-2 text-left flex-1 min-w-0"
                            >
                                <span className={cn('px-2 py-0.5 rounded border text-[10px] font-bold', best.cls)}>
                                    {best.id} • {best.name} {matchPct}%
                                </span>
                                <span className="flex items-center gap-1" title={`3 สัญญาณเขียว: ${greenCnt}/3`}>
                                    <span className={cn('w-2 h-2 rounded-full', sigClean ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-slate-700')} />
                                    <span className={cn('w-2 h-2 rounded-full', sigSwing ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-slate-700')} />
                                    <span className={cn('w-2 h-2 rounded-full', sigAdr ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-slate-700')} />
                                </span>
                                <span className="text-slate-400 tabular-nums hidden sm:inline">
                                    ADR {(w?.adr ?? 0).toLocaleString()} • SPAN {((w?.span ?? 0) / 1000).toFixed(1)}k
                                </span>
                                <ChevronDown className={cn('w-3.5 h-3.5 text-slate-400 transition-transform', regimeExpanded && 'rotate-180')} />
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                                {(['d7', 'd30'] as const).map((k) => (
                                    <button
                                        key={k}
                                        type="button"
                                        onClick={() => setRegimeWindow(k)}
                                        className={cn(
                                            'px-2 py-0.5 rounded text-[10px] font-bold border transition-all',
                                            regimeWindow === k
                                                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                                                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                                        )}
                                    >
                                        {k === 'd7' ? '7D' : '30D'}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {regimeExpanded && (
                            <div className="px-3 pb-3 pt-2 border-t border-cyan-500/15 space-y-2.5 bg-[#040914]/90">
                                <div className="grid grid-cols-3 gap-2 text-[10px]">
                                    <div className={cn('rounded-lg border p-2', sigClean ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200' : 'border-slate-800 bg-slate-900/60 text-slate-400')}>
                                        <div className="font-bold">1. พอร์ตโล่ง</div>
                                        <div className="tabular-nums mt-0.5">EqGap {eqGap.toFixed(0)}</div>
                                    </div>
                                    <div className={cn('rounded-lg border p-2', sigSwing ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200' : 'border-slate-800 bg-slate-900/60 text-slate-400')}>
                                        <div className="font-bold">2. กราฟสลับทิศ</div>
                                        <div className="tabular-nums mt-0.5">B/R {(w?.br ?? 0).toFixed(2)}</div>
                                    </div>
                                    <div className={cn('rounded-lg border p-2', sigAdr ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200' : 'border-slate-800 bg-slate-900/60 text-slate-400')}>
                                        <div className="font-bold">3. แรงวิ่งถึงเกณฑ์</div>
                                        <div className="tabular-nums mt-0.5">ADR {(w?.adr ?? 0).toLocaleString()}</div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                                    {sparkPts && (
                                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                                            <div className="text-[9.5px] text-slate-400 mb-1 flex justify-between">
                                                <span>SPARKLINE ({regimeWindow === 'd7' ? '7D' : '30D'})</span>
                                                <span className="tabular-nums">
                                                    NET {(w?.net ?? 0) >= 0 ? '+' : ''}{(w?.net ?? 0).toLocaleString()} pts
                                                </span>
                                            </div>
                                            <svg viewBox="0 0 220 42" className="w-full h-10">
                                                <polyline fill="none" stroke="#22d3ee" strokeWidth="1.8" points={sparkPts} />
                                            </svg>
                                        </div>
                                    )}
                                    <div className="space-y-1.5 text-[10px]">
                                        <div className="font-sans text-slate-200">
                                            รูปแบบตรงสุด: <strong>{best.th}</strong> • คำแนะนำ: <strong className="text-cyan-300">{best.hint}</strong>
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                            {profiles.map((p) => (
                                                <span key={p.id} className={cn('px-1.5 py-0.5 rounded border text-[9px]', p.id === best.id ? p.cls : 'border-slate-800 text-slate-500')}>
                                                    {p.id}
                                                </span>
                                            ))}
                                        </div>
                                        <p className="text-[9.5px] font-sans text-slate-500">
                                            * อ้างอิงสถิติย้อนหลัง 5 เดือน เพื่อประเมินพฤติกรรมตลาด (ไม่ใช่การันตีผลลัพธ์ในอนาคต)
                                        </p>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                );
            })()}

            {/* Balance Transparency Strip (matches Rescue Drain & ProfitBank to MT5 Balance) */}
            <div className="rounded-lg border border-slate-800/80 bg-[#060c1a]/70 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-slate-400">
                <div className="flex flex-wrap items-center gap-3">
                    <span>
                        Rescue SL สะสม:{' '}
                        <strong className="text-amber-300 tabular-nums">
                            {eaState?.rescue_sl_streak ?? 0}x (-{(eaState?.rescue_drain_usd ?? 0).toFixed(2)})
                        </strong>
                    </span>
                    <span>
                        ProfitBank:{' '}
                        <strong className="text-emerald-300 tabular-nums">
                            {(eaState?.profit_bank ?? 0).toFixed(2)}
                        </strong>
                    </span>
                    {eaState?.fc_count !== undefined && (
                        <span>
                            ForceCut (3H):{' '}
                            <strong className="text-rose-300 tabular-nums">
                                {(eaState.fc_win_spent ?? 0).toFixed(0)}/{(eaState.fc_win_budget ?? 0).toFixed(0)} ({eaState.fc_count}x / -{(eaState.fc_sum ?? 0).toFixed(2)})
                            </strong>
                        </span>
                    )}
                </div>
                <span className="text-[9.5px] text-slate-500 font-sans">
                    * แถบประวัติแสดง 50 รอบล่าสุด (ซ่อนรายการตัดเล็ก &lt; 5.0)
                </span>
            </div>

            {/* Bottom Closed Cycle History Bar (Matched to Vortex RoundHistoryBar) */}
            <RoundHistoryBar
                rounds={eaState?.round_history}
                dailyPnl={eaState?.daily_pnl}
                hourlyPnl={eaState?.hourly_pnl}
                currency={eaState?.currency || 'USD'}
            />

            {/* Vortex-Style Confirmation Dialog with Live Telemetry Context */}
            <Dialog open={Boolean(confirmAction)} onOpenChange={(open) => !open && setConfirmAction(null)}>
                <DialogContent className="bg-[#0b0f19] border border-cyan-500/30 text-slate-100 max-w-sm rounded-2xl shadow-[0_0_40px_rgba(6,182,212,0.2)] font-mono">
                    <DialogHeader>
                        <DialogTitle className="text-sm font-bold text-rose-400 flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            {confirmAction === 'PAUSE'
                                ? 'ยืนยันหยุดออกไม้ใหม่ชั่วคราว (PAUSE)?'
                                : confirmAction === 'RESUME'
                                ? 'ยืนยันกลับมาทำงานต่อ (RESUME)?'
                                : confirmAction === 'CLOSE_BUY'
                                ? 'ยืนยันปิดออเดอร์ฝั่ง BUY ทั้งหมด?'
                                : confirmAction === 'CLOSE_SELL'
                                ? 'ยืนยันปิดออเดอร์ฝั่ง SELL ทั้งหมด?'
                                : 'ยืนยันปิดออเดอร์ทั้งหมดและเริ่มรอบใหม่?'}
                        </DialogTitle>
                        <DialogDescription className="text-xs text-slate-400">
                            ตรวจสอบข้อมูลพอร์ตและกำไร/ขาดทุนลอยตัวก่อนส่งคำสั่งไปยัง MT5 (Port {port})
                        </DialogDescription>
                    </DialogHeader>

                    <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2 text-xs">
                        <div className="flex justify-between">
                            <span className="text-slate-400">จำนวนออเดอร์ที่จะปิด:</span>
                            <strong className="text-slate-100">
                                {confirmAction === 'CLOSE_BUY'
                                    ? `${eaState?.open_buy ?? 0} ไม้ (BUY)`
                                    : confirmAction === 'CLOSE_SELL'
                                    ? `${eaState?.open_sell ?? 0} ไม้ (SELL)`
                                    : `${eaState?.open_pos ?? 0} ไม้ (BUY ${eaState?.open_buy ?? 0} / SELL ${eaState?.open_sell ?? 0})`}
                            </strong>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-400">กำไร/ขาดทุนส่วนที่จะปิด:</span>
                            {(() => {
                                const targetP =
                                    confirmAction === 'CLOSE_BUY'
                                        ? buyP
                                        : confirmAction === 'CLOSE_SELL'
                                        ? sellP
                                        : totalP;
                                return (
                                    <strong className={targetP >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                        {targetP >= 0 ? '+' : '-'}{Math.abs(targetP).toFixed(2)} ({eaState?.currency || 'USD'})
                                    </strong>
                                );
                            })()}
                        </div>
                        <div className="flex justify-between border-t border-slate-800 pt-1.5">
                            <span className="text-slate-400">ขาปัจจุบัน / ProfitBank:</span>
                            <strong className="text-cyan-300">
                                Leg {eaState?.current_leg ?? 0}/{maxLegs} • {(eaState?.profit_bank ?? 0).toFixed(2)}
                            </strong>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-400">Balance / Equity:</span>
                            <span className="text-slate-200">
                                {balanceVal.toLocaleString('en-US', { minimumFractionDigits: 2 })} / {equityVal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </span>
                        </div>
                    </div>

                    <DialogFooter className="grid grid-cols-2 gap-2 sm:gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={saving}
                            onClick={() => setConfirmAction(null)}
                            className="border-slate-700 bg-slate-900 text-slate-300 text-xs"
                        >
                            ยกเลิก
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            disabled={saving}
                            onClick={() => {
                                const act = confirmAction;
                                setConfirmAction(null);
                                if (act === 'PAUSE') {
                                    sendCommand({ action: 'PAUSE' }, 'สั่งหยุดออกไม้ใหม่ชั่วคราว (PAUSE) แล้ว');
                                } else if (act === 'RESUME') {
                                    sendCommand({ action: 'RESUME' }, 'สั่งเริ่มรัน EA ต่อ (RESUME) แล้ว');
                                } else if (act === 'CLOSE_BUY') {
                                    sendCommand({ action: 'CLOSE_BUY' }, 'ส่งคำสั่งปิดฝั่ง BUY ทั้งหมดแล้ว');
                                } else if (act === 'CLOSE_SELL') {
                                    sendCommand({ action: 'CLOSE_SELL' }, 'ส่งคำสั่งปิดฝั่ง SELL ทั้งหมดแล้ว');
                                } else if (act === 'CLOSE_ALL') {
                                    sendCommand({ action: 'CLOSE_ALL' }, 'ส่งคำสั่งปิดออเดอร์ทั้งหมดและเริ่มรอบใหม่แล้ว');
                                }
                            }}
                            className="font-bold text-xs"
                        >
                            ยืนยันส่งคำสั่ง
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Confirmation Dialog: Apply / Schedule Preset */}
            <Dialog open={confirmPresetDialog} onOpenChange={setConfirmPresetDialog}>
                <DialogContent className="bg-[#070d1c] border border-amber-500/40 text-slate-100 max-w-md font-mono">
                    <DialogHeader>
                        <DialogTitle className="text-amber-300 flex items-center gap-2 text-base">
                            <Rocket className="w-5 h-5" />
                            ยืนยันการเปลี่ยน Preset
                        </DialogTitle>
                        <DialogDescription className="text-slate-400 text-xs font-sans">
                            ตรวจสอบรายละเอียดโหมดและเวลาท้องถิ่น ({localTimeZone}) ก่อนส่งคำสั่งไปยังพอร์ต #{port}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-2 text-xs">
                        <div className="flex justify-between">
                            <span className="text-slate-400">โหมดที่เลือก:</span>
                            <strong className={selectedPresetDraft === 'TURBO_MAX' ? 'text-orange-400' : 'text-amber-300'}>
                                {getPresetLabel(selectedPresetDraft)}
                            </strong>
                        </div>
                        {selectedPresetDraft === 'TURBO_MAX' && (
                            <div className="rounded-lg bg-orange-950/50 border border-orange-500/40 p-2 text-[10.5px] font-sans text-orange-200">
                                ⚠️ <strong>ยืนยันความเสี่ยงสูง:</strong> โหมดนี้จะปรับ <strong>Lot 0.02</strong> + <strong>Rescue SL 25</strong> + <strong>PosLeg1</strong> ชั่วคราว หากตลาดสวนทางอาจเกิด Drawdown สูงกว่าปกติ ผู้ใช้ยอมรับความเสี่ยงเองในช่วงเวลาที่กำหนด
                            </div>
                        )}
                        {selectedPresetDraft !== 'SAFE_STANDARD' && (
                            <>
                                <div className="flex justify-between">
                                    <span className="text-slate-400">เวลาเริ่ม:</span>
                                    <strong className="text-cyan-300">
                                        {presetTimingMode === 'schedule'
                                            ? formatLocalTime(new Date(presetStartLocal).toISOString())
                                            : 'เริ่มทันที'}
                                    </strong>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-400">ระยะเวลา:</span>
                                    <strong className="text-emerald-300">
                                        {selectedPresetDraft === 'TURBO_MAX' && canTurboAlwaysOn && presetDurationMin === 0
                                            ? 'เปิดยาว 24 ชม. (จนกว่าจะสลับกลับเอง)'
                                            : `${presetDurationMin} นาที (คืนค่า SAFE STANDARD อัตโนมัติ)`}
                                    </strong>
                                </div>
                            </>
                        )}
                        <div className="flex justify-between border-t border-slate-800 pt-1.5">
                            <span className="text-slate-400">พอร์ต / ออเดอร์ค้าง:</span>
                            <span className="text-slate-200">
                                #{port} • {eaState?.open_pos ?? 0} ไม้ ({totalP >= 0 ? '+' : ''}{totalP.toFixed(2)})
                            </span>
                        </div>
                        <p className="text-[10px] font-sans text-slate-400 border-t border-slate-800/80 pt-1.5">
                            หมายเหตุ: การเปลี่ยน Preset มีผลกับ <strong className="text-slate-200">ไม้ใหม่</strong> เท่านั้น — ไม้เดิมที่เปิดอยู่จะคง Lot เดิมจนกว่าจะปิดรอบ
                        </p>
                    </div>

                    <DialogFooter className="grid grid-cols-2 gap-2 sm:gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={saving}
                            onClick={() => setConfirmPresetDialog(false)}
                            className="border-slate-700 bg-slate-900 text-slate-300 text-xs"
                        >
                            ยกเลิก
                        </Button>
                        <Button
                            type="button"
                            disabled={saving}
                            onClick={handleApplyPresetConfirmed}
                            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs"
                        >
                            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
                            ยืนยันส่งคำสั่ง
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Confirmation Dialog: Save Custom Settings */}
            <Dialog open={confirmSaveCustom} onOpenChange={setConfirmSaveCustom}>
                <DialogContent className="bg-[#070d1c] border border-purple-500/40 text-slate-100 max-w-md font-mono">
                    <DialogHeader>
                        <DialogTitle className="text-purple-300 flex items-center gap-2 text-base">
                            <Sliders className="w-5 h-5" />
                            ยืนยันการบันทึกค่า Customize
                        </DialogTitle>
                        <DialogDescription className="text-slate-400 text-xs font-sans">
                            การบันทึกค่าด้วยตนเองจะเปลี่ยนโหมดเป็น CUSTOM และยกเลิกตารางเวลา Preset ที่ตั้งไว้ (ไม่มีผลต่อค่ามาตรฐานของ Preset)
                        </DialogDescription>
                    </DialogHeader>

                    <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-1.5 text-xs">
                        <div className="flex justify-between">
                            <span className="text-slate-400">Lot / Dist / Spacing:</span>
                            <span className="text-slate-100">{lotSize} / {totalDist} pts / Mode {spacingMode}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-400">Profit Start / Lock / Step:</span>
                            <span className="text-emerald-300">{profitStart} / {profitLock} / {profitTrail}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-400">Rescue SL / Timeout:</span>
                            <span className="text-amber-300">{Math.max(1, Math.abs(Number(rescueSL) || 15))} / {rescueTimeout} min</span>
                        </div>
                    </div>

                    <DialogFooter className="grid grid-cols-2 gap-2 sm:gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={saving}
                            onClick={() => setConfirmSaveCustom(false)}
                            className="border-slate-700 bg-slate-900 text-slate-300 text-xs"
                        >
                            ยกเลิก
                        </Button>
                        <Button
                            type="button"
                            disabled={saving}
                            onClick={handleSaveSettings}
                            className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs"
                        >
                            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
                            ยืนยันบันทึก CUSTOM
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
