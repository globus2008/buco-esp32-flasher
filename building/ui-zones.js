/**
 * Building model - the part of the page about zones: proposal, colours, moving
 * windows, joining and dividing, approval. Used by ui.js.
 *   work.zones = { list: [{ name, ids: [window id], product }], product, max, parts, top, types, rooms, edited, approved, basis }
 */
import { isCounted, DIRS } from './count.js';
import { sunYear, zoneDays, shadingFile } from './shading.js';
import { sources, openSettings, productOptions, texts as settingsTexts } from '../settings/ui.js';
import { PRODUCT, isProduct } from '../settings/settings.js';
import { ZONES_MAX, unitsOf, proposeZones, describe, heightParts, mainStoreys, partsFor } from './zones.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NAME = 30;

export function freshZones(data) {
    const n = mainStoreys(data.wins.filter((w) => !w.roof).map((w) => data.levels.indexOf(w.storey))).length;
    return { list: null, product: PRODUCT, max: ZONES_MAX, parts: partsFor(n), top: 3, types: false, rooms: false, edited: false, approved: false };
}

/** Colour of zone i as [r, g, b] in 0..1; neighbours in the list are far apart on the wheel. */
function colour(i) {
    const h = (i * 137.508 + 210) % 360, s = 0.68, l = [0.36, 0.52, 0.66][i % 3], a = s * Math.min(l, 1 - l);
    return [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); });
}
const css = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;
const linear = (c) => c.map((v) => v ** 2.2);

