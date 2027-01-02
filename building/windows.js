/**
 * Building model - finds the outside windows and glass roofs. Pure functions,
 * no DOM: used by the page's worker and by Node tests.
 *
 * What is glass:   transparent parts of windows, doors, plates and curtain walls
 *                  (the material names differ in every model, transparency does not)
 * What is a window without glass: IfcWindow with no transparent part, and an
 *                  opening in a wall that nothing fills
 * What is outside: decided by geometry only - the sky is visible from one side.
 *                  The IsExternal property is wrong or missing in most models.
 */
export const GLASS = (p) => p[5] > 0.05 && p[5] < 0.95;
const strip = (s) => s.replace(/:\d+$/, '');

/** Real vector maths on plain arrays. */
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Pane fitted to a set of triangles: normal of the largest total area, centre,
 * width (horizontal) and height (across), thickness range along the normal.
 */
export function fitPane(pos, idx, parts, upright = false, along = null) {
    const dirs = []; // [nx, ny, nz, area]
    for (const [f, n] of parts) for (let i = f; i < f + n; i += 3) {
        const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
        const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
        let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
        const l = Math.hypot(x, y, z);
        if (l < 1e-8) continue;
        x /= l; y /= l; z /= l;
        const d = dirs.find((q) => Math.abs(q[0] * x + q[1] * y + q[2] * z) > 0.985);
        if (d) d[3] += l / 2; else dirs.push([x, y, z, l / 2]);
        if (dirs.length > 400) break;
    }
    if (upright) dirs.forEach((q) => { if (Math.abs(q[2]) > 0.35) q[3] = 0; });
    // An opening looks the way its wall does, however deep it was drawn.
    if (along) { const best = dirs.filter((q) => q[3]).sort((p, q) => Math.abs(dot(q, along)) - Math.abs(dot(p, along)))[0]; if (best && Math.abs(dot(best, along)) > 0.9) dirs.forEach((q) => { if (q !== best) q[3] = 0; }); }
    if (!dirs.some((q) => q[3])) return null;
    const n = dirs.reduce((p, q) => (q[3] > p[3] ? q : p)).slice(0, 3);
    if (Math.abs(n[2]) > 0.999) { n[0] = 0; n[1] = 0; n[2] = 1; }
    const flat = Math.hypot(n[0], n[1]);
    let u = flat > 0.05 ? [-n[1] / flat, n[0] / flat, 0] : [1, 0, 0];
    if (flat <= 0.05) { // level pane: turn the rectangle until it fits best
        let best = Infinity;
        for (let g = 0; g < 90; g += 3) {
            const c = Math.cos(g * Math.PI / 180), s = Math.sin(g * Math.PI / 180);
            let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
            for (const [f, k] of parts) for (let i = f; i < f + k; i++) { const x = pos[idx[i] * 3] * c + pos[idx[i] * 3 + 1] * s, y = pos[idx[i] * 3 + 1] * c - pos[idx[i] * 3] * s; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
            const a = (x1 - x0) * (y1 - y0);
            if (a < best - 1e-6) { best = a; u = [c, s, 0]; }
        }
    }
    const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const [f, c] of parts) for (let i = f; i < f + c; i++) {
        const k = idx[i] * 3, p = [pos[k], pos[k + 1], pos[k + 2]];
        [u, w, n].forEach((ax, j) => { const d = dot(p, ax); if (d < lo[j]) lo[j] = d; if (d > hi[j]) hi[j] = d; });
    }
    const m = [0, 1, 2].map((j) => (lo[j] + hi[j]) / 2);
    const c = [0, 1, 2].map((k) => u[k] * m[0] + w[k] * m[1] + n[k] * m[2]);
    return { c, n, u, w, width: hi[0] - lo[0], height: hi[1] - lo[1], depth: hi[2] - lo[2] };
}

