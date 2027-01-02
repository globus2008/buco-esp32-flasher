/**
 * Building model - from the elements read by ifc-read.js to the list of
 * windows with everything the page shows about them. Pure, no DOM.
 */
import { candidates, occluders, findOutside, dedupe, wrappers, reveals, openStoreys, findBays, classifyProxies, storeyLevels, storeyOf } from './windows.js';
import { findRooms } from './rooms.js';
import { buildBvh } from './bvh.js';
import { locate } from './georef.js';

export function analyseModel(model) {
    const t = Date.now();
    const geo = locate(model.meta);
    const occ = occluders(model);
    const c = buildBvh(model.positions, occ.index);
    const tb = Date.now() - t;
    const cand = findOutside(candidates(model), c.nearest);
    const windows = dedupe(cand.filter((x) => x.side));
    const ignored = wrappers(model, occ, c, windows).map((e) => model.elements[e].name);
    const dz = (model.meta.site ? model.meta.site.origin[2] * model.meta.scale : 0) + model.meta.coordination[13];
    const rooms = findRooms(model, windows, c.nearest, dz);
    reveals(model, occ, c, windows);
    const levels = storeyLevels(model.meta.storeys, model.elements, dz);
    // Outline from walls and floors only: terrain and trees reach further.
    const box = [1e9, 1e9, 0, -1e9, -1e9, 0];
    model.elements.forEach((e) => { if (/^(WALL|SLAB)/.test(e.type)) for (const [f, n] of e.parts) for (let i = f; i < f + n; i++) for (let k = 0; k < 2; k++) { const v = model.positions[model.index[i] * 3 + k]; if (v < box[k]) box[k] = v; if (v > box[k + 3]) box[k + 3] = v; } });
    const open = openStoreys(levels, c, box);
    for (const w of windows) {
        w.storey = storeyOf(levels, w.c[2]);
        w.az = w.roof ? null : (Math.atan2(w.out[0], w.out[1]) * 180 / Math.PI + geo.north + 720) % 360;
    }
    findBays(model, occ, c, windows);
    const proxies = classifyProxies(model, windows, levels);
    for (let t = 0; t < occ.owner.length; t++) if (proxies.get(occ.owner[t]) === 'volume') occ.glass[t] = 1;
    return { proxies, geo, occ, bvh: c, cand, windows, levels, ignored, rooms, open, ms: [tb, Date.now() - t] };
}