export function createZones({ $, t, lang, work, sun, changed, show }) {
    let chosen = -1, moving = false, units = [], unitOf = new Map(), info = [], zoneOf = new Map();

    function reset() { chosen = -1; moving = false; }
    /** Products and zones as they are now; false when the sun is not known yet. */
    function gather() {
        const { data, sel, zones } = work(), num = new Map(data.wins.map((w, i) => [w, i]));
        units = unitsOf(data.wins.filter((w) => isCounted(w, sel)), data.levels, sel, (w) => sun.bits(num.get(w)));
        unitOf = new Map(units.flatMap((u) => u.panes.map((w) => [w.id, u])));
        zoneOf = new Map();
        (zones.list || []).forEach((z, i) => z.ids.forEach((id) => zoneOf.set(id, i)));
        info = (zones.list || []).map((z) => { const l = [...new Set(z.ids.map((id) => unitOf.get(id)).filter(Boolean))]; return l.length ? describe(l, sel) : null; });
    }
    const span = (l) => { const n = work().data.levels; return l.length > 1 ? `${n[l[0]]}–${n[l[l.length - 1]]}` : n[l[0]]; };
    /** Names: typed by the user, otherwise direction and storeys, numbered when they repeat. */
    function names() {
        const seen = new Map(), { list } = work().zones, d = t('dirs').split(' '), auto = list.map((z, i) => z.name || (info[i] ? `${info[i].dirs.map((x) => d[DIRS.indexOf(x)]).join('/')} ${span(info[i].levels)}` : t('empty')));
        auto.forEach((a) => seen.set(a, (seen.get(a) || 0) + 1));
        const n = new Map();
        return auto.map((a, i) => { if (list[i].name || seen.get(a) < 2) return a; n.set(a, (n.get(a) || 0) + 1); return `${a} (${n.get(a)})`; });
    }

    /** What the sun depends on; the zones are out of date when it has changed since the proposal. */
    const basis = () => { const { sel, data, sun: s } = work(); return JSON.stringify([+sel.north.toFixed(1), data.place.at, s.limit, s.loose, [...s.reveals], (s.around || []).filter((b) => b.use && !b.own).map((b) => [b.id, b.height])]); };
    /** "1NP–8NP, 9NP–15NP, ...": the parts of the height as the proposal will make them. */
    function partsText() {
        const { zones } = work(), l = [];
        for (const [v, k] of heightParts(units.filter((u) => !u.roof).map((u) => u.level), zones.parts, zones.top)) (l[k] = l[k] || []).push(v);
        return l.map(span).join(', ');
    }
    function propose() {
        const { zones } = work();
        gather();
        zones.basis = basis();
        zones.list = proposeZones(units, { max: zones.max, types: zones.types, rooms: zones.rooms, parts: zones.parts, top: zones.top }).map((l) => ({ name: '', ids: l.flatMap((u) => u.panes.map((w) => w.id)) }));
        zones.edited = zones.approved = false;
        reset();
        show();
    }
    /** Times of the sun in the zones over the year: [{ name, days }], null when the model was closed meanwhile. */
    async function shadowDays(progress) {
        const { data, zones, sun: s } = work(), N = names(), num = new Map(data.wins.map((w, i) => [w.id, i])), year = sunYear(data.place.at), out = [];
        for (const [i, z] of zones.list.entries()) {
            progress(i + 1, zones.list.length);
            await new Promise((r) => { setTimeout(r); });
            if (work()?.zones !== zones) return null;
            out.push({ name: N[i], days: zoneDays(z.ids.filter((id) => unitOf.has(id)).map((id) => sun.shareOf(num.get(id))), year, s.limit, data.place.at) });
        }
        return out;
    }
    /** Shadow data of the approved zones, saved as a file for BuCo ESP32. */
    async function exportShadow(button) {
        const { name } = work(), out = await shadowDays((n, m) => { button.disabled = true; button.textContent = t('zMaking', { n, m }); });
        if (!out) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(shadingFile(name, out))], { type: 'application/json' }));
        a.download = `${name}-shadow.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        render();
    }
    /** The approved zones for the common settings file (settings/ui.js). */
    sources.building = () => {
        const w = work();
        if (!w || !w.zones || !w.zones.approved || !sun.ready()) return null;
        return {
            name: w.name, count: w.zones.list.length,
            async make(progress) {
                gather();
                const { zones, data } = w, about = info.slice(), days = await shadowDays(progress);
                return days && { name: w.name, at: data.place.at, zones: days.map((z, i) => ({ ...z, dir: about[i] && about[i].main !== 'roof' ? about[i].main : null, floors: about[i] ? about[i].levels.map((l) => data.levels[l]) : [], product: zones.list[i].product || zones.product })) };
            },
        };
    };
    function touch() { const { zones } = work(); zones.edited = true; zones.approved = false; changed(); }
    function choose(i) { chosen = i; moving = false; changed(false); }

    function render() {
        const box = $('[data-out=zones]'), w = work(), { zones, data } = w;
        if (!box) return;
        if (!sun.ready()) { box.innerHTML = `<p class="bld-h">${esc(t('zWait'))}</p>`; sun.group(null); return; }
        gather();
        const optsOpen = $('[data-sec=zopts]') && $('[data-sec=zopts]').open, scroll = $('.bld-zones') ? $('.bld-zones').scrollTop : 0;
        const s = settingsTexts(lang());
        const opts = `<label><span>${esc(t('zMax'))}</span><input type="number" min="1" max="${ZONES_MAX}" value="${zones.max}" data-zone="max"></label>
