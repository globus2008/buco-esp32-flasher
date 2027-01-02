/**
 * Building model - shadow data for BuCo ESP32 (Comfort -> Sun -> Shadow
 * Management): per zone the times when the sun can get in, for the days when
 * they change. Pure. Read by src/shading.cpp and data/js/sun.js.
 */
import { sunAt } from './georef.js';
import { keyDays } from './shade.js';

const STEP = 5;
export const FORMAT = 'buco-shading';

/** Short gaps are no use for a motor and only three times fit: joined towards "the sun gets in". */
export function tidy(times, { gap = 20, shortest = 5, most = 3 } = {}) {
    const out = times.filter(([a, b]) => b - a >= shortest).map((x) => [...x]);
    const close = (n) => { out[n][1] = out[n + 1][1]; out.splice(n + 1, 1); };
    for (let n = 0; n + 1 < out.length;) { if (out[n + 1][0] - out[n][1] < gap) close(n); else n++; }
    while (out.length > most) { let m = 0; for (let n = 1; n + 1 < out.length; n++) if (out[n + 1][0] - out[n][1] < out[m + 1][0] - out[m][1]) m = n; close(m); }
    return out;
}

/** Sun positions of a year in steps of 5 minutes, daylight only: [[[minute UTC, az, el], ...] per day]. */
export function sunYear([lat, lon]) {
    const noon = Math.round((720 - 4 * lon) / STEP) * STEP;
    return Array.from({ length: 365 }, (_, d) => { const l = []; for (let m = noon - 720; m <= noon + 720; m += STEP) { const [az, el] = sunAt(lat, lon, d + 1, m); if (el >= 0.5) l.push([m, az, el]); } return l; });
}

/**
 * shares = share(az, el) of every window of a zone -> { day: [from, to, ...] } in minutes UTC.
 * Every edge is halved down to under a minute: even edges need far fewer stored days.
 */
export function zoneDays(shares, year, limit, [lat, lon], err = 4) {
    const lit = (az, el) => shares.some((f) => f(az, el) >= limit);
    const edge = (day, a, b) => { // lit differs at a and b
        const at = lit(...sunAt(lat, lon, day, a));
        while (b - a > 0.7) { const m = (a + b) / 2; if (lit(...sunAt(lat, lon, day, m)) === at) a = m; else b = m; }
        return (a + b) / 2;
    };
    const days = year.map((list, d) => {
        const out = [];
        let start = null, last = null;
        for (const [m, az, el] of list) {
            const on = lit(az, el), joined = last !== null && m - last === STEP;
            if (last !== null && !joined && start !== null) { out.push([start, last]); start = null; }
            if (on && start === null) start = joined ? edge(d + 1, last, m) : m;
            else if (!on && start !== null) { out.push([start, edge(d + 1, last, m)]); start = null; }
            last = m;
        }
        if (start !== null) out.push([start, last]);
        return tidy(out);
    });
    return Object.fromEntries(keyDays(days, err).map(([d, l]) => [d, l.map(Math.round)]));
}

/** Inverse of the storage, as the device does it: times of one day. */
export function timesOf(days, day) {
    const l = Object.keys(days).map(Number).sort((a, b) => a - b), before = l.filter((d) => d <= day).pop(), after = l.find((d) => d > day);
    if (before === undefined) return null;
    const a = days[before], b = after === undefined ? null : days[after];
    return b && b.length === a.length ? a.map((v, i) => v + Math.round((b[i] - v) * (day - before) / (after - before))) : a;
}

export const shadingFile = (name, zones, created = new Date().toISOString().slice(0, 10)) => ({ format: FORMAT, version: 1, name, created, zones });
