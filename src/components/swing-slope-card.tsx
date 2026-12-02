'use client';

import React, { useMemo, useState } from 'react';
import { Compass, ChevronDown, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { SmartChartData } from '@/components/smart-vortex-chart';

interface SwingSlopeCardProps {
    chart: SmartChartData | null | undefined;
    symbol?: string;
}

interface SwingPivot {
    idx: number;
    barsAgo: number;
    price: number;
    kind: 'H' | 'L';
    angleDeg: number;
    weight: number;
}

export default function SwingSlopeCard({ chart, symbol = 'XAUUSD' }: SwingSlopeCardProps) {
    const [expanded, setExpanded] = useState(true);
    const digits = chart?.digits ?? 2;

    const analysis = useMemo(() => {
        const rawCandles = chart?.candles || [];
        if (rawCandles.length < 10) return null;

        // Ensure chronological order (oldest -> newest)
        const candles =
            rawCandles[0][0] > rawCandles[rawCandles.length - 1][0]
                ? [...rawCandles].reverse()
                : rawCandles;

        const n = candles.length;
        const nowPrice = chart?.bid && chart.bid > 0 ? chart.bid : candles[n - 1][4];

        // Compute ATR(14) on available candles for scale-invariant slope angle
        let trSum = 0;
        let trCount = 0;
        const atrStart = Math.max(1, n - 20);
        for (let i = atrStart; i < n; i++) {
            const hi = candles[i][2];
            const lo = candles[i][3];
            const prevC = candles[i - 1][4];
            const tr = Math.max(hi - lo, Math.abs(hi - prevC), Math.abs(lo - prevC));
            trSum += tr;
            trCount++;
        }
        const atr = Math.max(1e-6, trCount > 0 ? trSum / trCount : candles[n - 1][2] - candles[n - 1][3]);

        // Find nearest 8 swing pivots (try window=2 first, fallback to window=1 if fewer than 8)
        const collectPivots = (win: number) => {
            const list: Array<{ idx: number; price: number; kind: 'H' | 'L' }> = [];
            for (let i = n - 1 - win; i >= win; i--) {
                const hi = candles[i][2];
                const lo = candles[i][3];
                let isH = true;
                let isL = true;
                for (let j = 1; j <= win; j++) {
                    if (hi < candles[i - j][2] || hi <= candles[i + j][2]) isH = false;
                    if (lo > candles[i - j][3] || lo >= candles[i + j][3]) isL = false;
                }
                if (isH) list.push({ idx: i, price: hi, kind: 'H' });
                if (isL) list.push({ idx: i, price: lo, kind: 'L' });
                if (list.length >= 8) break;
            }
            return list.slice(0, 8);
        };

        let rawPivots = collectPivots(2);
        if (rawPivots.length < 8) {
            rawPivots = collectPivots(1);
        }
        if (rawPivots.length === 0) return null;

        // Sort nearest -> farthest (index 0 = nearest P1, index 7 = farthest P8)
        // Assign progressive weight w = 1..N so farthest structural pivots carry the strongest weight
        const K_SENS = 2.0; // 0.5 ATR per bar => 45 deg
        const ordered = [...rawPivots].sort((a, b) => b.idx - a.idx);
        const pivots: SwingPivot[] = ordered.map((p, i) => {
            const barsAgo = Math.max(2, n - 1 - p.idx);
            const normSlope = (nowPrice - p.price) / (barsAgo * atr);
            const angleDeg = (Math.atan(K_SENS * normSlope) * 180) / Math.PI;
            const weight = i + 1; // P1=w1 (nearest/fastest) .. P8=w8 (farthest/strongest)
            return {
                idx: p.idx,
                barsAgo,
                price: p.price,
                kind: p.kind,
                angleDeg,
                weight,
            };
        });

        const totalWeight = pivots.reduce((acc, p) => acc + p.weight, 0);
        const avgAngle =
            totalWeight > 0
                ? pivots.reduce((acc, p) => acc + p.angleDeg * p.weight, 0) / totalWeight
                : 0;
        const upCount = pivots.filter((p) => p.angleDeg > 1.5).length;
        const downCount = pivots.filter((p) => p.angleDeg < -1.5).length;
        const trend: 'UP' | 'DOWN' | 'NEUTRAL' =
            avgAngle >= 5 ? 'UP' : avgAngle <= -5 ? 'DOWN' : 'NEUTRAL';

        // Slice chart window to cover from oldest pivot (-3 bars) to Now
        const oldestIdx = Math.min(...pivots.map((p) => p.idx));
        const viewStart = Math.max(0, oldestIdx - 3);
        const viewCandles = candles.slice(viewStart);
        let minP = nowPrice;
        let maxP = nowPrice;
        for (const c of viewCandles) {
            if (c[3] < minP) minP = c[3];
            if (c[2] > maxP) maxP = c[2];
        }
        const pad = Math.max((maxP - minP) * 0.1, atr * 0.5);
        minP -= pad;
        maxP += pad;

        return {
            pivots,
            avgAngle,
            upCount,
            downCount,
            trend,
            viewCandles,
            viewStart,
            minP,
            maxP,
            nowPrice,
            atr,
        };
    }, [chart]);

    if (!analysis) return null;

    const { pivots, avgAngle, upCount, downCount, trend, viewCandles, viewStart, minP, maxP, nowPrice } = analysis;
    const isUp = trend === 'UP';
    const isDown = trend === 'DOWN';

    // Fan SVG dimensions
    const W = 320;
    const H = 128;
    const PAD_X = 8;
    const PAD_Y = 10;
    const spanX = W - PAD_X * 2 - 26;
    const spanY = H - PAD_Y * 2;
    const vcLen = Math.max(2, viewCandles.length);
    const toX = (absIdx: number) => PAD_X + ((absIdx - viewStart) / (vcLen - 1)) * spanX;
    const toY = (price: number) => PAD_Y + (1 - (price - minP) / Math.max(1e-9, maxP - minP)) * spanY;
    const nowX = toX(viewStart + vcLen - 1);
    const nowY = toY(nowPrice);

    const pricePath = viewCandles
        .map((c, i) => `${i === 0 ? 'M' : 'L'} ${toX(viewStart + i).toFixed(1)} ${toY(c[4]).toFixed(1)}`)
        .join(' ');

    // Protractor Gauge (-90 to +90 deg mapped onto right-facing or top-facing arc)
    const GW = 136;
    const GCX = GW / 2;
    const GCY = 74;
    const GR = 48;
    const needleAngle = Math.max(-85, Math.min(85, avgAngle));
    const trendColor = isUp ? '#34d399' : isDown ? '#fb7185' : '#facc15';

    return (
        <div className="w-full max-w-lg mx-auto rounded-xl border border-cyan-500/25 bg-[#070b16]/95 shadow-[0_0_24px_rgba(6,182,212,0.06)] overflow-hidden">
            <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="w-full flex items-center justify-between p-2.5 sm:p-3 cursor-pointer hover:bg-white/[0.02] transition-colors text-left"
            >
                <div className="flex items-center gap-1.5 min-w-0">
                    <Compass className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="text-[11px] font-mono font-bold tracking-wider text-cyan-300 uppercase truncate">
                        8-SWING SLOPE RADAR (DEMO)
                    </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    <Badge
                        className={`font-mono text-[10px] border ${
                            isUp
                                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                                : isDown
                                ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                                : 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                        }`}
                    >
                        {isUp ? (
                            <TrendingUp className="w-3 h-3 mr-1" />
                        ) : isDown ? (
                            <TrendingDown className="w-3 h-3 mr-1" />
                        ) : (
                            <Minus className="w-3 h-3 mr-1" />
                        )}
                        {avgAngle >= 0 ? '+' : ''}
                        {avgAngle.toFixed(1)}° ({isUp ? 'UP' : isDown ? 'DOWN' : 'SIDEWAY'})
                    </Badge>
                    <ChevronDown
                        className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                            expanded ? 'rotate-180 text-cyan-300' : ''
                        }`}
                    />
                </div>
            </button>

            {expanded && (
                <div className="px-2.5 pb-3 sm:px-3 pt-1.5 border-t border-cyan-500/15 space-y-2.5 font-mono">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                        {/* Left (2 cols): 8-Line Fan Chart */}
                        <div className="sm:col-span-2 rounded-lg border border-slate-800 bg-slate-950/75 p-1.5">
                            <div className="flex items-center justify-between px-1 pb-1 text-[9px] text-slate-400">
                                <span>{symbol} M1 • โยง 8 จุดกลับตัว → ราคาปัจจุบัน</span>
                                <span>
                                    <strong className="text-emerald-400">▲{upCount}</strong> /{' '}
                                    <strong className="text-rose-400">▼{downCount}</strong>
                                </span>
                            </div>
                            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none">
                                {/* Price Line */}
                                <path d={pricePath} fill="none" stroke="#334155" strokeWidth="1.2" />

                                {/* 8 Slope Lines from Pivots to Now */}
                                {pivots.map((p, idx) => {
                                    const px = toX(p.idx);
                                    const py = toY(p.price);
                                    const lineUp = p.angleDeg >= 0;
                                    const ratioW = p.weight / Math.max(1, pivots.length);
                                    const dotR = 1.5 + ratioW * 2.7; // w1=1.8px .. w8=4.2px
                                    return (
                                        <g key={`fan-${idx}`}>
                                            <line
                                                x1={px}
                                                y1={py}
                                                x2={nowX}
                                                y2={nowY}
                                                stroke={lineUp ? '#34d399' : '#fb7185'}
                                                strokeWidth="0.9"
                                                opacity="0.72"
                                            />
                                            <circle
                                                cx={px}
                                                cy={py}
                                                r={dotR}
                                                fill={p.kind === 'H' ? '#fb923c' : '#22d3ee'}
                                                stroke="#050811"
                                                strokeWidth="0.85"
                                            />
                                            <text
                                                x={px}
                                                y={p.kind === 'H' ? Math.max(8, py - dotR - 2.5) : Math.min(H - 3, py + dotR + 6.5)}
                                                textAnchor="middle"
                                                fontSize="6.5"
                                                fill="#94a3b8"
                                            >
                                                {p.kind}{idx + 1}
                                            </text>
                                        </g>
                                    );
                                })}

                                {/* Live Now Dot with directional water-ripple rings */}
                                {(() => {
                                    const nowColor = isUp ? '#34d399' : isDown ? '#fb7185' : '#cbd5e1';
                                    const nowDotFill = isUp ? '#d1fae5' : isDown ? '#ffe4e6' : '#f8fafc';
                                    const clipId = 'sv-slope-now-clip';
                                    return (
                                        <>
                                            {(isUp || isDown) && (
                                                <defs>
                                                    <clipPath id={clipId}>
                                                        <rect
                                                            x={nowX - 24}
                                                            y={isUp ? nowY - 24 : nowY}
                                                            width={48}
                                                            height={24}
                                                        />
                                                    </clipPath>
                                                </defs>
                                            )}
                                            <g clipPath={isUp || isDown ? `url(#${clipId})` : undefined}>
                                                <circle cx={nowX} cy={nowY} r="3.5" fill="none" stroke={nowColor} strokeWidth="1.3">
                                                    <animate attributeName="r" from="3.5" to="16" dur="2.2s" begin="0s" repeatCount="indefinite" />
                                                    <animate attributeName="opacity" from="0.9" to="0" dur="2.2s" begin="0s" repeatCount="indefinite" />
                                                </circle>
                                                <circle cx={nowX} cy={nowY} r="3.5" fill="none" stroke={nowColor} strokeWidth="1.0">
                                                    <animate attributeName="r" from="3.5" to="16" dur="2.2s" begin="1.1s" repeatCount="indefinite" />
                                                    <animate attributeName="opacity" from="0.82" to="0" dur="2.2s" begin="1.1s" repeatCount="indefinite" />
                                                </circle>
                                            </g>
                                            <circle cx={nowX} cy={nowY} r="3.3" fill={nowDotFill} stroke={nowColor} strokeWidth="1.6" />
                                            <text x={nowX + 6} y={nowY + 2.5} fontSize="7" fontWeight="bold" fill={nowColor}>
                                                {nowPrice.toFixed(digits)}
                                            </text>
                                        </>
                                    );
                                })()}
                            </svg>
                        </div>

                        {/* Right (1 col): Mean Slope Angle Protractor Gauge */}
                        <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2 flex flex-col items-center justify-center">
                            <div className="text-[9px] text-slate-400 uppercase tracking-wider mb-0.5">
                                ค่าเฉลี่ยถ่วงน้ำหนัก (w1→w{pivots.length})
                            </div>
                            <svg viewBox={`0 0 ${GW} 92`} className="w-full max-w-[150px] h-auto select-none">
                                <path
                                    d={`M ${GCX - GR} ${GCY} A ${GR} ${GR} 0 0 1 ${GCX + GR} ${GCY}`}
                                    fill="none"
                                    stroke="#1e293b"
                                    strokeWidth="7"
                                    strokeLinecap="round"
                                />
                                {/* Left Down Zone & Right Up Zone */}
                                <path
                                    d={`M ${GCX - GR} ${GCY} A ${GR} ${GR} 0 0 1 ${GCX} ${GCY - GR}`}
                                    fill="none"
                                    stroke="rgba(251, 113, 133, 0.35)"
                                    strokeWidth="7"
                                    strokeLinecap="round"
                                />
                                <path
                                    d={`M ${GCX} ${GCY - GR} A ${GR} ${GR} 0 0 1 ${GCX + GR} ${GCY}`}
                                    fill="none"
                                    stroke="rgba(52, 211, 153, 0.35)"
                                    strokeWidth="7"
                                    strokeLinecap="round"
                                />
                                <line x1={GCX} y1={GCY - GR - 4} x2={GCX} y2={GCY - GR + 5} stroke="#64748b" strokeWidth="1.2" />
                                <g transform={`rotate(${needleAngle} ${GCX} ${GCY})`}>
                                    <line
                                        x1={GCX}
                                        y1={GCY}
                                        x2={GCX}
                                        y2={GCY - GR + 7}
                                        stroke={trendColor}
                                        strokeWidth="2.4"
                                        strokeLinecap="round"
                                    />
                                    <circle cx={GCX} cy={GCY - GR + 7} r="2.6" fill={trendColor} />
                                </g>
                                <circle cx={GCX} cy={GCY} r="3.5" fill="#e2e8f0" />
                                <text x={GCX - GR} y={GCY + 12} textAnchor="middle" fontSize="7" fill="#fb7185">
                                    -90°
                                </text>
                                <text x={GCX} y={GCY - GR - 6} textAnchor="middle" fontSize="7" fill="#64748b">
                                    0°
                                </text>
                                <text x={GCX + GR} y={GCY + 12} textAnchor="middle" fontSize="7" fill="#34d399">
                                    +90°
                                </text>
                                <text x={GCX} y={GCY + 14} textAnchor="middle" fontSize="11" fontWeight="bold" fill={trendColor}>
                                    {avgAngle >= 0 ? '+' : ''}
                                    {avgAngle.toFixed(1)}°
                                </text>
                            </svg>
                        </div>
                    </div>

                    {/* 8 Pivot Angles Grid */}
                    <div className="grid grid-cols-4 sm:grid-cols-8 gap-1">
                        {pivots.map((p, idx) => {
                            const pos = p.angleDeg >= 0;
                            return (
                                <div
                                    key={`piv-chip-${idx}`}
                                    className={`rounded border px-1.5 py-1 text-center ${
                                        pos
                                            ? 'border-emerald-500/30 bg-emerald-950/25'
                                            : 'border-rose-500/30 bg-rose-950/25'
                                    }`}
                                >
                                    <div className="text-[8.5px] text-slate-400 leading-none">
                                        <span className={p.kind === 'H' ? 'text-orange-300' : 'text-cyan-300'}>
                                            {p.kind}{idx + 1}
                                        </span>{' '}
                                        <span className="text-slate-500">w{p.weight}</span>
                                    </div>
                                    <div className={`text-[10px] font-bold mt-0.5 leading-none ${pos ? 'text-emerald-300' : 'text-rose-300'}`}>
                                        {pos ? '+' : ''}
                                        {p.angleDeg.toFixed(0)}°
                                    </div>
                                    <div className="text-[7.5px] text-slate-500 leading-none mt-0.5">
                                        -{p.barsAgo}b
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    <div className="text-[9px] text-slate-500 text-center">
                        * การ์ดแสดงผลตัวอย่าง (Indicator Preview) — ยังไม่ผูกกับการตัดสินใจเปิด/ปิดไม้ของ EA
                    </div>
                </div>
            )}
        </div>
    );
}
