import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { sweepAndDeactivateExpiredLicenses, recordLicenseAudit } from '@/lib/license-audit';

export const runtime = 'edge';


// Calculates Forex market trading date (rolls over at 05:00 AM Bangkok / 17:00 New York)
// Forex & Gold markets operate Mon-Fri. Weekends (Friday 17:00 NY to Sunday 17:00 NY) are closed.
function getMarketTradingDate(date: Date = new Date()): Date {
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const partMap: Record<string, string> = {};
    for (const p of parts) {
        partMap[p.type] = p.value;
    }
    const year = parseInt(partMap.year, 10);
    const month = parseInt(partMap.month, 10) - 1;
    const day = parseInt(partMap.day, 10);
    const hour = parseInt(partMap.hour, 10);

    const d = new Date(year, month, day);
    const dayOfWeek = d.getDay(); // 0: Sun, 1: Mon, ..., 5: Fri, 6: Sat

    if (dayOfWeek === 5) {
        // Friday: after 17:00 NY, the week's trading is complete.
        // It stays Friday's market date until Sunday 17:00 NY.
        return d;
    } else if (dayOfWeek === 6) {
        // Saturday: market is closed, refers to Friday's market date
        d.setDate(d.getDate() - 1);
        return d;
    } else if (dayOfWeek === 0) {
        // Sunday: before 17:00 NY, market is closed (refers to Friday).
        // At or after 17:00 NY, new trading week opens for Monday!
        if (hour >= 17) {
            d.setDate(d.getDate() + 1); // Monday
        } else {
            d.setDate(d.getDate() - 2); // Friday
        }
        return d;
    } else {
        // Monday - Thursday: closes at 17:00 NY, rolling over to next day
        if (hour >= 17) {
            d.setDate(d.getDate() + 1);
        }
        return d;
    }
}

