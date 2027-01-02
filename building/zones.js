/**
 * Building model - proposal of zones. Pure.
 *
 * The smallest thing in a zone is one shading product with all its panes.
 * Products side by side on one face of the building start together; then the
 * two zones whose joining costs the least are joined until `max` are left. A
 * zone counts as sunny as soon as ONE window is, so the cost is the time other
 * windows would be shaded for nothing, plus fines for joining what users want
 * to have apart. Everything can be joined in the end, so `max` is always kept.
 */
import { sunAt } from './georef.js';
import { products } from './windows.js';
import { azimuth, dirOf, DIRS } from './count.js';

export const ZONES_MAX = 32;

/** Sun positions over the year, [az, el]: half a year is enough, the other half has the same ones. */
export function sunSamples([lat, lon]) {
    const out = [];
    for (const day of [355, 21, 51, 80, 110, 141, 172]) for (let m = 0; m < 1440; m += 10) { const p = sunAt(lat, lon, day, m); if (p[1] >= 0.5) out.push(p); }
    return out;
}
export function sunBits(samples, share, limit) {
    const b = new Uint32Array(Math.ceil(samples.length / 32));
    samples.forEach(([az, el], i) => { if (share(az, el) >= limit) b[i >> 5] |= 1 << (i & 31); });
    return b;
}
const pop = (v) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
const count = (b) => { let n = 0; for (const v of b) n += pop(v); return n; };

/** Counted windows -> products with everything the proposal needs. bits(window) = sunBits of the window */
export function unitsOf(use, levels, sel, bits) {
    return products(use, { motors: sel.motors, limits: sel.limits }).map((p) => {
        const w = p.panes[0], on = bits(w).slice();
        for (const q of p.panes.slice(1)) { const b = bits(q); for (let i = 0; i < on.length; i++) on[i] |= b[i]; }
        return { panes: p.panes, motors: p.motors, roof: p.roof, az: azimuth(w, sel.north), level: levels.indexOf(p.storey), type: p.type, width: p.roof ? Math.max(p.length, p.width) : p.width, room: w.room, c: [0, 1, 2].map((k) => p.panes.reduce((s, q) => s + q.c[k], 0) / p.panes.length), on };
    });
}

/** Products of one direction and storey -> rows on the same face: neighbours in line, no wide gap between them. */
function faces(list) {
    const left = list.map((u) => ({ u, o: u.panes[0].out, x: u.panes[0].u, half: u.width / 2 })), out = [];
    while (left.length) {
        const row = [left.pop()];
        for (let i = 0; i < row.length; i++) for (let j = left.length - 1; j >= 0; j--) {
            const a = row[i], b = left[j], d = [0, 1, 2].map((k) => b.u.c[k] - a.u.c[k]), dot = (v) => Math.abs(d[0] * v[0] + d[1] * v[1] + d[2] * v[2]);
            if (dot(a.o) < 1.5 && dot(a.x) - a.half - b.half < 6) { row.push(b); left.splice(j, 1); }
        }
        out.push(row.map((r) => r.u));
    }
    return out;
}

const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const mean = (s, c) => (Math.atan2(s, c) * 180 / Math.PI + 360) % 360;
/** Storeys that count for the height: foundations or a roof structure with a few windows do not. */
export function mainStoreys(levels) {
    const n = new Map();
    for (const l of levels) n.set(l, (n.get(l) || 0) + 1);
    const c = [...n.values()].sort((a, b) => a - b), least = (c[c.length >> 1] || 0) * 0.15;
    return [...n.keys()].filter((l) => n.get(l) >= least).sort((a, b) => a - b);
}
/** levels = storey of every facade product -> Map(storey -> part of the height), 0 = lowest. top = storeys in the highest part, 0 = all alike. */
export function heightParts(levels, parts, top = 0) {
    const l = mainStoreys(levels), n = Math.min(parts, l.length), up = n > 1 ? Math.min(top, l.length - n + 1) : 0;
    const rest = l.length - up, k = up ? n - 1 : n, of = (i) => (i >= rest ? n - 1 : Math.floor(i * k / rest));
    // The others go with the nearest main storey.
    return new Map([...new Set(levels)].sort((a, b) => a - b).map((v) => { let m = 0; l.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(l[m] - v)) m = i; }); return [v, of(m)]; }));
}
/** Parts to start with: about six storeys each in a high building. */
export const partsFor = (storeys) => (storeys < 9 ? 1 : Math.min(8, Math.round(storeys / 6)));

function start(u, part) {
    const a = (u.az || 0) * Math.PI / 180;
    return { units: [u], on: u.on, n: u.motors || 1, s: Math.sin(a), k: Math.cos(a), az: u.az || 0, roof: u.roof, part: u.roof ? -1 : part.get(u.level), from: u.level, to: u.level, types: new Set([u.type]), rooms: new Set([u.room]), c: u.c };
}
function join(a, b) {
    const n = a.n + b.n, s = a.s + b.s, k = a.k + b.k, on = a.on.slice();
    for (let i = 0; i < on.length; i++) on[i] |= b.on[i];
    return { units: [...a.units, ...b.units], on, n, s, k, az: mean(s, k), roof: a.roof && b.roof, part: a.part === b.part ? a.part : -2, from: Math.min(a.from, b.from), to: Math.max(a.to, b.to), types: new Set([...a.types, ...b.types]), rooms: new Set([...a.rooms, ...b.rooms]), c: a.c.map((v, i) => (v * a.n + b.c[i] * b.n) / n) };
}
const mixes = (a, b) => { const s = Math.max(a.size, b.size); return new Set([...a, ...b]).size > s; };

