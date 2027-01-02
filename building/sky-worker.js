/**
 * Building model - one of several workers that look from every window at the sky.
 *   in:  { cast, part, of }   out: { i, t, t2, met } per window, { done } at the end
 * t2 = the table when objects standing on the ground cast shadow too; only where it differs.
 */
import { buildBvh } from './bvh.js';
import { makeShader } from './shade.js';

onmessage = ({ data: { cast, part, of } }) => {
    const openings = new Map(), loose = new Set(cast.loose);
    for (const [k, p] of cast.openings) { if (!openings.has(k)) openings.set(k, []); openings.get(k).push(p); }
    const sh = makeShader({ bvh: buildBvh(cast.pos, cast.index), owner: cast.owner, openings, groupOf: (i) => cast.group[i], isLoose: (i) => loose.has(i) });
    for (let i = part; i < cast.wins.length; i += of) {
        const w = cast.wins[i], t = sh.windowSky(w), met = [...sh.met];
        let t2 = null;
        if (met.length) { t2 = sh.windowSky(w, { loose: true }); if (t2.every((v, k) => Math.abs(v - t[k]) < 10)) t2 = null; }
        postMessage({ i, t, t2, met: t2 ? met : [] });
    }
    postMessage({ done: true });
};
