/**
 * Building model - the part of the page about sun and shadow: workers that look
 * at the sky, day and time, buildings around. Used by ui.js.
 */
import { sunAt } from './georef.js';
import { litShare, sunTimes, horizons, markOwn, groundOf, toModel } from './sun.js';
import { fetchBuildings } from './osm.js';
import { sunSamples, sunBits } from './zones.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const YEAR = new Date().getFullYear(), LIST = 40;
const dayOf = (d) => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(YEAR, 0, 0)) / 864e5);
const dateOf = (day) => new Date(YEAR, 0, day, 12);
const zone = (day) => -dateOf(day).getTimezoneOffset(); // minutes from UTC to the clock of this computer

export const freshSun = () => ({ limit: 0.1, loose: false, reveals: new Map(), around: null, day: dayOf(new Date()), min: 720 });

export function createSun({ $, t, work, view, counted, changed }) {
    let workers = [], part = 0, note = '', H = null, most = null, ground = 0, timer = 0, picked = -1, group = null, shot = null, bits = [], samples = null, chosen = -1, busy = false;
    const lang = () => document.documentElement.lang || 'en';

    // ----- sky tables
    function stop() { workers.forEach((w) => w.terminate()); workers = []; clearInterval(timer); timer = 0; }
    function reset() { stop(); part = 0; note = ''; H = null; picked = chosen = -1; busy = false; group = null; fresh(); }
    /** Forgets what was calculated for the old position, heights or limit. */
    function fresh() { bits = []; samples = null; shot = null; }
    function start(cast) {
        // Every worker holds its own copy of the building.
        const n = Math.min(cast.wins.length, 6, Math.max(1, (navigator.hardwareConcurrency || 4) - 1), (navigator.deviceMemory || 8) < 8 ? 2 : 6);
        const tables = new Array(cast.wins.length), t2 = new Map(), met = new Set(), mine = work();
        let left = n, got = 0;
        workers = Array.from({ length: n }, (_, k) => {
            const w = new Worker(new URL('./sky-worker.js', import.meta.url), { type: 'module' });
            w.onerror = (e) => { e.preventDefault(); stop(); note = 'eShade'; draw(); };
            w.onmessage = ({ data: d }) => {
                if (!d.done) {
                    tables[d.i] = d.t;
                    if (d.t2) { t2.set(d.i, d.t2); d.met.forEach((e) => met.add(e)); }
                    part = ++got / cast.wins.length;
                    const p = $('[data-out=shade] div div');
                    if (p) p.style.width = part * 100 + '%';
                } else if (!--left) {
                    stop();
                    const tri = [];
                    cast.owner.forEach((e, q) => { if (met.has(e)) for (let v = 0; v < 3; v++) for (let c = 0; c < 3; c++) tri.push(cast.pos[cast.index[q * 3 + v] * 3 + c]); });
                    mine.sky = { t: tables, t2, loose: Float32Array.from(tri), names: [...new Set([...met].map((e) => cast.names[e].replace(/:\d+$/, '').split(':').pop()))] };
                    fresh();
                    page();
                    changed(true);
                }
            };
            w.postMessage({ cast, part: k, of: n });
            return w;
        });
    }

    // ----- sun on a window
    const ready = () => !!(work().sky && work().data.place.at);
    const place = () => ({ at: work().data.place.at, north: work().sel.north, centre: work().data.centre });
    const depth = (w) => { const v = work().sun.reveals.get(w.type); return v === undefined ? w.reveal : v; };
    const table = (i) => { const { sky, sun } = work(); return sun.loose && sky.t2.has(i) ? sky.t2.get(i) : sky.t[i]; };
    const share = (i, az, el) => { const w = work().data.wins[i]; return litShare(w, table(i), az, el, { north: work().sel.north, reveal: w.sure ? null : depth(w), horizon: H && H[i] }); };
    const now = () => { const { sun } = work(), at = work().data.place.at; return sunAt(at[0], at[1], sun.day, sun.min - zone(sun.day)); };
    /** window -> does the sun get in at the chosen time? */
    function lit() {
        if (!ready()) return () => false;
        const [az, el] = now(), { limit } = work().sun;
        return (i) => share(i, az, el) >= limit;
    }
    function rebuild() {
        const { data, sun } = work();
        fresh();
        H = null;
        if (!data.place.at) { view.setAround([]); return; }
        ground = groundOf(data.wins);
        if (sun.around) ({ H, most } = horizons(data.wins, sun.around, place(), ground));
        boxes();
    }
    const boxes = () => view.setAround((work().sun.around || []).map((b, i) => ({ id: i, ring: b.ring.map((p) => toModel(p, place())), ground, height: b.height, use: b.use && !b.own, chosen: i === chosen })).filter((b) => b.use || b.chosen));

    // ----- drawing
    const clock = (m) => { const d = new Date(YEAR, 0, 1, 0, ((Math.round(m) % 1440) + 1440) % 1440); return d.toLocaleTimeString(lang(), { hour: '2-digit', minute: '2-digit' }); };
    function html() {
        return `<div class="bld-card"><h3>${esc(t('sun'))}</h3><div data-out="shade"></div></div>`;
    }
    function aroundHtml() {
        return `<div class="bld-card"><h3>${esc(t('around'))}</h3><p class="bld-h">${esc(t('hAround'))}</p><div data-out="around"></div></div>`;
    }
    /** The card with day and time; called after every change of the page or its state. */
    function page() {
        const box = $('[data-out=shade]'), { sky, sun, data } = work();
        if (!box) return;
        view.setLoose(sky ? sky.loose : null, sun.loose);
        if (note) box.innerHTML = `<div class="bld-err">${esc(t(note))}</div>`;
        else if (!sky) box.innerHTML = workers.length ? `<span role="status">${esc(t('sShade'))}</span><div class="bld-prog"><div style="width:${part * 100}%"></div></div>` : `<p class="bld-h">${esc(t('noSky'))}</p>`;
        else if (!data.place.at) box.innerHTML = `<p class="bld-h">${esc(t('noPlace'))}</p>`;
        else {
            const types = [...new Set(data.wins.filter((w) => !w.sure).map((w) => w.type))];
            box.innerHTML = `<div class="bld-time"><label><span>${esc(t('date'))}</span><input type="range" min="1" max="365" value="${sun.day}" data-sun="day"><b data-out="date"></b></label>
<label><span>${esc(t('time'))}</span><input type="range" min="0" max="1435" step="5" value="${sun.min}" data-sun="min"><b data-out="time"></b></label></div>
<div class="bld-bar"><button type="button" data-do="play">${esc(t('play'))}</button><span data-out="now" aria-live="polite"></span></div>
<div data-out="year" hidden><p data-out="times"></p><canvas width="730" height="144" class="bld-year" role="img" aria-label="${esc(t('year'))}"></canvas><div class="bld-months">${Array.from({ length: 12 }, (_, m) => `<span>${esc(new Date(YEAR, m, 1).toLocaleDateString(lang(), { month: 'narrow' }))}</span>`).join('')}</div><p class="bld-h">${esc(t('hYear'))}</p></div>
<p class="bld-h" data-out="ask">${esc(t('hPick'))}</p>
${sky.names.length ? `<label><input type="checkbox" data-sun="loose" ${sun.loose ? 'checked' : ''}><span>${esc(t('loose', { list: sky.names.slice(0, 6).join(', ') + (sky.names.length > 6 ? ' …' : '') }))}</span></label>` : ''}
<label><span>${esc(t('limit'))}</span><input type="number" min="1" max="90" value="${Math.round(sun.limit * 100)}" data-sun="limit"><b>%</b></label>
${types.length ? `<details data-sec="reveals"><summary>${esc(t('reveals'))}</summary><p class="bld-h">${esc(t('hReveals'))}</p><div class="bld-list">${types.map((x, i) => `<label><span>${esc(x)}</span><input type="number" min="0" max="2" step="0.01" value="${depth(data.wins.find((w) => w.type === x && !w.sure)).toFixed(2)}" data-reveal="${i}"><b>m</b></label>`).join('')}</div></details>` : ''}
<p class="bld-h">${esc(t('hSun'))}</p>`;
        }
        list();
        tick();
    }
    /** After a change of day or time. */
    function tick() {
        const { sun } = work(), el = $('[data-out=now]');
        if (!ready() || !el) { view.setSun(null); return; }
        const [az, up] = now(), a = (az - work().sel.north) * Math.PI / 180, e = up * Math.PI / 180;
        view.setSun(up > 0 ? [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)] : null);
        $('[data-out=date]').textContent = dateOf(sun.day).toLocaleDateString(lang(), { day: 'numeric', month: 'long' });
        $('[data-out=time]').textContent = clock(sun.min);
        const on = lit(), c = counted();
        let n = 0, all = 0;
        c.forEach((q, i) => { if (q) { all++; if (on(i)) n++; } });
        el.textContent = up > 0 ? t('sunNow', { n, all }) : t('night');
        chosenWindow();
    }
    function chosenWindow() {
        const who = group || (picked >= 0 ? [picked] : null), box = $('[data-out=year]');
        box.hidden = !who;
        $('[data-out=ask]').hidden = !!who;
        if (!who) return;
        const { sun } = work(), z = zone(sun.day), times = sunTimes((az, el) => { let m = 0; for (const i of who) { const v = share(i, az, el); if (v > m) m = v; if (m >= 1) break; } return m; }, work().data.place.at, sun.day, sun.limit).filter(([a, b]) => b - a >= 5);
        $('[data-out=times]').textContent = times.length ? t(group ? 'zoneIn' : 'sunIn', { list: times.map(([a, b]) => `${clock(a + z)}–${clock(b + z)}`).join(', ') }) : t(group ? 'zoneNo' : 'noSun');
        year(who);
    }
    /** Year of the chosen window or zone: days across, hours of the day down. Kept while only the day changes. */
    function year(who) {
        const cv = $('.bld-year'), g = cv.getContext('2d'), { sun } = work(), [lat, lon] = work().data.place.at;
        const im = shot && shot.key === who.join() ? shot.im : g.createImageData(730, 144);
        if (!shot || shot.im !== im) for (let d = 0; d < 365; d++) {
            const z = zone(d + 1);
            for (let m = 0; m < 144; m++) {
                const [az, el] = sunAt(lat, lon, d + 1, m * 10 + 5 - z), c = el < 0.5 ? [226, 232, 240] : who.some((i) => share(i, az, el) >= sun.limit) ? [250, 191, 5] : [148, 163, 184];
                for (let x = 0; x < 2; x++) im.data.set([...c, 255], (m * 730 + d * 2 + x) * 4);
            }
        }
        shot = { key: who.join(), im };
        g.putImageData(im, 0, 0);
        g.fillStyle = '#334155';
        g.font = '10px sans-serif';
        for (const h of [6, 12, 18]) { g.globalAlpha = 0.35; g.fillRect(0, h * 6, 730, 1); g.globalAlpha = 1; g.fillText(h + ':00', 2, h * 6 - 2); }
        g.fillStyle = '#dc2626';
        g.fillRect(sun.day * 2 - 2, 0, 1, 144);
    }

    // ----- buildings around
    function list() {
        const box = $('[data-out=around]'), { sun, confirmed, data } = work();
        if (!box) return;
        if (busy) { box.innerHTML = `<span role="status">${esc(t('loading'))}</span>`; return; }
        const button = `<button type="button" data-do="around" ${confirmed && data.place.at ? '' : 'disabled'}>${esc(t(sun.around ? 'bAgain' : 'bAround'))}</button>`;
        const wait = confirmed ? '' : `<p class="bld-h">${esc(t('confirmFirst'))}</p>`;
        if (!sun.around) { box.innerHTML = `${wait}${button}`; return; }
        const rows = sun.around.map((b, i) => ({ b, i, m: b.own ? 999 : most ? most[i] : 0 })).filter((r) => r.m >= 5 || !r.b.use || r.i === chosen).sort((a, b) => b.m - a.m || a.i - b.i).slice(0, LIST);
        const guess = rows.filter((r) => /^(levels|guess)$/.test(r.b.from) && r.b.use && !r.b.own).length;
        box.innerHTML = `<p>${esc(t('found', { n: sun.around.length, m: rows.length }))}</p>${guess ? `<div class="bld-warn">${esc(t('guessed', { n: guess }))}</div>` : ''}<div class="bld-list">${rows.map(({ b, i }, k) => `<label data-house="${i}" ${i === chosen ? 'class="on"' : ''}><input type="checkbox" data-around="use" ${b.use && !b.own ? 'checked' : ''}><span>${esc(b.name || t('house', { n: k + 1 }))} <small>${esc(where(b))}</small>${b.own ? ` <small>${esc(t('own'))}</small>` : b.from === 'height' ? '' : ` <small class="bld-guess">${esc(t(b.from === 'user' ? 'typed' : 'estimate'))}</small>`}</span><input type="number" data-around="height" min="1" max="400" step="0.5" value="${b.height}" aria-label="${esc(t('height'))}"><b>m</b></label>`).join('')}</div>${wait}${button}`;
    }
    /** "S 45 m": where a building stands, seen from the model. */
    function where(b) {
        const p = place(), pts = b.ring.map((q) => toModel(q, p)), [x, y] = [0, 1].map((k) => pts.reduce((s, q) => s + q[k], 0) / pts.length - p.centre[k]);
        return b.own ? '' : `${t('dirs').split(' ')[Math.round((((Math.atan2(x, y) * 180 / Math.PI + p.north) % 360) + 360) / 45) % 8]} ${Math.round(Math.hypot(x, y))} m`;
    }
    /** A click on a building in the 3D view. */
    function house(i) {
        chosen = i;
        boxes();
        list();
        const row = $(`[data-house="${i}"]`);
        if (row) row.querySelector('[data-around=height]').focus();
    }
    async function load() {
        const mine = work(), at = mine.data.place.at;
        busy = true;
        list();
        try {
            const got = await fetchBuildings(at);
            if (work() !== mine) return;
            // Heights typed by the user stay.
            const old = new Map((mine.sun.around || []).map((b) => [b.id, b]));
            for (const b of got) { const o = old.get(b.id); if (o) { b.use = o.use; if (o.from === 'user') { b.height = o.height; b.from = 'user'; } } }
            markOwn(got, mine.data.wins, place());
            mine.sun.around = got;
            chosen = -1;
        } catch (e) { console.warn(e); if (work() === mine) { busy = false; list(); $('[data-out=around]').insertAdjacentHTML('afterbegin', `<div class="bld-err" role="alert">${esc(t('eAround'))}</div>`); } return; }
        busy = false;
        all();
    }
    /** After a change of position, north or of the buildings around. */
    function all() { rebuild(); list(); changed(true); }

    function play() {
        const b = $('[data-do=play]');
        if (timer) { clearInterval(timer); timer = 0; b.textContent = t('play'); return; }
        b.textContent = t('pause');
        const { sun } = work();
        if (sun.min >= 1320 || sun.min < 240) sun.min = 240;
        timer = setInterval(() => {
            const el = $('[data-sun=min]');
            if (!el || sun !== (work() || {}).sun) { clearInterval(timer); timer = 0; return; }
            sun.min += 10;
            if (sun.min > 1320) { sun.min = 1320; play(); }
            el.value = sun.min;
            changed();
        }, 120);
    }

    return {
        html, aroundHtml, start, stop, reset, lit, all, page, tick, rebuild, house,
        ready, shareOf: (i) => (az, el) => share(i, az, el), pick(i) { picked = i; },
        /** Windows of the chosen zone (indexes), or null. */
        group(l) { group = l; },
        /** Sun on a window over the year, one bit per moment (zones.js). */
        bits(i) { samples = samples || sunSamples(work().data.place.at); return (bits[i] = bits[i] || sunBits(samples, (az, el) => share(i, az, el), work().sun.limit)); },
        info: (i) => (ready() ? t(lit()(i) ? 'inSun' : 'inShade') : ''),
        input(d, el) { if (d.sun === 'day' || d.sun === 'min') { work().sun[d.sun] = +el.value; changed(); return true; } return false; },
        change(d, el) {
            const { sun, data } = work();
            if (d.sun === 'loose') { sun.loose = el.checked; view.setLoose(work().sky.loose, sun.loose); } else if (d.sun === 'limit') { const v = el.valueAsNumber; if (v >= 1 && v <= 90) sun.limit = v / 100; el.value = Math.round(sun.limit * 100); } else if (d.reveal) {
                const type = [...new Set(data.wins.filter((w) => !w.sure).map((w) => w.type))][d.reveal], v = el.valueAsNumber;
                if (v >= 0 && v <= 2) sun.reveals.set(type, v); else sun.reveals.delete(type);
            } else if (d.around) {
                const b = sun.around[chosen = +el.closest('[data-house]').dataset.house];
                if (d.around === 'use') { b.use = el.checked; b.own = false; } else { const v = el.valueAsNumber; if (v >= 1 && v <= 400) { b.height = v; b.from = 'user'; } }
                all();
                return true;
            } else return false;
            fresh();
            changed(true);
            return true;
        },
        click(what, e) {
            if (what === 'play') play(); else if (what === 'around') load(); else {
                const h = e.target.closest('[data-house]');
                if (!h || +h.dataset.house === chosen) return false;
                chosen = +h.dataset.house;
                h.parentElement.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
                h.classList.add('on');
                boxes();
            }
            return true;
        },
    };
}
