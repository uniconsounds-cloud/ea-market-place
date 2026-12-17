import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

function getSupabaseAdmin() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mfrspvzxmpksqnzcrysz.supabase.co';
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
    return createClient(url, key);
}

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const port = String(searchParams.get('port') || '').trim();
        if (!port) {
            return NextResponse.json({ success: false, error: 'Missing port parameter' }, { status: 400 });
        }

        const supabase = getSupabaseAdmin();
        const nowIso = new Date().toISOString();

        const [{ data: stateRow }, { data: cmdRow }, { data: productRow }, { data: mainPortRow }] = await Promise.all([
            supabase.from('farm_port_status').select('system_code, last_ping').eq('port_number', `rp_state_${port}`).maybeSingle(),
            supabase.from('farm_port_status').select('system_code').eq('port_number', `rp_cmd_${port}`).maybeSingle(),
            supabase.from('products').select('*').eq('product_key', 'SMART-RIPPLE-01').maybeSingle(),
            supabase.from('farm_port_status').select('account_type').eq('port_number', port).maybeSingle(),
        ]);

        if (stateRow) {
            supabase
                .from('farm_port_status')
                .update({ last_viewed_at: nowIso })
                .eq('port_number', `rp_state_${port}`)
                .then(() => {}, () => {});
        }

        let state: any = null;
        let command: any = null;

        if (stateRow?.system_code) {
            try { state = JSON.parse(stateRow.system_code); } catch { state = null; }
        }
        if (state && '_telemetry' in state) {
            delete state._telemetry;
        }
        if (state && Array.isArray(state.round_history)) {
            state.round_history = state.round_history.filter((r: any) => {
                if (!Array.isArray(r)) return true;
                const typ = String(r[4] ?? '');
                const trades = Number(r[1] ?? 0);
                const pnl = Number(r[2] ?? 0);
                return !(typ === 'CUT' && (Math.abs(pnl) < 0.005 || (trades <= 2 && Math.abs(pnl) < 5.0)));
            });
        }
        if (state && mainPortRow?.account_type && (mainPortRow.account_type === 'USC' || mainPortRow.account_type === 'USD')) {
            if (!state.currency || mainPortRow.account_type === 'USC') {
                state.currency = mainPortRow.account_type;
            }
        }
        if (cmdRow?.system_code) {
            try { command = JSON.parse(cmdRow.system_code); } catch { command = null; }
        }

        const expectedIntervalSec = Number(state?.sync_interval_sec || 300);
        const onlineThresholdMs = Math.max(45000, (expectedIntervalSec + 90) * 1000);
        const isOnline = state?.last_ping
            ? (Date.now() - new Date(state.last_ping).getTime()) < onlineThresholdMs
            : false;

        const minBal = Number((productRow as any)?.min_balance || 0);
        const tolPct = Math.min(90, Math.max(0, Number((productRow as any)?.min_balance_tolerance_pct ?? 25)));
        const accMinBal = minBal * (1 - tolPct / 100);

        return NextResponse.json({
            success: true,
            port_number: port,
            is_online: isOnline,
            latest_version: productRow?.version || '1.10',
            download_url: productRow?.file_url || null,
            min_balance: minBal,
            min_balance_tolerance_pct: tolPct,
            acceptable_min_balance: Number(accMinBal.toFixed(2)),
            product_currency: (productRow as any)?.currency || 'USD',
            state,
            command,
        });
    } catch (err: any) {
        console.error('[RippleEA Control GET] Error:', err);
        return NextResponse.json({ success: false, error: err?.message || 'Internal Error' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const body = await req.json();
        const port = String(body.port_number || '').trim();
        if (!port) {
            return NextResponse.json({ success: false, error: 'Missing port_number' }, { status: 400 });
        }

        // Security: Verify authenticated session & port ownership (or admin)
        const supabaseAuth = await createSupabaseServerClient();
        const { data: { user } } = await supabaseAuth.auth.getUser();
        if (!user) {
            return NextResponse.json({ success: false, error: 'กรุณาเข้าสู่ระบบก่อนส่งคำสั่งควบคุมพอร์ต' }, { status: 401 });
        }

        const supabase = getSupabaseAdmin();
        const isOwner = user.email === 'juntarasate@gmail.com';
        if (!isOwner) {
            const [{ data: profile }, { data: userLicenses }] = await Promise.all([
                supabase.from('profiles').select('role').eq('id', user.id).maybeSingle(),
                supabase.from('licenses').select('account_number').eq('user_id', user.id),
            ]);
            const isAdmin = profile?.role === 'admin';
            if (!isAdmin) {
                const ownsPort = (userLicenses || []).some((lic: any) => {
                    const accs = String(lic?.account_number || '').split(/[\s,]+/).filter(Boolean);
                    return accs.includes(port);
                });
                if (!ownsPort) {
                    return NextResponse.json({ success: false, error: 'คุณไม่มีสิทธิ์ควบคุมพอร์ตนี้' }, { status: 403 });
                }
            }
        }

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
            close_pos_leg1: false,
            rescue_sl_usd: 15.0,
            rescue_timeout_min: 180,
            trim_gate_mode: 2,
            early_start_usd: 2000.0,
            early_stop_usd: 1400.0,
            emerg_start_usd: 4000.0,
            emerg_stop_usd: 3200.0,
            active_preset: 'SAFE_STANDARD',
            scheduled_preset: null,
            action: '',
        };

        if (existingRow?.system_code) {
            try { prevCmd = { ...prevCmd, ...JSON.parse(existingRow.system_code) }; } catch {}
        }

        const posNum = (v: unknown, fallback: unknown, minVal: number) => {
            const raw = v !== undefined ? Number(v) : Number(fallback);
            if (!Number.isFinite(raw)) return Math.max(minVal, Math.abs(Number(fallback) || minVal));
            return Math.max(minVal, Math.abs(raw));
        };

        const nextSeq = Number(prevCmd.command_seq || 0) + 1;
        const action = String(body.action || '');
        const nextPaused =
            action === 'PAUSE' ? true :
            action === 'RESUME' ? false :
            (body.paused !== undefined ? Boolean(body.paused) : Boolean(prevCmd.paused));

        const nextCmd = {
            ...prevCmd,
            command_seq: nextSeq,
            paused: nextPaused,
            lot_size: posNum(body.lot_size, prevCmd.lot_size, 0.01),
            total_distance_pts: posNum(body.total_distance_pts, prevCmd.total_distance_pts, 50),
            spacing_mode: body.spacing_mode !== undefined ? Number(body.spacing_mode) : prevCmd.spacing_mode,
            profit_start: posNum(body.profit_start, prevCmd.profit_start, 1),
            profit_lock_start: posNum(body.profit_lock_start, prevCmd.profit_lock_start, 0),
            profit_trail_step: posNum(body.profit_trail_step, prevCmd.profit_trail_step, 0.1),
            close_by_side: body.close_by_side !== undefined ? Boolean(body.close_by_side) : prevCmd.close_by_side,
            close_by_basket: body.close_by_basket !== undefined ? Boolean(body.close_by_basket) : prevCmd.close_by_basket,
            close_by_leg_sets: body.close_by_leg_sets !== undefined ? Boolean(body.close_by_leg_sets) : prevCmd.close_by_leg_sets,
            close_pos_leg1: body.close_pos_leg1 !== undefined ? Boolean(body.close_pos_leg1) : Boolean(prevCmd.close_pos_leg1),
            rescue_sl_usd: posNum(body.rescue_sl_usd, prevCmd.rescue_sl_usd, 1),
            rescue_timeout_min: Math.round(posNum(body.rescue_timeout_min, prevCmd.rescue_timeout_min, 5)),
            trim_gate_mode: body.trim_gate_mode !== undefined ? Number(body.trim_gate_mode) : prevCmd.trim_gate_mode,
            early_start_usd: posNum(body.early_start_usd, prevCmd.early_start_usd, 100),
            early_stop_usd: posNum(body.early_stop_usd, prevCmd.early_stop_usd, 50),
            emerg_start_usd: posNum(body.emerg_start_usd, prevCmd.emerg_start_usd, 200),
            emerg_stop_usd: posNum(body.emerg_stop_usd, prevCmd.emerg_stop_usd, 100),
            active_preset: body.active_preset !== undefined ? String(body.active_preset) : (prevCmd.active_preset || 'SAFE_STANDARD'),
            scheduled_preset: body.scheduled_preset !== undefined ? body.scheduled_preset : (prevCmd.scheduled_preset ?? null),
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
            command: nextCmd,
        });
    } catch (err: any) {
        console.error('[RippleEA Control POST] Error:', err);
        return NextResponse.json({ success: false, error: err?.message || 'Internal Error' }, { status: 500 });
    }
}
