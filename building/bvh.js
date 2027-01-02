/**
 * Building model - bounding volume tree over triangles, typed arrays only.
 *   nearest(o, d)            distance to the first triangle, or Infinity
 *   blocked(o, d, passes)    true when any triangle is hit; passes(triangle, t)
 *                            may let the ray through (openings, own frame)
 */
const LEAF = 4, BINS = 12;

export function buildBvh(pos, index) {
    const n = index.length / 3, V = new Float32Array(n * 9), cen = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
        const a = pos[index[i * 3] * 3 + k], b = pos[index[i * 3 + 1] * 3 + k], c = pos[index[i * 3 + 2] * 3 + k];
        V[i * 9 + k] = a; V[i * 9 + 3 + k] = b; V[i * 9 + 6 + k] = c;
        cen[i * 3 + k] = (Math.min(a, b, c) + Math.max(a, b, c)) / 2;
    }
    const ord = Uint32Array.from({ length: n }, (_, i) => i);
    const box = new Float32Array(n * 2 * 6 + 12), left = new Int32Array(n * 2 + 2), cnt = new Int32Array(n * 2 + 2);
    let nodes = 1;
    const fit = (q, s, e) => {
        const o = q * 6;
        box[o] = box[o + 1] = box[o + 2] = Infinity; box[o + 3] = box[o + 4] = box[o + 5] = -Infinity;
        for (let i = s; i < e; i++) { const t = ord[i] * 9; for (let j = 0; j < 9; j++) { const k = j % 3, x = V[t + j]; if (x < box[o + k]) box[o + k] = x; if (x > box[o + 3 + k]) box[o + 3 + k] = x; } }
        for (let k = 0; k < 3; k++) { box[o + k] -= 1e-4; box[o + 3 + k] += 1e-4; }
    };
    const stack = [[0, 0, n]];
    fit(0, 0, n);
    const bb = new Float64Array(BINS * 6), bc = new Int32Array(BINS), ra = new Float64Array(BINS);
    const area = (b, o) => { const x = b[o + 3] - b[o], y = b[o + 4] - b[o + 1], z = b[o + 5] - b[o + 2]; return x < 0 ? 0 : x * y + y * z + z * x; };
    while (stack.length) {
        const [q, s, e] = stack.pop();
        left[q] = s; cnt[q] = e - s;
        if (e - s <= LEAF) continue;
        const lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30];
        for (let i = s; i < e; i++) for (let k = 0; k < 3; k++) { const c = cen[ord[i] * 3 + k]; if (c < lo[k]) lo[k] = c; if (c > hi[k]) hi[k] = c; }
        let ax = 0;
        for (let k = 1; k < 3; k++) if (hi[k] - lo[k] > hi[ax] - lo[ax]) ax = k;
        const w = hi[ax] - lo[ax];
        if (w < 1e-6) continue;
        bc.fill(0);
        for (let b = 0; b < BINS; b++) for (let k = 0; k < 3; k++) { bb[b * 6 + k] = Infinity; bb[b * 6 + 3 + k] = -Infinity; }
        const bin = (t) => Math.min(BINS - 1, Math.floor((cen[t * 3 + ax] - lo[ax]) / w * BINS));
        for (let i = s; i < e; i++) { const t = ord[i], b = bin(t); bc[b]++; for (let j = 0; j < 9; j++) { const k = j % 3, x = V[t * 9 + j]; if (x < bb[b * 6 + k]) bb[b * 6 + k] = x; if (x > bb[b * 6 + 3 + k]) bb[b * 6 + 3 + k] = x; } }
        const acc = [1e30, 1e30, 1e30, -1e30, -1e30, -1e30];
        const join = (b) => { for (let k = 0; k < 3; k++) { acc[k] = Math.min(acc[k], bb[b * 6 + k]); acc[3 + k] = Math.max(acc[3 + k], bb[b * 6 + 3 + k]); } };
        let c = 0;
        for (let b = BINS - 1; b > 0; b--) { join(b); c += bc[b]; ra[b] = area(acc, 0) * c; }
        acc.fill(1e30, 0, 3); acc.fill(-1e30, 3); c = 0;
        let best = Infinity, cut = 0;
        for (let b = 0; b < BINS - 1; b++) { join(b); c += bc[b]; const v = area(acc, 0) * c + ra[b + 1]; if (c && c < e - s && v < best) { best = v; cut = b; } }
        let i = s, j = e - 1;
        while (i <= j) { if (bin(ord[i]) <= cut) i++; else { const t = ord[i]; ord[i] = ord[j]; ord[j--] = t; } }
        if (i === s || i === e) i = (s + e) >> 1;
        const l = nodes; nodes += 2;
        fit(l, s, i); fit(l + 1, i, e);
        left[q] = l; cnt[q] = 0;
        stack.push([l, s, i], [l + 1, i, e]);
    }
    const T = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) T.set(V.subarray(ord[i] * 9, ord[i] * 9 + 9), i * 9);
    const st = new Int32Array(128);
    // Neighbouring sun rays are mostly stopped by the same triangle: try it first.
    let last = -1;
    const single = (t, o, d) => {
        const ax = T[t], ay = T[t + 1], az = T[t + 2], e1x = T[t + 3] - ax, e1y = T[t + 4] - ay, e1z = T[t + 5] - az, e2x = T[t + 6] - ax, e2y = T[t + 7] - ay, e2z = T[t + 8] - az;
        const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) return -1;
        const inv = 1 / det, tx = o[0] - ax, ty = o[1] - ay, tz = o[2] - az, u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) return -1;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
        return v < 0 || u + v > 1 ? -1 : (e2x * qx + e2y * qy + e2z * qz) * inv;
    };
    const run = (o, d, passes) => {
        const ox = o[0], oy = o[1], oz = o[2], dx = d[0], dy = d[1], dz = d[2], ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
        let sp = 0, near = Infinity;
        st[sp++] = 0;
        while (sp) {
            const q = st[--sp], b = q * 6;
            const x0 = (box[b] - ox) * ix, x1 = (box[b + 3] - ox) * ix, y0 = (box[b + 1] - oy) * iy, y1 = (box[b + 4] - oy) * iy, z0 = (box[b + 2] - oz) * iz, z1 = (box[b + 5] - oz) * iz;
            const a = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), c = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
            if (!(c >= Math.max(a, 0)) || a > near) continue;
            if (!cnt[q]) { st[sp++] = left[q]; st[sp++] = left[q] + 1; continue; }
            for (let i = left[q], e = i + cnt[q]; i < e; i++) {
                const t = i * 9, ax = T[t], ay = T[t + 1], az = T[t + 2];
                const e1x = T[t + 3] - ax, e1y = T[t + 4] - ay, e1z = T[t + 5] - az, e2x = T[t + 6] - ax, e2y = T[t + 7] - ay, e2z = T[t + 8] - az;
                const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
                if (det > -1e-12 && det < 1e-12) continue;
                const inv = 1 / det, tx = ox - ax, ty = oy - ay, tz = oz - az, u = (tx * px + ty * py + tz * pz) * inv;
                if (u < -1e-6 || u > 1.000001) continue;
                const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (dx * qx + dy * qy + dz * qz) * inv;
                if (v < -1e-6 || u + v > 1.000001) continue;
                const h = (e2x * qx + e2y * qy + e2z * qz) * inv;
                if (h < 1e-4 || h >= near) continue;
                if (!passes) near = h; else if (!passes(ord[i], h)) { last = i; return h; }
            }
        }
        return near;
    };
    return { nearest: (o, d) => run(o, d, null), blocked: (o, d, passes) => {
        if (last >= 0) { const h = single(last * 9, o, d); if (h > 1e-4 && !passes(ord[last], h)) return true; }
        return run(o, d, passes) !== Infinity;
    }, nodes };
}
