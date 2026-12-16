import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const OWNER_EMAIL = 'juntarasate@gmail.com';

function getSupabaseAdmin() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mfrspvzxmpksqnzcrysz.supabase.co';
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
    return createClient(url, key);
}

async function verifyOwner() {
    const supabaseAuth = await createSupabaseServerClient();
    const { data: { user } } = await supabaseAuth.auth.getUser();
    if (!user || user.email !== OWNER_EMAIL) {
        return null;
    }
    return user;
}

export async function GET() {
    try {
        const user = await verifyOwner();
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized (Owner Only)' }, { status: 401 });
        }

        const supabase = getSupabaseAdmin();

        const [
            { data: productRow },
            { data: rpStateRows },
            { data: rpCmdRows },
            { data: testPortRows },
            { data: licenseRows },
        ] = await Promise.all([
            supabase.from('products').select('*').eq('product_key', 'SMART-RIPPLE-01').maybeSingle(),
            supabase.from('farm_port_status').select('port_number, system_code, last_ping, last_viewed_at, updated_at').like('port_number', 'rp_state_%'),
            supabase.from('farm_port_status').select('port_number, system_code, updated_at').like('port_number', 'rp_cmd_%'),
            supabase.from('admin_test_ports').select('account_number'),
            supabase
                .from('licenses')
                .select('id, user_id, product_id, account_number, port_name, is_active, created_at, expiry_date, products(id, name, product_key)')
                .order('created_at', { ascending: false }),
        ]);

        const latestVersion = String(productRow?.version || '1.09');
        const minBalance = Number((productRow as any)?.min_balance || 0);
        const minBalanceTolPct = Math.min(90, Math.max(0, Number((productRow as any)?.min_balance_tolerance_pct ?? 25)));
        const acceptableMinBalance = Number((minBalance * (1 - minBalanceTolPct / 100)).toFixed(2));
        const productCurrency = String((productRow as any)?.currency || 'USD').toUpperCase();

        const testPortSet = new Set<string>(['97053088']);
        (testPortRows || []).forEach((r: any) => {
            if (r?.account_number) testPortSet.add(String(r.account_number).trim());
        });

        // Map Ripple licenses by account number (latest license first)
        const rippleLicenseByPort = new Map<string, any>();
        const userIds = new Set<string>();
        (licenseRows || []).forEach((lic: any) => {
            const prod = Array.isArray(lic.products) ? lic.products[0] : lic.products;
            const pKey = String(prod?.product_key || '').toUpperCase();
            const pName = String(prod?.name || '').toLowerCase();
            const isRipple = pKey === 'SMART-RIPPLE-01' || pKey.includes('RIPPLE') || pName.includes('ripple');
            if (!isRipple) return;

            const rawAcc = String(lic.account_number || '').trim();
            if (!rawAcc) return;
            rawAcc.split(/[\s,]+/).filter(Boolean).forEach((acc: string) => {
                if (!rippleLicenseByPort.has(acc)) {
                    rippleLicenseByPort.set(acc, lic);
                    if (lic.user_id) userIds.add(String(lic.user_id));
                }
            });
        });

        // Fetch profiles for Ripple license holders
        const profileMap = new Map<string, { full_name: string | null; email: string | null }>();
        if (userIds.size > 0) {
            const { data: profiles } = await supabase
                .from('profiles')
                .select('id, full_name, email')
                .in('id', Array.from(userIds));
            (profiles || []).forEach((p: any) => {
                profileMap.set(String(p.id), { full_name: p.full_name || null, email: p.email || null });
            });
        }

        // Map rp_state_ and rp_cmd_ by port
        const stateByPort = new Map<string, { state: any; last_ping: string | null; last_viewed_at: string | null; stored_bytes: number }>();
        (rpStateRows || []).forEach((row: any) => {
            const port = String(row.port_number || '').replace(/^rp_state_/, '').trim();
            if (!port) return;
            let parsed: any = null;
            const rawStr = typeof row.system_code === 'string' ? row.system_code : '';
            if (rawStr) {
                try { parsed = JSON.parse(rawStr); } catch { parsed = null; }
            }
            stateByPort.set(port, {
                state: parsed,
                last_ping: parsed?.last_ping || row.last_ping || row.updated_at || null,
                last_viewed_at: row.last_viewed_at || null,
                stored_bytes: Buffer.byteLength(rawStr, 'utf8'),
            });
        });

        const cmdByPort = new Map<string, { cmd: any; stored_bytes: number }>();
        (rpCmdRows || []).forEach((row: any) => {
            const port = String(row.port_number || '').replace(/^rp_cmd_/, '').trim();
            if (!port) return;
            let parsed: any = null;
            const rawStr = typeof row.system_code === 'string' ? row.system_code : '';
            if (rawStr) {
                try { parsed = JSON.parse(rawStr); } catch { parsed = null; }
            }
            cmdByPort.set(port, {
                cmd: parsed,
                stored_bytes: Buffer.byteLength(rawStr, 'utf8'),
            });
        });

        // Collect all Ripple ports (both licensed and live-synced)
        const allPortsSet = new Set<string>();
        rippleLicenseByPort.forEach((_, port) => allPortsSet.add(port));
        stateByPort.forEach((_, port) => allPortsSet.add(port));

        // Fetch account_type from main farm_port_status rows for accurate USC/USD detection
        const allPortList = Array.from(allPortsSet);
        const accTypeByPort = new Map<string, string>();
        if (allPortList.length > 0) {
            const { data: mainRows } = await supabase
                .from('farm_port_status')
                .select('port_number, account_type')
                .in('port_number', allPortList);
            (mainRows || []).forEach((r: any) => {
                if (r?.port_number && r?.account_type) {
                    accTypeByPort.set(String(r.port_number), String(r.account_type).toUpperCase());
                }
            });
        }

        const nowMs = Date.now();
        const curSlot = Math.floor(nowMs / 300000);
        const minSlot = curSlot - 11;
        const fleetTimelineMap = new Map<number, { reqs: number; bytes: number }>();
        for (let s = minSlot; s <= curSlot; s++) {
            fleetTimelineMap.set(s, { reqs: 0, bytes: 0 });
        }

        let totalDbBytes = 0;
        let fleetActiveViewers = 0;
        let fleetOnlineCount = 0;
        let fleetReqLast60m = 0;
        let fleetBytesLast60m = 0;
        let fleetReqPerMin = 0;
        let fleetBytesPerMin = 0;
        let fleetSupabaseEgressBytesPerMin = 0;
        let fleetAnomalyPorts = 0;

        const ports = allPortList.map((port) => {
            const lic = rippleLicenseByPort.get(port) || null;
            const prof = lic?.user_id ? profileMap.get(String(lic.user_id)) : null;
            const stWrap = stateByPort.get(port);
            const st = stWrap?.state || null;
            const cmdWrap = cmdByPort.get(port);
            const cmd = cmdWrap?.cmd || null;

            const lastPing = stWrap?.last_ping || null;
            const lastViewedAt = stWrap?.last_viewed_at || null;
            const storedBytes = (stWrap?.stored_bytes || 0) + (cmdWrap?.stored_bytes || 0);
            totalDbBytes += storedBytes;

            const expectedIntervalSec = Number(st?.sync_interval_sec || 300);
            const onlineThresholdMs = Math.max(45000, (expectedIntervalSec + 90) * 1000);
            const isOnline = lastPing ? (nowMs - new Date(lastPing).getTime()) < onlineThresholdMs : false;
            const viewerActive = lastViewedAt ? (nowMs - new Date(lastViewedAt).getTime()) < 90000 : false;

            if (isOnline) fleetOnlineCount++;
            if (viewerActive) fleetActiveViewers++;

            // Telemetry extraction
            const tel = st?._telemetry || null;
            const reqBytes = Number(tel?.req_bytes || (st ? Math.min(2400, Math.round((stWrap?.stored_bytes || 0) * 0.65)) : 0));
            const resBytes = Number(tel?.res_bytes || (cmdWrap?.stored_bytes ? cmdWrap.stored_bytes + 120 : 220));
            const actualGapSec = Number(tel?.actual_gap_sec || expectedIntervalSec);
            const rawBuckets: any[] = Array.isArray(tel?.buckets) ? tel.buckets : [];

            let syncsLast60m = 0;
            let bytesLast60m = 0;
            rawBuckets.forEach((b) => {
                if (Array.isArray(b) && b.length >= 4) {
                    const slot = Number(b[0]);
                    if (slot >= minSlot && slot <= curSlot) {
                        const c = Number(b[1] || 0);
                        const bTotal = Number(b[2] || 0) + Number(b[3] || 0);
                        syncsLast60m += c;
                        bytesLast60m += bTotal;
                        const existing = fleetTimelineMap.get(slot);
                        if (existing) {
                            existing.reqs += c;
                            existing.bytes += bTotal;
                        }
                    }
                }
            });

            fleetReqLast60m += syncsLast60m;
            fleetBytesLast60m += bytesLast60m;

            // Current live rate (req/min & bytes/min)
            const effIntervalSec = Math.max(3, viewerActive ? Math.min(expectedIntervalSec, 15) : expectedIntervalSec);
            const eaReqPerMin = isOnline ? 60 / effIntervalSec : 0;
            const uiPollPerMin = viewerActive ? 4 : 0; // Smart UI polls /control every 15s when open & visible
            const portReqPerMin = eaReqPerMin + uiPollPerMin;
            const cleanStateBytes = Math.max(800, (stWrap?.stored_bytes || 2000) - 350); // _telemetry stripped on /control
            const portVercelBytesPerMin =
                eaReqPerMin * (reqBytes + resBytes) +
                uiPollPerMin * (cleanStateBytes + 300);
            const portSupaEgressBytesPerMin =
                eaReqPerMin * ((stWrap?.stored_bytes || 2000) + (cmdWrap?.stored_bytes || 400)) +
                uiPollPerMin * ((stWrap?.stored_bytes || 2000) + (cmdWrap?.stored_bytes || 400));

            fleetReqPerMin += portReqPerMin;
            fleetBytesPerMin += portVercelBytesPerMin;
            fleetSupabaseEgressBytesPerMin += portSupaEgressBytesPerMin;

            // Realistic monthly projection per port:
            // Idle 22h/day x 22 market days (29,040m at 300s) + Live viewing 2h/day x 22 days (2,640m at 15s EA + 15s UI)
            const IDLE_MIN_MO = 29040;
            const LIVE_MIN_MO = 2640;
            const idleIntervalForProj = Math.max(60, viewerActive ? 300 : expectedIntervalSec);
            const portMonthlyReqs = isOnline
                ? (IDLE_MIN_MO * (60 / idleIntervalForProj)) + (LIVE_MIN_MO * (4 + 4))
                : 0;
            const avgEgressPerReq = (stWrap?.stored_bytes || 2000) + (cmdWrap?.stored_bytes || 400);
            const estMonthlyMb = Number(((portMonthlyReqs * avgEgressPerReq) / (1024 * 1024)).toFixed(2));

            const trafficAnomalies: string[] = [];
            if (isOnline && reqBytes > 4096) {
                trafficAnomalies.push(`Payload บวม (${(reqBytes / 1024).toFixed(1)} KB)`);
            }
            if (isOnline && actualGapSec > 0 && actualGapSec < 10 && syncsLast60m > 60) {
                trafficAnomalies.push(`ส่งถี่ผิดปกติ (${actualGapSec}s)`);
            }
            if ((stWrap?.stored_bytes || 0) > 12288) {
                trafficAnomalies.push(`DB Row ใหญ่ (${((stWrap?.stored_bytes || 0) / 1024).toFixed(1)} KB)`);
            }
            if (trafficAnomalies.length > 0) fleetAnomalyPorts++;

            const mainAccType = accTypeByPort.get(port);
            let currency = String(st?.currency || mainAccType || productCurrency || 'USC').toUpperCase();
            if (mainAccType === 'USC') currency = 'USC';

            const balance = Number(st?.balance || 0);
            const equity = Number(st?.equity || 0);
            const totalProfit = Number(st?.total_profit || 0);
            const ddPct = balance > 0 && totalProfit < 0 ? Number(((-totalProfit / balance) * 100).toFixed(2)) : 0;

            // Normalize min balance threshold to account currency (product min_balance is USD; USC = * 100)
            const scale = (productCurrency === 'USD' && currency === 'USC') ? 100 : 1;
            const effMinBal = minBalance * scale;
            const effAccMinBal = acceptableMinBalance * scale;
            const effWarnBal = effAccMinBal > 0 ? effAccMinBal * 1.15 : 0;

            let balanceStatus: 'OK' | 'NEAR_LIMIT' | 'BELOW_MIN' | 'STOP_LIMIT' | 'UNKNOWN' = 'UNKNOWN';
            if (st && balance > 0 && effMinBal > 0) {
                if (balance < effAccMinBal) balanceStatus = 'STOP_LIMIT';
                else if (balance < effWarnBal) balanceStatus = 'NEAR_LIMIT';
                else if (balance < effMinBal) balanceStatus = 'BELOW_MIN';
                else balanceStatus = 'OK';
            } else if (st && balance > 0) {
                balanceStatus = 'OK';
            }

            // Parse round_history stats
            const rawHistory: any[] = Array.isArray(st?.round_history) ? st.round_history : [];
            let historySum = 0;
            let gridCount = 0;
            let cutCount = 0;
            let totalDuration = 0;
            let totalTrades = 0;
            rawHistory.forEach((r) => {
                if (Array.isArray(r) && r.length >= 5) {
                    const trades = Number(r[1] || 0);
                    const pnl = Number(r[2] || 0);
                    const dur = Number(r[3] || 0);
                    const typ = String(r[4] || 'GRID').toUpperCase();
                    historySum += pnl;
                    totalTrades += trades;
                    totalDuration += dur;
                    if (typ === 'CUT') cutCount++;
                    else gridCount++;
                }
            });

            // Detect config anomalies
            const cfg = st?.active_config || null;
            const configWarnings: string[] = [];
            if (cfg) {
                if (Number(cfg.rescue_sl_usd) < 5) {
                    configWarnings.push(`Rescue SL ต่ำผิดปกติ (${cfg.rescue_sl_usd})`);
                }
                if (Number(cfg.spacing_mode) === 0) {
                    configWarnings.push('Spacing ยังเป็น GEOMETRIC');
                }
                if (Number(cfg.trim_gate_mode) !== 2) {
                    configWarnings.push('Trim Gate ไม่ใช่ Hybrid');
                }
            }

            const eaVersion = st?.ea_version ? String(st.ea_version) : null;
            const isOutdated = Boolean(eaVersion && eaVersion !== latestVersion);
            const hasPendingCmd = Boolean(cmd?.command_seq && Number(cmd.command_seq) > Number(st?.last_ack_seq || 0));

            return {
                port_number: port,
                port_name: lic?.port_name || null,
                owner_name: prof?.full_name || null,
                owner_email: prof?.email || null,
                license_active: lic ? lic.is_active !== false : false,
                license_expiry: lic?.expiry_date || null,
                is_test_port: testPortSet.has(port),
                is_online: isOnline,
                has_synced: Boolean(st),
                last_ping: lastPing,
                ea_version: eaVersion,
                is_outdated: isOutdated,
                symbol: st?.symbol || 'XAUUSD',
                currency,
                balance,
                equity,
                margin_level: Number(st?.margin_level || 0),
                total_profit: totalProfit,
                buy_profit: Number(st?.buy_profit || 0),
                sell_profit: Number(st?.sell_profit || 0),
                dd_pct: ddPct,
                open_buy: Number(st?.open_buy || 0),
                open_sell: Number(st?.open_sell || 0),
                open_pos: Number(st?.open_pos || 0),
                current_leg: Number(st?.current_leg || 0),
                max_legs: Number(st?.max_legs || 16),
                active_side: String(st?.active_side || 'NONE'),
                active_leg_orders: Number(st?.active_leg_orders || 0),
                profit_bank: Number(st?.profit_bank || 0),
                rescue_sl_streak: Number(st?.rescue_sl_streak || 0),
                rescue_drain_usd: Number(st?.rescue_drain_usd || 0),
                early_active: Boolean(st?.early_active),
                early_signals: Number(st?.early_signals || 0),
                early_s1: Boolean(st?.early_s1),
                early_s2: Boolean(st?.early_s2),
                early_s3: Boolean(st?.early_s3),
                early_s4: Boolean(st?.early_s4),
                emerg_active: Boolean(st?.emerg_active),
                paused: Boolean(st?.paused),
                has_pending_cmd: hasPendingCmd,
                balance_status: balanceStatus,
                effective_min_balance: effMinBal,
                effective_acc_min_balance: effAccMinBal,
                config_warnings: configWarnings,
                active_config: cfg,
                legs: Array.isArray(st?.legs) ? st.legs : [],
                round_history: rawHistory,
                history_stats: {
                    rounds: rawHistory.length,
                    grid_count: gridCount,
                    cut_count: cutCount,
                    sum_pnl: Number(historySum.toFixed(2)),
                    total_trades: totalTrades,
                    avg_duration_sec: rawHistory.length > 0 ? Math.round(totalDuration / rawHistory.length) : 0,
                },
                telemetry: {
                    viewer_active: viewerActive,
                    last_viewed_at: lastViewedAt,
                    sync_interval_sec: expectedIntervalSec,
                    actual_gap_sec: actualGapSec,
                    req_bytes: reqBytes,
                    res_bytes: resBytes,
                    stored_bytes: storedBytes,
                    syncs_last_60m: syncsLast60m,
                    kb_last_60m: Number((bytesLast60m / 1024).toFixed(2)),
                    est_req_per_min: Number(portReqPerMin.toFixed(2)),
                    est_monthly_mb: estMonthlyMb,
                    anomalies: trafficAnomalies,
                    has_live_telemetry: Boolean(tel),
                },
            };
        });

        // Default sort: Online first, then highest DD%, then Rescue/Leg
        ports.sort((a, b) => {
            if (a.is_online !== b.is_online) return a.is_online ? -1 : 1;
            if (a.dd_pct !== b.dd_pct) return b.dd_pct - a.dd_pct;
            return b.balance - a.balance;
        });

        // Realistic Fleet Monthly Projection:
        // Idle baseline (22h/day x 22 days at 300s) + Live viewing (avg 1h/day per online port at 15s EA + 15s UI)
        const IDLE_MIN_MO = 30360; // 23h * 22d
        const LIVE_MIN_MO = 1320;  // 1h/day * 22d avg viewing per online port
        const timeline60m = Array.from(fleetTimelineMap.entries()).map(([slot, v]) => {
            const dt = new Date(slot * 300000);
            const label = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
            return {
                slot,
                label,
                reqs: v.reqs,
                kb: Number((v.bytes / 1024).toFixed(2)),
            };
        });

        const avgReqBytesPerPort = fleetOnlineCount > 0
            ? ports.filter((p) => p.is_online).reduce((s, p) => s + (p.telemetry?.req_bytes || 1500), 0) / fleetOnlineCount
            : 1500;
        const avgStoredBytesPerPort = fleetOnlineCount > 0
            ? ports.filter((p) => p.is_online).reduce((s, p) => s + (p.telemetry?.stored_bytes || 2400), 0) / fleetOnlineCount
            : 2400;

        // Per-port monthly usage at 300s idle + 1h/day live viewing (15s EA + 15s UI)
        const perPortMonthlyReqs = (IDLE_MIN_MO * (60 / 300)) + (LIVE_MIN_MO * (4 + 4)); // 6,072 + 10,560 = 16,632 req/port/mo (or ~6,336 req/port/mo pure idle)
        const pureIdleReqsPerPort = 31680 * (60 / 300); // 6,336 req/port/mo
        const perPortSupaMb = ((perPortMonthlyReqs * avgStoredBytesPerPort) / (1024 * 1024));
        const perPortVercelMb = ((perPortMonthlyReqs * (avgReqBytesPerPort + 500)) / (1024 * 1024));

        const projVercelInvocations = Math.round(fleetOnlineCount * perPortMonthlyReqs);
        const projVercelBandwidthMb = Number((fleetOnlineCount * perPortVercelMb).toFixed(2));
        const projSupabaseEgressMb = Number((fleetOnlineCount * perPortSupaMb).toFixed(2));
        const supabaseDbMb = Number((totalDbBytes / (1024 * 1024)).toFixed(3));

        const maxPortsByVercel = perPortMonthlyReqs > 0 ? Math.floor(1000000 / perPortMonthlyReqs) : 150;
        const maxPortsBySupaFree = perPortSupaMb > 0 ? Math.floor(5120 / perPortSupaMb) : 150;
        const maxPortsPureIdle = Math.floor(1000000 / pureIdleReqsPerPort);

        return NextResponse.json({
            success: true,
            latest_version: latestVersion,
            min_balance: minBalance,
            min_balance_tolerance_pct: minBalanceTolPct,
            acceptable_min_balance: acceptableMinBalance,
            product_currency: productCurrency,
            fetched_at: new Date().toISOString(),
            traffic_summary: {
                active_viewers: fleetActiveViewers,
                online_ports: fleetOnlineCount,
                req_last_60m: fleetReqLast60m,
                kb_last_60m: Number((fleetBytesLast60m / 1024).toFixed(2)),
                est_req_per_min: Number(fleetReqPerMin.toFixed(2)),
                est_kb_per_min: Number((fleetBytesPerMin / 1024).toFixed(2)),
                total_db_bytes: totalDbBytes,
                anomaly_ports: fleetAnomalyPorts,
                timeline_60m: timeline60m,
                projected_monthly: {
                    market_days: 22,
                    vercel_invocations: projVercelInvocations,
                    vercel_limit_hobby: 1000000,
                    vercel_bandwidth_mb: projVercelBandwidthMb,
                    vercel_bandwidth_limit_mb: 102400,
                    supabase_egress_mb: projSupabaseEgressMb,
                    supabase_egress_limit_free_mb: 5120,
                    supabase_egress_limit_pro_mb: 256000,
                    supabase_db_mb: supabaseDbMb,
                    supabase_db_limit_free_mb: 500,
                    max_ports_active_1h_day: Math.min(maxPortsByVercel, maxPortsBySupaFree),
                    max_ports_pure_idle: maxPortsPureIdle,
                },
            },
            ports,
        });
    } catch (err: any) {
        console.error('[Admin Ripple Dashboard GET] Error:', err);
        return NextResponse.json({ success: false, error: err?.message || 'Internal Error' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const user = await verifyOwner();
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized (Owner Only)' }, { status: 401 });
        }

        const body = await req.json();
        const port = String(body.port_number || '').trim();
        const action = String(body.action || '').trim().toUpperCase();
        const confirmed = Boolean(body.confirmed);

        if (!port || !action) {
            return NextResponse.json({ success: false, error: 'Missing port_number or action' }, { status: 400 });
        }
        if (!confirmed) {
            return NextResponse.json({ success: false, error: 'Action requires explicit confirmation' }, { status: 400 });
        }
        if (!['PAUSE', 'RESUME', 'CLOSE_ALL', 'CLOSE_BUY', 'CLOSE_SELL'].includes(action)) {
            return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
        }

        const supabase = getSupabaseAdmin();
        const nowIso = new Date().toISOString();

        const { data: existingRow } = await supabase
            .from('farm_port_status')
            .select('system_code')
            .eq('port_number', `rp_cmd_${port}`)
            .maybeSingle();

        let prevCmd: any = {
            command_seq: 0,
            paused: false,
            lot_size: 0.01,
            total_distance_pts: 350.0,
            spacing_mode: 2,
            profit_start: 20.0,
            profit_lock_start: 10.0,
            profit_trail_step: 2.0,
            close_by_side: true,
            close_by_basket: true,
            close_by_leg_sets: true,
            rescue_sl_usd: 15.0,
            rescue_timeout_min: 180,
            trim_gate_mode: 2,
            early_start_usd: 2000.0,
            early_stop_usd: 1400.0,
            emerg_start_usd: 4000.0,
            emerg_stop_usd: 3200.0,
            action: '',
        };

        if (existingRow?.system_code) {
            try { prevCmd = { ...prevCmd, ...JSON.parse(existingRow.system_code) }; } catch {}
        }

        const nextPaused =
            action === 'PAUSE' ? true :
            action === 'RESUME' ? false :
            Boolean(prevCmd.paused);

        const nextCmd = {
            ...prevCmd,
            command_seq: Number(prevCmd.command_seq || 0) + 1,
            paused: nextPaused,
            rescue_sl_usd: Math.max(1, Math.abs(Number(prevCmd.rescue_sl_usd) || 15)),
            action,
            updated_at: nowIso,
        };

        await supabase
            .from('farm_port_status')
            .upsert({
                port_number: `rp_cmd_${port}`,
                system_code: JSON.stringify(nextCmd),
                updated_at: nowIso,
            }, { onConflict: 'port_number' });

        return NextResponse.json({
            success: true,
            port_number: port,
            action,
            command: nextCmd,
        });
    } catch (err: any) {
        console.error('[Admin Ripple Dashboard POST] Error:', err);
        return NextResponse.json({ success: false, error: err?.message || 'Internal Error' }, { status: 500 });
    }
}