/** Everything that could be a window, before the outside test. */
export function candidates(model) {
    const { elements, positions: pos, index: idx } = model;
    const byId = new Map(elements.map((e) => [e.id, e]));
    const out = [];
    const walls = new Map();
    const wallDir = (id) => { if (!walls.has(id)) { const h = byId.get(id), p = h && h.parts.length ? fitPane(pos, idx, h.parts, true) : null; walls.set(id, p ? p.n : null); } return walls.get(id); };
    const doors = elements.filter((e) => e.type === 'DOOR' && e.parts.length).map((e) => fitPane(pos, idx, e.parts, true)).filter(Boolean);
    const atDoor = (p) => doors.some((d) => { const v = [0, 1, 2].map((k) => d.c[k] - p.c[k]); return Math.abs(dot(v, p.u)) < p.width / 2 && Math.abs(dot(v, p.w)) < p.height / 2 + 0.3 && Math.abs(dot(v, p.n)) < p.depth / 2 + 0.5; });
    const add = (e, kind, parts, minSide = 0.25) => {
        const p = fitPane(pos, idx, parts, kind === 'opening', kind === 'opening' ? wallDir(e.host) : null);
        if (!p || Math.min(p.width, p.height) < minSide || p.width * p.height < 0.15) return;
        // A whole storey or facade cut out of a wall is no window.
        if (kind === 'opening' && (p.width > 8 || p.height > 5)) return;
        // Entrance and escape doors get no shading: a group of their own, left out at first.
        const door = kind === 'glass-door' || (kind === 'opening' && atDoor(p));
        const host = kind === 'opening' ? e.host : (byId.get(e.fills) || {}).host;
        const top = byId.get(e.parent);
        out.push({ id: e.id, kind, door, type: strip(e.name) || e.type, group: top ? top.id : null, groupName: top ? strip(top.name) : '', host, ...p });
    };
    for (const e of elements) {
        if (!e.parts.length) continue;
        const glass = e.parts.filter(GLASS);
        if (e.type === 'WINDOW') add(e, glass.length ? 'window' : 'window-no-glass', glass.length ? glass : e.parts);
        else if (e.type === 'DOOR') { if (glass.length) add(e, 'glass-door', glass); }
        else if (e.type === 'PLATE' || e.type === 'CURTAINWALL') { if (glass.length) add(e, 'panel', glass); }
        else if (e.type === 'ROOF' && glass.length) add(e, 'panel', glass);
        else if (e.type === 'OPENINGELEMENT' && !e.filledBy) {
            const h = byId.get(e.host);
            if (h && /^(WALL|COVERING)/.test(h.type)) add(e, 'opening', e.parts, 0.4);
        }
    }
    return out;
}

/** Triangles that block the sun. Walls are solid here - see ifc-read.js. */
export function occluders(model) {
    const { elements, positions: pos, index: idx } = model;
    const tri = [], owner = [], glass = [];
    elements.forEach((e, k) => {
        if (!e.parts.length || /^(OPENINGELEMENT|DOOR|SPACE|STAIR|STAIRFLIGHT|FLOWTERMINAL|SANITARYTERMINAL)$/.test(e.type)) return;
        let count = 0;
        const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
        for (const [f, n] of e.parts) { count += n; for (let i = f; i < f + n; i++) for (let j = 0; j < 3; j++) { const v = pos[idx[i] * 3 + j]; if (v < lo[j]) lo[j] = v; if (v > hi[j]) hi[j] = v; } }
        const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
        if (e.type === 'BUILDINGELEMENTPROXY' && (size < 1.5 || count > 30000)) return;
        if (e.type === 'WINDOW' && count > 30000) return;
        for (const p of e.parts) {
            if (p[5] < 0.05) continue; // air, clearance zones
            for (let i = p[0]; i < p[0] + p[1]; i++) tri.push(idx[i]);
            // The sun shines through glass, people do not walk through it: glass closes the building in the outside test only.
            const g = GLASS(p) && !/^(WALL|SLAB|COVERING)/.test(e.type) ? 1 : 0;
            for (let i = 0; i < p[1]; i += 3) { owner.push(k); glass.push(g); }
        }
    });
    return { index: Uint32Array.from(tri), owner: Uint32Array.from(owner), glass: Uint8Array.from(glass) };
}

/** 24 directions of a hemisphere around +Z (IFC axes), rotated to n where vertical glass looks. */
const SKY = [];
for (const el of [8, 25, 45, 70]) for (let a = 0; a < 6; a++) SKY.push([el, a * 60 + el]);

/**
 * Marks each candidate: side = +1/-1 (outside is along side*n) or 0 (inside),
 * sky = share of open sky directions on that side. cast(origin, dir) returns
 * the hit distance or Infinity.
 */