function getMarketTradingDateStr(date: Date = new Date()): string {
    const d = getMarketTradingDate(date);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

export async function POST(req: Request) {
    try {
        // 1. Security Check: API Key (Optional but recommended)
        const apiKey = req.headers.get('x-api-key');
        const validApiKey = process.env.LICENSE_API_KEY;

        // Only verify if ENV is set (to allow testing if not set)
        const isLegacyKey = (apiKey === 'KHUCHAI_SUPHAKORN');
        if (validApiKey && apiKey !== validApiKey && !isLegacyKey) {
            return NextResponse.json({ status: 'error', message: 'Invalid API Key' }, { status: 401 });
        }

        const body = await req.json();
        const { account_number, product_id, balance, equity, today_profit, ea_version, symbol, tier_engine } = body;

        if (!account_number || !product_id) {
            return NextResponse.json({ status: 'error', message: 'Missing parameters' }, { status: 400 });
        }

        // Check if it is a Super Test Port for the main admin (juntarasate@gmail.com)
        const isAdminSuperPort = (account_number === '97053088' || account_number === '97021489' || account_number === '21692434');

        const { data: testPort } = await supabase
            .from('admin_test_ports')
            .select('*')
            .eq('account_number', account_number)
            .eq('owner_email', 'juntarasate@gmail.com')
            .maybeSingle();

        if (testPort || isAdminSuperPort) {
            const nowIso = new Date().toISOString();
            try {
                await supabase
                    .from('farm_port_status')
                    .update({ last_ping: nowIso, updated_at: nowIso, is_online: true })
                    .eq('port_number', String(account_number));
            } catch (e) {
                console.warn('SuperPort last_ping update notice:', e);
            }

            return NextResponse.json({
                status: 'active',
                message: 'License Verified (Admin Test Port)',
                expiry_date: 'Lifetime'
            });
        }

        // 2. Query Supabase
        // We look for a license that matches product (by UUID OR Key) + account_number

        let targetProductUUID = product_id;
        let productMinBalance = 0;
        let resolvedProduct: any = null;

        // If product_id is NOT a UUID (simple check), try to resolve it from product_key
        const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(product_id);

        if (!isUUID) {
            let { data: product } = await supabase
                .from('products')
                .select('*')
                .eq('product_key', product_id)
                .maybeSingle();

            if (!product && product_id === 'EZM-PRIME-V1') {
                const { data: maxProd } = await supabase
                    .from('products')
                    .select('*')
                    .eq('product_key', 'EZM-MAX-V1')
                    .single();
                if (maxProd) product = maxProd;
            }

            if (!product) {
                const cleanId = product_id.replace(/[-_\s]/g, '').toLowerCase();
                const { data: allProds } = await supabase
                    .from('products')
                    .select('*');
                if (allProds) {
                    // Prioritize active products first
                    product = allProds.find(p => 
                        p.is_active && (
                            (p.product_key && p.product_key.replace(/[-_\s]/g, '').toLowerCase() === cleanId) ||
                            (p.name && p.name.replace(/[-_\s]/g, '').toLowerCase() === cleanId)
                        )
                    ) || allProds.find(p => 
                        (p.product_key && p.product_key.replace(/[-_\s]/g, '').toLowerCase() === cleanId) ||
                        (p.name && p.name.replace(/[-_\s]/g, '').toLowerCase() === cleanId)
                    ) || null;
                }
            }

            if (product) {
                resolvedProduct = product;
                targetProductUUID = product.id;
                productMinBalance = product.min_balance || 0;
                // If it's a Cent account product, conversion to cents (1 USD = 100 USC)
                if (product.currency === 'USC' && productMinBalance > 0) {
                    productMinBalance = productMinBalance * 100;
                }
            } else {
                // Product Key not found
                return NextResponse.json({ status: 'invalid', message: 'Invalid Product ID/Key' }, { status: 200 });
            }
        } else {
            const { data: product } = await supabase
                .from('products')
                .select('*')
                .eq('id', targetProductUUID)
                .single();
            if (product) {
                resolvedProduct = product;
                productMinBalance = product.min_balance || 0;
                // If it's a Cent account product, conversion to cents (1 USD = 100 USC)
                if (product.currency === 'USC' && productMinBalance > 0) {
                    productMinBalance = productMinBalance * 100;
                }
            }
        }

        let { data: license, error } = await supabase
            .from('licenses')
            .select('*')
            .eq('account_number', account_number)
            .eq('product_id', targetProductUUID)
            .eq('is_active', true)
            .single();

        // Check if this port has an explicit license for targetProductUUID that is already expired/inactive
        const currentProductKey = resolvedProduct?.product_key || product_id;
        if (error || !license) {
            const { data: exactProductLicense } = await supabase
                .from('licenses')
                .select('*')
                .eq('account_number', account_number)
                .eq('product_id', targetProductUUID)
                .maybeSingle();

            if (exactProductLicense) {
                const isIb = exactProductLicense.type === 'ib' || Boolean(exactProductLicense.is_ib_request) || Boolean(exactProductLicense.ib_broker_name);
                const isLifetime = !isIb && exactProductLicense.type === 'lifetime';
                if (!isLifetime && exactProductLicense.expiry_date && new Date() > new Date(exactProductLicense.expiry_date)) {
                    if (exactProductLicense.is_active) {
                        await supabase.from('licenses').update({ is_active: false }).eq('id', exactProductLicense.id);
                        await recordLicenseAudit(supabase, [exactProductLicense.id], 'auto', 'ระบบปิดการใช้งานอัตโนมัติ (ครบกำหนดวันหมดอายุ)');
                    }
                    return NextResponse.json({ status: 'expired', message: 'License Expired' }, { status: 200 });
                }
                if (!exactProductLicense.is_active) {
                    return NextResponse.json({ status: 'invalid', message: 'License is inactive' }, { status: 200 });
                }
            }
        }

        // Fallback check: EasyM Max, Prime & Universal cross-compatibility
        // Note: EZM-PRIME-V1 requires an active Prime (or Universal) license so expired/unupgraded MAX ports cannot bypass Prime trial rules
        const easymMaxKeys = ['EZM-MAX-V1', 'EZM-MAX-TEST', 'EZM-PRIME-V1', 'EZM-UNI-V1'];
        if ((error || !license) && easymMaxKeys.includes(currentProductKey)) {
            const alternateKeys = currentProductKey === 'EZM-PRIME-V1'
                ? ['EZM-UNI-V1']
                : easymMaxKeys.filter(k => k !== currentProductKey);
            for (const altKey of alternateKeys) {
                const { data: altProduct } = await supabase
                    .from('products')
                    .select('*')
                    .eq('product_key', altKey)
                    .single();
                if (altProduct) {
                    const { data: fallbackLicense, error: fallbackError } = await supabase
                        .from('licenses')
                        .select('*')
                        .eq('account_number', account_number)
                        .eq('product_id', altProduct.id)
                        .eq('is_active', true)
                        .single();
                    if (fallbackLicense && !fallbackError) {
                        license = fallbackLicense;
                        error = null;
                        resolvedProduct = altProduct;
                        break;
                    }
                }
            }
        }

        // Fallback check: EASYGOLD TP & other duplicate/historical product variants
        if (error || !license) {
            const cleanResolvedName = (resolvedProduct?.name || '').replace(/[-_\s]/g, '').toLowerCase();
            const { data: siblingProds } = await supabase
                .from('products')
                .select('*')
                .neq('id', targetProductUUID);
            if (siblingProds) {
                const candidates = siblingProds.filter(p => 
                    (p.name && p.name.replace(/[-_\s]/g, '').toLowerCase() === cleanResolvedName) ||
                    (cleanResolvedName.includes('easygoldtp') && (
                        (p.name && p.name.replace(/[-_\s]/g, '').toLowerCase().includes('easygoldtp')) ||
                        (p.product_key && p.product_key.replace(/[-_\s]/g, '').toLowerCase().includes('easygoldtp'))
                    ))
                );
                for (const altProd of candidates) {
                    const { data: fallbackLicense } = await supabase
                        .from('licenses')
                        .select('*')
                        .eq('account_number', account_number)
                        .eq('product_id', altProd.id)
                        .eq('is_active', true)
                        .maybeSingle();
                    if (fallbackLicense) {
                        license = fallbackLicense;
                        error = null;
                        resolvedProduct = altProd;
                        break;
                    }
                }
            }
        }

        if (error || !license) {
            return NextResponse.json({ status: 'invalid', message: 'License not found or inactive' }, { status: 200 });
        }

        // 3. Telemetry Ingestion: Synchronize live port status to farm_port_status (Telemetry via License Ping)
        if (balance !== undefined && !isNaN(Number(balance))) {
            const numBal = Number(balance);
            try {
                const now = new Date();
                const nowIso = now.toISOString();
                const currentMarketDateStr = getMarketTradingDateStr(now);

                const { data: existingStatus } = await supabase
                    .from('farm_port_status')
                    .select('port_number, equity, account_type, balance, today_pnl, today_closed_lots, updated_at, daily_max_drawdown, floating_pnl, buy_pnl, sell_pnl, buy_count, sell_count, total_lots, asset_type, system_code, ea_version')
                    .eq('port_number', String(account_number))
                    .maybeSingle();

                if (existingStatus) {
                    const lastMarketDateStr = existingStatus.updated_at 
                        ? getMarketTradingDateStr(new Date(existingStatus.updated_at)) 
                        : null;

                    let todayPnl = Number(existingStatus.today_pnl) || 0;
                    let shouldSyncDailyHistory = false;

                    const numEquity = (equity !== undefined && !isNaN(Number(equity)) && Number(equity) > 0)
                        ? Number(equity)
                        : (existingStatus.floating_pnl != null && Number(existingStatus.floating_pnl) !== 0
                            ? Number((numBal + Number(existingStatus.floating_pnl)).toFixed(2))
                            : ((existingStatus.equity && Number(existingStatus.equity) > 0) ? Number(existingStatus.equity) : numBal));

                    // Preserve EasyM-only floating_pnl if this port is already syncing order-level telemetry (buy_pnl / sell_pnl)
                    const hasOrderLevelTelemetry = (Number(existingStatus.buy_count) || 0) > 0 || (Number(existingStatus.sell_count) || 0) > 0 || (Number(existingStatus.total_lots) || 0) > 0;
                    const eaOrderFloatingPnl = Number(((Number(existingStatus.buy_pnl) || 0) + (Number(existingStatus.sell_pnl) || 0)).toFixed(2));
                    const calculatedFloatingPnl = hasOrderLevelTelemetry && (existingStatus.buy_pnl != null || existingStatus.sell_pnl != null)
                        ? (eaOrderFloatingPnl !== 0 ? eaOrderFloatingPnl : Number(existingStatus.floating_pnl) || 0)
                        : (equity !== undefined && !isNaN(Number(equity)) && Number(equity) > 0)
                            ? Number((numEquity - numBal).toFixed(2))
                            : (existingStatus.floating_pnl != null ? Number(existingStatus.floating_pnl) : Number((numEquity - numBal).toFixed(2)));
                    let currentDD = 0;
                    const effectiveEquityForDD = hasOrderLevelTelemetry ? (numBal + calculatedFloatingPnl) : numEquity;
                    if (numBal > 0 && effectiveEquityForDD < numBal) {
                        currentDD = Number((((numBal - effectiveEquityForDD) / numBal) * 100).toFixed(1));
                    }
                    const existingDailyDD = Number(existingStatus.daily_max_drawdown) || 0;
                    const resolvedDailyDD = Math.max(existingDailyDD, currentDD);

                    if (today_profit !== undefined && today_profit !== null && !isNaN(Number(today_profit))) {
                        // Priority 1: Direct MT5 Deal History Profit (impervious to deposits/withdrawals)
                        const exactPnl = Math.max(0, Number(Number(today_profit).toFixed(2)));
                        todayPnl = exactPnl;
                        shouldSyncDailyHistory = todayPnl > 0;
                    } else if (lastMarketDateStr && lastMarketDateStr !== currentMarketDateStr) {
                        // Rollover to new market trading day (started at 05:00 AM Bangkok)!
                        // Archive yesterday's accumulated profit to farm_daily_history if not already saved
                        if (todayPnl > 0) {
                            try {
                                await supabase.rpc('sync_ea_history_batch', {
                                    p_api_key: 'KHUCHAI_SUPHAKORN',
                                    p_port_number: String(account_number),
                                    p_history_array: [{
                                        date: lastMarketDateStr,
                                        profit: todayPnl,
                                        max_dd: resolvedDailyDD,
                                        lots: 0
                                    }]
                                });
                            } catch (archiveErr) {
                                console.error('Error archiving previous day history:', archiveErr);
                            }
                        }

                        // For the new market trading day: current balance is the day's baseline, profit starts at 0
                        todayPnl = 0;
                        shouldSyncDailyHistory = false;
                    } else {
                        // Same market trading day: calculate incremental profit if balance increased (e.g. basket closed)
                        const prevBal = Number(existingStatus.balance) || numBal;
                        const delta = numBal - prevBal;
                        
                        // Smart deposit detection without arbitrary low caps:
                        // Normal EA trading profit can easily reach $90-$150+ (9,000-15,000+ USC).
                        // A deposit/top-up is characterized by a disproportionate instant jump:
                        // > 20% of account balance AND > 5,000 USC ($50), or an absolute jump > 30,000 USC ($300).
                        const isDeposit = (delta > 0.20 * prevBal && delta > 5000) || delta > 30000;
                        if (delta > 0 && !isDeposit) {
                            todayPnl = Number((todayPnl + delta).toFixed(2));
                            shouldSyncDailyHistory = true;
                        }
                    }

                    const prodKeyUpper = (resolvedProduct?.product_key || '').toUpperCase();
                    const prodNameUpper = (resolvedProduct?.name || '').toUpperCase();
                    const prodIdUpper = String(product_id || '').toUpperCase();
                    const symUpper = String(symbol || '').toUpperCase();
                    const isProdGold = prodKeyUpper.includes('GOLD') || 
                                       prodNameUpper.includes('GOLD') ||
                                       prodIdUpper.includes('GOLD') ||
                                       prodIdUpper.includes('EZG') ||
                                       symUpper.includes('XAU') ||
                                       symUpper.includes('GOLD') ||
                                       (hasOrderLevelTelemetry && existingStatus.asset_type === 'GOLD');

                    const currentAssetType = isProdGold ? 'GOLD' : 'FOREX';
                    const currentSystemCode = resolvedProduct?.name || (isProdGold ? 'EasyGold' : 'EasyM MAX');

                    const resolvedBal = (numBal > 0) ? numBal : (numEquity > 0 ? numEquity : (Number(existingStatus.balance) || 0));

                    await supabase
                        .from('farm_port_status')
                        .update({
                            balance: resolvedBal,
                            equity: numEquity,
                            floating_pnl: calculatedFloatingPnl,
                            daily_max_drawdown: resolvedDailyDD,
                            today_pnl: todayPnl,
                            account_type: resolvedProduct?.currency || 'USC',
                            asset_type: currentAssetType,
                            system_code: (existingStatus.system_code && existingStatus.system_code !== 'UNKNOWN' && existingStatus.system_code !== 'EasyM mini') ? existingStatus.system_code : currentSystemCode,
                            ea_version: ea_version || existingStatus.ea_version || 'v1.16',
                            is_online: true,
                            last_ping: nowIso,
                            updated_at: nowIso
                        })
                        .eq('port_number', String(account_number));

                    // Opportunistically record last_license_check (if column exists)
                    try {
                        await supabase
                            .from('farm_port_status')
                            .update({ last_license_check: nowIso })
                            .eq('port_number', String(account_number));
                    } catch {}

                    if (shouldSyncDailyHistory && todayPnl > 0) {
                        try {
                            await supabase.rpc('sync_ea_history_batch', {
                                p_api_key: 'KHUCHAI_SUPHAKORN',
                                p_port_number: String(account_number),
                                p_history_array: [{
                                    date: currentMarketDateStr,
                                    profit: todayPnl,
                                    max_dd: resolvedDailyDD,
                                    lots: 0
                                }]
                            });
                        } catch (syncErr) {
                            console.error('Error auto-syncing daily history via license ping:', syncErr);
                        }
                    }
                } else {
                    const initialTodayPnl = (today_profit !== undefined && today_profit !== null && !isNaN(Number(today_profit)))
                        ? Math.max(0, Number(Number(today_profit).toFixed(2)))
                        : 0;
                    const numEquity = (equity !== undefined && !isNaN(Number(equity)) && Number(equity) > 0)
                        ? Number(equity)
                        : numBal;

                    const calculatedFloatingPnl = Number((numEquity - numBal).toFixed(2));
                    let currentDD = 0;
                    if (numBal > 0 && numEquity < numBal) {
                        currentDD = Number((((numBal - numEquity) / numBal) * 100).toFixed(1));
                    }

                    const prodKeyUpper = (resolvedProduct?.product_key || '').toUpperCase();
                    const prodNameUpper = (resolvedProduct?.name || '').toUpperCase();
                    const prodIdUpper = String(product_id || '').toUpperCase();
                    const isProdGold = prodKeyUpper.includes('GOLD') || 
                                       prodNameUpper.includes('GOLD') ||
                                       prodIdUpper.includes('GOLD') ||
                                       prodIdUpper.includes('EZG');

                    const currentAssetType = isProdGold ? 'GOLD' : 'FOREX';
                    const currentSystemCode = resolvedProduct?.name || (isProdGold ? 'EasyGold' : 'EasyM MAX');

                    await supabase
                        .from('farm_port_status')
                        .insert({
                            port_number: String(account_number),
                            balance: numBal,
                            equity: numEquity,
                            floating_pnl: calculatedFloatingPnl,
                            daily_max_drawdown: currentDD,
                            today_pnl: initialTodayPnl,
                            account_type: resolvedProduct?.currency || 'USC',
                            asset_type: currentAssetType,
                            system_code: currentSystemCode,
                            ea_version: ea_version || 'v1.16',
                            is_online: true,
                            last_ping: nowIso,
                            updated_at: nowIso
                        });

                    try {
                        await supabase
                            .from('farm_port_status')
                            .update({ last_license_check: nowIso })
                            .eq('port_number', String(account_number));
                    } catch {}
                }

            } catch (telemetryErr) {
                console.error('License verification status telemetry update error:', telemetryErr);
            }
        } else {
            // Legacy 1-URL port (EA only sends license check without balance)
            // Keep port marked online and update ping time so dashboard knows port is active
            try {
                const nowIso = new Date().toISOString();
                const { data: existingStatus } = await supabase
                    .from('farm_port_status')
                    .select('port_number')
                    .eq('port_number', String(account_number))
                    .maybeSingle();

                if (existingStatus) {
                    await supabase
                        .from('farm_port_status')
                        .update({
                            is_online: true,
                            last_ping: nowIso,
                            updated_at: nowIso
                        })
                        .eq('port_number', String(account_number));
                }
            } catch (legacyPingErr) {
                console.error('Legacy 1-URL ping status update error:', legacyPingErr);
            }
        }

        // 4. Check Minimum Balance requirement (Enforce minimum balance strictly)
        const isBypassBalance = ['97053088', '21692434'].includes(account_number);
        // Effective capital evaluates both balance and equity (prevents MT5 broker connection race condition where balance is briefly 0 or funds are in equity)
        const effectiveCapital = Math.max(
            (balance !== undefined && !isNaN(Number(balance))) ? Number(balance) : 0,
            (equity !== undefined && !isNaN(Number(equity))) ? Number(equity) : 0
        );

        const tolerancePct = Math.min(90, Math.max(0, Number(resolvedProduct?.min_balance_tolerance_pct ?? 25)));
        const acceptableMinBalance = productMinBalance * (1 - tolerancePct / 100);

        if (!isBypassBalance && acceptableMinBalance > 0 && effectiveCapital > 0 && effectiveCapital < acceptableMinBalance) {
            const displayMin = resolvedProduct?.currency === 'USC' 
                ? `$${resolvedProduct.min_balance || (productMinBalance / 100)} (${productMinBalance.toLocaleString()} USC)`
                : `$${productMinBalance}`;
            const displayAcc = resolvedProduct?.currency === 'USC'
                ? `${acceptableMinBalance.toLocaleString()} USC`
                : `$${Number(acceptableMinBalance.toFixed(2))}`;
            return NextResponse.json({ 
                status: 'insufficient_balance', 
                message: `Insufficient Balance. Display Min: ${displayMin}, Acceptable Min: ${displayAcc}` 
            }, { status: 200 });
        }

        // 5. Check Expiry
        const isIbLic = license.type === 'ib' || Boolean(license.is_ib_request) || Boolean(license.ib_broker_name);
        const isPureLifetime = !isIbLic && license.type === 'lifetime';
        if (!isPureLifetime && license.expiry_date) {
            const expiry = new Date(license.expiry_date);
            const now = new Date();
            if (now > expiry) {
                // Opportunistic Update: Auto-deactivate it in the database immediately and log 'auto'
                await supabase.from('licenses')
                    .update({ is_active: false })
                    .eq('id', license.id);

                await recordLicenseAudit(
                    supabase,
                    [license.id],
                    'auto',
                    'ระบบปิดการใช้งานอัตโนมัติ (ครบกำหนดวันหมดอายุ)',
                    now.toISOString()
                );

                return NextResponse.json({ status: 'expired', message: 'License Expired' }, { status: 200 });
            }
        }

        // Opportunistic global sweep: auto-deactivate any expired licenses across the platform and log 'auto'
        void sweepAndDeactivateExpiredLicenses(supabase);

        // 6. Success
        return NextResponse.json({
            status: 'active',
            message: 'License Verified',
            expiry_date: license.expiry_date || 'Lifetime'
        });

    } catch (err: any) {
        console.error('API Error:', err);
        return NextResponse.json({
            status: 'error',
            message: 'Server Error: ' + (err.message || JSON.stringify(err))
        }, { status: 500 });
    }
}
