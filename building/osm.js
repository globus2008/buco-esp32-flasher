/**
 * Building model - buildings around from OpenStreetMap (Overpass API). Only the
 * position is sent. Heights are often missing; then they are estimated and marked.
 */
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
export const RADIUS = 400;

const metres = (v) => { const m = String(v || '').replace(',', '.').match(/^\s*(\d+(?:\.\d+)?)\s*(ft|')?/); return m ? m[1] * (m[2] ? 0.3048 : 1) : 0; };

/** Joins the outer ways of a relation into closed rings. */
function rings(ways) {
    const left = ways.map((w) => w.slice()), out = [], same = (a, b) => a[0] === b[0] && a[1] === b[1];
    while (left.length) {
        const r = left.pop();
        for (let go = true; go && !same(r[0], r[r.length - 1]);) {
            go = false;
            for (let i = 0; i < left.length; i++) {
                const w = left[i], e = r[r.length - 1];
                if (same(w[0], e) || same(w[w.length - 1], e)) { r.push(...(same(w[0], e) ? w : w.slice().reverse()).slice(1)); left.splice(i, 1); go = true; break; }
            }
        }
        if (r.length > 3 && same(r[0], r[r.length - 1])) out.push(r.slice(0, -1));
    }
    return out;
}

/** Answer of Overpass -> [{ id, ring: [[lat, lon]], height, from: 'height' | 'levels' | 'guess', name, use }] */
export function parseBuildings(json) {
    const out = [];
    for (const e of json.elements || []) {
        const t = e.tags || {}, line = (g) => g.filter(Boolean).map((p) => [p.lat, p.lon]);
        if (!t.building || t.building === 'no' || t.location === 'underground') continue;
        const list = e.type === 'relation' ? rings((e.members || []).filter((m) => m.role !== 'inner' && m.geometry).map((m) => line(m.geometry))) : (e.geometry ? rings([line(e.geometry)]) : []);
        list.forEach((ring, k) => {
            const kx = 111320 * Math.cos(ring[0][0] * Math.PI / 180);
            let area = 0;
            ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; area += (p[1] - ring[0][1]) * (q[0] - ring[0][0]) - (q[1] - ring[0][1]) * (p[0] - ring[0][0]); });
            area = Math.abs(area) / 2 * kx * 111200;
            const levels = parseFloat(t['building:levels']) || 0, h = metres(t.height || t['building:height']);
            const guess = area < 60 || /^(garages?|shed|carport|roof|hut|kiosk)$/.test(t.building) ? 3 : area < 250 ? 8 : 12;
            const height = h || (levels ? levels * 3.2 + (parseFloat(t['roof:levels']) || 0) * 2.5 + 1 : guess);
            out.push({ id: `${e.type[0]}${e.id}${k ? '.' + k : ''}`, ring, height: Math.round(height * 2) / 2, from: h ? 'height' : levels ? 'levels' : 'guess', name: t.name || t['addr:housenumber'] && [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ') || '', use: true });
        });
    }
    return out;
}

export async function fetchBuildings([lat, lon]) {
    const at = `around:${RADIUS},${lat.toFixed(5)},${lon.toFixed(5)}`, q = `[out:json][timeout:25];(way["building"](${at});relation["building"](${at}););out tags geom;`;
    let error;
    for (const url of SERVERS) {
        try {
            const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(30000) });
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return parseBuildings(await r.json());
        } catch (e) { error = e; }
    }
    throw error;
}