export function findOutside(list, cast, off = 0.8) {
    for (const c of list) {
        const see = [1, -1].map((s) => {
            const o = [0, 1, 2].map((k) => c.c[k] + s * c.n[k] * off);
            let open = 0, all = 0;
            for (const [el, az] of SKY) {
                const e = el * Math.PI / 180, a = az * Math.PI / 180;
                const d = [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)];
                if (s * dot(d, c.n) < 0.05) continue;
                all++;
                if (cast(o, d) === Infinity) open++;
            }
            return all ? open / all : 0;
        });
        c.sky = Math.max(...see);
        c.other = Math.min(...see);
        c.side = c.sky < 0.12 ? 0 : (see[0] >= see[1] ? 1 : -1);
        if (Math.abs(c.n[2]) > 0.35 && c.side) c.side = Math.sign(c.n[2]);
        c.out = c.side ? c.n.map((x) => x * c.side) : null;
        c.roof = Math.abs(c.n[2]) > 0.35;
    }
    return list;
}

/** Same place and direction = one window (roller shutter boxes, window in window). */
export function dedupe(list) {
    const rank = { window: 0, 'glass-door': 1, panel: 2, 'window-no-glass': 3, opening: 4 };
    const kept = [];
    const cell = new Map();
    const key = (p) => p.map((x) => Math.floor(x / 4)).join();
    for (const c of [...list].sort((a, b) => rank[a.kind] - rank[b.kind])) {
        let dup = null;
        for (let i = -1; i < 2 && !dup; i++) for (let j = -1; j < 2 && !dup; j++) for (let k = -1; k < 2 && !dup; k++) {
            dup = (cell.get(key([c.c[0] + i * 4, c.c[1] + j * 4, c.c[2] + k * 4])) || []).find((o) => {
                if (Math.abs(dot(o.n, c.n)) < 0.9) return false;
                const d = [0, 1, 2].map((q) => c.c[q] - o.c[q]);
                if (Math.abs(dot(d, o.n)) > 0.7) return false;
                // Overlap measured on the smaller of the two.
                const ov = (ax, s) => { const x = Math.abs(dot(d, ax)); return Math.max(0, Math.min(o[s], c[s], (o[s] + c[s]) / 2 - x)) / Math.min(o[s], c[s]); };
                return ov(o.u, 'width') * ov(o.w, 'height') > 0.5;
            });
        }
        if (dup) { (dup.merged ||= []).push(c.type); continue; }
        kept.push(c);
        const q = key(c.c);
        if (!cell.has(q)) cell.set(q, []);
        cell.get(q).push(c);
    }
    return kept;
}

/**
 * Storeys from elevations: levels closer than 1.8 m are one storey (architects
 * draw a structural and a finished level). The joined storey takes the name of
 * the level that carries most elements. dz moves levels to model heights.
 */
export function storeyLevels(storeys, elements, dz) {
    const n = new Map();
    for (const e of elements) n.set(e.storey, (n.get(e.storey) || 0) + 1);
    const out = [];
    for (const s of [...storeys].sort((a, b) => a.z - b.z)) {
        const last = out[out.length - 1], c = n.get(s.id) || 0;
        if (last && s.z - last.from < 1.8) { if (c > last.c) { last.c = c; last.name = s.name; } } else out.push({ name: s.name, from: s.z, c });
    }
    return out.map((s) => ({ name: s.name, z: s.from + dz }));
}

export function storeyOf(levels, z) {
    let r = levels[0];
    for (const l of levels) if (l.z <= z + 0.1) r = l;
    return r ? r.name : '?';
}

/** Largest shading products, changeable by the user. */
export const LIMITS = { roof: 16, wall: 16, window: 20, height: 4 };

const isPane = (w) => !w.roof && (w.kind === 'panel' || (w.group && w.kind === 'window'));

/**
 * Gives every pane of a glass wall its bay: panes on one storey, in one plane
 * and not separated by a partition behind the glass share w.bay. The partition
 * is looked for between neighbouring panes, half a metre and one metre inside.
 */
