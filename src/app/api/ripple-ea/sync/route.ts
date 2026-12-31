import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

function getSupabaseAdmin() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mfrspvzxmpksqnzcrysz.supabase.co';
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
    return createClient(url, key);
}

export async function POST(req: Request) {
    try {
        const rawBody = await req.text();
        const reqBytes = Buffer.byteLength(rawBody, 'utf8');
        let body: any = {};
        try {
            body = rawBody ? JSON.parse(rawBody) : {};
        } catch {
            return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
        }
        const port = String(body.port_number || '').trim();
        if (!port) {
            return NextResponse.json({ success: false, error: 'Missing port_number' }, { status: 400 });
        }

        const supabase = getSupabaseAdmin();
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();

        const [{ data: existingStateRow }, { data: cmdRow }] = await Promise.all([
            supabase
                .from('farm_port_status')
                .select('last_viewed_at, last_ping, system_code')
                .eq('port_number', `rp_state_${port}`)
                .maybeSingle(),
            supabase
                .from('farm_port_status')
                .select('system_code')
                .eq('port_number', `rp_cmd_${port}`)
                .maybeSingle(),
        ]);

        let existingRoundHistory: Array<{ time?: string; trades?: number; pnl?: number; type?: string }> = [];
        let existingActiveConfig: Record<string, any> = {};
        let existingBuckets: Array<[number, number, number, number]> = [];
        let prevPingMs = existingStateRow?.last_ping ? new Date(existingStateRow.last_ping).getTime() : 0;
        if (existingStateRow?.system_code) {
            try {
                const prev = JSON.parse(existingStateRow.system_code);
                if (Array.isArray(prev?.round_history)) {
                    existingRoundHistory = prev.round_history;
                }
                if (prev?.active_config && typeof prev.active_config === 'object') {
                    existingActiveConfig = prev.active_config;
                }
                if (Array.isArray(prev?._telemetry?.buckets)) {
                    existingBuckets = prev._telemetry.buckets;
                }
                if (!prevPingMs && prev?.last_ping) {
                    prevPingMs = new Date(prev.last_ping).getTime();
                }
            } catch {}
        }
        let existingDailyPnl: [number, number, number][] = [];
        let existingHourlyPnl: [number, number, number][] = [];
        if (existingStateRow?.system_code) {
            try {
                const prev = JSON.parse(existingStateRow.system_code);
                if (Array.isArray(prev?.daily_pnl)) existingDailyPnl = prev.daily_pnl;
                if (Array.isArray(prev?.hourly_pnl)) existingHourlyPnl = prev.hourly_pnl;
            } catch {}
        }

        // Upsert helper for Delta-Sync daily_pnl (30 trading days) & hourly_pnl (48 hours)
        const mergeTupleSeries = (
            existing: [number, number, number][],
            incoming: any,
            maxItems: number
        ): [number, number, number][] => {
            if (!Array.isArray(incoming) || incoming.length === 0) return existing;
            const map = new Map<number, [number, number, number]>();
            for (const row of existing) {
                if (Array.isArray(row) && row.length >= 3) {
                    const k = Number(row[0] || 0);
                    if (k > 0) map.set(k, [k, Number(row[1] || 0), Number(row[2] || 0)]);
                }
            }
            for (const row of incoming) {
                if (Array.isArray(row) && row.length >= 3) {
                    const k = Number(row[0] || 0);
                    if (k > 0) map.set(k, [k, Number(row[1] || 0), Number(row[2] || 0)]);
                }
            }
            return Array.from(map.values())
                .sort((a, b) => a[0] - b[0])
                .slice(-maxItems);
        };
        const mergedDailyPnl = mergeTupleSeries(existingDailyPnl, body.daily_pnl, 30);
        const mergedHourlyPnl = mergeTupleSeries(existingHourlyPnl, body.hourly_pnl, 48);

        const getRoundKey = (r: any): string => {
            if (Array.isArray(r)) {
                return `${r[0] ?? ''}|${r[1] ?? ''}|${Number(r[2] ?? 0).toFixed(2)}|${r[4] ?? ''}`;
            }
            return `${r?.time ?? ''}|${r?.trades ?? ''}|${Number(r?.pnl ?? 0).toFixed(2)}`;
        };
        const isMicroCutNoise = (r: any): boolean => {
            if (Array.isArray(r)) {
                const typ = String(r[4] ?? '');
                const trades = Number(r[1] ?? 0);
                const pnl = Number(r[2] ?? 0);
                // Filter out 0.00 CUT spam and tiny 1-2 order ProfitBank micro-trims (< 5.0)
                return typ === 'CUT' && (Math.abs(pnl) < 0.005 || (trades <= 2 && Math.abs(pnl) < 5.0));
            }
            return false;
        };
        const cleanExistingHistory = existingRoundHistory.filter((r) => !isMicroCutNoise(r));
        const incomingRounds: any[] = (Array.isArray(body.round_history) ? body.round_history : []).filter((r: any) => !isMicroCutNoise(r));
        let mergedRoundHistory = cleanExistingHistory;
        if (incomingRounds.length > 0) {
            const seen = new Set(cleanExistingHistory.map(getRoundKey));
            const added = incomingRounds.filter((r) => {
                const key = getRoundKey(r);
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
            mergedRoundHistory = [...cleanExistingHistory, ...added].slice(-50);
        }

        const lastViewedMs = existingStateRow?.last_viewed_at
            ? new Date(existingStateRow.last_viewed_at).getTime()
            : 0;
        const hasActiveViewer = lastViewedMs > 0 && (Date.now() - lastViewedMs) < 90000;
        const adaptiveInterval = hasActiveViewer ? 15 : 300;

        const maxLegsCount = Number(body.max_legs || 16);
        const sparseLegs = Array.isArray(body.legs) ? body.legs : [];
        const legMap = new Map<number, any>();
        for (const item of sparseLegs) {
            if (item && typeof item.leg === 'number') {
                legMap.set(item.leg, item);
            }
        }
        const normalizedLegs = Array.from({ length: maxLegsCount + 1 }, (_, i) => {
            const lg = i + 1;
            return legMap.get(lg) || { leg: lg, side: 'NONE', orders: 0, profit: 0 };
        });

        let webConfig: any = null;
        if (cmdRow?.system_code) {
            try {
                webConfig = JSON.parse(cmdRow.system_code);
            } catch {
                webConfig = null;
            }
        }

        // Server-side Scheduled Preset Auto-Start & Auto-Revert (works even if user closed browser/phone)
        if (webConfig?.scheduled_preset && typeof webConfig.scheduled_preset === 'object') {
            const sp = webConfig.scheduled_preset;
            const startMs = sp.start_at ? new Date(sp.start_at).getTime() : 0;
            const endMs = sp.end_at ? new Date(sp.end_at).getTime() : 0;
            let cmdMutated = false;

            if (endMs > 0 && nowMs >= endMs) {
                // Auto-revert to SAFE_STANDARD (guarantees lot_size=0.01, SL=15, PosLeg1=false)
                const rev = sp.revert_config || {};
                webConfig = {
                    ...webConfig,
                    lot_size: 0.01,
                    spacing_mode: 2,
                    total_distance_pts: 350,
                    profit_start: 20,
                    profit_lock_start: 18,
                    profit_trail_step: 2,
                    rescue_sl_usd: 15,
                    rescue_timeout_min: 180,
                    trim_gate_mode: 2,
                    ...(typeof rev === 'object' ? rev : {}),
                    command_seq: Number(webConfig.command_seq || 0) + 1,
                    paused: false,
                    close_pos_leg1: false,
                    active_preset: 'SAFE_STANDARD',
                    scheduled_preset: null,
                    action: sp.preset === 'NEWS_GUARD' ? 'RESUME' : '',
                    updated_at: nowIso,
                };
                cmdMutated = true;
            } else if (!sp.started && startMs > 0 && nowMs >= startMs) {
                // Auto-activate scheduled preset
                if (sp.preset === 'SWING_BOOST' || sp.preset === 'TURBO_VOLATILITY') {
                    webConfig = {
                        ...webConfig,
                        command_seq: Number(webConfig.command_seq || 0) + 1,
                        paused: false,
                        lot_size: 0.01,
                        spacing_mode: 2,
                        total_distance_pts: 350,
                        profit_start: 20,
                        profit_lock_start: 18,
                        profit_trail_step: 2,
                        rescue_sl_usd: 15,
                        trim_gate_mode: 2,
                        close_pos_leg1: true,
                        active_preset: 'SWING_BOOST',
                        scheduled_preset: { ...sp, preset: 'SWING_BOOST', started: true },
                        action: '',
                        updated_at: nowIso,
                    };
                    cmdMutated = true;
                } else if (sp.preset === 'TURBO_MAX') {
                    webConfig = {
                        ...webConfig,
                        command_seq: Number(webConfig.command_seq || 0) + 1,
                        paused: false,
                        lot_size: 0.02,
                        spacing_mode: 2,
                        total_distance_pts: 350,
                        profit_start: 20,
                        profit_lock_start: 18,
                        profit_trail_step: 2,
                        rescue_sl_usd: 25,
                        trim_gate_mode: 2,
                        close_pos_leg1: true,
                        active_preset: 'TURBO_MAX',
                        scheduled_preset: { ...sp, started: true },
                        action: '',
                        updated_at: nowIso,
                    };
                    cmdMutated = true;
                } else if (sp.preset === 'NEWS_GUARD') {
                    webConfig = {
                        ...webConfig,
                        command_seq: Number(webConfig.command_seq || 0) + 1,
                        paused: true,
                        active_preset: 'NEWS_GUARD',
                        scheduled_preset: { ...sp, started: true },
                        action: 'PAUSE',
                        updated_at: nowIso,
                    };
                    cmdMutated = true;
                }
            }

            if (cmdMutated) {
                await supabase
                    .from('farm_port_status')
                    .upsert({
                        port_number: `rp_cmd_${port}`,
                        system_code: JSON.stringify(webConfig),
                        updated_at: nowIso,
                    }, { onConflict: 'port_number' });
            }
        }

        // Strip nested UI-only fields (scheduled_preset / active_preset) before sending flat JSON to MT5 EA
        let eaWebConfig: any = null;
        if (webConfig && typeof webConfig === 'object') {
            const { scheduled_preset: _sp, active_preset: _ap, ...flatCfg } = webConfig;
            eaWebConfig = flatCfg;
        }

        const responsePayload = {
            success: true,
            sync_interval: adaptiveInterval,
            viewer_active: hasActiveViewer,
            timestamp: nowIso,
            web_config: eaWebConfig,
        };
        const resBytes = Buffer.byteLength(JSON.stringify(responsePayload), 'utf8');

        // Rolling 60-minute traffic buckets (12 x 5-minute slots): [slotId, count, reqBytes, resBytes]
        const curSlot = Math.floor(nowMs / 300000);
        const minSlot = curSlot - 11;
        const nextBuckets: Array<[number, number, number, number]> = existingBuckets
            .filter((b) => Array.isArray(b) && b.length >= 4 && Number(b[0]) >= minSlot)
            .map((b) => [Number(b[0]), Number(b[1]), Number(b[2]), Number(b[3])]);
        const slotIdx = nextBuckets.findIndex((b) => b[0] === curSlot);
        if (slotIdx >= 0) {
            nextBuckets[slotIdx][1] += 1;
            nextBuckets[slotIdx][2] += reqBytes;
            nextBuckets[slotIdx][3] += resBytes;
        } else {
            nextBuckets.push([curSlot, 1, reqBytes, resBytes]);
        }

        const actualGapSec = prevPingMs > 0 ? Math.max(0, Math.round((nowMs - prevPingMs) / 1000)) : adaptiveInterval;

        const statePayload = {
            ea_type: 'ripple',
            port_number: port,
            ea_name: body.ea_name || 'Smart Ripple',
            ea_version: body.ea_version || '1.09',
            symbol: body.symbol || 'XAUUSD',
            currency: body.currency || 'USD',
            balance: Number(body.balance || 0),
            equity: Number(body.equity || 0),
            margin_level: Number(body.margin_level || 0),
            bid: Number(body.bid || 0),
            ask: Number(body.ask || 0),
            open_buy: Number(body.open_buy || 0),
            open_sell: Number(body.open_sell || 0),
            open_pos: Number(body.open_pos || 0),
            buy_profit: Number(body.buy_profit || 0),
            sell_profit: Number(body.sell_profit || 0),
            total_profit: Number(body.total_profit || 0),
            current_leg: Number(body.current_leg || 0),
            max_legs: Number(body.max_legs || 16),
            active_side: body.active_side || 'NONE',
            active_leg_orders: Number(body.active_leg_orders || 0),
            buy_anchor: Number(body.buy_anchor || 0),
            sell_anchor: Number(body.sell_anchor || 0),
            profit_bank: Number(body.profit_bank || 0),
            ...(body.fc_count !== undefined
                ? {
                      fc_count: Number(body.fc_count || 0),
                      fc_sum: Number(body.fc_sum || 0),
                      fc_win_spent: Number(body.fc_win_spent || 0),
                      fc_win_budget: Number(body.fc_win_budget || 0),
                  }
                : {}),
            rescue_sl_streak: Number(body.rescue_sl_streak || 0),
            rescue_drain_usd: Number(body.rescue_drain_usd || 0),
            ...(body.rescue_profit !== undefined
                ? {
                      rescue_profit: Number(body.rescue_profit || 0),
                      rescue_sl_eff: Number(body.rescue_sl_eff || 15),
                      rescue_tp_start: Number(body.rescue_tp_start || 12),
                  }
                : {}),
            early_active: Boolean(body.early_active),
            early_signals: Number(body.early_signals || 0),
            early_s1: Boolean(body.early_s1),
            early_s2: Boolean(body.early_s2),
            early_s3: Boolean(body.early_s3),
            early_s4: Boolean(body.early_s4),
            emerg_active: Boolean(body.emerg_active),
            paused: Boolean(body.paused),
            last_ack_seq: Number(body.last_ack_seq || 0),
            sync_interval_sec: adaptiveInterval,
            legs: normalizedLegs,
            round_history: mergedRoundHistory,
            ...(mergedDailyPnl.length > 0 ? { daily_pnl: mergedDailyPnl } : {}),
            ...(mergedHourlyPnl.length > 0 ? { hourly_pnl: mergedHourlyPnl } : {}),
            active_config: (body.active_config && Object.keys(body.active_config).length > 0) ? body.active_config : existingActiveConfig,
            ...(Array.isArray(body.open_orders)
                ? {
                      open_orders: body.open_orders
                          .slice(0, 250)
                          .filter((o: any) => Array.isArray(o) && o.length >= 3)
                          .map((o: any) => [String(o[0]), Number(o[1] || 0), Number(o[2] || 0)]),
                  }
                : {}),
            ...(body.market_regime && typeof body.market_regime === 'object'
                ? { market_regime: body.market_regime }
                : {}),
            last_ping: nowIso,
            _telemetry: {
                req_bytes: reqBytes,
                res_bytes: resBytes,
                actual_gap_sec: actualGapSec,
                viewer_active: hasActiveViewer,
                buckets: nextBuckets,
            },
        };

        await supabase
            .from('farm_port_status')
            .upsert({
                port_number: `rp_state_${port}`,
                balance: statePayload.balance,
                equity: statePayload.equity,
                floating_pnl: statePayload.total_profit,
                buy_count: statePayload.open_buy,
                sell_count: statePayload.open_sell,
                system_code: JSON.stringify(statePayload),
                ea_version: statePayload.ea_version,
                is_online: true,
                last_ping: nowIso,
                updated_at: nowIso,
            }, { onConflict: 'port_number' });

        return NextResponse.json(responsePayload);
    } catch (err: any) {
        console.error('[RippleEA Sync] Error:', err);
        return NextResponse.json({ success: false, error: err?.message || 'Internal Error' }, { status: 500 });
    }
}
