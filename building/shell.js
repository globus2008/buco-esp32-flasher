/**
 * Building model - the outer shell for drawing: elements that see the sky from
 * some of their faces, with the edges where faces meet at an angle.
 *   { points: Float32Array xyz, edges: Uint32Array pairs, tris: Uint32Array triples }
 */
const DIRS = [[0, 0, 1], [0.7, 0, 0.7], [-0.7, 0, 0.7], [0, 0.7, 0.7], [0, -0.7, 0.7], [0.9, 0.3, 0.2], [-0.9, -0.3, 0.2], [0.3, -0.9, 0.2], [-0.3, 0.9, 0.2]];
const DRAWN = /^(WALL|WALLSTANDARDCASE|SLAB|ROOF|COLUMN)$/;

export function buildShell(model, bvh, proxies) {
    const { elements, positions: P, index: I } = model;
    const face = (i) => {
        const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3];
        const u = [0, 1, 2].map((j) => P[b + j] - P[a + j]), v = [0, 1, 2].map((j) => P[c + j] - P[a + j]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        return { n, l: Math.hypot(...n), m: [0, 1, 2].map((j) => (P[a + j] + P[b + j] + P[c + j]) / 3) };
    };
    const seen = (e) => {
        const count = e.parts.reduce((s, p) => s + p[1] / 3, 0), step = Math.max(1, Math.floor(count / 16));
        let k = 0;
        for (const [f, n] of e.parts) for (let i = f; i < f + n; i += 3) {
            if (k++ % step) continue;
            const t = face(i);
            if (t.l < 1e-9) continue;
            for (const s of [1, -1]) {
                const o = t.m.map((x, j) => x + s * t.n[j] / t.l * 0.03);
                for (const d of DIRS) if (s * (d[0] * t.n[0] + d[1] * t.n[1] + d[2] * t.n[2]) / t.l > 0.2 && bvh.nearest(o, d) === Infinity) return true;
            }
        }
        return false;
    };
    const seg = [], tri = [];
    elements.forEach((e, at) => {
        // Parts of the building drawn as generic objects cast shadow, so they are shown.
        if (!e.parts.length || !(DRAWN.test(e.type) || proxies.get(at) === 'part')) return;
        if (e.parts.reduce((s, p) => s + p[1], 0) > 20000 || !seen(e)) return;
        const V = new Map(), E = new Map();
        const id = (i) => { const k = [0, 1, 2].map((j) => Math.round(P[i * 3 + j] * 200)).join(); if (!V.has(k)) V.set(k, i); return V.get(k); };
        for (const [f, n] of e.parts) for (let i = f; i < f + n; i += 3) {
            const { n: N, l } = face(i);
            if (l < 1e-7) continue;
            const q = [id(I[i]), id(I[i + 1]), id(I[i + 2])];
            tri.push(q[0], q[1], q[2]);
            for (const [x, y] of [[0, 1], [1, 2], [2, 0]]) {
                const a = Math.min(q[x], q[y]), b = Math.max(q[x], q[y]), k = a + '_' + b, o = E.get(k);
                if (o) { o.d = Math.min(o.d, Math.abs(o.n[0] * N[0] + o.n[1] * N[1] + o.n[2] * N[2]) / l); o.c++; } else E.set(k, { a, b, n: N.map((t) => t / l), d: 1, c: 1 });
            }
        }
        for (const o of E.values()) if (o.c === 1 || o.d < 0.9) seg.push(o.a, o.b);
    });
    const used = new Map(), pts = [];
    const re = (i) => { let k = used.get(i); if (k === undefined) { k = pts.length / 3; used.set(i, k); pts.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); } return k; };
    const edges = Uint32Array.from(seg, re), tris = Uint32Array.from(tri, re);
    return { points: Float32Array.from(pts), edges, tris };
}