/**
 * opts = { max, types, rooms: keep apart, parts: into how many parts the height is divided - never one zone over two
 *          parts, but storeys of one part share zones freely; top: storeys in the highest part (wind), 0 = all alike, single: every product starts alone (for dividing one zone) }
 * -> [[unit, ...], ...]
 */
export function proposeZones(units, { max = ZONES_MAX, types = false, rooms = false, parts = 1, top = 0, single = false } = {}) {
    if (!units.length) return [];
    const part = heightParts(units.filter((u) => !u.roof).map((u) => u.level), parts, top), samples = units[0].on.length * 32, groups = new Map();
    units.forEach((u, i) => {
        const k = single ? i : u.roof ? ['roof', u.level, Math.round(u.c[2])].join('|') : [Math.round(u.az / 10) % 36, u.level, types && u.type, rooms && u.room].join('|');
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(u);
    });
    const z = [...groups.values()].flatMap(faces).map((l) => l.map((u) => start(u, part)).reduce(join));
    const cost = (a, b) => {
        let p = 0, q = 0;
        for (let i = 0; i < a.on.length; i++) { p += pop(b.on[i] & ~a.on[i]); q += pop(a.on[i] & ~b.on[i]); }
        let fine = 0.0005 * Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1], a.c[2] - b.c[2]);
        if (a.roof !== b.roof) fine += 1000;
        if (a.part !== b.part) fine += 100;
        if (!a.roof && !b.roof) { const d = turn(a.az, b.az); if (d > 25) fine += 5 + d / 10; }
        if (types && mixes(a.types, b.types)) fine += 30;
        if (rooms && mixes(a.rooms, b.rooms)) fine += 1;
        const apart = Math.max(0, Math.max(a.from, b.from) - Math.min(a.to, b.to));
        if (parts > 1) fine += 0.002 * apart; else if (a.from !== b.from || a.to !== b.to) fine += 0.03 + 0.03 * apart;
        return (p * a.n + q * b.n) / samples + fine * Math.min(a.n, b.n);
    };
    // Every zone remembers its cheapest partner; only those touched by a joining are looked up again.
    const best = z.map(() => [Infinity, -1]);
    const seek = (i) => { let m = Infinity, w = -1; for (let j = 0; j < z.length; j++) if (j !== i && z[j]) { const c = cost(z[i], z[j]); if (c < m) { m = c; w = j; } } best[i] = [m, w]; };
    let alive = z.length;
    if (alive > max) z.forEach((_, i) => seek(i));
    while (alive > max) {
        let i = -1;
        for (let k = 0; k < z.length; k++) if (z[k] && (i < 0 || best[k][0] < best[i][0])) i = k;
        const j = best[i][1];
        z[i] = join(z[i], z[j]); z[j] = null; alive--;
        if (alive <= max) break;
        seek(i);
        for (let k = 0; k < z.length; k++) if (z[k] && k !== i) {
            if (best[k][1] === i || best[k][1] === j) seek(k);
            else { const c = cost(z[k], z[i]); if (c < best[k][0]) best[k] = [c, i]; }
        }
    }
    return z.filter(Boolean).sort((a, b) => a.roof - b.roof || Math.round(a.az / 45) % 8 - Math.round(b.az / 45) % 8 || a.from - b.from || a.c[0] - b.c[0]).map((x) => x.units);
}

/** What the page shows about a zone. */
export function describe(units, sel) {
    const on = units[0].on.slice(), d = new Map();
    let own = 0, panes = 0;
    for (const u of units) {
        for (let i = 0; i < on.length; i++) on[i] |= u.on[i];
        own += count(u.on);
        panes += u.panes.length;
        const k = dirOf(u.panes[0], sel.north);
        d.set(k, (d.get(k) || 0) + u.motors);
    }
    const sunny = count(on), levels = [...new Set(units.map((u) => u.level))].sort((a, b) => a - b);
    return {
        panes, products: units.length, motors: units.reduce((s, u) => s + u.motors, 0), levels, on,
        // Main direction; others that hold at least a quarter of the motors are named too.
        dirs: [...d].sort((a, b) => b[1] - a[1]).filter(([, n], i, l) => !i || n >= l[0][1] / 3).map(([k]) => k).sort((a, b) => DIRS.indexOf(a) - DIRS.indexOf(b)),
        main: [...d].sort((a, b) => b[1] - a[1])[0][0],
        // How much of the time the zone counts as sunny an average product really has sun.
        same: sunny ? own / units.length / sunny : 1,
    };
}
