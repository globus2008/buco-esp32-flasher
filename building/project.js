/**
 * Building model - the work saved to a small file, so the IFC model need not be
 * read again: gzip of [length of the header, 4 bytes][header JSON][arrays]:
 * points, edges, triangles of the drawing, objects on the ground, sky tables.
 */
const FORMAT = 'buco-building';
export const VERSION = 2; // 1 = without shadows

const plain = (k, v) => (v instanceof Map ? { $map: [...v] } : v instanceof Set ? { $set: [...v] } : v);
const rich = (k, v) => (v && v.$map ? new Map(v.$map) : v && v.$set ? new Set(v.$set) : v);

/** work = { name, data, sel, confirmed, zones, sun, sky: { t: [Uint8Array], t2: Map(i -> Uint8Array), loose, names } | null } */
export async function saveProject({ name, data, sel, confirmed, sun, sky, zones = null }) {
    const { points, edges, tris } = data.shell, t2 = sky ? [...sky.t2] : [];
    const head = new TextEncoder().encode(JSON.stringify({
        format: FORMAT, version: VERSION, name, confirmed, sel, sun, zones, data: { ...data, shell: [points.length, edges.length, tris.length] },
        sky: sky && { n: sky.t.length, size: sky.t[0].length, t2: t2.map(([i]) => i), loose: sky.loose.length, names: sky.names },
    }, plain));
    // The arrays must start at a multiple of four bytes.
    const pad = new Uint8Array((4 - (head.length % 4)) % 4).fill(32);
    const blob = new Blob([Uint32Array.of(head.length + pad.length), head, pad, points, edges, tris, ...(sky ? [sky.loose, ...sky.t, ...t2.map(([, t]) => t)] : [])]);
    return new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

export async function isProject(file) {
    const b = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    return b[0] === 0x1F && b[1] === 0x8B;
}

export async function openProject(file) {
    let h, buf, at;
    try {
        buf = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        const n = new Uint32Array(buf, 0, 1)[0];
        h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)), rich);
        at = 4 + n;
    } catch (e) { throw new Error('eProject'); }
    if (h.format !== FORMAT || !(h.version <= VERSION)) throw new Error(h.version > VERSION ? 'eNewer' : 'eProject');
    const take = (T, n) => { const a = new T(buf, at, n); at += n * T.BYTES_PER_ELEMENT; return a; };
    try {
        const [p, e, t] = h.data.shell, shell = { points: take(Float32Array, p), edges: take(Uint32Array, e), tris: take(Uint32Array, t) };
        let { sel, sky = null } = h;
        if (h.version === 1) sel = { ...sel, off: Object.fromEntries(Object.entries(sel.off).map(([k, v]) => [k, new Set(v)])), over: new Map(sel.over), motors: new Map(sel.motors) };
        if (sky) {
            const s = sky, loose = take(Float32Array, s.loose), tables = Array.from({ length: s.n }, () => take(Uint8Array, s.size));
            sky = { t: tables, t2: new Map(s.t2.map((i) => [i, take(Uint8Array, s.size)])), loose, names: s.names };
        }
        if (at !== buf.byteLength) throw new Error();
        return { name: h.name, data: { ...h.data, shell }, sel, confirmed: !!h.confirmed, sun: h.sun || null, sky, zones: h.zones || null };
    } catch (e) { throw new Error('eProject'); }
}
