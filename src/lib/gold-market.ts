// Spot Gold (XAUUSD) market schedule utilities using America/New_York (handles EST/EDT automatically)

function getNewYorkTimeParts(now: Date = new Date()): { weekday: string; hour: number; minute: number } | null {
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/New_York',
            weekday: 'short',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        }).formatToParts(now);
        const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
        const hour = parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
        const minute = parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
        return { weekday, hour, minute };
    } catch {
        return null;
    }
}

/**
 * Spot Gold (XAUUSD) trades Sun 18:00 ET -> Fri 17:00 ET,
 * with a daily 1-hour rollover/maintenance break at 17:00-17:59 ET (Mon-Thu).
 */
export function isGoldMarketOpen(now: Date = new Date()): boolean {
    const ny = getNewYorkTimeParts(now);
    if (!ny) return true;

    if (ny.weekday === 'Sat') return false;
    if (ny.weekday === 'Fri' && ny.hour >= 17) return false;
    if (ny.weekday === 'Sun' && ny.hour < 18) return false;
    if (ny.hour === 17) return false;
    return true;
}

/**
 * Returns remaining percentage (0..100) of the current 23-hour XAUUSD trading session
 * (18:00 ET open -> 17:00 ET close = 1,380 minutes).
 * - At market open (18:00 ET): 100%
 * - With 1 hour left (16:00 ET): 1/23 (~4.35%) = 1 final sub-slot
 * - When market is closed: 0%
 */
export function getGoldSessionRemainingPct(now: Date = new Date()): number {
    if (!isGoldMarketOpen(now)) return 0;
    const ny = getNewYorkTimeParts(now);
    if (!ny) return 100;

    const elapsedMins = ny.hour >= 18 ? (ny.hour - 18) * 60 + ny.minute : (ny.hour + 6) * 60 + ny.minute;
    const totalSessionMins = 23 * 60; // 1380 mins (18:00 ET -> 17:00 ET)
    return Math.max(0, Math.min(100, ((totalSessionMins - elapsedMins) / totalSessionMins) * 100));
}
