'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import { toast } from 'sonner';
import {
    Activity,
    AlertTriangle,
    ArrowUpDown,
    BarChart3,
    CheckCircle2,
    Clock,
    Crown,
    Database,
    ExternalLink,
    Eye,
    EyeOff,
    Gauge,
    Layers,
    Loader2,
    Pause,
    Play,
    Radio,
    RefreshCw,
    Search,
    Server,
    ShieldAlert,
    TrendingDown,
    TrendingUp,
    Wallet,
    Wrench,
    X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

const OWNER_EMAIL = 'juntarasate@gmail.com';

interface RippleLeg {
    leg: number;
    side: 'BUY' | 'SELL' | 'NONE';
    orders: number;
    profit: number;
}

interface RippleActiveConfig {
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
    rescue_sl_usd?: number;
    rescue_timeout_min?: number;
    trim_gate_mode?: number;
    early_start_usd?: number;
    early_stop_usd?: number;
    emerg_start_usd?: number;
    emerg_stop_usd?: number;
}

interface RipplePortItem {
    port_number: string;
    port_name: string | null;
    owner_name: string | null;
    owner_email: string | null;
    license_active: boolean;
    license_expiry: string | null;
    is_test_port: boolean;
    is_online: boolean;
    has_synced: boolean;
    last_ping: string | null;
    ea_version: string | null;
    is_outdated: boolean;
    symbol: string;
    currency: string;
    balance: number;
    equity: number;
    margin_level: number;
    total_profit: number;
    buy_profit: number;
    sell_profit: number;
    dd_pct: number;
    open_buy: number;
    open_sell: number;
    open_pos: number;
    current_leg: number;
    max_legs: number;
    active_side: string;
    active_leg_orders: number;
    profit_bank: number;
    rescue_sl_streak: number;
    rescue_drain_usd: number;
    early_active: boolean;
    early_signals: number;
    early_s1: boolean;
    early_s2: boolean;
    early_s3: boolean;
    early_s4: boolean;
    emerg_active: boolean;
    paused: boolean;
    has_pending_cmd: boolean;
    balance_status: 'OK' | 'NEAR_LIMIT' | 'BELOW_MIN' | 'STOP_LIMIT' | 'UNKNOWN';
    effective_min_balance: number;
    effective_acc_min_balance: number;
    config_warnings: string[];
    active_config: RippleActiveConfig | null;
    legs: RippleLeg[];
    round_history: any[];
    history_stats: {
        rounds: number;
        grid_count: number;
        cut_count: number;
        sum_pnl: number;
        total_trades: number;
        avg_duration_sec: number;
    };
    telemetry?: {
        viewer_active: boolean;
        last_viewed_at: string | null;
        sync_interval_sec: number;
        actual_gap_sec: number;
        req_bytes: number;
        res_bytes: number;
        stored_bytes: number;
        syncs_last_60m: number;
        kb_last_60m: number;
        est_req_per_min: number;
        est_monthly_mb: number;
        anomalies: string[];
        has_live_telemetry: boolean;
    };
}

interface TrafficSummary {
    active_viewers: number;
    online_ports: number;
    req_last_60m: number;
    kb_last_60m: number;
    est_req_per_min: number;
    est_kb_per_min: number;
    total_db_bytes: number;
    anomaly_ports: number;
    timeline_60m: Array<{ slot: number; label: string; reqs: number; kb: number }>;
    projected_monthly: {
        market_days: number;
        vercel_invocations: number;
        vercel_limit_hobby: number;
        vercel_bandwidth_mb: number;
        vercel_bandwidth_limit_mb: number;
        supabase_egress_mb: number;
        supabase_egress_limit_free_mb: number;
        supabase_egress_limit_pro_mb: number;
        supabase_db_mb: number;
        supabase_db_limit_free_mb: number;
        max_ports_active_1h_day?: number;
        max_ports_pure_idle?: number;
    };
}

type FilterKey = 'ALL' | 'ONLINE' | 'OFFLINE' | 'RESCUE' | 'TRIM' | 'LOW_BAL' | 'OUTDATED' | 'WARN';
type SortKey = 'DD' | 'BALANCE' | 'LEG' | 'HISTORY' | 'ONLINE';
type CommandAction = 'PAUSE' | 'RESUME' | 'CLOSE_BUY' | 'CLOSE_SELL' | 'CLOSE_ALL';

const SPACING_LABELS: Record<number, string> = {
    0: 'GEO',
    1: 'EXP',
    2: 'LIN',
    3: 'FIB',
    4: 'EQ',
};

const TRIM_GATE_LABELS: Record<number, string> = {
    0: 'Fixed',
    1: '% Bal',
    2: 'Hybrid',
};

function fmtNum(val: number, digits = 2): string {
    return Number(val || 0).toLocaleString('en-US', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
}

function fmtSigned(val: number, digits = 2): string {
    const n = Number(val || 0);
    return `${n > 0 ? '+' : ''}${fmtNum(n, digits)}`;
}

function fmtPingAgo(iso: string | null): string {
    if (!iso) return 'ยังไม่เคยซิงค์';
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return `${diffSec} วิที่แล้ว`;
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} นาทีที่แล้ว`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} ชม.ที่แล้ว`;
    return `${Math.floor(diffSec / 86400)} วันที่แล้ว`;
}

function fmtDuration(sec: number): string {
    if (!sec || sec <= 0) return '-';
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const remM = m % 60;
    return `${h}h ${remM}m`;
}

function fmtRoundTime(unixSec: number): string {
    if (!unixSec) return '-';
    const d = new Date(unixSec * 1000);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:${mi}`;
}

export default function AdminRippleDashboardPage() {
    const router = useRouter();
    const [authorized, setAuthorized] = useState(false);
    const [checkingAuth, setCheckingAuth] = useState(true);

    const [ports, setPorts] = useState<RipplePortItem[]>([]);
    const [trafficSummary, setTrafficSummary] = useState<TrafficSummary | null>(null);
    const [activeTab, setActiveTab] = useState<'overview' | 'traffic'>('overview');
    const [latestVersion, setLatestVersion] = useState('1.09');
    const [fetchedAt, setFetchedAt] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const [autoRefresh, setAutoRefresh] = useState(true);
    const [hideTestPorts, setHideTestPorts] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [filterKey, setFilterKey] = useState<FilterKey>('ALL');
    const [sortKey, setSortKey] = useState<SortKey>('DD');

    const [inspectingPort, setInspectingPort] = useState<RipplePortItem | null>(null);
    const [confirmCmd, setConfirmCmd] = useState<{ port: RipplePortItem; action: CommandAction } | null>(null);
    const [sendingCmd, setSendingCmd] = useState(false);

    useEffect(() => {
        const checkOwner = async () => {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user || user.email !== OWNER_EMAIL) {
                toast.error('หน้านี้สงวนสิทธิ์เฉพาะเจ้าของระบบเท่านั้น');
                router.replace('/admin');
                return;
            }
            setAuthorized(true);
            setCheckingAuth(false);
        };
        checkOwner();
    }, [router]);

    const fetchDashboard = useCallback(async (silent = false) => {
        if (!silent) setRefreshing(true);
        try {
            const res = await fetch('/api/admin/ripple-dashboard', { cache: 'no-store' });
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.error || 'โหลดข้อมูลไม่สำเร็จ');
            }
            setPorts(data.ports || []);
            setTrafficSummary(data.traffic_summary || null);
            setLatestVersion(data.latest_version || '1.11');
            setFetchedAt(data.fetched_at || new Date().toISOString());

            // Keep inspecting modal in sync with live updates
            setInspectingPort((prev) => {
                if (!prev) return null;
                return (data.ports || []).find((p: RipplePortItem) => p.port_number === prev.port_number) || prev;
            });
        } catch (err: any) {
            if (!silent) toast.error(err?.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูล');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        if (!authorized) return;
        fetchDashboard(false);
    }, [authorized, fetchDashboard]);

    useEffect(() => {
        if (!authorized || !autoRefresh) return;
        const timer = setInterval(() => fetchDashboard(true), 15000);
        return () => clearInterval(timer);
    }, [authorized, autoRefresh, fetchDashboard]);

    const executeConfirmedCommand = async () => {
        if (!confirmCmd) return;
        setSendingCmd(true);
        try {
            const res = await fetch('/api/admin/ripple-dashboard', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    port_number: confirmCmd.port.port_number,
                    action: confirmCmd.action,
                    confirmed: true,
                }),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.error || 'ส่งคำสั่งไม่สำเร็จ');
            }
            toast.success(`ส่งคำสั่ง ${confirmCmd.action} ไปยังพอร์ต ${confirmCmd.port.port_number} แล้ว (รอ EA ยืนยันรอบถัดไป)`);
            setConfirmCmd(null);
            fetchDashboard(true);
        } catch (err: any) {
            toast.error(err?.message || 'เกิดข้อผิดพลาดในการส่งคำสั่ง');
        } finally {
            setSendingCmd(false);
        }
    };

    // Base dataset respecting hideTestPorts toggle
    const basePorts = useMemo(() => {
        return hideTestPorts ? ports.filter((p) => !p.is_test_port) : ports;
    }, [ports, hideTestPorts]);

    // Fleet KPI summary
    const kpi = useMemo(() => {
        const total = basePorts.length;
        const online = basePorts.filter((p) => p.is_online).length;
        const offline = total - online;
        const paused = basePorts.filter((p) => p.is_online && p.paused).length;

        const uscPorts = basePorts.filter((p) => p.has_synced && p.currency === 'USC');
        const usdPorts = basePorts.filter((p) => p.has_synced && p.currency !== 'USC');

        const uscBalance = uscPorts.reduce((s, p) => s + p.balance, 0);
        const uscEquity = uscPorts.reduce((s, p) => s + p.equity, 0);
        const uscFloating = uscPorts.reduce((s, p) => s + p.total_profit, 0);

        const usdBalance = usdPorts.reduce((s, p) => s + p.balance, 0);
        const usdEquity = usdPorts.reduce((s, p) => s + p.equity, 0);
        const usdFloating = usdPorts.reduce((s, p) => s + p.total_profit, 0);

        let worstDDPort: RipplePortItem | null = null;
        basePorts.forEach((p) => {
            if (p.has_synced && (!worstDDPort || p.dd_pct > worstDDPort.dd_pct)) {
                worstDDPort = p;
            }
        });

        const totalRounds = basePorts.reduce((s, p) => s + p.history_stats.rounds, 0);
        const totalGrid = basePorts.reduce((s, p) => s + p.history_stats.grid_count, 0);
        const totalCut = basePorts.reduce((s, p) => s + p.history_stats.cut_count, 0);
        const totalHistPnlUsc = uscPorts.reduce((s, p) => s + p.history_stats.sum_pnl, 0);
        const winRate = totalRounds > 0 ? Math.round((totalGrid / totalRounds) * 100) : 0;

        const rescueCount = basePorts.filter((p) => p.current_leg > p.max_legs).length;
        const trimCount = basePorts.filter((p) => p.early_active || p.emerg_active).length;
        const lowBalCount = basePorts.filter((p) => p.balance_status === 'STOP_LIMIT' || p.balance_status === 'NEAR_LIMIT' || p.balance_status === 'BELOW_MIN').length;
        const outdatedCount = basePorts.filter((p) => p.is_outdated).length;
        const warnCount = basePorts.filter((p) => p.config_warnings.length > 0).length;

        return {
            total,
            online,
            offline,
            paused,
            uscCount: uscPorts.length,
            usdCount: usdPorts.length,
            uscBalance,
            uscEquity,
            uscFloating,
            usdBalance,
            usdEquity,
            usdFloating,
            worstDDPort: worstDDPort as RipplePortItem | null,
            totalRounds,
            totalGrid,
            totalCut,
            totalHistPnlUsc,
            winRate,
            rescueCount,
            trimCount,
            lowBalCount,
            outdatedCount,
            warnCount,
        };
    }, [basePorts]);

    // Filtered & sorted rows
    const visiblePorts = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const filtered = basePorts.filter((p) => {
            if (q) {
                const hay = `${p.port_number} ${p.port_name || ''} ${p.owner_name || ''} ${p.owner_email || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            switch (filterKey) {
                case 'ONLINE': return p.is_online;
                case 'OFFLINE': return !p.is_online;
                case 'RESCUE': return p.current_leg > p.max_legs;
                case 'TRIM': return p.early_active || p.emerg_active;
                case 'LOW_BAL': return p.balance_status === 'STOP_LIMIT' || p.balance_status === 'NEAR_LIMIT' || p.balance_status === 'BELOW_MIN';
                case 'OUTDATED': return p.is_outdated;
                case 'WARN': return p.config_warnings.length > 0;
                default: return true;
            }
        });

        const sorted = [...filtered];
        sorted.sort((a, b) => {
            if (sortKey === 'DD') {
                if (a.dd_pct !== b.dd_pct) return b.dd_pct - a.dd_pct;
                return b.balance - a.balance;
            }
            if (sortKey === 'BALANCE') return b.balance - a.balance;
            if (sortKey === 'LEG') {
                if (a.current_leg !== b.current_leg) return b.current_leg - a.current_leg;
                return b.open_pos - a.open_pos;
            }
            if (sortKey === 'HISTORY') return b.history_stats.sum_pnl - a.history_stats.sum_pnl;
            // ONLINE
            if (a.is_online !== b.is_online) return a.is_online ? -1 : 1;
            return b.balance - a.balance;
        });
        return sorted;
    }, [basePorts, searchQuery, filterKey, sortKey]);

    if (checkingAuth) {
        return (
            <div className="flex h-[60vh] items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
            </div>
        );
    }

    if (!authorized) return null;

    const actionMeta: Record<CommandAction, { label: string; desc: string; danger: boolean }> = {
        PAUSE: {
            label: 'หยุดออกไม้ใหม่ชั่วคราว (PAUSE)',
            desc: 'EA จะหยุดวางไม้ใหม่และยกเลิก Pending Grid ชั่วคราว แต่ยังคงดูแลปิดรวบออเดอร์ที่เปิดอยู่ตามปกติ',
            danger: false,
        },
        RESUME: {
            label: 'กลับมาทำงานต่อ (RESUME)',
            desc: 'EA จะกลับมาวาง Pending Grid และเปิดไม้ใหม่ตามเงื่อนไขปกติทันที',
            danger: false,
        },
        CLOSE_BUY: {
            label: 'ปิดออเดอร์ฝั่ง BUY ทั้งหมด',
            desc: 'สั่งปิดทุกออเดอร์ฝั่ง BUY ที่เปิดอยู่ในพอร์ตนี้ทันทีตามราคาตลาดปัจจุบัน',
            danger: true,
        },
        CLOSE_SELL: {
            label: 'ปิดออเดอร์ฝั่ง SELL ทั้งหมด',
            desc: 'สั่งปิดทุกออเดอร์ฝั่ง SELL ที่เปิดอยู่ในพอร์ตนี้ทันทีตามราคาตลาดปัจจุบัน',
            danger: true,
        },
        CLOSE_ALL: {
            label: 'ปิดออเดอร์ทั้งหมดทุกฝั่ง (CLOSE ALL)',
            desc: 'สั่งปิดทุกออเดอร์ทั้ง BUY และ SELL ในพอร์ตนี้ทันทีตามราคาตลาดและเริ่มรอบใหม่',
            danger: true,
        },
    };

    return (
        <div className="space-y-6 pb-12">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-border/60 pb-4">
                <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/30">
                            <Radio className="h-5 w-5 text-cyan-400" />
                        </div>
                        <h1 className="text-2xl font-bold tracking-tight text-foreground">
                            Smart Ripple Fleet Dashboard
                        </h1>
                        <Badge className="bg-amber-500/15 text-amber-300 border border-amber-500/40 gap-1">
                            <Crown className="h-3.5 w-3.5 fill-amber-400/40" />
                            Owner Only
                        </Badge>
                        <Badge variant="outline" className="border-cyan-500/40 text-cyan-300">
                            Latest v{latestVersion}
                        </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground mt-1">
                        ติดตามสถานะพอร์ต Smart EA | Ripple ทั้งหมดแบบเรียลไทม์ พร้อมตรวจสอบเวอร์ชัน ค่าตั้งค่า และความเสี่ยงทั้งฟาร์ม
                    </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <Button
                        size="sm"
                        variant={hideTestPorts ? 'default' : 'outline'}
                        onClick={() => setHideTestPorts((v) => !v)}
                        className="gap-1.5 text-xs"
                    >
                        {hideTestPorts ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        {hideTestPorts ? 'ซ่อนพอร์ตทดสอบอยู่' : 'แสดงพอร์ตทดสอบ'}
                    </Button>
                    <Button
                        size="sm"
                        variant={autoRefresh ? 'default' : 'outline'}
                        onClick={() => setAutoRefresh((v) => !v)}
                        className={`gap-1.5 text-xs ${autoRefresh ? 'bg-cyan-600 hover:bg-cyan-500 text-white' : ''}`}
                    >
                        <Clock className="h-3.5 w-3.5" />
                        Auto 15s: {autoRefresh ? 'ON' : 'OFF'}
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={() => fetchDashboard(false)}
                        disabled={refreshing}
                        className="gap-1.5 text-xs"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                        รีเฟรช
                    </Button>
                    {fetchedAt && (
                        <span className="text-xs text-muted-foreground">
                            อัปเดต {new Date(fetchedAt).toLocaleTimeString('th-TH')}
                        </span>
                    )}
                </div>
            </div>

            {/* Tab Switcher */}
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                <button
                    onClick={() => setActiveTab('overview')}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all border ${
                        activeTab === 'overview'
                            ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50 shadow-sm'
                            : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                >
                    <Layers className="h-4 w-4" />
                    ภาพรวมพอร์ต ({kpi.total})
                </button>
                <button
                    onClick={() => setActiveTab('traffic')}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all border ${
                        activeTab === 'traffic'
                            ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50 shadow-sm'
                            : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                >
                    <Gauge className="h-4 w-4" />
                    การรับส่งข้อมูล & โควต้า
                    {(trafficSummary?.active_viewers ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            {trafficSummary?.active_viewers} ดูสด
                        </span>
                    )}
                    {(trafficSummary?.anomaly_ports ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/40">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            {trafficSummary?.anomaly_ports} ผิดปกติ
                        </span>
                    )}
                </button>
            </div>

            {activeTab === 'overview' && (
            <>

            {/* Fleet KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
                {/* Card 1: Fleet Online */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>สถานะพอร์ตทั้งหมด</span>
                        <Activity className="h-4 w-4 text-cyan-400" />
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-2xl font-bold text-emerald-400">{kpi.online}</span>
                        <span className="text-sm text-slate-400">/ {kpi.total} พอร์ต</span>
                    </div>
                    <div className="mt-2 flex items-center gap-3 text-xs text-slate-400">
                        <span className="text-amber-300">Paused: {kpi.paused}</span>
                        <span className="text-slate-500">Offline: {kpi.offline}</span>
                    </div>
                </div>

                {/* Card 2: Total Balance & Equity */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>ทุนรวม Balance / Equity</span>
                        <Wallet className="h-4 w-4 text-blue-400" />
                    </div>
                    <div className="mt-2">
                        <div className="text-xl font-bold text-slate-100">
                            {fmtNum(kpi.uscBalance)} <span className="text-xs font-normal text-cyan-400">USC</span>
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                            Equity: <span className="text-slate-200">{fmtNum(kpi.uscEquity)}</span> ({kpi.uscCount} พอร์ต)
                        </div>
                        {kpi.usdCount > 0 && (
                            <div className="text-xs text-amber-300 mt-1">
                                USD: {fmtNum(kpi.usdBalance)} ({kpi.usdCount} พอร์ต)
                            </div>
                        )}
                    </div>
                </div>

                {/* Card 3: Floating PnL & Worst DD */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>ลอยตัวรวม & DD สูงสุด</span>
                        {kpi.uscFloating >= 0 ? (
                            <TrendingUp className="h-4 w-4 text-emerald-400" />
                        ) : (
                            <TrendingDown className="h-4 w-4 text-rose-400" />
                        )}
                    </div>
                    <div className={`mt-2 text-xl font-bold ${kpi.uscFloating >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {fmtSigned(kpi.uscFloating)} <span className="text-xs font-normal text-slate-400">USC</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                        {kpi.worstDDPort && kpi.worstDDPort.dd_pct > 0 ? (
                            <span>
                                Worst DD:{' '}
                                <span className={kpi.worstDDPort.dd_pct >= 15 ? 'text-rose-400 font-semibold' : 'text-amber-300'}>
                                    -{kpi.worstDDPort.dd_pct}%
                                </span>{' '}
                                (#{kpi.worstDDPort.port_number})
                            </span>
                        ) : (
                            <span className="text-emerald-400">ไม่มีพอร์ตติดลบหนัก</span>
                        )}
                    </div>
                </div>

                {/* Card 4: Cycle History Summary */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>สรุปปิดรวบ (History ล่าสุด)</span>
                        <Layers className="h-4 w-4 text-emerald-400" />
                    </div>
                    <div className={`mt-2 text-xl font-bold ${kpi.totalHistPnlUsc >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {fmtSigned(kpi.totalHistPnlUsc)} <span className="text-xs font-normal text-slate-400">USC</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                        <span className="text-emerald-300">{kpi.totalGrid} GRID</span>
                        <span>/</span>
                        <span className="text-rose-300">{kpi.totalCut} CUT</span>
                        <span className="text-cyan-300">({kpi.winRate}%)</span>
                    </div>
                </div>

                {/* Card 5: Health Alerts */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>จุดเฝ้าระวังทั้งฟาร์ม</span>
                        <ShieldAlert className="h-4 w-4 text-amber-400" />
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
                        <button onClick={() => setFilterKey('RESCUE')} className="text-left hover:underline">
                            Rescue 17:{' '}
                            <span className={kpi.rescueCount > 0 ? 'text-amber-400 font-bold' : 'text-slate-400'}>
                                {kpi.rescueCount}
                            </span>
                        </button>
                        <button onClick={() => setFilterKey('TRIM')} className="text-left hover:underline">
                            Trim ทำงาน:{' '}
                            <span className={kpi.trimCount > 0 ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                                {kpi.trimCount}
                            </span>
                        </button>
                        <button onClick={() => setFilterKey('LOW_BAL')} className="text-left hover:underline">
                            ทุนต่ำเกณฑ์:{' '}
                            <span className={kpi.lowBalCount > 0 ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                                {kpi.lowBalCount}
                            </span>
                        </button>
                        <button onClick={() => setFilterKey('OUTDATED')} className="text-left hover:underline">
                            เวอร์ชันเก่า:{' '}
                            <span className={kpi.outdatedCount > 0 ? 'text-yellow-300 font-bold' : 'text-slate-400'}>
                                {kpi.outdatedCount}
                            </span>
                        </button>
                    </div>
                </div>
            </div>

            {/* Filter Bar + Search + Sort */}
            <div className="flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                        [
                            { key: 'ALL', label: `ทั้งหมด (${kpi.total})` },
                            { key: 'ONLINE', label: `Online (${kpi.online})` },
                            { key: 'OFFLINE', label: `Offline (${kpi.offline})` },
                            { key: 'RESCUE', label: `Rescue 17 (${kpi.rescueCount})` },
                            { key: 'TRIM', label: `Trim (${kpi.trimCount})` },
                            { key: 'LOW_BAL', label: `ทุนต่ำ (${kpi.lowBalCount})` },
                            { key: 'OUTDATED', label: `เวอร์ชันเก่า (${kpi.outdatedCount})` },
                            { key: 'WARN', label: `Config เตือน (${kpi.warnCount})` },
                        ] as { key: FilterKey; label: string }[]
                    ).map((f) => (
                        <button
                            key={f.key}
                            onClick={() => setFilterKey(f.key)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors border ${
                                filterKey === f.key
                                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                                    : 'bg-slate-900/80 text-slate-400 border-slate-800 hover:text-slate-200'
                            }`}
                        >
                            {f.label}
                        </button>
                    ))}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <div className="relative w-56">
                        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <Input
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="ค้นหาเลขพอร์ต / ชื่อลูกค้า..."
                            className="pl-8 h-8 text-xs bg-slate-900 border-slate-700"
                        />
                    </div>
                    <div className="flex items-center gap-1 text-xs text-slate-400">
                        <ArrowUpDown className="h-3.5 w-3.5" />
                        <select
                            value={sortKey}
                            onChange={(e) => setSortKey(e.target.value as SortKey)}
                            className="h-8 rounded-md bg-slate-900 border border-slate-700 text-slate-200 px-2 text-xs"
                        >
                            <option value="DD">เรียงตาม DD สูงสุด</option>
                            <option value="BALANCE">เรียงตาม Balance สูงสุด</option>
                            <option value="LEG">เรียงตาม Leg สูงสุด</option>
                            <option value="HISTORY">เรียงตามกำไรปิดรวบ</option>
                            <option value="ONLINE">เรียงตาม Online ก่อน</option>
                        </select>
                    </div>
                </div>
            </div>

            {/* Fleet Table */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 overflow-hidden">
                {loading ? (
                    <div className="flex items-center justify-center py-16 text-slate-400 gap-2">
                        <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
                        กำลังโหลดข้อมูลพอร์ต Ripple ทั้งหมด...
                    </div>
                ) : visiblePorts.length === 0 ? (
                    <div className="py-16 text-center text-slate-400 text-sm">
                        ไม่พบพอร์ต Smart Ripple ที่ตรงกับเงื่อนไขที่เลือก
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800">
                                <tr>
                                    <th className="text-left py-3 px-3 font-medium">พอร์ต / เจ้าของ</th>
                                    <th className="text-right py-3 px-3 font-medium">Balance / Equity</th>
                                    <th className="text-right py-3 px-3 font-medium">Floating / DD</th>
                                    <th className="text-center py-3 px-3 font-medium">กริด / Leg</th>
                                    <th className="text-left py-3 px-3 font-medium">ระบบป้องกัน & Config</th>
                                    <th className="text-left py-3 px-3 font-medium">ปิดรวบล่าสุด</th>
                                    <th className="text-right py-3 px-3 font-medium">จัดการ</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                                {visiblePorts.map((p) => {
                                    const isRescue = p.current_leg > p.max_legs;
                                    const spacingCode = p.active_config?.spacing_mode !== undefined
                                        ? (SPACING_LABELS[p.active_config.spacing_mode] || '-')
                                        : '-';
                                    const recentBars = (p.round_history || []).slice(-10);

                                    return (
                                        <tr key={p.port_number} className="hover:bg-slate-900/50 transition-colors">
                                            {/* Port & Owner */}
                                            <td className="py-3 px-3 align-top">
                                                <div className="flex items-center gap-2">
                                                    <span
                                                        className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                                                            p.is_online
                                                                ? p.paused
                                                                    ? 'bg-amber-400'
                                                                    : 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                                                                : 'bg-slate-600'
                                                        }`}
                                                    />
                                                    <span className="font-mono font-bold text-slate-100 text-sm">
                                                        {p.port_number}
                                                    </span>
                                                    {p.ea_version && (
                                                        <span
                                                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                                                p.is_outdated
                                                                    ? 'bg-yellow-500/15 text-yellow-300 border-yellow-500/40'
                                                                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                                            }`}
                                                        >
                                                            v{p.ea_version}
                                                        </span>
                                                    )}
                                                    {p.is_test_port && (
                                                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-purple-500/15 text-purple-300 border border-purple-500/30">
                                                            TEST
                                                        </span>
                                                    )}
                                                    {p.paused && (
                                                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                                            PAUSED
                                                        </span>
                                                    )}
                                                    {p.telemetry?.viewer_active && (
                                                        <span
                                                            title={`กำลังเปิดดูสดบน Smart UI (ซิงค์ทุก ${p.telemetry.sync_interval_sec}s)`}
                                                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold"
                                                        >
                                                            <Eye className="h-2.5 w-2.5 animate-pulse" />
                                                            LIVE
                                                        </span>
                                                    )}
                                                    {(p.telemetry?.anomalies?.length ?? 0) > 0 && (
                                                        <span
                                                            title={`Traffic ผิดปกติ: ${p.telemetry?.anomalies.join(', ')}`}
                                                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/40"
                                                        >
                                                            <Gauge className="h-2.5 w-2.5" />
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-slate-300 mt-1 truncate max-w-[200px]">
                                                    {p.owner_name || p.port_name || 'ไม่ระบุชื่อ'}
                                                </div>
                                                <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                                                    <span>{p.symbol}</span>
                                                    <span>•</span>
                                                    <span>{fmtPingAgo(p.last_ping)}</span>
                                                    {p.is_online && p.telemetry && (
                                                        <>
                                                            <span>•</span>
                                                            <span className="font-mono text-slate-400">
                                                                {p.telemetry.sync_interval_sec}s / {(p.telemetry.req_bytes / 1024).toFixed(1)}KB
                                                            </span>
                                                        </>
                                                    )}
                                                </div>
                                            </td>

                                            {/* Balance / Equity */}
                                            <td className="py-3 px-3 text-right align-top font-mono">
                                                {p.has_synced ? (
                                                    <>
                                                        <div className="text-slate-100 font-semibold">
                                                            {fmtNum(p.balance)}{' '}
                                                            <span className="text-[10px] text-cyan-400">{p.currency}</span>
                                                        </div>
                                                        <div className="text-slate-400 text-[11px]">
                                                            Eq: {fmtNum(p.equity)}
                                                        </div>
                                                        {p.balance_status === 'STOP_LIMIT' && (
                                                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                                                ต่ำกว่าทุนผ่อนผัน
                                                            </span>
                                                        )}
                                                        {p.balance_status === 'NEAR_LIMIT' && (
                                                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                                                ใกล้เกณฑ์หยุดทุน
                                                            </span>
                                                        )}
                                                        {p.balance_status === 'BELOW_MIN' && (
                                                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] bg-yellow-500/15 text-yellow-300 border border-yellow-500/40">
                                                                ต่ำกว่าทุนแนะนำ
                                                            </span>
                                                        )}
                                                    </>
                                                ) : (
                                                    <span className="text-slate-500">รอซิงค์</span>
                                                )}
                                            </td>

                                            {/* Floating & DD */}
                                            <td className="py-3 px-3 text-right align-top font-mono">
                                                {p.has_synced ? (
                                                    <>
                                                        <div
                                                            className={`font-bold ${
                                                                p.total_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                                            }`}
                                                        >
                                                            {fmtSigned(p.total_profit)}
                                                        </div>
                                                        <div
                                                            className={`text-[11px] ${
                                                                p.dd_pct >= 20
                                                                    ? 'text-rose-400 font-bold'
                                                                    : p.dd_pct >= 10
                                                                    ? 'text-amber-300'
                                                                    : 'text-slate-400'
                                                            }`}
                                                        >
                                                            DD: {p.dd_pct > 0 ? `-${p.dd_pct}%` : '0%'}
                                                        </div>
                                                        <div className="text-[10px] text-slate-500 mt-0.5">
                                                            B:{fmtSigned(p.buy_profit, 0)} / S:{fmtSigned(p.sell_profit, 0)}
                                                        </div>
                                                    </>
                                                ) : (
                                                    <span className="text-slate-500">-</span>
                                                )}
                                            </td>

                                            {/* Grid / Leg */}
                                            <td className="py-3 px-3 text-center align-top">
                                                {p.has_synced ? (
                                                    <div className="space-y-1">
                                                        <div>
                                                            <span
                                                                className={`px-2 py-0.5 rounded font-mono font-bold text-[11px] border ${
                                                                    isRescue
                                                                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                                                                        : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                                                                }`}
                                                            >
                                                                {isRescue ? `RESCUE ${p.current_leg}` : `LEG ${p.current_leg}/${p.max_legs}`}
                                                            </span>
                                                        </div>
                                                        <div className="text-[11px] font-mono text-slate-300">
                                                            <span className="text-cyan-300">B:{p.open_buy}</span> /{' '}
                                                            <span className="text-rose-300">S:{p.open_sell}</span>{' '}
                                                            <span className="text-slate-500">({p.open_pos})</span>
                                                        </div>
                                                        <div className="text-[10px] text-slate-500 font-mono">
                                                            {spacingCode} • Lot {p.active_config?.lot_size ?? '-'}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-500">-</span>
                                                )}
                                            </td>

                                            {/* Protection & Config */}
                                            <td className="py-3 px-3 align-top">
                                                {p.has_synced ? (
                                                    <div className="space-y-1">
                                                        <div className="flex items-center gap-2 font-mono text-[11px]">
                                                            <span className="text-emerald-300">
                                                                Bank: {fmtNum(p.profit_bank)}
                                                            </span>
                                                            {p.rescue_sl_streak > 0 && (
                                                                <span className="text-amber-300">
                                                                    SLx{p.rescue_sl_streak} (-{fmtNum(p.rescue_drain_usd, 0)})
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="flex items-center gap-1 flex-wrap">
                                                            {p.emerg_active && (
                                                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/40 font-semibold">
                                                                    EMERG TRIM
                                                                </span>
                                                            )}
                                                            {p.early_active && (
                                                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                                                    EARLY TRIM ({p.early_signals}/4)
                                                                </span>
                                                            )}
                                                            {p.config_warnings.map((w, idx) => (
                                                                <span
                                                                    key={idx}
                                                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-rose-500/15 text-rose-300 border border-rose-500/30"
                                                                >
                                                                    <AlertTriangle className="h-2.5 w-2.5" />
                                                                    {w}
                                                                </span>
                                                            ))}
                                                            {!p.emerg_active && !p.early_active && p.config_warnings.length === 0 && (
                                                                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400">
                                                                    <CheckCircle2 className="h-3 w-3" />
                                                                    ปกติ (SL {p.active_config?.rescue_sl_usd ?? '-'})
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-500">-</span>
                                                )}
                                            </td>

                                            {/* Recent Cycles */}
                                            <td className="py-3 px-3 align-top">
                                                {p.history_stats.rounds > 0 ? (
                                                    <div className="space-y-1">
                                                        <div className="font-mono text-[11px]">
                                                            <span
                                                                className={`font-bold ${
                                                                    p.history_stats.sum_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                                                }`}
                                                            >
                                                                {fmtSigned(p.history_stats.sum_pnl)}
                                                            </span>
                                                            <span className="text-slate-500 ml-1.5">
                                                                {p.history_stats.grid_count}G/{p.history_stats.cut_count}C
                                                            </span>
                                                        </div>
                                                        <div className="flex items-end gap-0.5 h-5">
                                                            {recentBars.map((r, idx) => {
                                                                const pnl = Number(r[2] || 0);
                                                                const h = Math.max(4, Math.min(20, Math.round(Math.abs(pnl) / 4) + 4));
                                                                return (
                                                                    <div
                                                                        key={idx}
                                                                        title={`${fmtRoundTime(Number(r[0]))} | ${r[1]} ไม้ | ${fmtSigned(pnl)} (${r[4]})`}
                                                                        style={{ height: `${h}px` }}
                                                                        className={`w-1.5 rounded-t-sm ${
                                                                            pnl >= 0 ? 'bg-emerald-400/80' : 'bg-rose-400/80'
                                                                        }`}
                                                                    />
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-500 text-[11px]">ยังไม่มีประวัติ</span>
                                                )}
                                            </td>

                                            {/* Actions */}
                                            <td className="py-3 px-3 text-right align-top">
                                                <div className="flex items-center justify-end gap-1.5">
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        onClick={() => setInspectingPort(p)}
                                                        className="h-7 px-2 text-[11px] border-slate-700 hover:border-cyan-500/50"
                                                    >
                                                        รายละเอียด
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        onClick={() =>
                                                            setConfirmCmd({
                                                                port: p,
                                                                action: p.paused ? 'RESUME' : 'PAUSE',
                                                            })
                                                        }
                                                        disabled={!p.has_synced}
                                                        title={p.paused ? 'สั่งกลับมาทำงาน (ต้องยืนยัน)' : 'สั่งหยุดออกไม้ชั่วคราว (ต้องยืนยัน)'}
                                                        className={`h-7 px-2 text-[11px] ${
                                                            p.paused
                                                                ? 'border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10'
                                                                : 'border-amber-500/40 text-amber-300 hover:bg-amber-500/10'
                                                        }`}
                                                    >
                                                        {p.paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                                                    </Button>
                                                    <a
                                                        href={`/smart-ea?port=${encodeURIComponent(p.port_number)}`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="inline-flex items-center justify-center h-7 px-2 rounded-md border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/15 text-[11px] gap-1"
                                                        title="เปิดหน้า Smart UI ของพอร์ตนี้"
                                                    >
                                                        UI
                                                        <ExternalLink className="h-3 w-3" />
                                                    </a>
                                                </div>
                                                {p.has_pending_cmd && (
                                                    <div className="text-[10px] text-amber-300 mt-1">
                                                        รอ EA ยืนยันคำสั่ง...
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            </>
            )}

            {/* Traffic & Quotas Tab */}
            {activeTab === 'traffic' && (
                <div className="space-y-5">
                    {/* Top 4 Traffic KPI Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                            <div className="flex items-center justify-between text-xs text-slate-400">
                                <span>กำลังเปิดดูสด (Live Viewers)</span>
                                <Eye className="h-4 w-4 text-emerald-400" />
                            </div>
                            <div className="mt-2 flex items-baseline gap-2">
                                <span className="text-2xl font-bold text-emerald-400">
                                    {trafficSummary?.active_viewers ?? 0}
                                </span>
                                <span className="text-xs text-slate-400">
                                    / {trafficSummary?.online_ports ?? 0} พอร์ตออนไลน์
                                </span>
                            </div>
                            <div className="mt-1.5 text-[11px] text-slate-500">
                                มีคนดูสดซิงค์ทุก 15s • ไม่มีคนดูซิงค์ทุก 300s (5 นาที)
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                            <div className="flex items-center justify-between text-xs text-slate-400">
                                <span>อัตราการรับส่งปัจจุบัน</span>
                                <Activity className="h-4 w-4 text-cyan-400" />
                            </div>
                            <div className="mt-2 flex items-baseline gap-2 font-mono">
                                <span className="text-2xl font-bold text-cyan-300">
                                    {fmtNum(trafficSummary?.est_req_per_min ?? 0, 1)}
                                </span>
                                <span className="text-xs text-slate-400">req/นาที</span>
                            </div>
                            <div className="mt-1.5 text-[11px] text-slate-400 font-mono">
                                Bandwidth: <span className="text-slate-200">{fmtNum(trafficSummary?.est_kb_per_min ?? 0, 1)} KB/นาที</span>
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                            <div className="flex items-center justify-between text-xs text-slate-400">
                                <span>ปริมาณ EA Sync รอบ 60 นาทีล่าสุด</span>
                                <BarChart3 className="h-4 w-4 text-blue-400" />
                            </div>
                            <div className="mt-2 flex items-baseline gap-2 font-mono">
                                <span className="text-2xl font-bold text-slate-100">
                                    {(trafficSummary?.req_last_60m ?? 0).toLocaleString()}
                                </span>
                                <span className="text-xs text-slate-400">ครั้ง</span>
                            </div>
                            <div className="mt-1.5 text-[11px] text-slate-400 font-mono">
                                รวมข้อมูล: <span className="text-cyan-300">{fmtNum(trafficSummary?.kb_last_60m ?? 0, 1)} KB</span>
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                            <div className="flex items-center justify-between text-xs text-slate-400">
                                <span>ตรวจจับความผิดปกติ (EA Update Check)</span>
                                <ShieldAlert className="h-4 w-4 text-amber-400" />
                            </div>
                            <div className="mt-2 flex items-baseline gap-2">
                                <span
                                    className={`text-2xl font-bold ${
                                        (trafficSummary?.anomaly_ports ?? 0) > 0 ? 'text-rose-400' : 'text-emerald-400'
                                    }`}
                                >
                                    {trafficSummary?.anomaly_ports ?? 0}
                                </span>
                                <span className="text-xs text-slate-400">พอร์ตที่ผิดปกติ</span>
                            </div>
                            <div className="mt-1.5 text-[11px] text-slate-500">
                                เตือนเมื่อ Payload &gt; 4 KB หรือส่งถี่ &lt; 10 วิ
                            </div>
                        </div>
                    </div>

                    {/* Supabase & Vercel Quota Warning Bars */}
                    {trafficSummary && (
                        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-5 space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                <div>
                                    <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2 flex-wrap">
                                        <Server className="h-4 w-4 text-cyan-400" />
                                        คาดการณ์โควต้ารายเดือน — Supabase & Vercel (Idle 300s + ดูสดเฉลี่ย 1 ชม./วัน × 22 วัน)
                                        {trafficSummary.projected_monthly.max_ports_active_1h_day && (
                                            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                                                รองรับ ~{trafficSummary.projected_monthly.max_ports_active_1h_day}–{trafficSummary.projected_monthly.max_ports_pure_idle} พอร์ต (Hobby/Free)
                                            </span>
                                        )}
                                    </h2>
                                    <p className="text-xs text-slate-400 mt-0.5">
                                        ขีดเตือนเบื้องต้น: สีเขียว &lt; 50% (ปลอดภัย) • สีเหลือง 50–80% (เริ่มสูง) • สีแดง &gt; 80% (ใกล้เต็มลิมิต)
                                    </p>
                                </div>
                                <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
                                    <span className="inline-flex items-center gap-1">
                                        <span className="h-2 w-2 rounded-full bg-emerald-400" /> &lt;50%
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                        <span className="h-2 w-2 rounded-full bg-amber-400" /> 50-80%
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                        <span className="h-2 w-2 rounded-full bg-rose-500" /> &gt;80%
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {[
                                    {
                                        title: 'Vercel Function Invocations (Hobby 1M / เดือน)',
                                        icon: <Server className="h-3.5 w-3.5 text-cyan-400" />,
                                        used: trafficSummary.projected_monthly.vercel_invocations,
                                        limit: trafficSummary.projected_monthly.vercel_limit_hobby,
                                        usedLabel: `${trafficSummary.projected_monthly.vercel_invocations.toLocaleString()} req`,
                                        limitLabel: '1,000,000 req/mo',
                                        note: 'รวม EA Sync (Idle 300s / Live 15s) + Smart UI (15s และหยุดเมื่อพับจอ)',
                                    },
                                    {
                                        title: 'Vercel Data Transfer (Hobby 100 GB / เดือน)',
                                        icon: <Activity className="h-3.5 w-3.5 text-blue-400" />,
                                        used: trafficSummary.projected_monthly.vercel_bandwidth_mb,
                                        limit: trafficSummary.projected_monthly.vercel_bandwidth_limit_mb,
                                        usedLabel:
                                            trafficSummary.projected_monthly.vercel_bandwidth_mb >= 1024
                                                ? `${(trafficSummary.projected_monthly.vercel_bandwidth_mb / 1024).toFixed(2)} GB`
                                                : `${fmtNum(trafficSummary.projected_monthly.vercel_bandwidth_mb, 1)} MB`,
                                        limitLabel: '100 GB/mo',
                                        note: 'ปริมาณข้อมูล JSON ขาเข้า-ออกผ่าน Vercel API',
                                    },
                                    {
                                        title: 'Supabase Database Egress (Free 5 GB / Pro 250 GB)',
                                        icon: <Database className="h-3.5 w-3.5 text-emerald-400" />,
                                        used: trafficSummary.projected_monthly.supabase_egress_mb,
                                        limit: trafficSummary.projected_monthly.supabase_egress_limit_free_mb,
                                        usedLabel:
                                            trafficSummary.projected_monthly.supabase_egress_mb >= 1024
                                                ? `${(trafficSummary.projected_monthly.supabase_egress_mb / 1024).toFixed(2)} GB`
                                                : `${fmtNum(trafficSummary.projected_monthly.supabase_egress_mb, 1)} MB`,
                                        limitLabel: '5 GB (Free) / 250 GB (Pro)',
                                        note: `คิดเป็น ${((trafficSummary.projected_monthly.supabase_egress_mb / trafficSummary.projected_monthly.supabase_egress_limit_pro_mb) * 100).toFixed(2)}% ของแพ็กเกจ Supabase Pro`,
                                    },
                                    {
                                        title: 'Supabase Storage — เฉพาะข้อมูล Ripple (Free 500 MB)',
                                        icon: <Database className="h-3.5 w-3.5 text-purple-400" />,
                                        used: trafficSummary.projected_monthly.supabase_db_mb,
                                        limit: trafficSummary.projected_monthly.supabase_db_limit_free_mb,
                                        usedLabel: `${(trafficSummary.total_db_bytes / 1024).toFixed(1)} KB (${trafficSummary.projected_monthly.supabase_db_mb.toFixed(3)} MB)`,
                                        limitLabel: '500 MB (Free)',
                                        note: 'ขนาดรวมแถว rp_state_* และ rp_cmd_* ทั้งหมดในฐานข้อมูล',
                                    },
                                ].map((g, idx) => {
                                    const pct = g.limit > 0 ? (g.used / g.limit) * 100 : 0;
                                    const clamped = Math.min(100, Math.max(pct > 0 ? 1.5 : 0, pct));
                                    const barColor =
                                        pct >= 80
                                            ? 'bg-rose-500'
                                            : pct >= 50
                                            ? 'bg-amber-400'
                                            : 'bg-emerald-400';
                                    const textColor =
                                        pct >= 80
                                            ? 'text-rose-400'
                                            : pct >= 50
                                            ? 'text-amber-300'
                                            : 'text-emerald-400';

                                    return (
                                        <div key={idx} className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-2">
                                            <div className="flex items-center justify-between gap-2 text-xs">
                                                <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                                                    {g.icon}
                                                    {g.title}
                                                </span>
                                                <span className={`font-mono font-bold ${textColor}`}>
                                                    {pct.toFixed(2)}%
                                                </span>
                                            </div>
                                            {/* Progress track with 50% & 80% markers */}
                                            <div className="relative h-3 rounded-full bg-slate-800 overflow-hidden">
                                                <div
                                                    style={{ width: `${clamped}%` }}
                                                    className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                                                />
                                                <div
                                                    title="จุดเตือนเบื้องต้น 50%"
                                                    className="absolute top-0 bottom-0 left-[50%] w-px bg-amber-300/70"
                                                />
                                                <div
                                                    title="จุดเตือนใกล้ลิมิต 80%"
                                                    className="absolute top-0 bottom-0 left-[80%] w-px bg-rose-400/80"
                                                />
                                            </div>
                                            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                                                <span className="text-slate-200">{g.usedLabel}</span>
                                                <span>ลิมิต: {g.limitLabel}</span>
                                            </div>
                                            <div className="text-[11px] text-slate-500">{g.note}</div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* 60-Minute Traffic Timeline Chart (5-min intervals) */}
                    {trafficSummary && (
                        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-5">
                            <div className="flex items-center justify-between mb-4">
                                <div>
                                    <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                                        <BarChart3 className="h-4 w-4 text-cyan-400" />
                                        กราฟปริมาณ EA Sync ย้อนหลัง 60 นาที (แบ่งช่วงละ 5 นาที)
                                    </h2>
                                    <p className="text-xs text-slate-400 mt-0.5">
                                        ใช้สังเกตจังหวะข้อมูลพุ่งผิดปกติทันทีหลังจากอัปเดตเวอร์ชัน EA ใหม่
                                    </p>
                                </div>
                                <span className="text-xs font-mono text-slate-400">
                                    รวม {trafficSummary.req_last_60m} req / {fmtNum(trafficSummary.kb_last_60m, 1)} KB
                                </span>
                            </div>
                            <div className="grid grid-cols-12 gap-2 items-end h-36 pt-6">
                                {(() => {
                                    const maxReqs = Math.max(1, ...trafficSummary.timeline_60m.map((b) => b.reqs));
                                    return trafficSummary.timeline_60m.map((b) => {
                                        const pctH = b.reqs > 0 ? Math.max(10, Math.round((b.reqs / maxReqs) * 100)) : 4;
                                        return (
                                            <div key={b.slot} className="flex flex-col items-center h-full justify-end gap-1">
                                                <span className="text-[10px] font-mono text-slate-400">
                                                    {b.reqs > 0 ? b.reqs : ''}
                                                </span>
                                                <div
                                                    title={`เวลา ${b.label} | ${b.reqs} req | ${b.kb} KB`}
                                                    style={{ height: `${pctH}%` }}
                                                    className={`w-full rounded-t-md transition-all ${
                                                        b.reqs > 0
                                                            ? 'bg-gradient-to-t from-cyan-600/80 to-cyan-400/90'
                                                            : 'bg-slate-800/70'
                                                    }`}
                                                />
                                                <span className="text-[10px] font-mono text-slate-500">
                                                    {b.label}
                                                </span>
                                            </div>
                                        );
                                    });
                                })()}
                            </div>
                        </div>
                    )}

                    {/* Per-Port Traffic Breakdown Table */}
                    <div className="rounded-xl border border-slate-800 bg-slate-950/70 overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                            <h2 className="text-sm font-bold text-slate-100">
                                รายละเอียดการรับส่งข้อมูลรายพอร์ต ({basePorts.length} พอร์ต)
                            </h2>
                            <span className="text-xs text-slate-400">
                                เกณฑ์ปกติ v1.09: Payload ~1–2.5 KB • ซิงค์ 300s (ไม่มีคนดู) / 15s (มีคนดูสด)
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800">
                                    <tr>
                                        <th className="text-left py-2.5 px-3 font-medium">พอร์ต / เวอร์ชัน</th>
                                        <th className="text-center py-2.5 px-3 font-medium">การดูสด (Smart UI)</th>
                                        <th className="text-center py-2.5 px-3 font-medium">ความถี่ซิงค์ (ตั้ง/จริง)</th>
                                        <th className="text-right py-2.5 px-3 font-medium">ขนาดส่งเข้า (Req)</th>
                                        <th className="text-right py-2.5 px-3 font-medium">ขนาดตอบกลับ (Res)</th>
                                        <th className="text-right py-2.5 px-3 font-medium">DB Row</th>
                                        <th className="text-right py-2.5 px-3 font-medium">60 นาทีล่าสุด</th>
                                        <th className="text-right py-2.5 px-3 font-medium">คาดการณ์/เดือน</th>
                                        <th className="text-left py-2.5 px-3 font-medium">สถานะ</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-800/70 font-mono">
                                    {[...basePorts]
                                        .sort((a, b) => (b.telemetry?.est_monthly_mb || 0) - (a.telemetry?.est_monthly_mb || 0))
                                        .map((p) => {
                                            const t = p.telemetry;
                                            const hasAnom = (t?.anomalies?.length ?? 0) > 0;
                                            return (
                                                <tr key={p.port_number} className="hover:bg-slate-900/50">
                                                    <td className="py-2.5 px-3">
                                                        <div className="flex items-center gap-2">
                                                            <span
                                                                className={`h-2 w-2 rounded-full ${
                                                                    p.is_online ? 'bg-emerald-400' : 'bg-slate-600'
                                                                }`}
                                                            />
                                                            <span className="font-bold text-slate-100">{p.port_number}</span>
                                                            {p.ea_version && (
                                                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300">
                                                                    v{p.ea_version}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-[11px] font-sans text-slate-500 mt-0.5">
                                                            {p.owner_name || 'ไม่ระบุชื่อ'}
                                                        </div>
                                                    </td>
                                                    <td className="py-2.5 px-3 text-center font-sans">
                                                        {t?.viewer_active ? (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold">
                                                                <Eye className="h-3 w-3 animate-pulse" />
                                                                เปิดดูสดอยู่
                                                            </span>
                                                        ) : (
                                                            <span className="text-[11px] text-slate-500">
                                                                {t?.last_viewed_at ? `ดูล่าสุด ${fmtPingAgo(t.last_viewed_at)}` : 'ไม่มีคนดู'}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-center">
                                                        {p.is_online && t ? (
                                                            <span
                                                                className={
                                                                    t.actual_gap_sec > 0 && t.actual_gap_sec < 10
                                                                        ? 'text-rose-400 font-bold'
                                                                        : 'text-slate-200'
                                                                }
                                                            >
                                                                {t.sync_interval_sec}s / {t.actual_gap_sec}s
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-600">-</span>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right">
                                                        <span
                                                            className={
                                                                (t?.req_bytes ?? 0) > 4096
                                                                    ? 'text-rose-400 font-bold'
                                                                    : 'text-slate-200'
                                                            }
                                                        >
                                                            {t ? `${(t.req_bytes / 1024).toFixed(2)} KB` : '-'}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right text-slate-300">
                                                        {t ? `${(t.res_bytes / 1024).toFixed(2)} KB` : '-'}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right text-slate-400">
                                                        {t ? `${(t.stored_bytes / 1024).toFixed(2)} KB` : '-'}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right text-slate-300">
                                                        {t && t.syncs_last_60m > 0
                                                            ? `${t.syncs_last_60m}x (${t.kb_last_60m} KB)`
                                                            : '-'}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right text-cyan-300">
                                                        {t ? `${fmtNum(t.est_monthly_mb, 1)} MB` : '-'}
                                                    </td>
                                                    <td className="py-2.5 px-3 font-sans">
                                                        {hasAnom ? (
                                                            <div className="flex flex-col gap-1">
                                                                {t!.anomalies.map((a, i) => (
                                                                    <span
                                                                        key={i}
                                                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/40"
                                                                    >
                                                                        <AlertTriangle className="h-2.5 w-2.5" />
                                                                        {a}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        ) : p.is_online ? (
                                                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                                                                <CheckCircle2 className="h-3 w-3" />
                                                                ปกติ
                                                            </span>
                                                        ) : (
                                                            <span className="text-[11px] text-slate-500">Offline</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* Detail Inspector Modal */}
            {inspectingPort && (
                <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-slate-950 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto shadow-2xl">
                        <div className="sticky top-0 z-10 bg-slate-950/95 border-b border-slate-800 px-5 py-4 flex items-center justify-between">
                            <div>
                                <div className="flex items-center gap-2">
                                    <span className="font-mono text-lg font-bold text-cyan-300">
                                        Port #{inspectingPort.port_number}
                                    </span>
                                    {inspectingPort.ea_version && (
                                        <Badge variant="outline" className="border-cyan-500/40 text-cyan-300 text-xs">
                                            v{inspectingPort.ea_version}
                                        </Badge>
                                    )}
                                    <Badge
                                        variant="outline"
                                        className={
                                            inspectingPort.is_online
                                                ? 'border-emerald-500/40 text-emerald-300 text-xs'
                                                : 'border-slate-600 text-slate-400 text-xs'
                                        }
                                    >
                                        {inspectingPort.is_online ? 'ONLINE' : 'OFFLINE'}
                                    </Badge>
                                </div>
                                <p className="text-xs text-slate-400 mt-0.5">
                                    {inspectingPort.owner_name || 'ไม่ระบุชื่อ'} • {inspectingPort.owner_email || '-'} •{' '}
                                    {inspectingPort.symbol} ({inspectingPort.currency})
                                </p>
                            </div>
                            <Button size="icon" variant="ghost" onClick={() => setInspectingPort(null)}>
                                <X className="h-5 w-5" />
                            </Button>
                        </div>

                        <div className="p-5 space-y-5">
                            {/* Summary strip */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                                <div className="rounded-lg bg-slate-900 border border-slate-800 p-3">
                                    <div className="text-slate-400">Balance</div>
                                    <div className="text-base font-bold text-slate-100 mt-0.5">
                                        {fmtNum(inspectingPort.balance)}
                                    </div>
                                </div>
                                <div className="rounded-lg bg-slate-900 border border-slate-800 p-3">
                                    <div className="text-slate-400">Equity</div>
                                    <div className="text-base font-bold text-slate-100 mt-0.5">
                                        {fmtNum(inspectingPort.equity)}
                                    </div>
                                </div>
                                <div className="rounded-lg bg-slate-900 border border-slate-800 p-3">
                                    <div className="text-slate-400">Floating / DD</div>
                                    <div
                                        className={`text-base font-bold mt-0.5 ${
                                            inspectingPort.total_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                        }`}
                                    >
                                        {fmtSigned(inspectingPort.total_profit)} (-{inspectingPort.dd_pct}%)
                                    </div>
                                </div>
                                <div className="rounded-lg bg-slate-900 border border-slate-800 p-3">
                                    <div className="text-slate-400">ProfitBank / Streak</div>
                                    <div className="text-base font-bold text-emerald-300 mt-0.5">
                                        {fmtNum(inspectingPort.profit_bank)}{' '}
                                        <span className="text-xs text-amber-300">
                                            (SLx{inspectingPort.rescue_sl_streak})
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Remote Command Controls (ALL require Confirmation Modal) */}
                            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
                                <div className="flex items-center justify-between mb-3">
                                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                                        <Wrench className="h-4 w-4 text-cyan-400" />
                                        ส่งคำสั่งควบคุมพอร์ต (ทุกปุ่มมีหน้าจอยืนยันก่อนส่ง)
                                    </div>
                                    <a
                                        href={`/smart-ea?port=${encodeURIComponent(inspectingPort.port_number)}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-xs text-cyan-400 hover:underline inline-flex items-center gap-1"
                                    >
                                        เปิดหน้า Smart UI เต็มรูปแบบ
                                        <ExternalLink className="h-3.5 w-3.5" />
                                    </a>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() =>
                                            setConfirmCmd({
                                                port: inspectingPort,
                                                action: inspectingPort.paused ? 'RESUME' : 'PAUSE',
                                            })
                                        }
                                        className="text-xs border-amber-500/40 text-amber-300 hover:bg-amber-500/15"
                                    >
                                        {inspectingPort.paused ? 'สั่งกลับมาทำงาน (RESUME)' : 'หยุดออกไม้ชั่วคราว (PAUSE)'}
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => setConfirmCmd({ port: inspectingPort, action: 'CLOSE_BUY' })}
                                        disabled={inspectingPort.open_buy === 0}
                                        className="text-xs border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/15"
                                    >
                                        ปิดฝั่ง BUY ({inspectingPort.open_buy})
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => setConfirmCmd({ port: inspectingPort, action: 'CLOSE_SELL' })}
                                        disabled={inspectingPort.open_sell === 0}
                                        className="text-xs border-rose-500/40 text-rose-300 hover:bg-rose-500/15"
                                    >
                                        ปิดฝั่ง SELL ({inspectingPort.open_sell})
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => setConfirmCmd({ port: inspectingPort, action: 'CLOSE_ALL' })}
                                        disabled={inspectingPort.open_pos === 0}
                                        className="text-xs border-rose-500/60 text-rose-300 hover:bg-rose-500/20"
                                    >
                                        ปิดทั้งหมด ({inspectingPort.open_pos})
                                    </Button>
                                </div>
                            </div>

                            {/* Active Legs Grid */}
                            <div>
                                <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                                    สถานะขาที่เปิดอยู่ (Legs 1–{inspectingPort.max_legs + 1})
                                </h3>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                                    {Array.from({ length: inspectingPort.max_legs + 1 }, (_, i) => i + 1).map((legNum) => {
                                        const found = inspectingPort.legs.find((l) => l.leg === legNum);
                                        const orders = found?.orders || 0;
                                        const profit = found?.profit || 0;
                                        const side = found?.side || 'NONE';
                                        const filled = orders > 0;
                                        return (
                                            <div
                                                key={legNum}
                                                className={`rounded-lg border px-2.5 py-2 flex items-center justify-between ${
                                                    filled
                                                        ? side === 'BUY'
                                                            ? 'bg-cyan-950/40 border-cyan-500/40 text-cyan-200'
                                                            : side === 'SELL'
                                                            ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                                                            : 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                                                        : 'bg-slate-900/40 border-slate-800/70 text-slate-600'
                                                }`}
                                            >
                                                <span>
                                                    {legNum > inspectingPort.max_legs ? 'R17' : `L${String(legNum).padStart(2, '0')}`}{' '}
                                                    {filled ? `[${side === 'NONE' ? 'MIX' : side[0]}:${orders}]` : '[0]'}
                                                </span>
                                                <span className={profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                                    {filled ? fmtSigned(profit, 1) : '-'}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Active Config */}
                            {inspectingPort.active_config && (
                                <div>
                                    <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                                        ค่าตั้งค่าที่ EA ใช้งานจริง (Active Config)
                                    </h3>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                                        <div className="rounded bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                                            Lot: <span className="text-slate-100">{inspectingPort.active_config.lot_size}</span>
                                        </div>
                                        <div className="rounded bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                                            Dist: <span className="text-slate-100">{inspectingPort.active_config.total_distance_pts} pts</span>
                                        </div>
                                        <div className="rounded bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                                            Spacing:{' '}
                                            <span className="text-cyan-300">
                                                {SPACING_LABELS[inspectingPort.active_config.spacing_mode ?? 0] || '-'}
                                            </span>
                                        </div>
                                        <div className="rounded bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                                            Rescue SL:{' '}
                                            <span
                                                className={
                                                    Number(inspectingPort.active_config.rescue_sl_usd) < 5
                                                        ? 'text-rose-400 font-bold'
                                                        : 'text-emerald-300'
                                                }
                                            >
                                                {inspectingPort.active_config.rescue_sl_usd}
                                            </span>
                                        </div>
                                        <div className="rounded bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                                            Profit Start: <span className="text-slate-100">{inspectingPort.active_config.profit_start}</span>
                                        </div>
                                        <div className="rounded bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                                            Lock/Trail:{' '}
                                            <span className="text-slate-100">
                                                {inspectingPort.active_config.profit_lock_start} / {inspectingPort.active_config.profit_trail_step}
                                            </span>
                                        </div>
                                        <div className="rounded bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                                            Trim Gate:{' '}
                                            <span className="text-slate-100">
                                                {TRIM_GATE_LABELS[inspectingPort.active_config.trim_gate_mode ?? 0] || '-'}
                                            </span>
                                        </div>
                                        <div className="rounded bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                                            Early/Emerg:{' '}
                                            <span className="text-slate-100">
                                                {inspectingPort.active_config.early_start_usd} / {inspectingPort.active_config.emerg_start_usd}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Round History */}
                            <div>
                                <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                                    ประวัติการปิดรวบ ({inspectingPort.round_history.length} รอบล่าสุด)
                                </h3>
                                {inspectingPort.round_history.length === 0 ? (
                                    <div className="text-xs text-slate-500">ยังไม่มีประวัติการปิดรวบ</div>
                                ) : (
                                    <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-800 divide-y divide-slate-800/70 font-mono text-xs">
                                        {[...inspectingPort.round_history].reverse().map((r, idx) => {
                                            const pnl = Number(r[2] || 0);
                                            const typ = String(r[4] || 'GRID');
                                            return (
                                                <div key={idx} className="px-3 py-1.5 flex items-center justify-between bg-slate-900/40">
                                                    <div className="flex items-center gap-2.5">
                                                        <span
                                                            className={`px-1.5 py-0.5 rounded text-[10px] ${
                                                                typ === 'CUT'
                                                                    ? 'bg-rose-500/20 text-rose-300'
                                                                    : 'bg-emerald-500/20 text-emerald-300'
                                                            }`}
                                                        >
                                                            {typ}
                                                        </span>
                                                        <span className="text-slate-400">{fmtRoundTime(Number(r[0]))}</span>
                                                        <span className="text-slate-300">{r[1]} ไม้</span>
                                                        <span className="text-slate-500">{fmtDuration(Number(r[3]))}</span>
                                                    </div>
                                                    <span className={pnl >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                                                        {fmtSigned(pnl)}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirmation Modal for ALL EA Commands */}
            {confirmCmd && (
                <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-slate-950 border border-amber-500/50 rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4">
                        <div className="flex items-start gap-3">
                            <div
                                className={`p-2.5 rounded-xl shrink-0 ${
                                    actionMeta[confirmCmd.action].danger
                                        ? 'bg-rose-500/15 text-rose-400 border border-rose-500/40'
                                        : 'bg-amber-500/15 text-amber-400 border border-amber-500/40'
                                }`}
                            >
                                <AlertTriangle className="h-5 w-5" />
                            </div>
                            <div>
                                <h3 className="text-base font-bold text-slate-100">
                                    ยืนยันการส่งคำสั่งไปยัง EA
                                </h3>
                                <p className="text-xs text-slate-400 mt-0.5">
                                    กรุณาตรวจสอบข้อมูลพอร์ตให้ถูกต้องก่อนกดยืนยัน
                                </p>
                            </div>
                        </div>

                        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2 text-xs">
                            <div className="flex justify-between">
                                <span className="text-slate-400">คำสั่งที่จะส่ง:</span>
                                <span
                                    className={`font-bold ${
                                        actionMeta[confirmCmd.action].danger ? 'text-rose-400' : 'text-amber-300'
                                    }`}
                                >
                                    {actionMeta[confirmCmd.action].label}
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">พอร์ตเป้าหมาย:</span>
                                <span className="font-mono font-bold text-cyan-300">
                                    #{confirmCmd.port.port_number} ({confirmCmd.port.owner_name || 'ไม่ระบุชื่อ'})
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">Balance / Equity:</span>
                                <span className="font-mono text-slate-100">
                                    {fmtNum(confirmCmd.port.balance)} / {fmtNum(confirmCmd.port.equity)} {confirmCmd.port.currency}
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">ออเดอร์เปิดอยู่:</span>
                                <span className="font-mono text-slate-100">
                                    BUY {confirmCmd.port.open_buy} / SELL {confirmCmd.port.open_sell} (รวม {confirmCmd.port.open_pos} ไม้)
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">กำไร/ขาดทุนลอยตัว:</span>
                                <span
                                    className={`font-mono font-bold ${
                                        confirmCmd.port.total_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                >
                                    {fmtSigned(confirmCmd.port.total_profit)} (DD -{confirmCmd.port.dd_pct}%)
                                </span>
                            </div>
                        </div>

                        <p className="text-xs text-slate-300 leading-relaxed bg-slate-900/60 rounded-lg p-2.5 border border-slate-800">
                            {actionMeta[confirmCmd.action].desc}
                        </p>

                        <div className="flex items-center justify-end gap-2 pt-1">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setConfirmCmd(null)}
                                disabled={sendingCmd}
                            >
                                ยกเลิก
                            </Button>
                            <Button
                                size="sm"
                                onClick={executeConfirmedCommand}
                                disabled={sendingCmd}
                                className={
                                    actionMeta[confirmCmd.action].danger
                                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                        : 'bg-amber-600 hover:bg-amber-500 text-white'
                                }
                            >
                                {sendingCmd && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                                ยืนยันส่งคำสั่ง
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