export function findBays(model, occ, bvh, windows) {
    const left = windows.filter(isPane).sort((a, b) => a.id - b.id);
    const solid = (e) => /^(WALL|PLATE|CURTAINWALL)/.test(model.elements[e].type);
    const between = (a, b) => [0.5, 1].every((depth) => {
        const p = [0, 1, 2].map((k) => a.c[k] - a.out[k] * depth), z = Math.min(a.c[2], b.c[2]);
        const d = [0, 1, 2].map((k) => b.c[k] - b.out[k] * depth - p[k]);
        p[2] = z; d[2] = 0;
        const l = Math.hypot(...d);
        return l > 0.05 && bvh.blocked(p, d.map((x) => x / l), (t, h) => h > l || !solid(occ.owner[t]));
    });
    let bay = 0;
    while (left.length) {
        const f = left[0], face = [];
        for (let i = left.length - 1; i >= 0; i--) {
            const w = left[i];
            if (w.storey === f.storey && dot(w.out, f.out) > 0.997 && Math.abs(dot(w.c, f.out) - dot(f.c, f.out)) < 0.4) { face.push(w); left.splice(i, 1); }
        }
        const x = (w) => dot(w.c, f.u);
        face.sort((p, q) => x(p) - x(q) || p.c[2] - q.c[2]);
        bay++;
        face.forEach((w, i) => { const p = face[i - 1]; if (p && x(w) - x(p) > 0.3 && between(p, w)) bay++; w.bay = bay; });
    }
}

/** Panes -> columns [{ a, b, panes, area }] along axis u: panes above each other belong together. */
function columns(panes, u, side) {
    const cols = [];
    for (const w of [...panes].sort((p, q) => dot(p.c, u) - dot(q.c, u))) {
        const m = dot(w.c, u), h = side(w) / 2, c = cols.find((q) => Math.min(q.b, m + h) - Math.max(q.a, m - h) > Math.min(q.b - q.a, 2 * h) / 2);
        if (c) { c.panes.push(w); c.a = Math.min(c.a, m - h); c.b = Math.max(c.b, m + h); } else cols.push({ a: m - h, b: m + h, panes: [w] });
    }
    return cols.sort((p, q) => p.a - q.a);
}

/**
 * Panes -> shading products with their motors.
 *  - single window: one, a second above it when higher than `height`, more
 *    above `window` m2 each
 *  - glass wall: neighbouring columns of a bay are joined up to `wall` m2
 *  - glass roof: see roofFields(); motors = Map(field key -> number entered by the user)
 */
export function products(all, { motors = new Map(), limits = LIMITS, gap = 0.35 } = {}) {
    const out = [], bays = new Map();
    const push = (panes, width, height, limit) => {
        const rows = Math.max(1, Math.ceil(height / limits.height - 0.01)), w = panes[0];
        out.push({ panes, width, height, area: width * height, storey: w.storey, az: w.az, roof: false, type: w.type, motors: rows * Math.max(1, Math.ceil(width * height / rows / limit - 0.01)) });
    };
    for (const w of all) {
        if (w.roof) continue;
        if (!isPane(w) || !w.bay) push([w], w.width, w.height, limits.window);
        else { if (!bays.has(w.bay)) bays.set(w.bay, []); bays.get(w.bay).push(w); }
    }
    for (const panes of bays.values()) {
        let cur = null;
        const span = (l) => { const z = l.flatMap((q) => [q.c[2] - q.height / 2, q.c[2] + q.height / 2]); return Math.max(...z) - Math.min(...z); };
        const done = () => { if (cur) push(cur.panes, cur.b - cur.a, span(cur.panes), cur.cols > 1 ? limits.wall : limits.window); };
        for (const c of columns(panes, panes[0].u, (w) => w.width)) {
            const h = cur && span([...cur.panes, ...c.panes]);
            // Height above the limit is divided into rows, so the area counts per row.
            if (cur && c.a - cur.b < gap && (c.b - cur.a) * h / Math.max(1, Math.ceil(h / limits.height - 0.01)) <= limits.wall) { cur.b = Math.max(cur.b, c.b); cur.panes.push(...c.panes); cur.cols++; } else { done(); cur = { ...c, cols: 1 }; }
        }
        done();
    }
    for (const f of roofFields(all.filter((w) => w.roof), limits.roof)) out.push({ ...f, roof: true, az: null, type: f.panes[0].type, motors: motors.has(f.key) ? motors.get(f.key) : f.motors });
    return out;
}

/**
 * Glass roofs. Panes in one plane that touch are a field. Motors sit on the
 * edge of a roof, not inside it, so a grid of panes is shaded by strips that
 * run across the SHORTER side; neighbouring columns share a strip up to
 * `limit` m2. key = the smallest pane id of the field.
 */
