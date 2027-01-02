/**
 * Building model - which window gets sun and when. Pure.
 * Puts together the sky tables of the windows (shade.js), a changed depth of
 * the reveal, and the buildings around, so a change of position, north or of a
 * height needs no new ray tracing.
 */
import { sunAt } from './georef.js';
import { SKY_STEP, SKY_AZ, SKY_EL } from './shade.js';

const R = Math.PI / 180, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function look(T, az, el) {
    const a = (((az % 360) + 360) % 360) / SKY_STEP, e = Math.min(SKY_EL - 1.001, Math.max(0, el / SKY_STEP)), i = Math.floor(a), j = Math.floor(e), f = a - i, g = e - j;
    const q = (x, y) => T[y * SKY_AZ + (x % SKY_AZ)];
    return ((q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - g) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * g) / 100;
}

/** Position on the earth -> metres in the model. place = { at, north, centre } */
export function toModel([lat, lon], { at, north, centre }) {
    const e = (lon - at[1]) * 111320 * Math.cos(at[0] * R), n = (lat - at[0]) * 111200, a = north * R;
    return [centre[0] + e * Math.cos(a) - n * Math.sin(a), centre[1] + e * Math.sin(a) + n * Math.cos(a)];
}

export function inside([x, y], ring) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > y) !== (ring[j][1] > y) && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c;
    return c;
}

/** Height of the ground in the model: a little below the lowest windows of the facade. */
export function groundOf(wins) {
    const z = wins.filter((w) => !w.roof).map((w) => w.c[2] - w.height / 2).sort((a, b) => a - b);
    return z.length ? z[Math.floor(z.length * 0.05)] - 0.8 : 0;
}

/** The building of the model is in the map as well: the one that holds a good part of its windows. */
export function markOwn(around, wins, place) {
    const pts = wins.filter((w) => !w.roof).map((w) => [w.c[0] - w.out[0], w.c[1] - w.out[1]]);
    for (const b of around) { const ring = b.ring.map((p) => toModel(p, place)); b.own = pts.filter((p) => inside(p, ring)).length > pts.length * 0.15; }
}

/**
 * Elevation up to which the buildings around hide the sky, per azimuth of the
 * model, and the highest angle of each building (how much it matters).
 */
export function horizons(wins, around, place, ground) {
    const polys = around.map((b, i) => ({ i, ring: b.ring.map((p) => toModel(p, place)), top: ground + b.height })).filter((p) => around[p.i].use && !around[p.i].own);
    const most = new Float32Array(around.length);
    // Seen from both sides of the window near its top; the lower of the two counts, so the
    // shadow ends as soon as a part of the glass is lit.
    const H = wins.map((w) => {
        const [h, g] = [-0.4, 0.4].map((s) => from(w, w.c[0] + w.u[0] * s * w.width, w.c[1] + w.u[1] * s * w.width, w.c[2] + 0.4 * w.height));
        return h.map((v, i) => Math.min(v, g[i]));
    });
    return { H, most };
    function from(w, x0, y0, z) {
        const h = new Float32Array(SKY_AZ);
        for (const p of polys) {
            const up = p.top - z;
            if (up <= 0 || inside([x0, y0], p.ring)) continue;
            for (let k = 0; k < p.ring.length; k++) {
                const a = p.ring[k], b = p.ring[(k + 1) % p.ring.length], ax = a[0] - x0, ay = a[1] - y0, bx = b[0] - x0, by = b[1] - y0;
                const A = Math.atan2(ax, ay) / R / SKY_STEP, D = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / R / SKY_STEP * -1;
                for (let q = Math.ceil(Math.min(A, A + D)); q <= Math.max(A, A + D); q++) {
                    const g = q * SKY_STEP * R, dx = Math.sin(g), dy = Math.cos(g), cr = dx * (by - ay) - dy * (bx - ax);
                    if (Math.abs(cr) < 1e-9 || dx * w.out[0] + dy * w.out[1] < -0.2) continue;
                    const r = (ax * (by - ay) - ay * (bx - ax)) / cr;
                    if (r <= 0) continue;
                    const e = Math.atan2(up, r) / R, c = ((q % SKY_AZ) + SKY_AZ) % SKY_AZ;
                    if (e > h[c]) h[c] = e;
                    if (e > most[p.i]) most[p.i] = e;
                }
            }
        }
        return h;
    }
}

/** Share of the glass of one window reached by a sun at true azimuth az and elevation el. */
export function litShare(w, sky, az, el, { north, reveal = null, horizon = null }) {
    if (el < 0.5 || !sky) return 0;
    const m = az - north;
    if (horizon) {
        const a = (((m % 360) + 360) % 360) / SKY_STEP, i = Math.floor(a), f = a - i;
        if (el < horizon[i % SKY_AZ] * (1 - f) + horizon[(i + 1) % SKY_AZ] * f) return 0;
    }
    let s = look(sky, m, el);
    if (s && reveal) {
        const d = [Math.sin(m * R) * Math.cos(el * R), Math.cos(m * R) * Math.cos(el * R), Math.sin(el * R)], a = dot(d, w.out);
        if (a < 0.02) return 0;
        // Both shadows come from the side of the sun, so the bigger one covers the smaller one.
        s = Math.min(s, Math.max(0, 1 - Math.abs(dot(d, w.u)) / a * reveal / w.width) * Math.max(0, 1 - Math.abs(dot(d, w.w)) / a * reveal / w.height));
    }
    return s;
}

/** Times when share(az, el) >= limit on a day (1-366), [[from, to]] in minutes UTC; may be below 0 or over 1440. */
export function sunTimes(share, [lat, lon], day, limit, step = 5) {
    const noon = Math.round(720 - 4 * lon), out = [];
    let was = -1, start = null;
    for (let m = noon - 720; m <= noon + 720; m += step) {
        const [az, el] = sunAt(lat, lon, day, m), v = (el < 0.5 ? 0 : share(az, el)) - limit;
        if (v >= 0 && was < 0) start = m - step + (was === -limit || was === -1 ? step / 2 : step * was / (was - v));
        if (v < 0 && was >= 0) { out.push([Math.round(start), Math.round(m - step + (v === -limit ? step / 2 : step * was / (was - v)))]); start = null; }
        was = v;
    }
    return out;
}