<label><span>${esc(t('zParts'))}</span><input type="number" min="1" max="8" value="${zones.parts}" data-zone="parts"></label>
${zones.parts > 1 ? `<label><span>${esc(t('zTop'))}</span><input type="number" min="0" max="10" value="${zones.top}" data-zone="top"></label><p class="bld-h">${esc(partsText())}</p>` : ''}
<label><input type="checkbox" data-zone="types" ${zones.types ? 'checked' : ''}><span>${esc(t('zTypes'))}</span></label>
${data.wins.some((x) => x.room) ? `<label><input type="checkbox" data-zone="rooms" ${zones.rooms ? 'checked' : ''}><span>${esc(t('zRooms'))}</span></label>` : ''}
<button type="button" ${zones.list ? '' : 'class="main"'} data-do="propose">${esc(t(zones.list ? 'bZonesAgain' : 'bZones'))}</button>`;
        const alone = w.sun.around ? '' : `<div class="bld-warn">${esc(t('zAlone'))}</div>`;
        if (!zones.list) { box.innerHTML = `<p class="bld-h">${esc(t('hZone'))}</p>${alone}${opts}`; sun.group(null); return; }
        const N = names(), lost = units.filter((u) => !u.panes.some((p) => zoneOf.has(p.id))).length, over = zones.list.length > ZONES_MAX;
        const z = zones.list[chosen], d = info[chosen];
        const rows = zones.list.map((x, i) => `<button type="button" class="bld-zone${i === chosen ? ' on' : ''}" data-pick="${i}" aria-pressed="${i === chosen}"><i style="background:${css(colour(i))}"></i><span>${i + 1}. ${esc(N[i])}</span><small>${info[i] ? `${info[i].motors} · ${Math.round(info[i].same * 100)} %` : '0'}</small></button>`).join('');
        const editor = z ? `<div class="bld-edit"><label><span>${esc(t('zName'))}</span><input type="text" maxlength="${NAME}" data-zone="name" value="${esc(z.name)}" placeholder="${esc(N[chosen])}"></label>
<label><span>${esc(s('product'))}</span><select data-zone="product">${productOptions(s, z.product, s('productSame'))}</select></label>
<p class="bld-h">${d ? esc(t('zInfo', { w: d.panes, m: d.motors, p: Math.round(d.same * 100) })) : esc(t('zEmpty'))}</p>
<label><input type="checkbox" data-zone="moving" ${moving ? 'checked' : ''}><span>${esc(t('zMove'))}</span></label>
<div class="bld-bar"><button type="button" data-do="zsplit" ${d && d.products > 1 && zones.list.length < ZONES_MAX ? '' : 'disabled'}>${esc(t('zSplit'))}</button>
<select data-zone="join" aria-label="${esc(t('zJoin'))}"><option value="">${esc(t('zJoin'))}</option>${N.map((n, i) => (i === chosen ? '' : `<option value="${i}">${esc(n)}</option>`)).join('')}</select></div></div>` : `<p class="bld-h">${esc(t('zPick'))}</p>`;
        box.innerHTML = `<p><strong data-n="zones">${zones.list.length}</strong> ${esc(t('zCount'))}</p>${lost ? `<div class="bld-warn">${esc(t('zLost', { n: lost }))}</div>` : ''}${zones.basis && zones.basis !== basis() ? `<div class="bld-warn">${esc(t('zOld'))}</div>` : ''}${alone}${over ? `<div class="bld-warn">${esc(t('zOver'))}</div>` : ''}