export function roofFields(panes, limit = LIMITS.roof, gap = 0.3) {
    const left = [...panes], out = [];
    while (left.length) {
        const field = [left.pop()];
        for (let i = 0; i < field.length; i++) for (let j = left.length - 1; j >= 0; j--) {
            const a = field[i], b = left[j], v = [0, 1, 2].map((k) => b.c[k] - a.c[k]);
            if (dot(a.out, b.out) < 0.998 || Math.abs(dot(v, a.out)) > 0.2) continue;
            if (Math.abs(dot(v, a.u)) < (a.width + b.width) / 2 + gap && Math.abs(dot(v, a.w)) < (a.height + b.height) / 2 + gap) { field.push(b); left.splice(j, 1); }
        }
        const f = field[0], size = (ax, s) => { const x = field.flatMap((w) => [dot(w.c, ax) - w[s] / 2, dot(w.c, ax) + w[s] / 2]); return Math.max(...x) - Math.min(...x); };
        const along = size(f.u, 'width') >= size(f.w, 'height') ? [f.u, 'width'] : [f.w, 'height'];
        let motors = 0, sum = 0;
        for (const c of columns(field, along[0], (w) => w[along[1]])) {
            const area = c.panes.reduce((s, w) => s + w.width * w.height, 0);
            if (area > limit * 1.02) { motors += Math.ceil(area / limit - 0.02) + (sum ? 1 : 0); sum = 0; } // too long for one motor: from both ends
            else if (sum + area > limit * 1.02) { motors++; sum = area; } else sum += area;
        }
        if (sum) motors++;
        const area = field.reduce((s, w) => s + w.width * w.height, 0);
        out.push({ panes: field, key: Math.min(...field.map((w) => w.id)), storey: f.storey, area, length: size(f.u, 'width'), width: size(f.w, 'height'), motors: Math.max(1, motors) });
    }
    return out.sort((a, b) => b.area - a.area || a.key - b.key);
}

export const motorCount = (prods) => prods.reduce((s, p) => s + p.motors, 0);

/** MoCo 4AC WM: rounded up per storey, 10 % reserve on the whole building. */
export function mocoCount(prods) {
    const n = new Map();
    prods.forEach((p) => n.set(p.storey, (n.get(p.storey) || 0) + p.motors));
    const sum = [...n.values()].reduce((s, x) => s + Math.ceil(x / 4), 0);
    return Math.ceil(sum * 11 / 10);
}

/**
 * Helper volumes ("gross floor area") and loose objects drawn on the glass are
 * no obstacle: a proxy within 0.3 m in front of three or more windows is let
 * through. So is a roller shutter or blind drawn as a window without glass in
 * front of a window: it is the product to be controlled. Returns the element indexes.
 */
export function wrappers(model, occ, bvh, windows) {
    const near = new Map(), shutters = new Set(), blank = [];
    model.elements.forEach((x, e) => {
        if (x.type !== 'WINDOW' || !x.parts.length || x.parts.some(GLASS)) return;
        const p = fitPane(model.positions, model.index, x.parts);
        if (p) blank.push({ ...p, id: x.id, e });
    });
    for (const w of windows) {
        const seen = new Set(), o = [0, 1, 2].map((k) => w.c[k] + w.out[k] * 0.005);
        bvh.blocked(o, w.out, (t, h) => { const e = occ.owner[t]; if (h < 0.3 && model.elements[e].type === 'BUILDINGELEMENTPROXY') seen.add(e); return true; });
        for (const p of blank) {
            const d = [0, 1, 2].map((k) => p.c[k] - w.c[k]);
            if (p.id !== w.id && Math.abs(dot(d, w.out)) < 0.6 && Math.abs(dot(d, w.u)) < w.width / 2 && Math.abs(dot(d, w.w)) < w.height / 2 + 0.3) shutters.add(p.e);
        }
        for (const e of seen) near.set(e, (near.get(e) || 0) + 1);
    }
    const drop = new Set([...near].filter(([, n]) => n > 2).map(([e]) => e).concat([...shutters]));
    for (let t = 0; t < occ.owner.length; t++) if (drop.has(occ.owner[t])) occ.glass[t] = 1;
    return [...drop];
}

/**
 * Depth of the reveal: from the glass to the outermost wall face right in front
 * of it (walls are solid in the model, so the ray crosses every layer).
 * sure = false where the model has no glass and its place had to be assumed.
 */
