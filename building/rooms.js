/**
 * Building model - what is behind a window:
 *   use = { room, stairs, toilet }   room = '' when the model has no room there
 * No word lists: names are free text in any language. A staircase is a room
 * whose floor is largely taken up by stairs (a standard IFC element). Without
 * rooms there is no reliable way (measured: none right), so stairs = null. Toilets and bathrooms
 * are found by the fixtures in them, recognised by size and height above the
 * floor. Rooms are also offered to the user by the names the model uses (roomList), who ticks what to leave out -
 * no sample model marks toilets in any standard way.
 */
// Measured on real models: staircases 0.23 and more, other rooms 0.18 and less.
const STAIR_SHARE = 0.2;

/**
 * Toilet bowl or bidet, urinal, shower or bath tub - by dimensions [short,
 * long, height, bottom above the floor] in metres. Only called for the IFC
 * classes of terminals, so chairs and cupboards never get here.
 */
export function fixtureKind([a, b, h, z]) {
    if (a > 0.3 && a < 0.5 && b > 0.45 && b < 0.85 && h > 0.3 && h < 1.3 && z > -0.1 && z < 0.2) return 'bowl';
    if (a > 0.2 && a < 0.45 && b > 0.25 && b < 0.45 && h > 0.45 && h < 1 && z > 0.3 && z < 0.7) return 'urinal';
    if (a > 0.6 && a < 1.3 && b > 0.68 && b < 2.1 && h < 2.4 && z > -0.15 && z < 0.15) return 'shower';
    return null;
}

