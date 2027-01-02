/**
 * Building model - reads and analyses one IFC file away from the page.
 *   in:  { file }
 *   out: { step, part } while working, then { result } and { cast } or { error: key }
 *        cast = what the sky workers need to calculate shadows (sky-worker.js)
 * The file never leaves the browser.
 */
import * as WebIFC from './vendor/web-ifc-api.js';
import { readIfc } from './ifc-read.js';
import { analyseModel } from './analyse.js';
import { buildShell } from './shell.js';
import { geoOf } from './georef.js';
import { roomKey } from './rooms.js';
import { castersOnly } from './shade.js';
import { fitPane } from './windows.js';

const text = (b) => String.fromCharCode(...b);
const round = (a) => a.map((x) => +x.toFixed(3));

/** Everything that casts shadow, with the vertices renumbered: a small part of the model. */
function shadowScene(model, r) {
    const { elements, positions: P, index: I } = model, at = new Map(elements.map((e, i) => [e.id, i])), openings = [];
    for (const e of elements) if (e.type === 'OPENINGELEMENT' && e.parts.length && at.has(e.host)) {
        const k = at.get(e.host), p = fitPane(P, I, e.parts, /^(WALL|COVERING)/.test(elements[k].type));
        if (p) openings.push([k, p]);
    }
    const cast = castersOnly(r.occ), map = new Int32Array(P.length / 3).fill(-1), index = new Uint32Array(cast.index.length), pos = [];
    cast.index.forEach((v, i) => { if (map[v] < 0) { map[v] = pos.length / 3; pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); } index[i] = map[v]; });
    const names = new Map(), group = Int32Array.from(elements, (e) => { if (!e.parent) return 0; if (!names.has(e.parent)) names.set(e.parent, names.size + 1); return names.get(e.parent); });
    // A window whose glass had to be guessed is seen from the wall face; its reveal is added later and can be changed.
    const wins = r.windows.map((w) => ({ c: w.c, u: w.u, w: w.w, out: w.out, width: w.width, height: w.height, own: at.get(w.id), group: w.group ? names.get(w.group) || -1 : 0, shift: w.sure ? 0 : w.reveal }));
    return { pos: Float32Array.from(pos), index, owner: cast.owner, openings, group, wins, loose: [...r.proxies].filter(([, k]) => k === 'ground').map(([i]) => i), names: elements.map((e) => e.name) };
}

onmessage = async ({ data }) => {
    const step = (name, part = 0) => postMessage({ step: name, part });
    try {
        step('sFile');
        const head = new Uint8Array(await data.file.slice(0, 64).arrayBuffer());
        // Revit files and zipped IFC start with a signature of their own.
        if (head[0] === 0xD0 && head[1] === 0xCF) throw new Error('eFormat');
        if (!/ISO-10303-21/.test(text(head))) throw new Error('eFormat');
        const bytes = new Uint8Array(await data.file.arrayBuffer());
        step('sOpen');
        const api = new WebIFC.IfcAPI();
        api.SetWasmPath(new URL('./vendor/', import.meta.url).href, true);
        await api.Init(undefined, true);
        api.SetLogLevel(WebIFC.LogLevel.LOG_LEVEL_OFF);
        const model = readIfc(api, WebIFC, bytes, () => {}, (p) => step('sShape', p));
        step('sWindows');
        const r = analyseModel(model);
        if (!r.windows.length) throw new Error('eNoWindows');
        step('sDraw');
        const shell = buildShell(model, r.bvh, r.proxies);
        const lo = [1e9, 1e9], hi = [-1e9, -1e9];
        for (const w of r.windows) for (let k = 0; k < 2; k++) { lo[k] = Math.min(lo[k], w.c[k]); hi[k] = Math.max(hi[k], w.c[k]); }
        const centre = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
        const wins = r.windows.map((w) => ({
            id: w.id, kind: w.kind, type: w.type, group: w.group, bay: w.bay, storey: w.storey, roof: w.roof, door: w.door,
            stairs: w.use.stairs, toilet: w.use.toilet, room: w.use.room ? roomKey(w.use.room) : '', reveal: +w.reveal.toFixed(2), sure: w.sure,
            c: round(w.c), u: round(w.u), w: round(w.w), n: round(w.n), out: round(w.out), width: +w.width.toFixed(3), height: +w.height.toFixed(3),
        }));
        const result = {
            wins, levels: r.levels.map((l) => l.name), open: r.open.map((o) => o.name), usable: r.rooms.usable, fixtures: Object.keys(r.rooms.fixtures).length > 0,
            place: { at: geoOf(model.meta, r.geo, ...centre), north: r.geo.north, source: r.geo.source, sure: r.geo.sure }, centre, shell,
        };
        const cast = shadowScene(model, r);
        postMessage({ result }, [shell.points.buffer, shell.edges.buffer, shell.tris.buffer]);
        postMessage({ cast }, [cast.pos.buffer, cast.index.buffer, cast.owner.buffer]);
    } catch (e) {
        console.warn(e);
        const m = String(e && e.message);
        postMessage({ error: /^e[A-Z]/.test(m) ? m : /memory|alloc|Array buffer|RangeError/i.test(m + e) ? 'eMemory' : 'eRead' });
    }
};
