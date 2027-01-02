/**
 * Building model - when can the sun get in through a window?
 *
 * Rays start on the GLASS, so the reveal shades it: walls are solid in the
 * model and a ray may leave them only through an opening. The result is kept
 * over (declination, hour angle) - the sun's position depends on nothing else -
 * and turned into clock times per day afterwards.
 */
import { sunAt } from './georef.js';
const R = Math.PI / 180;
export const DECL = Array.from({ length: 25 }, (_, i) => -23.45 + i * 46.9 / 24);
export const HA = Array.from({ length: 289 }, (_, i) => -180 + i * 1.25); // 5 minutes

// Directions of the sky: every 1.25 degrees of azimuth (from model +Y) and of elevation (0..90).
export const SKY_STEP = 1.25, SKY_AZ = 288, SKY_EL = 73;
const skyVector = (i, j) => { const a = i * SKY_STEP * R, e = j * SKY_STEP * R; return [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)]; };

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Unit vectors to the sun in model axes; null below the horizon. north = azimuth of model +Y. */
export function sunVectors(lat, north) {
    return DECL.map((d) => HA.map((h) => {
        const la = lat * R, de = d * R, ha = h * R;
        const el = Math.asin(Math.sin(la) * Math.sin(de) + Math.cos(la) * Math.cos(de) * Math.cos(ha));
        if (el < 0.5 * R) return null;
        const az = Math.atan2(-Math.sin(ha) * Math.cos(de), Math.cos(la) * Math.sin(de) - Math.sin(la) * Math.cos(de) * Math.cos(ha)) - north * R;
        return [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)];
    }));
}

/** Leaves out what the sun passes anyway: { index, owner } of the triangles that can cast a shadow. */
export function castersOnly({ index, owner, glass }) {
    const keep = [];
    for (let t = 0; t < owner.length; t++) if (!glass[t]) keep.push(t);
    const ix = new Uint32Array(keep.length * 3), ow = new Uint32Array(keep.length);
    keep.forEach((t, i) => { ow[i] = owner[t]; for (let k = 0; k < 3; k++) ix[i * 3 + k] = index[t * 3 + k]; });
    return { index: ix, owner: ow };
}

/** bvh: bvh.js; owner[] = element of a triangle; openings: Map(element -> panes) */
export function makeShader({ bvh, owner, openings, groupOf, isLoose = () => false }) {
    const EPS = 0.02;
    let O, D, own, group, rays = 0, count = false;
    // Loose objects (pergola, furniture, equipment) cast a shadow only on request.
    const met = new Set();
    const passes = (tri, t) => {
        const e = owner[tri];
        // The window itself and the frame of its own curtain wall do not count.
        if (e === own || (group && groupOf(e) === group)) return true;
        if (isLoose(e)) { met.add(e); return !count; }
        const l = openings.get(e);
        if (!l) return false;
        const x = O[0] + D[0] * t, y = O[1] + D[1] * t, z = O[2] + D[2] * t;
        for (const o of l) {
            const d = [x - o.c[0], y - o.c[1], z - o.c[2]];
            if (Math.abs(dot(d, o.u)) < o.width / 2 + EPS && Math.abs(dot(d, o.w)) < o.height / 2 + EPS && Math.abs(dot(d, o.n)) < o.depth / 2 + 0.3) return true;
        }
        return false;
    };
    const points = (w, grid) => {
        const pts = [], c = (w.shift || 0) + EPS;
        for (let i = 0; i < grid; i++) for (let j = 0; j < grid; j++) {
            const a = ((i + 0.5) / grid - 0.5) * w.width, b = ((j + 0.5) / grid - 0.5) * w.height;
            pts.push([0, 1, 2].map((k) => w.c[k] + w.u[k] * a + w.w[k] * b + w.out[k] * c));
        }
        return pts;
    };
    /**
     * Share of the glass reached by the sun, 0..1, per [declination][hour angle].
     * Coarse points first; near the edge of a shadow, where the clock time is
     * decided, fine ones.
     */
    const windowSun = (w, sun, { coarse = 4, fine = 10, limit = 0.1, loose = false } = {}) => {
        count = loose; met.clear();
        own = w.own; group = w.group;
        const P = points(w, coarse), F = fine > coarse ? points(w, fine) : null;
        const share = (pts, d) => { let lit = 0; D = d; for (const p of pts) { O = p; rays++; if (!bvh.blocked(p, d, passes)) lit++; } return lit / pts.length; };
        return sun.map((row) => {
            const r = Float32Array.from(row, (d) => (d && dot(d, w.out) >= 0.03 ? share(P, d) : 0));
            if (!F) return r;
            const s = r.slice();
            for (let k = 0; k < r.length; k++) {
                if (!row[k] || dot(row[k], w.out) < 0.03) continue;
                const near = Math.max(r[k - 1] || 0, r[k + 1] || 0);
                if ((r[k] > 0 && r[k] < limit + 0.25) || (r[k] === 0 && near > 0)) s[k] = share(F, row[k]);
            }
            return s;
        });
    };
    /**
     * Share of the glass seen from every direction of the sky, 0..100, in model
     * axes - so it does not depend on the place or on north. Directions between
     * four equal ones 5 degrees apart are not traced.
     */
    const windowSky = (w, { loose = false, coarse = 4, fine = 8 } = {}) => {
        count = loose; met.clear();
        own = w.own; group = w.group;
        const P = points(w, coarse), F = points(w, fine), out = new Uint8Array(SKY_AZ * SKY_EL).fill(255);
        const share = (pts, d) => { let lit = 0; D = d; for (const p of pts) { O = p; rays++; if (!bvh.blocked(p, d, passes)) lit++; } return lit / pts.length; };
        const at = (i, j) => {
            const k = j * SKY_AZ + (i % SKY_AZ);
            if (out[k] !== 255) return out[k];
            const d = skyVector(i, j);
            let s = dot(d, w.out) < 0.03 ? 0 : share(P, d);
            // The clock time is decided where little of the glass is lit.
            if (s > 0 && s < 0.35) s = share(F, d);
            return (out[k] = Math.round(s * 100));
        };
        const fill = (i, j, n) => {
            const a = at(i, j), b = at(i + n, j), c = at(i, j + n), e = at(i + n, j + n);
            if (n === 1) return;
            if (a === b && a === c && a === e && (a === 0 || a === 100)) {
                for (let y = j; y <= j + n; y++) for (let x = i; x <= i + n; x++) { const k = y * SKY_AZ + (x % SKY_AZ); if (out[k] === 255) out[k] = a; }
                return;
            }
            const h = n / 2;
            fill(i, j, h); fill(i + h, j, h); fill(i, j + h, h); fill(i + h, j + h, h);
        };
        for (let j = 0; j + 4 < SKY_EL; j += 4) for (let i = 0; i < SKY_AZ; i += 4) fill(i, j, 4);
        return out;
    };
    return { windowSun, windowSky, met, rays: () => rays };
}