export function findRooms(model, windows, nearest, dz) {
    const { elements, positions: P, index: I, meta } = model;
    const long = new Map(meta.spaces.map((s) => [s.id, s.use || s.name || '']));
    const box = (e) => {
        const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
        for (const [f, n] of e.parts) for (let i = f; i < f + n; i++) for (let k = 0; k < 3; k++) { const v = P[I[i] * 3 + k]; if (v < b[k]) b[k] = v; if (v > b[k + 3]) b[k + 3] = v; }
        return b;
    };
    const pick = (f) => elements.filter((e) => e.parts.length && f(e)).map((e) => ({ e, b: box(e) }));
    const spaces = pick((e) => e.type === 'SPACE').map((s) => ({ ...s, name: long.get(s.e.id) || '', vol: (s.b[3] - s.b[0]) * (s.b[4] - s.b[1]) * (s.b[5] - s.b[2]) }));
    // A stair is often only a container; its flights and landings carry the shape.
    const stairIds = new Set(elements.filter((e) => e.type === 'STAIR').map((e) => e.id));
    const flights = pick((e) => /^STAIR/.test(e.type) || (stairIds.has(e.parent) && e.type !== 'OPENINGELEMENT'));
    // Inside a room: a vertical line crosses its shell an odd number of times above the point.
    const inside = (s, p) => {
        if (p.some((v, k) => v < s.b[k] || v > s.b[k + 3])) return false;
        const zs = new Set();
        for (const [f, n] of s.e.parts) for (let i = f; i < f + n; i += 3) {
            const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
            const x1 = P[b] - P[a], y1 = P[b + 1] - P[a + 1], x2 = P[c] - P[a], y2 = P[c + 1] - P[a + 1], det = x1 * y2 - x2 * y1;
            if (Math.abs(det) < 1e-9) continue;
            const x = p[0] - P[a], y = p[1] - P[a + 1], u = (x * y2 - x2 * y) / det, v = (x1 * y - x * y1) / det;
            if (u < 0 || v < 0 || u + v > 1) continue;
            const z = P[a + 2] + u * (P[b + 2] - P[a + 2]) + v * (P[c + 2] - P[a + 2]);
            if (z > p[2]) zs.add(Math.round(z * 1000));
        }
        return zs.size % 2 === 1;
    };
    // Smallest rectangle around the plan of an object, whatever way it is turned.
    const sizes = (e) => {
        const b = box(e), level = meta.storeys.find((s) => s.id === e.storey);
        let best = null;
        for (let g = 0; g < 90; g += 5) {
            const c = Math.cos(g * Math.PI / 180), s = Math.sin(g * Math.PI / 180);
            let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
            for (const [f, n] of e.parts) for (let i = f; i < f + n; i++) { const x = P[I[i] * 3] * c + P[I[i] * 3 + 1] * s, y = P[I[i] * 3 + 1] * c - P[I[i] * 3] * s; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
            const w = x1 - x0, d = y1 - y0;
            if (!best || w * d < best[0] * best[1]) best = [Math.min(w, d), Math.max(w, d)];
        }
        return [...best, b[5] - b[2], level ? b[2] - level.z - dz : 9];
    };
    const fixtures = pick((e) => /TERMINAL$/.test(e.type)).filter((f) => { const d = [f.b[3] - f.b[0], f.b[4] - f.b[1]]; return Math.max(...d) < 2.4 && (f.kind = fixtureKind(sizes(f.e))); });
    // Floor area of a closed body, whatever way the building is turned.
    const plan = (e) => {
        let a = 0;
        for (const [f, n] of e.parts) for (let i = f; i < f + n; i += 3) {
            const p = I[i] * 3, q = I[i + 1] * 3, r = I[i + 2] * 3;
            a += Math.abs((P[q] - P[p]) * (P[r + 1] - P[p + 1]) - (P[r] - P[p]) * (P[q + 1] - P[p + 1])) / 4;
        }
        return a;
    };
    const mid = (b, z) => [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, z];
    for (const f of flights) f.area = plan(f.e);
    for (const s of spaces) {
        s.area = plan(s.e);
        let share = 0;
        for (const f of flights) if (f.b[2] < s.b[5] - 0.3 && f.b[5] > s.b[2] + 0.3
            && inside(s, mid(f.b, Math.max(s.b[2] + 0.2, Math.min(s.b[5] - 0.2, (f.b[2] + f.b[5]) / 2))))) share += f.area;
        s.share = share / (s.area || 1);
        s.stairs = s.share > STAIR_SHARE;
    }
    // The same room on the storeys above and below belongs to the staircase
    // even where its flights are drawn on another level.
    // A few centimetres above the fixture's middle: trays lie in the floor.
    for (const s of spaces) s.wet = fixtures.some((f) => inside(s, mid(f.b, Math.max(s.b[2] + 0.1, (f.b[2] + f.b[5]) / 2))));
    const cores = spaces.filter((s) => s.stairs);
    for (const s of spaces) if (!s.stairs) s.stairs = cores.some((c) => {
        const m = mid(c.b, 0), n = mid(s.b, 0);
        return Math.hypot(m[0] - n[0], m[1] - n[1]) < 0.6 && Math.abs(c.area - s.area) < 0.2 * c.area;
    });
    // Real rooms, not just one area plan per storey: more different names than storeys.
    const useful = new Set(spaces.map((s) => s.name)).size > meta.storeys.length;
    let known = 0;
    for (const w of windows) {
        const at = (d) => [0, 1, 2].map((k) => w.c[k] - w.out[k] * d);
        const u = w.use = { room: '', stairs: useful ? false : null, toilet: fixtures.length ? false : null };
        if (w.roof) continue;
        for (const d of [0.5, 0.8, 1.2, 1.8]) {
            const p = at(d);
            // The smallest one: area plans are drawn as spaces over the whole storey.
            const s = spaces.filter((q) => inside(q, p)).sort((a, b) => a.vol - b.vol)[0];
            if (s) { u.room = s.name; if (useful) { u.stairs = s.stairs; if (fixtures.length) u.toilet = s.wet; } break; }
        }
        if (u.room) known++;
        // Without rooms: a fixture in plain view from a point 1 m behind the glass.
        if (!useful && fixtures.length) {
            const p = at(1);
            u.toilet = fixtures.some(({ b }) => { const q = mid(b, p[2]), d = q.map((x, k) => x - p[k]), l = Math.hypot(...d), z = (b[2] + b[5]) / 2; return l < 3 && z < p[2] + 0.5 && z > p[2] - 2.5 && (l < 0.4 || nearest(p, d.map((x) => x / l)) > l - 0.3); });
        }
    }
    const kinds = {};
    fixtures.forEach((f) => { kinds[f.kind] = (kinds[f.kind] || 0) + 1; });
    return { usable: !!useful, fixtures: kinds, fixtureNames: fixtures.map((f) => f.kind + ' ' + (f.e.typeName || f.e.name)), rooms: spaces.length, known, stairs: flights.length, staircases: spaces.filter((s) => s.stairs).length, spaces };
}

/** Room names behind the windows, most windows first: [[name, windows]] - trailing room numbers joined. */
export function roomList(windows) {
    const m = new Map();
    for (const w of windows) if (w.use && w.use.room) { const k = roomKey(w.use.room); m.set(k, (m.get(k) || 0) + 1); }
    return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}
export const roomKey = (n) => n.trim().replace(/[\s.\-_]*\d+$/, '') || n.trim();