<div class="bld-zones">${rows}</div><p class="bld-h">${esc(t('hSame'))}</p>${editor}
<div class="bld-bar"><button type="button" data-do="znew" ${zones.list.length < ZONES_MAX ? '' : 'disabled'}>${esc(t('zNew'))}</button>${zones.approved ? `<span>${esc(t('zGood'))}</span>` : `<button type="button" class="main" data-do="zgood" ${lost || over || !w.confirmed ? 'disabled' : ''}>${esc(t('bZonesGood'))}</button>`}</div>
<label class="bld-prod"><span>${esc(s('productAll'))}</span><select data-zone="productAll">${productOptions(s, zones.product)}</select></label>
${zones.approved ? `<div class="bld-edit"><button type="button" class="main" data-do="zsettings">${esc(s('bOpen'))}</button><p class="bld-h">${esc(s('intro'))}</p><button type="button" data-do="zshadow">${esc(t('bShadow'))}</button><p class="bld-h">${esc(t('hShadow'))}</p></div>` : ''}${w.confirmed || zones.approved ? '' : `<p class="bld-h">${esc(t('confirmFirst'))}</p>`}<details data-sec="zopts" ${optsOpen ? 'open' : ''}><summary>${esc(t('zOpts'))}</summary>${opts}</details>`;
        $('.bld-zones').scrollTop = scroll;
        const num = new Map(data.wins.map((x, i) => [x.id, i]));
        sun.group(z && d ? z.ids.filter((id) => unitOf.has(id)).map((id) => num.get(id)) : null);
    }

    return {
        render, reset,
        has: () => !!work().zones.list,
        /** Colour of a window in the view, or null when it has no zone. */
        paint(w) { const i = zoneOf.get(w.id); if (i === undefined) return null; const c = linear(colour(i)); return chosen < 0 || chosen === i ? c : c.map((v) => 0.55 + v * 0.18); },
        /** Numbers, names and colours for the printed facade views, null without zones. */
        forPrint() { if (!work().zones.list || !sun.ready()) return null; gather(); const of = new Map(zoneOf); return { names: names(), rgb: colour, of: (w) => of.get(w.id) }; },
        nameOf(w) { const i = zoneOf.get(w.id); return i === undefined || !work().zones.list ? '' : names()[i]; },
        /** A click on a window: shows its zone, or moves the whole product to the chosen one. */
        pick(w) {
            const to = zoneOf.get(w.id), u = unitOf.get(w.id), { list } = work().zones;
            if (!list || !u) return;
            if (moving && list[chosen] && to !== chosen) {
                const ids = new Set(u.panes.map((p) => p.id));
                list.forEach((z) => { z.ids = z.ids.filter((id) => !ids.has(id)); });
                list[chosen].ids.push(...ids);
                // A zone that has lost its last window disappears.
                const keep = list[chosen];
                work().zones.list = list.filter((z) => z === keep || z.ids.some((id) => unitOf.has(id)));
                chosen = work().zones.list.indexOf(keep);
                touch();
            } else if (to !== undefined && !moving) choose(to);
        },
        change(d, el) {
            if (!d.zone) return false;
            const { zones } = work();
            if (d.zone === 'product' || d.zone === 'productAll') {
                // The product changes neither the windows nor the shadow: the approval stays.
                const to = d.zone === 'product' ? zones.list[chosen] : zones;
                if (isProduct(el.value)) to.product = el.value; else delete to.product;
                changed();
                return true;
            }
            if (d.zone === 'max' || d.zone === 'top' || d.zone === 'parts') { const v = el.valueAsNumber, [lo, hi] = { max: [1, ZONES_MAX], top: [0, 10], parts: [1, 8] }[d.zone]; if (v >= lo && v <= hi) zones[d.zone] = Math.round(v); el.value = zones[d.zone]; render(); } else if (d.zone === 'types' || d.zone === 'rooms') zones[d.zone] = el.checked; else if (d.zone === 'moving') moving = el.checked; else if (d.zone === 'name') { zones.list[chosen].name = el.value.trim(); touch(); } else if (d.zone === 'join' && el.value !== '') {
                const a = zones.list[chosen], b = zones.list[+el.value];
                a.ids.push(...b.ids);
                zones.list = zones.list.filter((z) => z !== b);
                chosen = zones.list.indexOf(a);
                touch();
            }
            return true;
        },
        click(b) {
            const { zones, sel } = work(), what = b.dataset.do;
            if (b.dataset.pick) choose(+b.dataset.pick === chosen ? -1 : +b.dataset.pick);
            else if (what === 'zshadow') exportShadow(b);
            else if (what === 'zsettings') openSettings(lang(), 'building');
            else if (what === 'propose') { if (!zones.edited || confirm(t('zAsk'))) propose(); } else if (what === 'zgood') { zones.approved = true; zones.list = zones.list.filter((z, i) => info[i]); chosen = -1; changed(); } else if (what === 'znew') { zones.list.push({ name: '', ids: [] }); chosen = zones.list.length - 1; moving = true; touch(); } else if (what === 'zsplit') {
                const z = zones.list[chosen], l = proposeZones([...new Set(z.ids.map((id) => unitOf.get(id)).filter(Boolean))], { max: 2, single: true }).map((u) => u.flatMap((x) => x.panes.map((w) => w.id)));
                zones.list.splice(chosen, 1, { name: z.name, ids: l[0], product: z.product }, { name: '', ids: l[1], product: z.product });
                touch();
            } else return false;
            return true;
        },
    };
}