/** Day of the year -> [declination, equation of time in minutes] */
export function dayParams(day) {
    const g = 2 * Math.PI / 365 * (day - 0.5);
    const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const de = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    return [de / R, eq];
}

/**
 * Sun-in intervals of each declination row, in solar minutes from noon.
 * table = the highest share over the windows of a zone; limit = share of the
 * glass that counts. Gaps shorter than `gap` are filled and at most `most`
 * intervals kept, always towards "the sun shines".
 */
export function rowIntervals(table, { limit = 0.1, gap = 20, shortest = 5, most = 2 } = {}) {
    return table.map((v) => {
        const min = (k) => HA[0] * 4 + k * 5;
        let out = [], start = null;
        for (let k = 1; k < v.length; k++) {
            const a = v[k - 1] - limit, b = v[k] - limit;
            if (a < 0 && b >= 0) start = min(k - 1 + a / (a - b));
            if (a >= 0 && b < 0 && start !== null) { out.push([start, min(k - 1 + a / (a - b))]); start = null; }
        }
        out = out.filter(([a, b]) => b - a >= shortest);
        const close = (n) => { out[n][1] = out[n + 1][1]; out.splice(n + 1, 1); };
        for (let n = 0; n + 1 < out.length;) { if (out[n + 1][0] - out[n][1] < gap) close(n); else n++; }
        while (out.length > most) {
            let m = 0;
            for (let n = 1; n + 1 < out.length; n++) if (out[n + 1][0] - out[n][1] < out[m + 1][0] - out[m][1]) m = n;
            close(m);
        }
        return out;
    });
}

/** Intervals of one day in UTC minutes; edges are interpolated between declinations. */
export function dayIntervals(rows, day, lon) {
    const [de, eq] = dayParams(day);
    const x = Math.min(23.999, Math.max(0, (de + 23.45) / 46.9 * 24)), i = Math.floor(x), f = x - i;
    const a = rows[i], b = rows[i + 1], noon = 720 - 4 * lon - eq;
    // The number of intervals changes between the two rows: take the nearer one.
    const v = a.length === b.length ? a.map((q, n) => q.map((y, k) => y + (b[n][k] - y) * f)) : (f < 0.5 ? a : b);
    return v.map((q) => q.map((y) => Math.round(y + noon)));
}

/** Days that must be stored so that days between them, interpolated, are within `err` minutes. */
export function keyDays(year, err = 3) {
    const keys = [];
    for (let i = 0; i < year.length;) {
        keys.push([i + 1, year[i].flat()]);
        let best = i + 1;
        for (let j = i + 2; j < year.length && year[j].length === year[i].length; j++) {
            let ok = year[i + 1].length === year[i].length;
            for (let k = i + 1; k < j && ok; k++) {
                const a = year[i].flat(), b = year[j].flat(), c = year[k].flat();
                ok = a.every((q, n) => Math.abs(q + (b[n] - q) * (k - i) / (j - i) - c[n]) <= err);
            }
            if (!ok) break;
            best = j;
        }
        i = best;
    }
    return keys;
}
export { sunAt };
