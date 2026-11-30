'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from '@/components/ui/dialog';
import { Radar, GitCommitHorizontal, ChevronDown, Scissors } from 'lucide-react';
import type { SmartChartData } from './smart-vortex-chart';
import { isGoldMarketOpen } from '@/lib/gold-market';

interface PnlVectorVisualizerProps {
    currency: string;
    cyclePnl: number;
    targetProfit: number;
    pnlJitter: number;
    isOnline?: boolean;
    isScanning?: boolean;
    chart: SmartChartData | null | undefined;
    mode?: 'all' | 'modelA' | 'modelB';
    sending?: boolean;
    isPendingAck?: boolean;
    onCutHedgePair?: (ticket: number, cutLot: number, oppLabel: string, remHdgLot: number) => void;
    onTrimHedge?: (trimLot: number, hdgLabel: string, remHdgLot: number) => void;
}

export function PnlVectorVisualizer({
    currency,
    cyclePnl,
    targetProfit,
    pnlJitter,
    isOnline = false,
    isScanning = false,
    chart,
    mode = 'all',
    sending = false,
    isPendingAck = false,
    onCutHedgePair,
    onTrimHedge,
}: PnlVectorVisualizerProps) {
    const [bidOffset, setBidOffset] = useState(0);
    const [modelAExpanded, setModelAExpanded] = useState(false);
    const [buyCollapsed, setBuyCollapsed] = useState(false);
    const [sellCollapsed, setSellCollapsed] = useState(false);
    const [confirmCutPair, setConfirmCutPair] = useState<{
        hdgSide: 'B' | 'S';
        hdgLabel: string;
        hdgLot: number;
        hdgPnl: number;
        oppTicket: number;
        oppLabel: string;
        oppLot: number;
        oppPnl: number;
        cutLot: number;
        remHdgLot: number;
        remOppLot: number;
        netPairPnl: number;
    } | null>(null);
    const [pendingCutTicket, setPendingCutTicket] = useState<number | null>(null);
    const [hedgeActionMode, setHedgeActionMode] = useState<'pair' | 'free'>('pair');
    const [freeTrimLot, setFreeTrimLot] = useState<number | null>(null);
    const [isDraggingHdg, setIsDraggingHdg] = useState(false);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const [confirmFreeTrim, setConfirmFreeTrim] = useState<{
        hdgSide: 'B' | 'S';
        hdgLabel: string;
        hdgLot: number;
        hdgPnl: number;
        trimLot: number;
        remHdgLot: number;
        cutPnl: number;
        remPnl: number;
        afterBuyLot: number;
        afterSellLot: number;
        afterNetLot: number;
    } | null>(null);
    const [marketOpen, setMarketOpen] = useState<boolean>(() => isGoldMarketOpen());
    const digits = chart?.digits ?? 2;
    const rawBid = chart?.bid ?? 0;

    useEffect(() => {
        const check = () => setMarketOpen(isGoldMarketOpen());
        check();
        const t = setInterval(check, 30000);
        return () => clearInterval(t);
    }, []);

    useEffect(() => {
        setBidOffset(0);
    }, [rawBid]);

    useEffect(() => {
        if (!marketOpen || !isOnline || !rawBid) {
            setBidOffset(0);
            return;
        }
        const step = Math.pow(10, -digits) * (digits <= 2 ? 8 : 5);
        const timer = setInterval(() => {
            setBidOffset((prev) => {
                const next = prev + (Math.random() - 0.48) * step * 2.0;
                const cap = step * 5;
                if (next > cap) return cap * 0.85;
                if (next < -cap) return -cap * 0.85;
                return next;
            });
        }, 650);
        return () => clearInterval(timer);
    }, [marketOpen, isOnline, rawBid, digits]);

    const liveBid = rawBid > 0 ? rawBid + bidOffset : 0;

    const data = useMemo(() => {
        const orders = (chart?.orders || []).filter((o) => o.t === 'B' || o.t === 'S');
        // Order Buy ascending by price (lowest Buy closest to BUY sum, highest Buy at top)
        const buyOrders = orders.filter((o) => o.t === 'B').sort((a, b) => a.p - b.p);
        // Order Sell descending by price (highest Sell closest to SELL sum, lowest Sell at bottom)
        const sellOrders = orders.filter((o) => o.t === 'S').sort((a, b) => b.p - a.p);

        const hasExactSidePnl =
            typeof chart?.buy_pnl === 'number' && typeof chart?.sell_pnl === 'number';

        const buySum = hasExactSidePnl
            ? (chart?.buy_pnl ?? 0)
            : buyOrders.reduce((acc, o) => acc + (o.u ?? 0), 0);
        const sellSum = hasExactSidePnl
            ? (chart?.sell_pnl ?? 0)
            : sellOrders.reduce((acc, o) => acc + (o.u ?? 0), 0);

        const netSum = hasExactSidePnl ? buySum + sellSum + pnlJitter : cyclePnl + pnlJitter;
        const maxMag = Math.max(
            20,
            Math.abs(buySum),
            Math.abs(sellSum),
            Math.abs(targetProfit)
        );
        const maxOrderMag = Math.max(
            2,
            ...orders.map((o) => Math.abs(o.u ?? 0))
        );

        const buyLot = buyOrders.reduce((acc, o) => acc + (o.l || 0), 0);
        const sellLot = sellOrders.reduce((acc, o) => acc + (o.l || 0), 0);
        const hedgeCount = orders.filter((o) => Boolean((o as any).h)).length;
        const rcCount = orders.filter((o) => Boolean((o as any).x) && !(o as any).h).length;

        return {
            buyOrders,
            sellOrders,
            buyLot,
            sellLot,
            buySum,
            sellSum,
            netSum,
            maxMag,
            maxOrderMag,
            hedgeCount,
            rcCount,
        };
    }, [chart, cyclePnl, targetProfit, pnlJitter]);

    // Detect Hedge Cut-Match Opportunity (must run before early return to preserve React hook order)
    const cutMatchOpportunity = useMemo(() => {
        if (!chart) return null;
        const allOrders = (chart?.orders || []).filter((o) => o.t === 'B' || o.t === 'S') as Array<{
            tk?: number;
            t: 'B' | 'S';
            p: number;
            l: number;
            u?: number;
            h?: boolean;
            x?: boolean;
        }>;
        const positiveHedges = allOrders
            .filter((o) => Boolean(o.h) && (o.u ?? 0) > 0)
            .sort((a, b) => (b.u ?? 0) - (a.u ?? 0));
        if (positiveHedges.length === 0) return null;

        const hdg = positiveHedges[0];
        const oppSide: 'B' | 'S' = hdg.t === 'B' ? 'S' : 'B';
        const oppList = oppSide === 'B' ? data.buyOrders : data.sellOrders;
        let oppGridIdx = 0;
        const labeledOpp: Array<{ order: (typeof allOrders)[number]; label: string }> = [];
        for (const o of oppList as typeof allOrders) {
            const isH = Boolean(o.h);
            const isX = Boolean(o.x) && !isH;
            if (!isH && !isX) {
                oppGridIdx++;
                labeledOpp.push({ order: o, label: `${oppSide}${oppGridIdx}` });
            }
        }
        const losingOpp = labeledOpp
            .filter((item) => (item.order.u ?? 0) < 0)
            .sort((a, b) => Math.abs(b.order.u ?? 0) - Math.abs(a.order.u ?? 0));
        if (losingOpp.length === 0) return null;

        const worst = losingOpp[0];
        const hdgPnl = hdg.u ?? 0;
        const oppPnl = worst.order.u ?? 0;
        if (hdgPnl <= Math.abs(oppPnl)) return null;

        const hdgLot = Number(hdg.l || 0);
        const oppLot = Number(worst.order.l || 0);
        const cutLot = Math.round(Math.min(hdgLot, oppLot) * 100) / 100;
        if (cutLot <= 0) return null;

        const remHdgLot = Math.max(0, Math.round((hdgLot - cutLot) * 100) / 100);
        const remOppLot = Math.max(0, Math.round((oppLot - cutLot) * 100) / 100);
        const hdgPartPnl = hdgLot > 0 ? hdgPnl * (cutLot / hdgLot) : hdgPnl;
        const oppPartPnl = oppLot > 0 ? oppPnl * (cutLot / oppLot) : oppPnl;
        const netPairPnl = hdgPartPnl + oppPartPnl;

        return {
            hdgSide: hdg.t,
            hdgLabel: `HDG ${hdg.t}`,
            hdgTicket: Number(hdg.tk || 0),
            hdgLot,
            hdgPnl,
            oppTicket: Number(worst.order.tk || 0),
            oppLabel: worst.label,
            oppLot,
            oppPnl,
            cutLot,
            remHdgLot,
            remOppLot,
            netPairPnl,
        };
    }, [chart, data.buyOrders, data.sellOrders]);

    // Active Hedge summary for Free Hedge Trim mode (available whenever any Hedge order is open)
    const activeHedgeInfo = useMemo(() => {
        if (!chart) return null;
        const allOrders = (chart?.orders || []).filter((o) => o.t === 'B' || o.t === 'S') as Array<{
            tk?: number;
            t: 'B' | 'S';
            p: number;
            l: number;
            u?: number;
            h?: boolean;
        }>;
        const hedges = allOrders.filter((o) => Boolean(o.h) && Number(o.l || 0) > 0);
        if (hedges.length === 0) return null;
        const primary = [...hedges].sort((a, b) => (b.u ?? 0) - (a.u ?? 0))[0];
        const totalHdgLot = hedges
            .filter((o) => o.t === primary.t)
            .reduce((acc, o) => acc + Number(o.l || 0), 0);
        const totalHdgPnl = hedges
            .filter((o) => o.t === primary.t)
            .reduce((acc, o) => acc + (o.u ?? 0), 0);
        return {
            hdgSide: primary.t,
            hdgLabel: `HDG ${primary.t}`,
            hdgTicket: Number(primary.tk || 0),
            hdgLot: Math.round(totalHdgLot * 100) / 100,
            hdgPnl: totalHdgPnl,
        };
    }, [chart]);

    useEffect(() => {
        if (!activeHedgeInfo) {
            setFreeTrimLot(null);
            return;
        }
        setFreeTrimLot((prev) => {
            if (prev === null || prev > activeHedgeInfo.hdgLot || prev < 0.01) {
                return Math.max(0.01, Math.round(activeHedgeInfo.hdgLot * 0.5 * 100) / 100);
            }
            return prev;
        });
    }, [activeHedgeInfo?.hdgLot]);

    const effectiveHedgeMode: 'pair' | 'free' = cutMatchOpportunity ? hedgeActionMode : 'free';

    useEffect(() => {
        if (pendingCutTicket === null) return;
        if (pendingCutTicket === -1) {
            if (!activeHedgeInfo) {
                setPendingCutTicket(null);
                return;
            }
        } else if (!cutMatchOpportunity || cutMatchOpportunity.oppTicket !== pendingCutTicket) {
            setPendingCutTicket(null);
            return;
        }
        const timer = setTimeout(() => {
            setPendingCutTicket(null);
        }, 25000);
        return () => clearTimeout(timer);
    }, [pendingCutTicket, cutMatchOpportunity, activeHedgeInfo]);

    const isCutInProgress = Boolean(
        sending ||
            isPendingAck ||
            (pendingCutTicket !== null &&
                (pendingCutTicket === -1 || cutMatchOpportunity?.oppTicket === pendingCutTicket))
    );

    if (!chart) return null;

    const { buyOrders, sellOrders, buyLot, sellLot, buySum, sellSum, netSum, maxMag, maxOrderMag, hedgeCount, rcCount } = data;

    type StackRow = {
        label: string;
        lot: number;
        u: number;
        p: number;
        nameColor: string;
        barColor: string;
        highlight: boolean;
        isHdgRow: boolean;
        isTargetOppRow: boolean;
    };

    const buildRows = (list: typeof buyOrders, side: 'B' | 'S', collapsed: boolean): StackRow[] => {
        if (!collapsed) {
            let gridIdx = 0;
            return list.map((o) => {
                const u = o.u ?? 0;
                const isHdg = Boolean((o as any).h);
                const isRc = Boolean((o as any).x) && !isHdg;
                if (!isHdg && !isRc) gridIdx++;
                const label = isHdg ? `HDG ${side}` : isRc ? `RC ${side}` : `${side}${gridIdx}`;
                const nameColor = isHdg ? '#e879f9' : isRc ? '#fbbf24' : side === 'B' ? '#38bdf8' : '#fb923c';
                const barColor = isHdg
                    ? '#c084fc'
                    : isRc
                    ? '#f59e0b'
                    : side === 'B'
                    ? u >= 0
                        ? '#22d3ee'
                        : '#f43f5e'
                    : u >= 0
                    ? '#10b981'
                    : '#fb923c';
                const isHdgRow = Boolean(
                    activeHedgeInfo && isHdg && side === activeHedgeInfo.hdgSide
                );
                const isTargetOppRow = Boolean(
                    effectiveHedgeMode === 'pair' &&
                        cutMatchOpportunity &&
                        !isHdg &&
                        !isRc &&
                        label === cutMatchOpportunity.oppLabel
                );
                return {
                    label,
                    lot: Number(o.l || 0),
                    u,
                    p: o.p,
                    nameColor,
                    barColor,
                    highlight: isHdg || isRc,
                    isHdgRow,
                    isTargetOppRow,
                };
            });
        }

        const groups = {
            grid: { count: 0, lot: 0, u: 0, wPrice: 0 },
            hdg: { count: 0, lot: 0, u: 0, wPrice: 0 },
            rc: { count: 0, lot: 0, u: 0, wPrice: 0 },
        };
        for (const o of list) {
            const isHdg = Boolean((o as any).h);
            const isRc = Boolean((o as any).x) && !isHdg;
            const g = isHdg ? groups.hdg : isRc ? groups.rc : groups.grid;
            const l = Number(o.l || 0);
            g.count += 1;
            g.lot += l;
            g.u += o.u ?? 0;
            g.wPrice += o.p * Math.max(0.01, l);
        }
        const rows: StackRow[] = [];
        if (groups.grid.count > 0) {
            const denom = Math.max(0.01, groups.grid.lot);
            rows.push({
                label: `${side === 'B' ? 'BUY' : 'SELL'}(${groups.grid.count})`,
                lot: groups.grid.lot,
                u: groups.grid.u,
                p: groups.grid.wPrice / denom,
                nameColor: side === 'B' ? '#38bdf8' : '#fb923c',
                barColor: side === 'B' ? (groups.grid.u >= 0 ? '#22d3ee' : '#f43f5e') : groups.grid.u >= 0 ? '#10b981' : '#fb923c',
                highlight: true,
                isHdgRow: false,
                isTargetOppRow: Boolean(effectiveHedgeMode === 'pair' && cutMatchOpportunity && side !== cutMatchOpportunity.hdgSide),
            });
        }
        if (groups.hdg.count > 0) {
            const denom = Math.max(0.01, groups.hdg.lot);
            rows.push({
                label: `HDG ${side}(${groups.hdg.count})`,
                lot: groups.hdg.lot,
                u: groups.hdg.u,
                p: groups.hdg.wPrice / denom,
                nameColor: '#e879f9',
                barColor: '#c084fc',
                highlight: true,
                isHdgRow: Boolean(activeHedgeInfo && side === activeHedgeInfo.hdgSide),
                isTargetOppRow: false,
            });
        }
        if (groups.rc.count > 0) {
            const denom = Math.max(0.01, groups.rc.lot);
            rows.push({
                label: `RC ${side}(${groups.rc.count})`,
                lot: groups.rc.lot,
                u: groups.rc.u,
                p: groups.rc.wPrice / denom,
                nameColor: '#fbbf24',
                barColor: '#f59e0b',
                highlight: true,
                isHdgRow: false,
                isTargetOppRow: false,
            });
        }
        return rows;
    };

    const buyDisplayRows = buildRows(buyOrders, 'B', buyCollapsed);
    const sellDisplayRows = buildRows(sellOrders, 'S', sellCollapsed);
    const activeOrderScale = Math.max(
        maxOrderMag,
        ...buyDisplayRows.map((r) => Math.abs(r.u)),
        ...sellDisplayRows.map((r) => Math.abs(r.u))
    );

    // SVG Model A: Tightly-spaced 3 center summary bars + Price-ordered Buy/Sell stacks + Floating BID line
    const W = 440;
    const CX = W / 2;
    const HALF_SPAN = 140;
    const ROW_STEP = 15;
    const CALLOUT_H = 54;

    const buyHdgIdx = buyDisplayRows.findIndex((r) => r.isHdgRow);
    const sellHdgIdx = sellDisplayRows.findIndex((r) => r.isHdgRow);
    const buyExtraH = activeHedgeInfo && buyHdgIdx >= 0 ? CALLOUT_H : 0;
    const sellExtraH = activeHedgeInfo && sellHdgIdx >= 0 ? CALLOUT_H : 0;

    const buyStackCount = buyDisplayRows.length;
    const sellStackCount = sellDisplayRows.length;
    const TOP_PAD = 28;
    const Y_BUY = TOP_PAD + buyStackCount * ROW_STEP + buyExtraH + (buyStackCount > 0 ? 16 : 10);
    const Y_NET = Y_BUY + 11;   // Ultra-tight 11px spacing -> unified center core block
    const Y_SELL = Y_NET + 11;
    const SELL_STACK_START = Y_SELL + 22;
    const H_MODEL_A = SELL_STACK_START + sellStackCount * ROW_STEP + sellExtraH + 20;

    const getBuyRowY = (idx: number) => {
        const shiftUp = buyExtraH > 0 && idx >= buyHdgIdx ? buyExtraH : 0;
        return Y_BUY - 16 - idx * ROW_STEP - shiftUp;
    };
    const getSellRowY = (idx: number) => {
        const shiftDown = sellExtraH > 0 && idx > sellHdgIdx ? sellExtraH : 0;
        return SELL_STACK_START + idx * ROW_STEP + shiftDown;
    };

    const clampRatio = (v: number, scale: number) => Math.max(-1, Math.min(1, v / scale));

    const cutGuide = (() => {
        if (effectiveHedgeMode !== 'pair' || !cutMatchOpportunity) return null;
        const isBuyHdg = cutMatchOpportunity.hdgSide === 'B';
        const hdgY = isBuyHdg
            ? buyHdgIdx >= 0
                ? getBuyRowY(buyHdgIdx)
                : null
            : sellHdgIdx >= 0
            ? getSellRowY(sellHdgIdx)
            : null;
        const oppIdx = isBuyHdg
            ? sellDisplayRows.findIndex((r) => r.isTargetOppRow)
            : buyDisplayRows.findIndex((r) => r.isTargetOppRow);
        const oppY = oppIdx >= 0 ? (isBuyHdg ? getSellRowY(oppIdx) : getBuyRowY(oppIdx)) : null;
        if (hdgY === null || oppY === null) return null;

        const oppTipX = isBuyHdg
            ? CX - clampRatio(cutMatchOpportunity.oppPnl, activeOrderScale) * HALF_SPAN
            : CX + clampRatio(cutMatchOpportunity.oppPnl, activeOrderScale) * HALF_SPAN;
        const hdgTipX = isBuyHdg
            ? CX + clampRatio(cutMatchOpportunity.hdgPnl, activeOrderScale) * HALF_SPAN
            : CX - clampRatio(cutMatchOpportunity.hdgPnl, activeOrderScale) * HALF_SPAN;

        const cutMidX = (CX + oppTipX) / 2;
        const dirSign = hdgTipX >= oppTipX ? 1 : -1;
        const remSpan = Math.abs(hdgTipX - oppTipX);
        const remMidX = remSpan >= 24 ? (oppTipX + hdgTipX) / 2 : oppTipX + dirSign * 14;

        return {
            hdgY,
            oppY,
            oppTipX,
            hdgTipX,
            cutMidX,
            remMidX,
            cutLotText: `${cutMatchOpportunity.cutLot.toFixed(2)}`,
            remLotText: `${cutMatchOpportunity.remHdgLot.toFixed(2)}`,
        };
    })();

    const freeTrimGuide = (() => {
        if (!activeHedgeInfo || effectiveHedgeMode !== 'free') return null;
        const isBuyHdg = activeHedgeInfo.hdgSide === 'B';
        const hdgY = isBuyHdg
            ? buyHdgIdx >= 0
                ? getBuyRowY(buyHdgIdx)
                : null
            : sellHdgIdx >= 0
            ? getSellRowY(sellHdgIdx)
            : null;
        if (hdgY === null) return null;

        const hdgLot = activeHedgeInfo.hdgLot;
        const trimLot = Math.max(0.01, Math.min(hdgLot, Math.round((freeTrimLot ?? hdgLot * 0.5) * 100) / 100));
        const remLot = Math.max(0, Math.round((hdgLot - trimLot) * 100) / 100);
        const ratio = hdgLot > 0 ? trimLot / hdgLot : 0.5;

        const rawTipX = isBuyHdg
            ? CX + clampRatio(activeHedgeInfo.hdgPnl, activeOrderScale) * HALF_SPAN
            : CX - clampRatio(activeHedgeInfo.hdgPnl, activeOrderScale) * HALF_SPAN;

        // Ensure a minimum track span so the drag handle is always easy to grab even near 0 PnL
        const rawSpan = Math.abs(rawTipX - CX);
        const dirSign = rawTipX !== CX ? (rawTipX > CX ? 1 : -1) : isBuyHdg ? 1 : -1;
        const trackEndX = rawSpan >= 36 ? rawTipX : CX + dirSign * 48;
        const handleX = CX + (trackEndX - CX) * ratio;

        const cutMidX = (CX + handleX) / 2;
        const remSpan = Math.abs(trackEndX - handleX);
        const remMidX = remSpan >= 24 ? (handleX + trackEndX) / 2 : handleX + dirSign * 14;

        const cutPnl = hdgLot > 0 ? activeHedgeInfo.hdgPnl * ratio : 0;
        const remPnl = activeHedgeInfo.hdgPnl - cutPnl;
        const afterBuyLot = isBuyHdg ? Math.max(0, buyLot - trimLot) : buyLot;
        const afterSellLot = !isBuyHdg ? Math.max(0, sellLot - trimLot) : sellLot;
        const afterNetLot = afterBuyLot - afterSellLot;

        return {
            isBuyHdg,
            hdgY,
            rawTipX,
            trackEndX,
            handleX,
            dirSign,
            cutMidX,
            remMidX,
            hdgLot,
            trimLot,
            remLot,
            cutPnl,
            remPnl,
            afterBuyLot,
            afterSellLot,
            afterNetLot,
        };
    })();

    const updateFreeTrimFromClientX = (clientX: number) => {
        if (!freeTrimGuide || !svgRef.current) return;
        const rect = svgRef.current.getBoundingClientRect();
        if (rect.width <= 0) return;
        const svgX = ((clientX - rect.left) / rect.width) * W;
        const span = freeTrimGuide.trackEndX - CX;
        if (Math.abs(span) < 1) return;
        const rawRatio = Math.max(0.01, Math.min(1, (svgX - CX) / span));
        const nextLot = Math.max(
            0.01,
            Math.min(freeTrimGuide.hdgLot, Math.round(freeTrimGuide.hdgLot * rawRatio * 100) / 100)
        );
        setFreeTrimLot(nextLot);
    };

    const buyX = CX + clampRatio(buySum, maxMag) * HALF_SPAN;
    const sellX = CX - clampRatio(sellSum, maxMag) * HALF_SPAN;

    const oppositeSign = (buySum > 0 && sellSum < 0) || (buySum < 0 && sellSum > 0);
    const netStartX = buyX;
    const netEndX = sellX;

    // Compute floating horizontal BID line Y position based on actual open trade prices
    const computeBidY = () => {
        if (liveBid <= 0) return null;
        const pts: { p: number; y: number }[] = [];
        // Buy orders (idx 0 = lowest Buy near Y_BUY, idx n-1 = highest Buy at top)
        for (let i = buyDisplayRows.length - 1; i >= 0; i--) {
            pts.push({ p: buyDisplayRows[i].p, y: getBuyRowY(i) });
        }
        // Sell orders (idx 0 = highest Sell near Y_SELL, idx m-1 = lowest Sell at bottom)
        for (let i = 0; i < sellDisplayRows.length; i++) {
            pts.push({ p: sellDisplayRows[i].p, y: getSellRowY(i) });
        }
        // Sort strictly by price descending (top -> bottom)
        pts.sort((a, b) => b.p - a.p);

        if (pts.length === 0) return Y_NET;
        if (liveBid >= pts[0].p) {
            return Math.max(18, pts[0].y - 10);
        }
        const last = pts[pts.length - 1];
        if (liveBid <= last.p) {
            return Math.min(H_MODEL_A - 10, last.y + 10);
        }
        for (let i = 0; i < pts.length - 1; i++) {
            const hi = pts[i];
            const lo = pts[i + 1];
            if (liveBid <= hi.p && liveBid >= lo.p) {
                const spanP = Math.max(1e-9, hi.p - lo.p);
                const ratio = (hi.p - liveBid) / spanP;
                return hi.y + ratio * (lo.y - hi.y);
            }
        }
        return Y_NET;
    };

    const bidY = computeBidY();

    // Reusable Sci-Fi Semi-Circular Balance Gauge for Model B (Triple Array)
    const renderSemiGauge = (
        title: string,
        buyVal: number,
        sellVal: number,
        buyLabel: string,
        sellLabel: string,
        centerLabel: string,
        centerColor: string,
        useAbsoluteWeight = true
    ) => {
        const GW = 136;
        const GCX = GW / 2;
        const GCY = 74;
        const GRAD = 50;
        const quarterLen = (Math.PI * GRAD) / 2;

        const wBuy = useAbsoluteWeight ? Math.abs(buyVal) : Math.max(0, buyVal);
        const wSell = useAbsoluteWeight ? Math.abs(sellVal) : Math.max(0, sellVal);
        const totalW = wBuy + wSell;

        // Needle tilts LEFT (-72 deg) when Buy dominates, RIGHT (+72 deg) when Sell dominates, 0 deg when balanced
        const balanceRatio = totalW > 0 ? (wSell - wBuy) / totalW : 0;
        const deg = balanceRatio * 74;
        const buyArc = totalW > 0 ? wBuy / totalW : 0;
        const sellArc = totalW > 0 ? wSell / totalW : 0;

        return (
            <div className="rounded-lg border border-cyan-500/20 bg-slate-950/75 p-2 flex flex-col items-center">
                <div className="text-[9px] font-mono font-bold tracking-widest text-cyan-300/90 uppercase mb-0.5">
                    {title}
                </div>
                <svg viewBox={`0 0 ${GW} 104`} className="w-full h-auto font-mono select-none">
                    {/* Outer Track */}
                    <path
                        d={`M ${GCX - GRAD} ${GCY} A ${GRAD} ${GRAD} 0 0 1 ${GCX + GRAD} ${GCY}`}
                        fill="none"
                        stroke="#1e293b"
                        strokeWidth="6.5"
                        strokeLinecap="round"
                    />
                    {/* Inner Dotted Radar Ring */}
                    <path
                        d={`M ${GCX - 35} ${GCY} A 35 35 0 0 1 ${GCX + 35} ${GCY}`}
                        fill="none"
                        stroke="#0f172a"
                        strokeWidth="1"
                        strokeDasharray="2 2.5"
                    />
                    {/* Left Arc: BUY Weight (sweeps from TOP CENTER outward to LEFT) */}
                    <path
                        d={`M ${GCX} ${GCY - GRAD} A ${GRAD} ${GRAD} 0 0 0 ${GCX - GRAD} ${GCY}`}
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth="6.5"
                        strokeDasharray={`${buyArc * quarterLen} ${quarterLen * 2}`}
                        strokeLinecap="round"
                        opacity="0.92"
                    />
                    {/* Right Arc: SELL Weight (sweeps from TOP CENTER outward to RIGHT) */}
                    <path
                        d={`M ${GCX} ${GCY - GRAD} A ${GRAD} ${GRAD} 0 0 1 ${GCX + GRAD} ${GCY}`}
                        fill="none"
                        stroke="#fb923c"
                        strokeWidth="6.5"
                        strokeDasharray={`${sellArc * quarterLen} ${quarterLen * 2}`}
                        strokeLinecap="round"
                        opacity="0.92"
                    />
                    {/* Top Center Tick */}
                    <line x1={GCX} y1={GCY - GRAD - 5} x2={GCX} y2={GCY - GRAD + 5} stroke="#475569" strokeWidth="1.2" />

                    {/* Rotating Balance Needle */}
                    <g transform={`rotate(${deg} ${GCX} ${GCY})`}>
                        <line
                            x1={GCX}
                            y1={GCY}
                            x2={GCX}
                            y2={GCY - GRAD + 9}
                            stroke={centerColor}
                            strokeWidth="2.2"
                            strokeLinecap="round"
                        />
                        <circle cx={GCX} cy={GCY - GRAD + 9} r="2.6" fill={centerColor} />
                    </g>
                    <circle cx={GCX} cy={GCY} r="4.5" fill="#070b16" stroke="#38bdf8" strokeWidth="1.5" />

                    {/* Buy (Left) & Sell (Right) Values */}
                    <text x={4} y={14} fontSize="8" fontWeight="bold" fill="#22d3ee">
                        B {buyLabel}
                    </text>
                    <text x={GW - 4} y={14} textAnchor="end" fontSize="8" fontWeight="bold" fill="#fb923c">
                        S {sellLabel}
                    </text>

                    {/* Center Summary Readout */}
                    <text x={GCX} y={GCY + 18} textAnchor="middle" fontSize="9.5" fontWeight="bold" fill={centerColor}>
                        {centerLabel}
                    </text>
                </svg>
            </div>
        );
    };

    const netLot = buyLot - sellLot;

    const renderModelA = () => (
        <div className="relative w-full max-w-lg mx-auto overflow-hidden rounded-xl border border-cyan-500/25 bg-[#070b16]/95 shadow-[0_0_24px_rgba(6,182,212,0.06)]">
            {isScanning && <div className="sv-scan-beam" aria-hidden="true" />}
            <button
                type="button"
                onClick={() => setModelAExpanded((prev) => !prev)}
                className="w-full flex items-center justify-between p-2.5 sm:p-3 cursor-pointer hover:bg-white/[0.02] transition-colors text-left"
            >
                <span className="flex items-center gap-1.5 text-[11px] font-mono font-bold tracking-widest text-cyan-300 uppercase">
                    <GitCommitHorizontal className="w-4 h-4 text-cyan-400" />
                    MODEL A // UNIFIED PNL STACK
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                    {hedgeCount > 0 && (
                        <Badge className="bg-fuchsia-950/80 text-fuchsia-300 border-fuchsia-500/45 font-mono text-[10px]">
                            HDG {hedgeCount}
                        </Badge>
                    )}
                    {rcCount > 0 && (
                        <Badge className="bg-amber-950/80 text-amber-300 border-amber-500/45 font-mono text-[10px]">
                            RC {rcCount}
                        </Badge>
                    )}
                    <Badge className="bg-slate-900 text-slate-300 border-slate-700 font-mono text-[10px]">
                        {buyOrders.length}B / {sellOrders.length}S
                    </Badge>
                    <ChevronDown
                        className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                            modelAExpanded ? 'rotate-180 text-cyan-300' : ''
                        }`}
                    />
                </div>
            </button>

            {modelAExpanded && (
                <div className="px-2.5 pb-2.5 sm:px-3 sm:pb-3 pt-1 border-t border-cyan-500/15">
                {(() => {
                    const renderHedgeCallout = (cy: number) => {
                        if (!activeHedgeInfo) return null;
                        const hasPair = Boolean(cutMatchOpportunity);
                        const isPair = effectiveHedgeMode === 'pair' && cutMatchOpportunity;
                        return (
                            <g onClick={(e) => e.stopPropagation()} className={isCutInProgress ? 'animate-pulse' : undefined}>
                                <rect
                                    x={4}
                                    y={cy}
                                    width={W - 8}
                                    height={46}
                                    rx={5}
                                    fill={isCutInProgress ? 'rgba(180, 83, 9, 0.28)' : 'rgba(88, 28, 135, 0.34)'}
                                    stroke={isCutInProgress ? 'rgba(251, 191, 36, 0.65)' : 'rgba(192, 132, 252, 0.55)'}
                                    strokeWidth="1"
                                />
                                {/* Top row: Mode switch (if pair available) + quick step controls in Free mode */}
                                {hasPair && (
                                    <g>
                                        <g
                                            className="cursor-pointer"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setHedgeActionMode('pair');
                                            }}
                                        >
                                            <rect
                                                x={10}
                                                y={cy + 3}
                                                width={42}
                                                height={11}
                                                rx={3}
                                                fill={isPair ? '#a855f7' : 'rgba(30, 41, 59, 0.85)'}
                                            />
                                            <text x={31} y={cy + 10.5} textAnchor="middle" fontSize="6.4" fontWeight="bold" fill={isPair ? '#ffffff' : '#94a3b8'}>
                                                ตัดคู่
                                            </text>
                                        </g>
                                        <g
                                            className="cursor-pointer"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setHedgeActionMode('free');
                                            }}
                                        >
                                            <rect
                                                x={55}
                                                y={cy + 3}
                                                width={50}
                                                height={11}
                                                rx={3}
                                                fill={!isPair ? '#a855f7' : 'rgba(30, 41, 59, 0.85)'}
                                            />
                                            <text x={80} y={cy + 10.5} textAnchor="middle" fontSize="6.4" fontWeight="bold" fill={!isPair ? '#ffffff' : '#94a3b8'}>
                                                ตัดอิสระ
                                            </text>
                                        </g>
                                    </g>
                                )}

                                {isPair && cutMatchOpportunity ? (
                                    <>
                                        <text x={hasPair ? 112 : 11} y={cy + 11} fontSize="7.2" fontWeight="bold" fill={isCutInProgress ? '#fde68a' : '#f5d0fe'}>
                                            {isCutInProgress
                                                ? `กำลังดำเนินการตัดคู่ ${cutMatchOpportunity.oppLabel} (${cutMatchOpportunity.cutLot.toFixed(2)}L)...`
                                                : `ตัดคู่ ${cutMatchOpportunity.oppLabel} (${cutMatchOpportunity.cutLot.toFixed(2)}L) • เหลือ HDG ${cutMatchOpportunity.remHdgLot.toFixed(2)}L`}
                                        </text>
                                        <text x={11} y={cy + 27} fontSize="7" fill="#cbd5e1">
                                            {isCutInProgress
                                                ? 'รอ EA ปิดออเดอร์และซิงค์สถานะ...'
                                                : `ผลลัพธ์สุทธิ: ${cutMatchOpportunity.netPairPnl >= 0 ? '+' : ''}${cutMatchOpportunity.netPairPnl.toFixed(1)} ${currency}`}
                                        </text>
                                        <g
                                            className={isCutInProgress ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (isCutInProgress) return;
                                                setConfirmCutPair(cutMatchOpportunity);
                                            }}
                                        >
                                            <rect x={W - 94} y={cy + 14} width={84} height={18} rx={4} fill={isCutInProgress ? '#475569' : '#a855f7'} />
                                            <text x={W - 52} y={cy + 25.5} textAnchor="middle" fontSize="7.2" fontWeight="bold" fill={isCutInProgress ? '#cbd5e1' : '#ffffff'}>
                                                {isCutInProgress ? 'กำลังดำเนินการ...' : 'ดำเนินการตัดคู่'}
                                            </text>
                                        </g>
                                    </>
                                ) : freeTrimGuide ? (
                                    <>
                                        {/* Quick lot adjust pills */}
                                        {[
                                            { lbl: '-0.01', onClick: () => setFreeTrimLot(Math.max(0.01, Math.round((freeTrimGuide.trimLot - 0.01) * 100) / 100)), x: hasPair ? 112 : 10, w: 28 },
                                            { lbl: '+0.01', onClick: () => setFreeTrimLot(Math.min(freeTrimGuide.hdgLot, Math.round((freeTrimGuide.trimLot + 0.01) * 100) / 100)), x: hasPair ? 143 : 41, w: 28 },
                                            { lbl: '25%', onClick: () => setFreeTrimLot(Math.max(0.01, Math.round(freeTrimGuide.hdgLot * 0.25 * 100) / 100)), x: hasPair ? 174 : 72, w: 24 },
                                            { lbl: '50%', onClick: () => setFreeTrimLot(Math.max(0.01, Math.round(freeTrimGuide.hdgLot * 0.5 * 100) / 100)), x: hasPair ? 201 : 99, w: 24 },
                                            { lbl: '100%', onClick: () => setFreeTrimLot(freeTrimGuide.hdgLot), x: hasPair ? 228 : 126, w: 28 },
                                        ].map((btn) => (
                                            <g
                                                key={btn.lbl}
                                                className="cursor-pointer"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (!isCutInProgress) btn.onClick();
                                                }}
                                            >
                                                <rect x={btn.x} y={cy + 3} width={btn.w} height={11} rx={3} fill="rgba(30, 41, 59, 0.9)" stroke="rgba(148,163,184,0.3)" strokeWidth="0.6" />
                                                <text x={btn.x + btn.w / 2} y={cy + 10.5} textAnchor="middle" fontSize="6.2" fill="#e2e8f0">
                                                    {btn.lbl}
                                                </text>
                                            </g>
                                        ))}
                                        <text x={11} y={cy + 22.5} fontSize="6.9" fontWeight="bold" fill={isCutInProgress ? '#fde68a' : '#f5d0fe'}>
                                            {isCutInProgress
                                                ? `กำลังดำเนินการตัด ${activeHedgeInfo.hdgLabel} (${freeTrimGuide.trimLot.toFixed(2)}L)...`
                                                : `ตัด ${freeTrimGuide.trimLot.toFixed(2)}L • เหลือ HDG ${freeTrimGuide.remLot.toFixed(2)}L | รับรู้: ${freeTrimGuide.cutPnl >= 0 ? '+' : ''}${freeTrimGuide.cutPnl.toFixed(1)} • คงเหลือ: ${freeTrimGuide.remPnl >= 0 ? '+' : ''}${freeTrimGuide.remPnl.toFixed(1)} ${currency}`}
                                        </text>

                                        {/* Horizontal Post-Cut Lot Balance / Tilt Meter (Left=SELL, Right=BUY) + Direction Triangle */}
                                        {(() => {
                                            const barLeft = 48;
                                            const barW = 166;
                                            const barMid = barLeft + barW / 2;
                                            const barY = cy + 34.5;
                                            const totalAfter = Math.max(0.01, freeTrimGuide.afterBuyLot + freeTrimGuide.afterSellLot);
                                            const tiltRatio = Math.max(-1, Math.min(1, freeTrimGuide.afterNetLot / totalAfter));
                                            const fillX = barMid + tiltRatio * (barW / 2);
                                            const isBuyTilt = freeTrimGuide.afterNetLot > 0.004;
                                            const isSellTilt = freeTrimGuide.afterNetLot < -0.004;
                                            const tiltColor = isBuyTilt ? '#38bdf8' : isSellTilt ? '#fb923c' : '#facc15';
                                            return (
                                                <g>
                                                    <text x={11} y={barY + 2.5} fontSize="6.8" fontWeight="bold" fill="#fb923c">
                                                        S {freeTrimGuide.afterSellLot.toFixed(2)}
                                                    </text>
                                                    <rect x={barLeft} y={barY - 2.5} width={barW} height={5} rx={2.5} fill="#0f172a" stroke="#1e293b" strokeWidth="0.6" />
                                                    <line x1={barMid} y1={barY - 4} x2={barMid} y2={barY + 4} stroke="#64748b" strokeWidth="0.9" />
                                                    {(isBuyTilt || isSellTilt) && (
                                                        <line
                                                            x1={barMid}
                                                            y1={barY}
                                                            x2={fillX}
                                                            y2={barY}
                                                            stroke={tiltColor}
                                                            strokeWidth="4.2"
                                                            strokeLinecap="round"
                                                        />
                                                    )}
                                                    <circle cx={fillX} cy={barY} r="2.6" fill={tiltColor} stroke="#050811" strokeWidth="0.8" />
                                                    <text x={barLeft + barW + 5} y={barY + 2.5} fontSize="6.8" fontWeight="bold" fill="#38bdf8">
                                                        B {freeTrimGuide.afterBuyLot.toFixed(2)}
                                                    </text>
                                                    {/* Direction Triangle + Net Label */}
                                                    {isBuyTilt ? (
                                                        <polygon
                                                            points={`${barLeft + barW + 46},${barY - 3.5} ${barLeft + barW + 42.5},${barY + 2.5} ${barLeft + barW + 49.5},${barY + 2.5}`}
                                                            fill="#38bdf8"
                                                        />
                                                    ) : isSellTilt ? (
                                                        <polygon
                                                            points={`${barLeft + barW + 46},${barY + 3} ${barLeft + barW + 42.5},${barY - 3} ${barLeft + barW + 49.5},${barY - 3}`}
                                                            fill="#fb923c"
                                                        />
                                                    ) : (
                                                        <circle cx={barLeft + barW + 46} cy={barY} r="2.5" fill="#facc15" />
                                                    )}
                                                    <text x={barLeft + barW + 53} y={barY + 2.5} fontSize="6.8" fontWeight="bold" fill={tiltColor}>
                                                        {isBuyTilt
                                                            ? `+${freeTrimGuide.afterNetLot.toFixed(2)} BUY`
                                                            : isSellTilt
                                                            ? `${freeTrimGuide.afterNetLot.toFixed(2)} SELL`
                                                            : '0.00 สมดุล'}
                                                    </text>
                                                </g>
                                            );
                                        })()}

                                        <g
                                            className={isCutInProgress ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (isCutInProgress) return;
                                                setConfirmFreeTrim({
                                                    hdgSide: activeHedgeInfo.hdgSide,
                                                    hdgLabel: activeHedgeInfo.hdgLabel,
                                                    hdgLot: freeTrimGuide.hdgLot,
                                                    hdgPnl: activeHedgeInfo.hdgPnl,
                                                    trimLot: freeTrimGuide.trimLot,
                                                    remHdgLot: freeTrimGuide.remLot,
                                                    cutPnl: freeTrimGuide.cutPnl,
                                                    remPnl: freeTrimGuide.remPnl,
                                                    afterBuyLot: freeTrimGuide.afterBuyLot,
                                                    afterSellLot: freeTrimGuide.afterSellLot,
                                                    afterNetLot: freeTrimGuide.afterNetLot,
                                                });
                                            }}
                                        >
                                            <rect x={W - 96} y={cy + 24} width={86} height={18} rx={4} fill={isCutInProgress ? '#475569' : '#a855f7'} />
                                            <text x={W - 53} y={cy + 35.5} textAnchor="middle" fontSize="7" fontWeight="bold" fill={isCutInProgress ? '#cbd5e1' : '#ffffff'}>
                                                {isCutInProgress ? 'กำลังดำเนินการ...' : 'ดำเนินการตัด Hedge'}
                                            </text>
                                        </g>
                                    </>
                                ) : null}
                            </g>
                        );
                    };
                    return (
                <svg
                    ref={svgRef}
                    viewBox={`0 0 ${W} ${H_MODEL_A}`}
                    className="w-full h-auto font-mono select-none touch-none"
                    onPointerMove={(e) => {
                        if (!isDraggingHdg) return;
                        updateFreeTrimFromClientX(e.clientX);
                    }}
                    onPointerUp={() => setIsDraggingHdg(false)}
                    onPointerLeave={() => setIsDraggingHdg(false)}
                >
                    {/* Center Zero Axis */}
                    <line x1={CX} y1={16} x2={CX} y2={H_MODEL_A - 8} stroke="#334155" strokeWidth="1.2" strokeDasharray="3 3" />
                    <text x={CX} y={11} textAnchor="middle" fontSize="8.5" fill="#64748b">
                        0.00
                    </text>
                    <text x={CX - HALF_SPAN} y={11} textAnchor="start" fontSize="8" fill="#64748b">
                        B(-) / S(+)
                    </text>
                    <text x={CX + HALF_SPAN} y={11} textAnchor="end" fontSize="8" fill="#64748b">
                        B(+) / S(-)
                    </text>

                    {/* Individual BUY Orders stacked UPWARD above BUY TOTAL (click to toggle summary) */}
                    <g
                        onClick={() => setBuyCollapsed((prev) => !prev)}
                        className="cursor-pointer"
                    >
                        <title>{buyCollapsed ? 'คลิกเพื่อกางดูไม้ BUY รายตัว' : 'คลิกเพื่อย่อรวมไม้ BUY / HDG / RC'}</title>
                        <rect x={0} y={TOP_PAD - 10} width={W} height={Math.max(12, Y_BUY - TOP_PAD)} fill="transparent" />
                        {buyDisplayRows.map((r, idx) => {
                            const y = getBuyRowY(idx);
                            const xEnd = CX + clampRatio(r.u, activeOrderScale) * HALF_SPAN;
                            const showSplitHedge = Boolean(r.isHdgRow && cutGuide && cutMatchOpportunity?.hdgSide === 'B');
                            const showFreeHedge = Boolean(r.isHdgRow && freeTrimGuide && freeTrimGuide.isBuyHdg);
                            const pulseOpp = Boolean(r.isTargetOppRow && cutGuide);
                            return (
                                <g
                                    key={`b-ord-${idx}`}
                                    onClick={r.isHdgRow ? (e) => e.stopPropagation() : undefined}
                                >
                                    <line x1={CX - HALF_SPAN} y1={y} x2={CX + HALF_SPAN} y2={y} stroke="#0f172a" strokeWidth="4" strokeLinecap="round" />
                                    {showFreeHedge && freeTrimGuide ? (
                                        <>
                                            <rect
                                                x={Math.min(CX, freeTrimGuide.trackEndX) - 6}
                                                y={y - 7}
                                                width={Math.abs(freeTrimGuide.trackEndX - CX) + 12}
                                                height={14}
                                                fill="transparent"
                                                className="cursor-ew-resize"
                                                onPointerDown={(e) => {
                                                    e.stopPropagation();
                                                    setIsDraggingHdg(true);
                                                    updateFreeTrimFromClientX(e.clientX);
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                            {Math.abs(freeTrimGuide.trackEndX - CX) > Math.abs(xEnd - CX) && (
                                                <line x1={CX} y1={y} x2={freeTrimGuide.trackEndX} y2={y} stroke="rgba(168,85,247,0.22)" strokeWidth="4" strokeLinecap="round" />
                                            )}
                                            <line
                                                x1={freeTrimGuide.handleX}
                                                y1={y}
                                                x2={freeTrimGuide.trackEndX}
                                                y2={y}
                                                stroke="#a855f7"
                                                strokeWidth="4.8"
                                                strokeLinecap="round"
                                                opacity="0.92"
                                            />
                                            <line
                                                x1={CX}
                                                y1={y}
                                                x2={freeTrimGuide.handleX}
                                                y2={y}
                                                stroke="#e879f9"
                                                strokeWidth="5"
                                                strokeLinecap="round"
                                                className="animate-pulse"
                                                style={{ animationDuration: '1.5s' }}
                                            />
                                            <text x={freeTrimGuide.cutMidX} y={y - 4.5} textAnchor="middle" fontSize="6.7" fontWeight="bold" fill="#f5d0fe">
                                                {freeTrimGuide.trimLot.toFixed(2)}
                                            </text>
                                            <text x={freeTrimGuide.remMidX} y={y - 4.5} textAnchor="middle" fontSize="6.7" fontWeight="bold" fill="#c4b5fd">
                                                {freeTrimGuide.remLot.toFixed(2)}
                                            </text>
                                            <circle
                                                cx={freeTrimGuide.handleX}
                                                cy={y}
                                                r="4.6"
                                                fill="#ffffff"
                                                stroke="#a855f7"
                                                strokeWidth="1.8"
                                                className="cursor-ew-resize"
                                                onPointerDown={(e) => {
                                                    e.stopPropagation();
                                                    setIsDraggingHdg(true);
                                                    updateFreeTrimFromClientX(e.clientX);
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                        </>
                                    ) : showSplitHedge && cutGuide ? (
                                        <>
                                            {/* Steady surplus segment (remaining after cut) */}
                                            <line
                                                x1={cutGuide.oppTipX}
                                                y1={y}
                                                x2={xEnd}
                                                y2={y}
                                                stroke="#a855f7"
                                                strokeWidth="4.8"
                                                strokeLinecap="round"
                                                opacity="0.92"
                                            />
                                            {/* Pulsing cut-matched segment */}
                                            <line
                                                x1={CX}
                                                y1={y}
                                                x2={cutGuide.oppTipX}
                                                y2={y}
                                                stroke="#e879f9"
                                                strokeWidth="5"
                                                strokeLinecap="round"
                                                className="animate-pulse"
                                                style={{ animationDuration: '1.5s' }}
                                            />
                                            <text x={cutGuide.cutMidX} y={y - 4.5} textAnchor="middle" fontSize="6.7" fontWeight="bold" fill="#f5d0fe">
                                                {cutGuide.cutLotText}
                                            </text>
                                            <text x={cutGuide.remMidX} y={y - 4.5} textAnchor="middle" fontSize="6.7" fontWeight="bold" fill="#c4b5fd">
                                                {cutGuide.remLotText}
                                            </text>
                                        </>
                                    ) : (
                                        <g
                                            className={pulseOpp ? 'animate-pulse' : undefined}
                                            style={pulseOpp ? { animationDuration: '1.5s' } : undefined}
                                        >
                                            <line
                                                x1={CX}
                                                y1={y}
                                                x2={xEnd}
                                                y2={y}
                                                stroke={r.barColor}
                                                strokeWidth={r.highlight || pulseOpp ? '4.8' : '4'}
                                                strokeLinecap="round"
                                                opacity={r.highlight || pulseOpp ? '0.98' : '0.85'}
                                            />
                                            {pulseOpp && cutGuide && (
                                                <text x={cutGuide.cutMidX} y={y - 4.5} textAnchor="middle" fontSize="6.7" fontWeight="bold" fill="#fda4af">
                                                    {cutGuide.cutLotText}
                                                </text>
                                            )}
                                        </g>
                                    )}
                                    <text x={6} y={y + 3} fontSize="8" fontWeight={r.highlight || pulseOpp ? 'bold' : 'normal'} fill={r.nameColor}>
                                        {r.label} <tspan fill="#94a3b8">{r.lot.toFixed(2)}</tspan>
                                    </text>
                                    <text x={W - 6} y={y + 3} textAnchor="end" fontSize="8.5" fontWeight="bold" fill={r.u >= 0 ? '#34d399' : '#fb7185'}>
                                        {r.u >= 0 ? `+${r.u.toFixed(2)}` : r.u.toFixed(2)}
                                    </text>
                                </g>
                            );
                        })}
                        {activeHedgeInfo && buyHdgIdx >= 0 && renderHedgeCallout(getBuyRowY(buyHdgIdx) + 7)}
                    </g>

                    {/* Unified Center Core Block Frame (BUY ∑ + NET + SELL ∑) */}
                    <rect
                        x={2}
                        y={Y_BUY - 9}
                        width={W - 4}
                        height={Y_SELL - Y_BUY + 18}
                        rx={6}
                        fill="rgba(15, 23, 42, 0.72)"
                        stroke="rgba(34, 211, 238, 0.28)"
                        strokeWidth="1"
                    />

                    {/* Connector Guides from BUY Tip & SELL Tip into Center NET Line */}
                    <line x1={buyX} y1={Y_BUY + 3} x2={buyX} y2={Y_NET} stroke="#22d3ee" strokeWidth="1" strokeDasharray="2 1.5" opacity="0.75" />
                    <line x1={sellX} y1={Y_SELL - 3} x2={sellX} y2={Y_NET} stroke="#fb923c" strokeWidth="1" strokeDasharray="2 1.5" opacity="0.75" />

                    {/* BUY TOTAL (- Left | + Right) - Clickable to collapse/expand BUY stack */}
                    <g onClick={() => setBuyCollapsed((prev) => !prev)} className="cursor-pointer">
                        <rect x={4} y={Y_BUY - 6} width={W - 8} height={11} fill="transparent" />
                        <line x1={CX - HALF_SPAN} y1={Y_BUY} x2={CX + HALF_SPAN} y2={Y_BUY} stroke="#1e293b" strokeWidth="5.5" strokeLinecap="round" />
                        <line
                            x1={CX}
                            y1={Y_BUY}
                            x2={buyX}
                            y2={Y_BUY}
                            stroke={buySum >= 0 ? '#22d3ee' : '#f43f5e'}
                            strokeWidth="5.5"
                            strokeLinecap="round"
                        />
                        <circle cx={buyX} cy={Y_BUY} r="3.5" fill={buySum >= 0 ? '#22d3ee' : '#f43f5e'} stroke="#050811" strokeWidth="1" />
                        <text x={6} y={Y_BUY + 2.8} fontSize="7.3" fontWeight="bold" fill="#22d3ee">
                            BUY ∑ <tspan fill="#94a3b8">{buyLot.toFixed(2)}</tspan> {buyCollapsed ? '▸' : '▾'}
                        </text>
                        <text x={W - 8} y={Y_BUY + 2.8} textAnchor="end" fontSize="8" fontWeight="bold" fill={buySum >= 0 ? '#34d399' : '#fb7185'}>
                            {buySum >= 0 ? `+${buySum.toFixed(2)}` : buySum.toFixed(2)}
                        </text>
                    </g>

                    {/* NET TOTAL IN THE MIDDLE (Ultra-tight 11px spacing) */}
                    <line x1={CX - HALF_SPAN} y1={Y_NET} x2={CX + HALF_SPAN} y2={Y_NET} stroke="#1e293b" strokeWidth="6.5" strokeLinecap="round" />
                    <line
                        x1={netStartX}
                        y1={Y_NET}
                        x2={netEndX}
                        y2={Y_NET}
                        stroke={netSum >= 0 ? '#10b981' : '#f43f5e'}
                        strokeWidth="6.5"
                        strokeLinecap="round"
                    />
                    <circle cx={netStartX} cy={Y_NET} r="3.2" fill="#e2e8f0" stroke="#050811" strokeWidth="1" />
                    <circle cx={netEndX} cy={Y_NET} r="4.5" fill={netSum >= 0 ? '#10b981' : '#f43f5e'} stroke="#ffffff" strokeWidth="1.2" />
                    <text x={6} y={Y_NET + 2.8} fontSize="7.5" fontWeight="bold" fill="#f8fafc">
                        NET <tspan fill={Math.abs(netLot) < 0.001 ? '#facc15' : '#cbd5e1'}>{netLot >= 0 ? '+' : ''}{netLot.toFixed(2)}</tspan>
                    </text>
                    <text x={W - 8} y={Y_NET + 2.8} textAnchor="end" fontSize="8.5" fontWeight="bold" fill={netSum >= 0 ? '#34d399' : '#fb7185'}>
                        {netSum >= 0 ? `+${netSum.toFixed(2)}` : netSum.toFixed(2)}
                    </text>

                    {/* SELL TOTAL (+ Left | - Right, mirrored) - Clickable to collapse/expand SELL stack */}
                    <g onClick={() => setSellCollapsed((prev) => !prev)} className="cursor-pointer">
                        <rect x={4} y={Y_SELL - 5} width={W - 8} height={11} fill="transparent" />
                        <line x1={CX - HALF_SPAN} y1={Y_SELL} x2={CX + HALF_SPAN} y2={Y_SELL} stroke="#1e293b" strokeWidth="5.5" strokeLinecap="round" />
                        <line
                            x1={CX}
                            y1={Y_SELL}
                            x2={sellX}
                            y2={Y_SELL}
                            stroke={sellSum >= 0 ? '#10b981' : '#fb923c'}
                            strokeWidth="5.5"
                            strokeLinecap="round"
                        />
                        <circle cx={sellX} cy={Y_SELL} r="3.5" fill={sellSum >= 0 ? '#10b981' : '#fb923c'} stroke="#050811" strokeWidth="1" />
                        <text x={6} y={Y_SELL + 2.8} fontSize="7.3" fontWeight="bold" fill="#fb923c">
                            SELL ∑ <tspan fill="#94a3b8">{sellLot.toFixed(2)}</tspan> {sellCollapsed ? '▸' : '▾'}
                        </text>
                        <text x={W - 8} y={Y_SELL + 2.8} textAnchor="end" fontSize="8" fontWeight="bold" fill={sellSum >= 0 ? '#34d399' : '#fb7185'}>
                            {sellSum >= 0 ? `+${sellSum.toFixed(2)}` : sellSum.toFixed(2)}
                        </text>
                    </g>

                    {/* Individual SELL Orders stacked DOWNWARD below SELL TOTAL (click to toggle summary) */}
                    <g
                        onClick={() => setSellCollapsed((prev) => !prev)}
                        className="cursor-pointer"
                    >
                        <title>{sellCollapsed ? 'คลิกเพื่อกางดูไม้ SELL รายตัว' : 'คลิกเพื่อย่อรวมไม้ SELL / HDG / RC'}</title>
                        <rect x={0} y={SELL_STACK_START - 8} width={W} height={Math.max(12, sellStackCount * ROW_STEP + sellExtraH + 10)} fill="transparent" />
                        {sellDisplayRows.map((r, idx) => {
                            const y = getSellRowY(idx);
                            const xEnd = CX - clampRatio(r.u, activeOrderScale) * HALF_SPAN;
                            const showSplitHedge = Boolean(r.isHdgRow && cutGuide && cutMatchOpportunity?.hdgSide === 'S');
                            const showFreeHedge = Boolean(r.isHdgRow && freeTrimGuide && !freeTrimGuide.isBuyHdg);
                            const pulseOpp = Boolean(r.isTargetOppRow && cutGuide);
                            return (
                                <g
                                    key={`s-ord-${idx}`}
                                    onClick={r.isHdgRow ? (e) => e.stopPropagation() : undefined}
                                >
                                    <line x1={CX - HALF_SPAN} y1={y} x2={CX + HALF_SPAN} y2={y} stroke="#0f172a" strokeWidth="4" strokeLinecap="round" />
                                    {showFreeHedge && freeTrimGuide ? (
                                        <>
                                            <rect
                                                x={Math.min(CX, freeTrimGuide.trackEndX) - 6}
                                                y={y - 7}
                                                width={Math.abs(freeTrimGuide.trackEndX - CX) + 12}
                                                height={14}
                                                fill="transparent"
                                                className="cursor-ew-resize"
                                                onPointerDown={(e) => {
                                                    e.stopPropagation();
                                                    setIsDraggingHdg(true);
                                                    updateFreeTrimFromClientX(e.clientX);
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                            {Math.abs(freeTrimGuide.trackEndX - CX) > Math.abs(xEnd - CX) && (
                                                <line x1={CX} y1={y} x2={freeTrimGuide.trackEndX} y2={y} stroke="rgba(168,85,247,0.22)" strokeWidth="4" strokeLinecap="round" />
                                            )}
                                            <line
                                                x1={freeTrimGuide.handleX}
                                                y1={y}
                                                x2={freeTrimGuide.trackEndX}
                                                y2={y}
                                                stroke="#a855f7"
                                                strokeWidth="4.8"
                                                strokeLinecap="round"
                                                opacity="0.92"
                                            />
                                            <line
                                                x1={CX}
                                                y1={y}
                                                x2={freeTrimGuide.handleX}
                                                y2={y}
                                                stroke="#e879f9"
                                                strokeWidth="5"
                                                strokeLinecap="round"
                                                className="animate-pulse"
                                                style={{ animationDuration: '1.5s' }}
                                            />
                                            <text x={freeTrimGuide.cutMidX} y={y - 4.5} textAnchor="middle" fontSize="6.7" fontWeight="bold" fill="#f5d0fe">
                                                {freeTrimGuide.trimLot.toFixed(2)}
                                            </text>
                                            <text x={freeTrimGuide.remMidX} y={y - 4.5} textAnchor="middle" fontSize="6.7" fontWeight="bold" fill="#c4b5fd">
                                                {freeTrimGuide.remLot.toFixed(2)}
                                            </text>
                                            <circle
                                                cx={freeTrimGuide.handleX}
                                                cy={y}
                                                r="4.6"
                                                fill="#ffffff"
                                                stroke="#a855f7"
                                                strokeWidth="1.8"
                                                className="cursor-ew-resize"
                                                onPointerDown={(e) => {
                                                    e.stopPropagation();
                                                    setIsDraggingHdg(true);
                                                    updateFreeTrimFromClientX(e.clientX);
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                        </>
                                    ) : showSplitHedge && cutGuide ? (
                                        <>
                                            {/* Steady surplus segment (remaining after cut) */}
                                            <line
                                                x1={cutGuide.oppTipX}
                                                y1={y}
                                                x2={xEnd}
                                                y2={y}
                                                stroke="#a855f7"
                                                strokeWidth="4.8"
                                                strokeLinecap="round"
                                                opacity="0.92"
                                            />
                                            {/* Pulsing cut-matched segment */}
                                            <line
                                                x1={CX}
                                                y1={y}
                                                x2={cutGuide.oppTipX}
                                                y2={y}
                                                stroke="#e879f9"
                                                strokeWidth="5"
                                                strokeLinecap="round"
                                                className="animate-pulse"
                                                style={{ animationDuration: '1.5s' }}
                                            />
                                            <text x={cutGuide.cutMidX} y={y - 4.5} textAnchor="middle" fontSize="6.7" fontWeight="bold" fill="#f5d0fe">
                                                {cutGuide.cutLotText}
                                            </text>
                                            <text x={cutGuide.remMidX} y={y - 4.5} textAnchor="middle" fontSize="6.7" fontWeight="bold" fill="#c4b5fd">
                                                {cutGuide.remLotText}
                                            </text>
                                        </>
                                    ) : (
                                        <g
                                            className={pulseOpp ? 'animate-pulse' : undefined}
                                            style={pulseOpp ? { animationDuration: '1.5s' } : undefined}
                                        >
                                            <line
                                                x1={CX}
                                                y1={y}
                                                x2={xEnd}
                                                y2={y}
                                                stroke={r.barColor}
                                                strokeWidth={r.highlight || pulseOpp ? '4.8' : '4'}
                                                strokeLinecap="round"
                                                opacity={r.highlight || pulseOpp ? '0.98' : '0.85'}
                                            />
                                            {pulseOpp && cutGuide && (
                                                <text x={cutGuide.cutMidX} y={y - 4.5} textAnchor="middle" fontSize="6.7" fontWeight="bold" fill="#fda4af">
                                                    {cutGuide.cutLotText}
                                                </text>
                                            )}
                                        </g>
                                    )}
                                    <text x={6} y={y + 3} fontSize="8" fontWeight={r.highlight || pulseOpp ? 'bold' : 'normal'} fill={r.nameColor}>
                                        {r.label} <tspan fill="#94a3b8">{r.lot.toFixed(2)}</tspan>
                                    </text>
                                    <text x={W - 6} y={y + 3} textAnchor="end" fontSize="8.5" fontWeight="bold" fill={r.u >= 0 ? '#34d399' : '#fb7185'}>
                                        {r.u >= 0 ? `+${r.u.toFixed(2)}` : r.u.toFixed(2)}
                                    </text>
                                </g>
                            );
                        })}
                        {activeHedgeInfo && sellHdgIdx >= 0 && renderHedgeCallout(getSellRowY(sellHdgIdx) + 7)}
                    </g>

                    {/* Thin vertical white projection line from target order tip to Hedge bar */}
                    {cutGuide && (
                        <g pointerEvents="none">
                            <line
                                x1={cutGuide.oppTipX}
                                y1={cutGuide.oppY}
                                x2={cutGuide.oppTipX}
                                y2={cutGuide.hdgY}
                                stroke="#ffffff"
                                strokeWidth="0.9"
                                strokeDasharray="2.5 2"
                                opacity="0.85"
                            />
                            <circle cx={cutGuide.oppTipX} cy={cutGuide.hdgY} r="2" fill="#ffffff" opacity="0.9" />
                            <circle cx={cutGuide.oppTipX} cy={cutGuide.oppY} r="1.8" fill="#ffffff" opacity="0.9" />
                        </g>
                    )}

                    {/* Floating Live Market Price Line overlaid at true relative price position */}
                    {bidY !== null && (
                        <g>
                            <line
                                x1={CX - HALF_SPAN}
                                y1={bidY}
                                x2={CX + HALF_SPAN}
                                y2={bidY}
                                stroke="#facc15"
                                strokeWidth="1.6"
                                strokeDasharray="5 3"
                                opacity="0.95"
                            />
                            <rect
                                x={CX - 42}
                                y={bidY - 7.5}
                                width={84}
                                height={15}
                                rx={4}
                                fill="#facc15"
                                stroke="#050811"
                                strokeWidth="1"
                            />
                            <text
                                x={CX}
                                y={bidY + 3}
                                textAnchor="middle"
                                fontSize="8.5"
                                fontWeight="bold"
                                fill="#050811"
                            >
                                BID {liveBid.toFixed(digits)}
                            </text>
                        </g>
                    )}

                    <text x={CX} y={H_MODEL_A - 4} textAnchor="middle" fontSize="8" fill="#475569">
                        {oppositeSign ? 'CENTER NET = DIFF SPAN' : 'CENTER NET = COMBINED SPAN'}
                    </text>
                </svg>
                    );
                })()}
                </div>
            )}

            <Dialog open={Boolean(confirmCutPair)} onOpenChange={(open) => !open && setConfirmCutPair(null)}>
                {confirmCutPair && (
                    <DialogContent className="bg-[#060b16] border border-fuchsia-500/50 text-slate-100 max-w-sm w-[94vw] p-4 rounded-2xl shadow-[0_0_40px_rgba(168,85,247,0.22)]">
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2 font-mono text-sm text-fuchsia-300">
                                <Scissors className="w-4 h-4 shrink-0" />
                                ยืนยันตัดคู่ Hedge & {confirmCutPair.oppLabel}
                            </DialogTitle>
                            <DialogDescription className="text-xs text-slate-300">
                                ระบบจะปิดไม้ Hedge จับคู่ตัดไม้ที่ติดลบฝั่งตรงข้าม เพื่อลดภาระพอร์ตโดยคงสมดุล Net Lot
                            </DialogDescription>
                        </DialogHeader>
                        <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 font-mono text-xs space-y-1.5">
                            <div className="flex justify-between">
                                <span className="text-slate-400">ไม้ Hedge ({confirmCutPair.hdgLabel}):</span>
                                <span className="text-fuchsia-300 font-bold">
                                    {confirmCutPair.hdgLot.toFixed(2)}L (+{confirmCutPair.hdgPnl.toFixed(2)} {currency})
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">ไม้ฝั่งตรงข้าม ({confirmCutPair.oppLabel}):</span>
                                <span className="text-rose-400 font-bold">
                                    {confirmCutPair.oppLot.toFixed(2)}L ({confirmCutPair.oppPnl.toFixed(2)} {currency})
                                </span>
                            </div>
                            <div className="border-t border-slate-800 pt-1.5 space-y-1">
                                <div className="flex justify-between">
                                    <span className="text-slate-400">จำนวนที่จะตัดคู่:</span>
                                    <span className="text-slate-100 font-bold">{confirmCutPair.cutLot.toFixed(2)} Lot</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-400">เหลือลอตหลังตัด:</span>
                                    <span className="text-cyan-300 font-bold">
                                        HDG {confirmCutPair.remHdgLot.toFixed(2)}L / {confirmCutPair.oppLabel} {confirmCutPair.remOppLot.toFixed(2)}L
                                    </span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-400">กำไร/ขาดทุนสุทธิคู่นี้:</span>
                                    <span className={`font-bold ${confirmCutPair.netPairPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                        {confirmCutPair.netPairPnl >= 0 ? '+' : ''}{confirmCutPair.netPairPnl.toFixed(2)} {currency}
                                    </span>
                                </div>
                            </div>
                        </div>
                        <DialogFooter className="flex-row gap-2 sm:justify-end mt-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setConfirmCutPair(null)}
                                className="flex-1 sm:flex-none border-slate-700 text-slate-300 text-xs"
                            >
                                ยกเลิก
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                disabled={isCutInProgress || !onCutHedgePair}
                                onClick={() => {
                                    if (isCutInProgress) return;
                                    setPendingCutTicket(confirmCutPair.oppTicket);
                                    if (onCutHedgePair) {
                                        onCutHedgePair(
                                            confirmCutPair.oppTicket,
                                            confirmCutPair.cutLot,
                                            confirmCutPair.oppLabel,
                                            confirmCutPair.remHdgLot
                                        );
                                    }
                                    setConfirmCutPair(null);
                                }}
                                className="flex-1 sm:flex-none bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold text-xs"
                            >
                                <Scissors className="w-3.5 h-3.5 mr-1" />
                                ยืนยันตัดคู่
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                )}
            </Dialog>

            <Dialog open={Boolean(confirmFreeTrim)} onOpenChange={(open) => !open && setConfirmFreeTrim(null)}>
                {confirmFreeTrim && (
                    <DialogContent className="bg-[#060b16] border border-fuchsia-500/50 text-slate-100 max-w-sm w-[94vw] p-4 rounded-2xl shadow-[0_0_40px_rgba(168,85,247,0.22)]">
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2 font-mono text-sm text-fuchsia-300">
                                <Scissors className="w-4 h-4 shrink-0" />
                                ยืนยันตัดไม้ {confirmFreeTrim.hdgLabel} แบบอิสระ
                            </DialogTitle>
                            <DialogDescription className="text-xs text-slate-300">
                                ระบบจะปิดเฉพาะไม้ Hedge ตามจำนวนที่เลือกโดยไม่ตัดไม้ฝั่งตรงข้าม (ความสมดุล Net Lot จะเปลี่ยนตามลอตที่ตัด)
                            </DialogDescription>
                        </DialogHeader>
                        <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 font-mono text-xs space-y-1.5">
                            <div className="flex justify-between">
                                <span className="text-slate-400">ตัดไม้ {confirmFreeTrim.hdgLabel}:</span>
                                <span className="text-fuchsia-300 font-bold">
                                    {confirmFreeTrim.trimLot.toFixed(2)}L / {confirmFreeTrim.hdgLot.toFixed(2)}L
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">เหลือ Hedge หลังตัด:</span>
                                <span className="text-slate-100 font-bold">{confirmFreeTrim.remHdgLot.toFixed(2)} Lot</span>
                            </div>
                            <div className="border-t border-slate-800 pt-1.5 space-y-1">
                                <div className="flex justify-between">
                                    <span className="text-slate-400">ลอตพอร์ตหลังตัด:</span>
                                    <span className="text-cyan-300 font-bold">
                                        B {confirmFreeTrim.afterBuyLot.toFixed(2)} / S {confirmFreeTrim.afterSellLot.toFixed(2)} (Net {confirmFreeTrim.afterNetLot >= 0 ? '+' : ''}{confirmFreeTrim.afterNetLot.toFixed(2)})
                                    </span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-400">รับรู้ PnL ส่วนที่ตัด:</span>
                                    <span className={`font-bold ${confirmFreeTrim.cutPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                        {confirmFreeTrim.cutPnl >= 0 ? '+' : ''}{confirmFreeTrim.cutPnl.toFixed(2)} {currency}
                                    </span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-400">PnL Hedge ที่เหลือ:</span>
                                    <span className={`font-bold ${confirmFreeTrim.remPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                        {confirmFreeTrim.remPnl >= 0 ? '+' : ''}{confirmFreeTrim.remPnl.toFixed(2)} {currency}
                                    </span>
                                </div>
                            </div>
                        </div>
                        <DialogFooter className="flex-row gap-2 sm:justify-end mt-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setConfirmFreeTrim(null)}
                                className="flex-1 sm:flex-none border-slate-700 text-slate-300 text-xs"
                            >
                                ยกเลิก
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                disabled={isCutInProgress || !onTrimHedge}
                                onClick={() => {
                                    if (isCutInProgress) return;
                                    setPendingCutTicket(-1);
                                    if (onTrimHedge) {
                                        onTrimHedge(
                                            confirmFreeTrim.trimLot,
                                            confirmFreeTrim.hdgLabel,
                                            confirmFreeTrim.remHdgLot
                                        );
                                    }
                                    setConfirmFreeTrim(null);
                                }}
                                className="flex-1 sm:flex-none bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold text-xs"
                            >
                                <Scissors className="w-3.5 h-3.5 mr-1" />
                                ยืนยันตัด Hedge
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                )}
            </Dialog>
        </div>
    );

    const renderModelB = () => (
        <div className="rounded-xl border border-cyan-500/25 bg-[#070b16]/95 p-2.5 sm:p-3 shadow-[0_0_24px_rgba(6,182,212,0.06)]">
            <div className="flex items-center justify-between mb-2">
                <span className="flex items-center gap-1.5 text-[11px] font-mono font-bold tracking-widest text-cyan-300 uppercase">
                    <Radar className="w-3.5 h-3.5 text-cyan-400" />
                    MODEL B // TRIPLE BALANCE RADAR
                </span>
                <Badge className="bg-slate-900 text-slate-300 border-slate-700 font-mono text-[10px] py-0">
                    B vs S ({currency})
                </Badge>
            </div>

            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                {renderSemiGauge(
                    'ORDERS',
                    buyOrders.length,
                    sellOrders.length,
                    `${buyOrders.length}`,
                    `${sellOrders.length}`,
                    `${buyOrders.length}:${sellOrders.length}`,
                    '#38bdf8',
                    false
                )}
                {renderSemiGauge(
                    'DD / PNL',
                    buySum,
                    sellSum,
                    buySum >= 0 ? `+${buySum.toFixed(0)}` : buySum.toFixed(0),
                    sellSum >= 0 ? `+${sellSum.toFixed(0)}` : sellSum.toFixed(0),
                    netSum >= 0 ? `+${netSum.toFixed(1)}` : netSum.toFixed(1),
                    netSum >= 0 ? '#34d399' : '#fb7185',
                    true
                )}
                {renderSemiGauge(
                    'LOTS',
                    buyLot,
                    sellLot,
                    buyLot.toFixed(2),
                    sellLot.toFixed(2),
                    `${netLot >= 0 ? '+' : ''}${netLot.toFixed(2)}L`,
                    Math.abs(netLot) < 0.001 ? '#facc15' : netLot > 0 ? '#22d3ee' : '#fb923c',
                    false
                )}
            </div>
        </div>
    );

    if (mode === 'modelB') {
        return renderModelB();
    }

    if (mode === 'modelA') {
        return renderModelA();
    }

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 sm:gap-4 items-start">
            {renderModelA()}
            {renderModelB()}
        </div>
    );
}