export function reveals(model, occ, bvh, windows) {
    for (const w of windows) {
        // Beside the window as well: some walls come with the hole already cut.
        const at = [[0, 0], [w.width / 2 + 0.2, 0], [-w.width / 2 - 0.2, 0], [0, w.height / 2 + 0.2], [0, -w.height / 2 - 0.2]];
        const d = at.map(([x, y]) => {
            let far = 0;
            const o = [0, 1, 2].map((k) => w.c[k] + w.u[k] * x + w.w[k] * y + w.out[k] * 0.001);
            bvh.blocked(o, w.out, (t, h) => { if (h < 0.8 && h > far && !occ.glass[t] && /^(WALL|COVERING)/.test(model.elements[occ.owner[t]].type)) far = h; return true; });
            return far;
        }).filter((x) => x > 0.01).sort((p, q) => p - q);
        w.reveal = d.length > 1 ? d[(d.length - 1) >> 1] : 0;
        w.sure = w.kind !== 'opening' && w.kind !== 'window-no-glass';
    }
}

/**
 * Storeys drawn without an outer wall (unfinished models, facade kept in
 * another file). Seen from outside, the first wall or glass should stand near
 * the edge of the floor slab. Returns [{ name, open }] with the open share of
 * the outline, for storeys where nearly all of it is open (96 % in a model without its facade, up to 77 % in a complete stepped building).
 * A single one is a roof or a plant room, not a missing facade.
 */
export function openStoreys(levels, bvh, box) {
    const cx = (box[0] + box[3]) / 2, cy = (box[1] + box[4]) / 2, R = Math.hypot(box[3] - box[0], box[4] - box[1]) / 2 + 5, out = [];
    levels.slice(0, -1).forEach((l, n) => {
        if (levels[n + 1].z - l.z < 2.2) return;
        let open = 0, all = 0;
        for (let a = 0; a < 24; a++) for (let s = -4; s < 5; s++) {
            const t = a * Math.PI / 12, d = [-Math.cos(t), -Math.sin(t), 0], x = s * R / 6;
            const from = (z) => [cx - d[0] * R - d[1] * x, cy - d[1] * R + d[0] * x, z];
            const slab = Math.min(...[0.05, 0.15, 0.3].map((h) => bvh.nearest(from(l.z - h), d)));
            if (slab === Infinity) continue;
            all++;
            // Several heights: a rail or a beam is not a wall.
            const wall = [0.7, 1.3, 1.9].map((h) => bvh.nearest(from(l.z + h), d)).sort((p, q) => p - q)[1];
            if (wall - slab > 2) open++;
        }
        if (all > 20 && open / all > 0.85) out.push({ name: l.name, open: +(open / all).toFixed(2) });
    });
    return out.length > 1 ? out : [];
}

/**
 * Generic objects (IfcBuildingElementProxy) can be anything. By geometry:
 *   'volume'  a massive body of more than 100 m3 around windows of the building -
 *             gross floor area, no obstacle (one beside it is a neighbour and shades)
 *   'ground'  stands on the ground: pergola, tree, car - shades only on request
 *   'part'    above the ground: ledge, canopy, awning structure - part of the building
 * ground = lowest sill on the lowest storey with a few outside windows or doors.
 */
export function classifyProxies(model, windows, levels) {
    const { elements, positions: P, index: I } = model, kind = new Map();
    const low = levels.find((l) => windows.filter((w) => w.storey === l.name && !w.roof).length > 2) || levels[0];
    const sills = windows.filter((w) => w.storey === low.name && !w.roof).map((w) => w.c[2] - w.height / 2), ground = sills.length ? Math.min(...sills) : low.z;
    const around = (b) => windows.some((w) => w.c.every((v, i) => v > b[i] - 0.1 && v < b[i + 3] + 0.1));
    elements.forEach((e, k) => {
        if (e.type !== 'BUILDINGELEMENTPROXY' || !e.parts.length) return;
        let vol = 0;
        const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], o = I[e.parts[0][0]] * 3;
        for (const [f, n] of e.parts) for (let i = f; i < f + n; i += 3) {
            const [p, q, r] = [0, 1, 2].map((j) => { const x = I[i + j] * 3; for (let c = 0; c < 3; c++) { const v = P[x + c]; if (v < b[c]) b[c] = v; if (v > b[c + 3]) b[c + 3] = v; } return [P[x] - P[o], P[x + 1] - P[o + 1], P[x + 2] - P[o + 2]]; });
            vol += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
        }
        kind.set(k, Math.abs(vol) > 100 && Math.min(b[3] - b[0], b[4] - b[1], b[5] - b[2]) > 1.8 && around(b) ? 'volume' : b[2] < ground + 1 ? 'ground' : 'part');
    });
    return kind;
}
