/**
 * Building model - which windows count and what they add up to. Pure.
 * sel = { north, off: { dirs, storeys, types, rooms: Set }, doors, stairs, toilets (true = counted),
 *         over: Map(window id -> true/false), motors: Map(roof plane -> number), limits }
 */
import { products, motorCount, mocoCount, LIMITS } from './windows.js';

export const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'roof'];
export const azimuth = (w, north) => (w.roof ? null : (Math.atan2(w.out[0], w.out[1]) * 180 / Math.PI + north + 720) % 360);
export const dirOf = (w, north) => (w.roof ? 'roof' : DIRS[Math.round(azimuth(w, north) / 45) % 8]);
export const keyOf = { dirs: (w, sel) => dirOf(w, sel.north), storeys: (w) => w.storey, types: (w) => w.type, rooms: (w) => w.room };

export const freshSelection = (north) => ({
    north, off: { dirs: new Set(), storeys: new Set(), types: new Set(), rooms: new Set() },
    doors: false, stairs: true, toilets: true, over: new Map(), motors: new Map(), limits: { ...LIMITS },
});

export function isCounted(w, sel) {
    if (sel.over.has(w.id)) return sel.over.get(w.id);
    if ((w.door && !sel.doors) || (w.stairs && !sel.stairs) || (w.toilet && !sel.toilets)) return false;
    return !Object.keys(sel.off).some((k) => sel.off[k].size && sel.off[k].has(keyOf[k](w, sel)));
}

export function summary(wins, levels, sel) {
    const use = wins.filter((w) => isCounted(w, sel));
    const all = products(use, { motors: sel.motors, limits: sel.limits });
    const roofs = all.filter((p) => p.roof), facade = all.filter((p) => !p.roof);
    const rows = levels.map((name) => {
        const mine = all.filter((p) => p.storey === name), dirs = {};
        for (const p of mine) { const d = dirOf(p.panes[0], sel.north); dirs[d] = (dirs[d] || 0) + p.motors; }
        const motors = motorCount(mine);
        return { name, dirs, motors, windows: use.filter((w) => w.storey === name).length, moco: Math.ceil(motors / 4) };
    }).filter((r) => r.windows);
    return { use, facade, roofs, rows, motors: motorCount(all), facadeMotors: motorCount(facade), roofMotors: motorCount(roofs), moco: mocoCount(all) };
}
