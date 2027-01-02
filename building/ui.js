/**
 * Building model tab. Loaded by index.html when the tab is opened:
 *   mount(element, lang)  ->  { setLang(lang) }
 * The model is read by worker.js and never leaves the browser. Only map tiles
 * and the buildings around come from outside, and only after a click.
 */
import { DIRS, azimuth, dirOf, keyOf, freshSelection, isCounted, summary } from './count.js';
import { saveProject, openProject, isProject } from './project.js';
import { createView } from './view3d.js';
import { createMap } from './map.js';
import { createSun, freshSun } from './ui-sun.js';
import { createZones, freshZones } from './ui-zones.js';
import { facadePages } from './facades.js';
import { texts } from './texts.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const CSS = `
.bld{display:grid;grid-template-columns:350px minmax(0,1fr);gap:20px;align-items:start}
.bld [hidden],.bld-start [hidden]{display:none!important}
.bld-side{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:14px 18px;min-width:0}
.bld button,.bld-start button{font:inherit;font-size:.88rem;font-weight:600;padding:8px 14px;border:1px solid #d1d5db;border-radius:6px;background:#fff;color:#1f2937;cursor:pointer}
.bld button.main,.bld-start button.main{background:#1f2937;border-color:#1f2937;color:#fff}
.bld-drop{border:2px dashed #cbd5e1;border-radius:10px;padding:26px 16px;text-align:center;margin:14px 0}
.bld-drop.over{border-color:#2563eb;background:#eff6ff}
.bld-drop small{display:block;margin-top:8px;color:#6b7280}
.bld-err,.bld-warn{border-radius:8px;padding:8px 12px;font-size:.88rem;margin:0 0 10px;background:#fff7ed;border:1px solid #fed7aa}
.bld-err{background:#fef2f2;border-color:#fecaca}
.bld-h{font-size:.8rem;color:#6b7280;line-height:1.4;margin:4px 0 6px}
.bld-sum{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;align-items:baseline}
.bld-sum strong{font-size:1.35rem;text-align:right}
.bld-sum small{display:block;color:#6b7280;font-size:.8rem}
.bld details{border-top:1px solid #e5e7eb;padding:9px 0}
.bld summary{font-weight:600;font-size:.95rem;cursor:pointer}
.bld-list{max-height:230px;overflow:auto;margin-top:6px}
.bld label{display:flex;gap:8px;align-items:center;font-size:.9rem;padding:3px 0}
.bld label span{flex:1;overflow-wrap:anywhere}
.bld label b{font-weight:500;color:#6b7280}
.bld label input[type=checkbox]{width:16px;height:16px;flex:none;margin:0}
.bld input[type=number],.bld input[type=text]{font:inherit;font-size:.9rem;padding:5px 7px;border:1px solid #d1d5db;border-radius:6px;width:76px}
.bld input[type=text]{width:190px;min-width:0;max-width:100%}
.bld .bld-mini{padding:2px 9px;font-size:.78rem;margin:6px 6px 0 0}
.bld-bar{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;align-items:center}
.bld-main{min-width:0}
.bld-view{position:relative;border:1px solid #d1d5db;border-radius:8px;overflow:hidden;background:#eef1f5}
.bld-canvas{height:62vh;min-height:320px}
.bld-canvas canvas{display:block;touch-action:none}
.bld-key,.bld-info{position:absolute;background:#ffffffe6;border-radius:6px;padding:5px 9px;font-size:.82rem}
.bld-key{right:8px;top:8px}.bld-info{left:8px;bottom:8px;max-width:calc(100% - 16px)}
.bld-key i{display:inline-block;width:11px;height:11px;border-radius:2px;margin-right:5px}
.bld-card{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:12px 16px;margin-top:14px}
.bld-card h3{margin:0 0 6px;font-size:1rem}
.bld-scroll{overflow-x:auto}
.bld table{border-collapse:collapse;width:100%;font-size:.85rem}
.bld td,.bld th{padding:3px 8px;text-align:right;border-bottom:1px solid #eee;white-space:nowrap}
.bld td:first-child,.bld th:first-child{text-align:left}
.bld-map{position:relative;height:440px;overflow:hidden;border-radius:8px;background:#e5e7eb;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;margin:8px 0}
.bld-tiles img{position:absolute;left:0;top:0;max-width:none}
.bld-foot{position:absolute;left:0;top:0;cursor:move}
.bld-credit{position:absolute;right:0;bottom:0;background:#ffffffd9;font-size:.72rem;padding:2px 6px}
.bld-place{display:flex;flex-wrap:wrap;gap:4px 18px}
.bld-place label{min-width:0}.bld-place label span{flex:0 1 auto}
.bld-time label b{min-width:92px;text-align:right}.bld-time label span{flex:0 0 52px}.bld-time input{flex:1;min-width:0}
.bld select{font:inherit;font-size:.88rem;padding:6px 8px;border:1px solid #d1d5db;border-radius:6px;background:#fff}.bld-click{font-size:.88rem}
.bld-zones{max-height:330px;overflow:auto;border:1px solid #e5e7eb;border-radius:6px;margin:6px 0}
.bld .bld-zone{display:flex;gap:8px;align-items:center;width:100%;border:0;border-radius:0;padding:5px 8px;text-align:left;font-weight:400}.bld-zone.on{background:#dbeafe}.bld-zone i{flex:none;width:14px;height:14px;border-radius:3px}.bld-zone span{flex:1;overflow-wrap:anywhere}.bld-zone small{color:#6b7280;white-space:nowrap}
.bld-edit{background:#f8fafc;border-radius:6px;padding:6px 8px;margin:6px 0}.bld-edit input[type=text]{width:170px}.bld-edit label span{flex:1 1 60px}.bld-edit .bld-bar{margin:6px 0 0}.bld-edit select{max-width:150px}.bld label.bld-prod{display:block;margin:8px 0}.bld-prod select{display:block;width:100%;margin-top:4px}
.bld input.bld-find{display:block;width:100%;font:inherit;font-size:.9rem;padding:6px 8px;border:1px solid #d1d5db;border-radius:6px;margin-top:6px}.bld [data-found]:empty{display:none}
.bld-year{display:block;width:100%;height:170px;border-radius:4px}.bld-months{display:flex;font-size:.75rem;color:#6b7280}.bld-months span{flex:1;text-align:center}
.bld-list label.on{background:#eff6ff}.bld-list small{color:#6b7280}.bld-list .bld-guess{color:#b45309}
.bld button:disabled,.bld button.main:disabled{color:#9ca3af;background:#f3f4f6;border-color:#d1d5db;cursor:not-allowed}
.bld-prog{height:8px;border-radius:4px;background:#e5e7eb;overflow:hidden;margin:10px 0 14px}
.bld-prog div{height:100%;background:#2563eb;transition:width .3s}
@media(max-width:900px){.bld{grid-template-columns:minmax(0,1fr)}.bld-main{order:-1}.bld-canvas{height:48vh}.bld-map{height:340px}}
`;
const STEPS = { sFile: [0, 3], sOpen: [3, 15], sShape: [15, 80], sWindows: [80, 93], sDraw: [93, 100] };
const YELLOW = [0.95, 0.5, 0.0], BLUE = [0.05, 0.2, 0.85], GREEN = [0.04, 0.37, 0.09], RED = [0.72, 0.03, 0.03], GREY = [0.75, 0.78, 0.82];
const FILTERS = ['dirs', 'storeys', 'types', 'rooms'];
const HEAD = { dirs: 'fDirs', storeys: 'fStoreys', types: 'fTypes', rooms: 'fRooms' };

export async function mount(root, lang) {
    let t = texts(lang), worker = null, view = null, map = null, mapOn = false, mode = '', dirty = false, error = '', work = null, picked = -1, printing = false;
    const open = new Set(['dirs']); // opened filter sections, kept over a change of language
    if (!document.getElementById('bld-css')) {
        const st = document.createElement('style');
        st.id = 'bld-css';
        st.textContent = CSS;
        document.head.appendChild(st);
    }
    const $ = (s) => root.querySelector(s);
    let sun = null, zones = null; // mode: what a click on a window does - '' counts, 'sun', 'zone'

    // ----- opening a file
    function start() {
        root.innerHTML = `<div class="card bld-start"><h2>${esc(t('title'))}</h2><p>${esc(t('intro'))}</p><p>${esc(t('format'))}</p><p>${esc(t('computer'))}</p>
<div class="bld-drop"><button type="button" class="main" data-do="pick">${esc(t('bOpen'))}</button><small>${esc(t('drop'))}</small><input type="file" accept=".ifc,.buco-building" hidden></div>
${error ? `<div class="bld-err" role="alert">${esc(t(error))}</div>` : ''}</div>`;
        const input = $('input[type=file]'), drop = $('.bld-drop');
        $('[data-do=pick]').onclick = () => input.click();
        input.onchange = () => input.files[0] && read(input.files[0]);
        drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
        drop.ondragleave = () => drop.classList.remove('over');
        drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) read(e.dataTransfer.files[0]); };
    }

    let step = 'sFile', part = 0;
    function busy() {
        const [a, b] = STEPS[step];
        root.innerHTML = `<div class="card bld-start"><h2>${esc(t('title'))}</h2><div role="status">${esc(t(step))}</div><div class="bld-prog"><div style="width:${a + (b - a) * part}%"></div></div><button type="button" data-do="cancel">${esc(t('bCancel'))}</button></div>`;
        $('[data-do=cancel]').onclick = () => fail('');
    }
    function stop() { if (sun) sun.reset(); if (worker) worker.terminate(); worker = null; }
    function fail(key) { stop(); work = null; error = key; start(); }

    async function read(file) {
        error = '';
        if (await isProject(file)) {
            try { work = await openProject(file); } catch (e) { fail(/^e[A-Z]/.test(e.message) ? e.message : 'eProject'); return; }
            show();
            return;
        }
        step = 'sFile'; part = 0;
        busy();
        worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        worker.onerror = (e) => { e.preventDefault(); fail('eRead'); };
        worker.onmessage = ({ data }) => {
            // The window list is on the page already when the shadows can not be calculated.
            if (data.error && work) { worker.terminate(); worker = null; } else if (data.error) fail(data.error);
            else if (data.cast) { worker.terminate(); worker = null; sun.start(data.cast); sun.page(); }
            else if (data.step) { step = data.step; part = data.part; busy(); } else {
                work = { name: file.name.replace(/\.ifc$/i, ''), data: data.result, sel: freshSelection(data.result.place.north), confirmed: false, sun: freshSun(), sky: null, zones: null };
                show();
            }
        };
        worker.postMessage({ file });
    }

    function show() {
        dirty = false; mapOn = false; for (const k in find) delete find[k]; picked = -1; mode = '';
        try {
            view = view || createView(pick, (i) => sun.house(i));
            view.setModel(work.data.shell, work.data.wins);
            work.sun = work.sun || freshSun();
            work.zones = { ...freshZones(work.data), ...work.zones };
            sun = sun || createSun({ $, t: (...a) => t(...a), work: () => work, view, counted: () => work.data.wins.map((w) => isCounted(w, work.sel)), changed: (all) => { dirty = true; if (all) update(); else paint(); } });
            zones = zones || createZones({ $, t: (...a) => t(...a), lang: () => lang, work: () => work, sun, changed: (edited = true) => { if (edited) dirty = true; zones.render(); paint(); }, show: () => { mode = 'zone'; dirty = true; $('[data-click]').value = mode; zones.render(); paint(); } });
            zones.reset();
            sun.reset();
            sun.rebuild();
        } catch (e) { console.warn(e); view = null; fail('eWebgl'); return; }
        page();
        view.home();
    }

    // ----- the page with the model
    const label = (k, v) => (k === 'dirs' ? t('dirs').split(' ')[DIRS.indexOf(v)] : v);
    let lists = {};
    const find = {}; // text typed above a list
    const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    /** Items of a list that contain every typed word; upper case and accents do not matter. */
    const found = (k) => { const q = plain(find[k] || '').split(/\s+/).filter(Boolean); return lists[k].filter((v) => { const n = plain(label(k, v)); return q.every((x) => n.includes(x)); }); };
    function search(k) {
        const on = new Set(found(k)), box = $(`[data-list=${k}]`), out = box.querySelector('[data-found]');
        box.querySelectorAll('[data-f]').forEach((el) => { el.parentElement.hidden = !on.has(lists[k][el.dataset.i]); });
        if (out) out.textContent = (find[k] || '').trim() ? t('nFound', { n: on.size, m: lists[k].length }) : '';
    }
    function filters() {
        const { wins, levels } = work.data, { sel } = work;
        for (const k of FILTERS) {
            const n = new Map();
            for (const w of wins) { const v = keyOf[k](w, sel); if (v) n.set(v, (n.get(v) || 0) + 1); }
            const order = { dirs: DIRS, storeys: levels }[k] || [...n.keys()].sort((a, b) => n.get(b) - n.get(a) || (a < b ? -1 : 1));
            lists[k] = order.filter((v) => n.has(v));
            $(`[data-list=${k}]`).innerHTML = lists[k].length ? `${lists[k].length > 8 ? `<input type="search" class="bld-find" data-find="${k}" value="${esc(find[k] || '')}" placeholder="${esc(t('search'))}" aria-label="${esc(t('search'))}">` : ''}<button type="button" class="bld-mini" data-all="${k}">${esc(t('all'))}</button><button type="button" class="bld-mini" data-none="${k}">${esc(t('none'))}</button><p class="bld-h" data-found aria-live="polite"></p><div class="bld-list">${lists[k].map((v, i) => `<label><input type="checkbox" data-f="${k}" data-i="${i}" ${sel.off[k].has(v) ? '' : 'checked'}><span>${esc(label(k, v))}</span><b>${n.get(v)}</b></label>`).join('')}</div>` : `<p class="bld-h">${esc(t('noRooms'))}</p>`;
            search(k);
        }
    }

    function page() {
        const { data, sel, name } = work, W = data.wins;
        const special = [['doors', 'door', ''], ['stairs', 'stairs', data.usable ? '' : 'noStairs'], ['toilets', 'toilet', data.fixtures ? '' : 'noToilets']];
        const limit = (k, l, unit, step) => `<label><span>${esc(t(l))}</span><input type="number" data-limit="${k}" min="1" max="99" step="${step}" value="${sel.limits[k]}"><b>${unit}</b></label>`;
        const sec = (id, head, body) => `<details data-sec="${id}" ${open.has(id) ? 'open' : ''}><summary>${esc(t(head))}</summary>${body}</details>`;
        root.innerHTML = `<div class="bld"><div class="bld-side">
<div class="bld-sum" data-out="sum" aria-live="polite"></div><p class="bld-h">${esc(t('hZones'))}</p>
${sec('zones', 'zones', '<div data-out="zones"></div>')}
${FILTERS.map((k) => sec(k, HEAD[k], `<div data-list="${k}"></div>`)).join('')}
${sec('special', 'fSpecial', special.map(([k, f, no]) => (no ? `<p class="bld-h">${esc(t(no))}</p>` : `<label><input type="checkbox" data-special="${k}" ${sel[k] ? 'checked' : ''}><span>${esc(t(k))}</span><b>${W.filter((w) => w[f]).length}</b></label>`)).join(''))}
${sec('limits', 'limits', limit('window', 'lWindow', 'm²', 1) + limit('wall', 'lWall', 'm²', 1) + limit('roof', 'lRoof', 'm²', 1) + limit('height', 'lHeight', 'm', 0.5))}
${W.some((w) => w.roof) ? sec('roofs', 'roofs', `<p class="bld-h">${esc(t('hRoofs'))}</p><div class="bld-list" data-out="roofs"></div>`) : ''}
</div><div class="bld-main">
<div class="bld-bar"><strong style="flex:1;overflow-wrap:anywhere">${esc(name)}</strong><button type="button" class="main" data-do="save" title="${esc(t('hSave'))}">${esc(t('bSave'))}</button><button type="button" data-do="views" title="${esc(t('hViews'))}">${esc(t(printing ? 'vMaking' : 'bViews'))}</button><button type="button" data-do="other">${esc(t('bOther'))}</button></div>
${data.open.length ? `<div class="bld-warn">${esc(t('wOpen', { list: data.open.join(', ') }))}</div>` : ''}<div class="bld-warn" data-out="north">${esc(t('wNorth'))}</div>
<div class="bld-view"><div class="bld-key" data-out="key"><i style="background:#166534"></i>${esc(t('counted'))}<br><i style="background:#b91c1c"></i>${esc(t('leftOut'))}<br><i style="background:#fabf05"></i>${esc(t('inSun'))}</div><div class="bld-info" data-out="info"></div></div>
<div class="bld-bar" style="margin-top:8px"><button type="button" data-do="home">${esc(t('bHome'))}</button><button type="button" data-do="in" aria-label="${esc(t('zoomIn'))}">+</button><button type="button" data-do="out" aria-label="${esc(t('zoomOut'))}">−</button><button type="button" data-do="undo"></button><span class="bld-click">${esc(t('clickIs'))} <select data-click><option value="">${esc(t('clickCount'))}</option><option value="sun" ${mode === 'sun' ? 'selected' : ''}>${esc(t('clickSun'))}</option><option value="zone" ${mode === 'zone' ? 'selected' : ''}>${esc(t('clickZone'))}</option></select></span></div>
${sun.html()}<div class="bld-card"><h3>${esc(t('table'))}</h3><div class="bld-scroll" data-out="table"></div></div>
<div class="bld-card"><h3>${esc(t('place'))}</h3><p class="bld-h">${esc(t('hPlace'))}</p>
<div class="bld-place"><label><span>${esc(t('turn'))}</span><input type="number" step="0.5" data-north></label><label><span>${esc(t('coords'))}</span><input type="text" data-at inputmode="text"></label></div>
<div data-map></div><p class="bld-h">${esc(t('hOsm'))}</p>
<div class="bld-bar"><button type="button" data-do="map">${esc(t('bMap'))}</button><button type="button" data-do="mapin" aria-label="${esc(t('zoomIn'))}">+</button><button type="button" data-do="mapout" aria-label="${esc(t('zoomOut'))}">−</button><button type="button" data-do="here">${esc(t('bHere'))}</button><button type="button" class="main" data-do="good">${esc(t('bGood'))}</button><span data-out="good">${esc(t('isGood'))}</span></div></div>
${sun.aroundHtml()}</div></div>`;
        $('.bld-view').prepend(view.el);
        map = null;
        if (mapOn) showMap();
        filters();
        sun.page();
        update();
        place();
    }

    const change = () => { dirty = true; update(); };
    function update() {
        const { data, sel } = work, s = summary(data.wins, data.levels, sel), D = DIRS.filter((d) => s.rows.some((r) => r.dirs[d]));
        $('[data-out=sum]').innerHTML = `<strong data-n="windows">${s.use.length}</strong><span>${esc(t('nWindows', { n: data.wins.length }))}</span><strong data-n="motors">${s.motors}</strong><span>${esc(t('nMotors'))}${s.roofMotors ? `<small>${esc(t('nSplit', { f: s.facadeMotors, r: s.roofMotors }))}</small>` : ''}</span><strong data-n="moco">${s.moco}</strong><span>MoCo 4AC WM<small>${esc(t('nMoco'))}</small></span>`;
        const sum = (f) => s.rows.reduce((a, r) => a + (f(r) || 0), 0);
        $('[data-out=table]').innerHTML = `<table><tr><th>${esc(t('storey'))}</th>${D.map((d) => `<th>${esc(label('dirs', d))}</th>`).join('')}<th>${esc(t('total'))}</th><th>MoCo 4AC WM</th></tr>${s.rows.map((r) => `<tr><td>${esc(r.name)}</td>${D.map((d) => `<td>${r.dirs[d] || ''}</td>`).join('')}<td>${r.motors}</td><td>${r.moco}</td></tr>`).join('')}<tr><th>${esc(t('total'))}</th>${D.map((d) => `<th>${sum((r) => r.dirs[d])}</th>`).join('')}<th>${s.motors}</th><th>${s.moco} (+10 %)</th></tr></table>`;
        const box = $('[data-out=roofs]');
        if (box) box.innerHTML = s.roofs.map((f) => `<label><span>${esc(f.storey)}, ${f.area.toFixed(0)} m²</span><input type="number" min="0" max="99" value="${f.motors}" data-roof="${f.key}" aria-label="${esc(t('motorsOn'))}"></label>`).join('') || `<p class="bld-h">${esc(t('none'))}</p>`;
        const undo = $('[data-do=undo]');
        undo.hidden = !sel.over.size;
        undo.textContent = t('bUndo', { n: sel.over.size });
        $('[data-do=views]').disabled = printing || !s.use.length;
        zones.render();
        paint();
    }
    /** Colours of the windows and what depends on day and time only. */
    function paint() {
        const { data, sel } = work, on = data.wins.map((w) => isCounted(w, sel)), lit = sun.lit(), z = mode === 'zone' && zones.has();
        view.paint(z ? (i) => (on[i] && zones.paint(data.wins[i])) || GREY : (i) => (mode === 'sun' && i === picked ? BLUE : on[i] ? (lit(i) ? YELLOW : GREEN) : RED));
        $('[data-out=key]').hidden = z;
        sun.tick();
        info();
    }
    function info() {
        const w = work.data.wins[picked], { sel } = work, el = $('[data-out=info]');
        if (!w) { el.textContent = t(mode === 'zone' && zones.has() ? 'zPick' : 'hView'); return; }
        const az = azimuth(w, sel.north);
        el.textContent = [t(isCounted(w, sel) ? 'counted' : 'leftOut'), w.type, `${w.width.toFixed(2)} × ${w.height.toFixed(2)} m`, w.storey, zones.nameOf(w) && `${t('zone')}: ${zones.nameOf(w)}`, sun.info(picked), label('dirs', dirOf(w, sel.north)) + (az === null ? '' : ` ${Math.round(az) % 360}°`), w.room].filter(Boolean).join(' · ');
    }
    function pick(i) { const w = work.data.wins[i]; picked = i; if (mode === 'zone' && zones.has()) { zones.pick(w); paint(); return; } sun.pick(i); if (mode) { paint(); return; } work.sel.over.set(w.id, !isCounted(w, work.sel)); change(); }

    // ----- position and north
    function place() {
        const { data: { place: p }, sel } = work;
        view.setNorth(sel.north);
        if (document.activeElement !== $('[data-north]')) $('[data-north]').value = +sel.north.toFixed(1);
        $('[data-at]').value = p.at ? p.at.map((x) => x.toFixed(5)).join(', ') : '';
        $('[data-out=north]').hidden = work.confirmed;
        $('[data-out=good]').hidden = !work.confirmed;
        $('[data-do=good]').hidden = work.confirmed || !p.at;
        $('[data-do=map]').hidden = mapOn;
        for (const k of ['mapin', 'mapout', 'here']) $(`[data-do=${k}]`).hidden = !mapOn;
        if (map) map.draw();
    }
    function showMap() {
        const { data, sel } = work;
        mapOn = true;
        map = createMap(data.shell, data.centre, { get at() { return data.place.at; }, set at(v) { data.place.at = v; }, get north() { return sel.north; } }, moved);
        $('[data-map]').replaceChildren(map.el);
        map.show();
    }
    function moved() { work.confirmed = false; dirty = true; place(); sun.all(); sun.page(); }
    function turn(v) { if (!Number.isFinite(v)) return; work.sel.north = ((v % 360) + 540) % 360 - 180; filters(); change(); moved(); }

    function openZones() { const s = $('[data-sec=zones]'); s.open = true; s.scrollIntoView({ block: 'nearest' }); }

    // ----- facade views
    async function printViews() {
        const mine = work, phone = matchMedia('(pointer: coarse)').matches ? window.open('', '_blank') : null; // phones print only a real page, not a frame
        const button = () => { const b = $('[data-do=views]'); if (b) { b.disabled = printing || !summary(work.data.wins, work.data.levels, work.sel).use.length; b.textContent = t(printing ? 'vMaking' : 'bViews'); } };
        const pause = () => new Promise((r) => { setTimeout(r); });
        if (phone) phone.document.body.textContent = t('vMaking');
        printing = true;
        button();
        try {
            await pause();
            const doc = await facadePages({ work: mine, t, zones: zones.forPrint(), view, date: new Date().toLocaleDateString(lang), alive: () => work === mine, pause });
            if (!doc) { if (phone) phone.close(); return; }
            let win = phone;
            if (!win) {
                document.getElementById('bld-print')?.remove();
                const f = document.createElement('iframe');
                f.id = 'bld-print';
                f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
                document.body.appendChild(f);
                win = f.contentWindow;
            }
            win.document.open(); win.document.write(doc.html); win.document.close();
            await Promise.all([...win.document.images].map((i) => i.decode().catch(() => {})));
            win.focus();
            win.print();
        } catch (e) { console.warn(e); if (phone) phone.close(); alert(t('vFailed')); } finally { printing = false; button(); }
    }

    // ----- events
    root.addEventListener('toggle', (e) => { const s = e.target.dataset && e.target.dataset.sec; if (s) open[e.target.open ? 'add' : 'delete'](s); }, true);
    root.addEventListener('input', (e) => { if (e.target.matches('[data-find]')) { find[e.target.dataset.find] = e.target.value; search(e.target.dataset.find); } else if (e.target.matches('[data-north]')) turn(e.target.valueAsNumber); else if (work && sun.input(e.target.dataset, e.target)) info(); });
    // Leaving a field by pressing a button draws the lists again. Done at once, it would replace that button between
    // press and release and the click would be lost - so the change waits until the click arrives.
    let pressed = false;
    const waiting = [];
    const flush = () => { while (waiting.length) change1(waiting.shift()); };
    root.addEventListener('pointerdown', (e) => { pressed = !!e.target.closest('button'); }, true);
    for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => setTimeout(() => { pressed = false; flush(); }), true);
    root.addEventListener('change', (e) => { if (pressed) waiting.push(e.target); else change1(e.target); });
    function change1(el) {
        const d = el.dataset, sel = work && work.sel;
        if (work && (sun.change(d, el) || zones.change(d, el))) return;
        if ('click' in d) { mode = el.value; if (mode === 'zone' && !zones.has()) openZones(); if (mode !== 'zone') zones.reset(); update(); } else if (d.f) { const v = lists[d.f][d.i]; sel.off[d.f][el.checked ? 'delete' : 'add'](v); change(); }
        else if (d.special) { sel[d.special] = el.checked; change(); }
        else if (d.limit) { const v = el.valueAsNumber; if (v >= 1) sel.limits[d.limit] = v; el.value = sel.limits[d.limit]; change(); }
        else if (d.roof) { const v = parseInt(el.value, 10); if (v >= 0) sel.motors.set(+d.roof, v); else sel.motors.delete(+d.roof); change(); }
        else if ('at' in d) {
            const m = el.value.match(/-?\d+(?:\.\d+)?/g), at = m && m.length === 2 ? m.map(Number) : null;
            if (at && Math.abs(at[0]) <= 85 && Math.abs(at[1]) <= 180) { work.data.place.at = at; if (map) map.go(at); moved(); } else place();
        }
    }
    root.addEventListener('click', async (e) => {
        const b = e.target.closest('button');
        if (b) flush();
        if (!work || sun.click(b && b.dataset.do, e) || !b || zones.click(b)) return;
        const k = b.dataset.all || b.dataset.none;
        if (k) { for (const v of found(k)) work.sel.off[k][b.dataset.none ? 'add' : 'delete'](v); filters(); change(); return; }
        switch (b.dataset.do) {
        case 'home': view.home(); break;
        case 'in': view.zoom(1.25); break;
        case 'out': view.zoom(0.8); break;
        case 'views': printViews(); break;
        case 'views': printViews(); break;
        case 'undo': work.sel.over.clear(); picked = -1; change(); break;
        case 'map': showMap(); place(); break;
        case 'mapin': map.zoom(1); break;
        case 'mapout': map.zoom(-1); break;
        case 'here': map.place(); break;
        case 'good': work.confirmed = true; dirty = true; place(); sun.page(); update(); break;
        case 'other': if (!dirty || confirm(t('askOther'))) fail(''); break;
        case 'save': {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(await saveProject(work));
            a.download = work.name + '.buco-building';
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 10000);
            dirty = false;
            break;
        }
        default:
        }
    });

    start();
    return { setLang(l) { lang = l; t = texts(l); if (work) page(); else if (worker) busy(); else start(); } };
}
