/**
 * Wiring configurator - questionnaire and live preview. Loaded by index.html
 * when the tab is opened for the first time:
 *   mount(element, lang)  ->  { setLang(lang) }
 * Nothing leaves the browser; answers are kept only while the page is open,
 * or in a link the visitor copies (share.js).
 */
import { DEFAULTS, CTRL, PER, BMS, LIMIT, SDN, SDN_MOTORS, SDN_PSU, TAHOMA, AMY, IO_POWER } from './rules.js';
import { SHEET } from './model.js';
import { renderSvg } from './render-svg.js';
import { renderDxf } from './render-dxf.js';
import { makeSheet } from './sheet.js';
import { texts } from './texts.js';
import { toQuery, fromQuery, TEXT_MAX } from './share.js';
import { sources, openSettings, texts as settingsTexts } from '../settings/ui.js';

const load = (name) => fetch(new URL(name, import.meta.url), { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new Error(name + ' ' + r.status);
    return r;
});
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const CSS = `
.cfg{display:grid;grid-template-columns:330px minmax(0,1fr);gap:20px;align-items:start}
.cfg-form{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:4px 18px 18px}
.cfg fieldset{border:0;border-top:1px solid #e5e7eb;margin:0;padding:12px 0 10px;min-width:0}
.cfg fieldset:first-of-type{border-top:0}
.cfg legend{font-weight:600;font-size:.95rem;padding:0;float:left;width:100%;margin-bottom:6px}
.cfg legend+*{clear:both}
.cfg-o{display:flex;gap:8px;align-items:flex-start;padding:4px 0;font-size:.92rem;cursor:pointer}
.cfg-o input{margin:4px 0 0;width:16px;height:16px;flex:none}
.cfg-o.off{color:#9ca3af;cursor:not-allowed}
.cfg-o small,.cfg-h{display:block;font-size:.8rem;color:#6b7280;line-height:1.4}
.cfg-o svg{flex:none;width:58px;height:44px;margin-left:auto}
.cfg-h{margin:4px 0 0}
.cfg-row{display:flex;flex-wrap:wrap;gap:0 18px}
.cfg select,.cfg input[type=text],.cfg input[type=number]{font:inherit;font-size:.92rem;padding:6px 8px;border:1px solid #d1d5db;border-radius:6px;background:#fff;color:inherit;width:100%;max-width:100%}
.cfg input[type=number]{width:110px}
.cfg-l{display:block;font-size:.88rem;margin-top:8px}
.cfg-l select,.cfg-l input{margin-top:3px}
.cfg details{border-top:1px solid #e5e7eb;padding-top:12px}
.cfg details fieldset{border-top:0;padding-top:8px}
.cfg summary{font-weight:600;font-size:.95rem;cursor:pointer}
.cfg-view{position:sticky;top:12px;min-width:0}
.cfg-bar{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}
.cfg-bar button,.cfg-form>button{font:inherit;font-size:.88rem;font-weight:600;padding:8px 14px;border:1px solid #d1d5db;border-radius:6px;background:#fff;color:#1f2937;cursor:pointer}
.cfg-bar button.main{background:#1f2937;border-color:#1f2937;color:#fff}
.cfg-bar button.z{padding:8px 12px;min-width:40px}
.cfg-sheet{border:1px solid #d1d5db;border-radius:8px;background:#fff;overflow:hidden;aspect-ratio:${SHEET.w}/${SHEET.h};touch-action:none;cursor:grab}
.cfg-sheet:active{cursor:grabbing}
.cfg-sheet svg{display:block;width:100%;height:100%;user-select:none;-webkit-user-select:none}
.cfg-notice{background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:8px 12px;font-size:.88rem;margin:0 0 10px}
@media(max-width:900px){.cfg{grid-template-columns:minmax(0,1fr)}.cfg-view{order:-1;top:0;z-index:2;background:#f4f6f8;padding:6px 0}.cfg-notice{max-height:5.5em;overflow:auto}.cfg-view .cfg-h,.cfg-bar .z{display:none}.cfg-bar button{padding:7px 10px;font-size:.82rem}}
`;

const BMS_NAMES = { knx: 'KNX/IP', bacnet: 'BACnet/IP', modbustcp: 'Modbus TCP', ha: 'Home Assistant', modbusrtu: 'Modbus RTU' };
// Placement sketches: window with motor, cable (blue) and controller (orange)
const pic = (cable, box, extra = '') => `<svg viewBox="0 0 58 44" aria-hidden="true" fill="none" stroke="#9ca3af"><path d="M1 5H57M1 42H57" stroke-width="1.5"/><rect x="5" y="12" width="18" height="22"/><path d="M5 12h18" stroke="#1f2937" stroke-width="3"/>${extra}<path d="${cable}" stroke="#2563eb" stroke-width="1.6"/><rect ${box} fill="#f59e0b" stroke="none"/></svg>`;
const PIC = {
    box: pic('M23 12h6v10', 'x="26.5" y="21" width="5" height="5"'),
    wall: pic('M23 12h3V8h8', 'x="34" y="6" width="11" height="4.5"', '<path d="M1 11.5H57" stroke-dasharray="2 2"/>'),
    board: pic('M23 12h3V8h24v12', 'x="47" y="20" width="6" height="4"', '<rect x="44" y="15" width="12" height="20"/>'),
};

export async function mount(root, lang) {
    let t = texts(lang);
    if (!document.getElementById('cfg-css')) {
        const st = document.createElement('style');
        st.id = 'cfg-css';
        st.textContent = CSS;
        document.head.appendChild(st);
    }
    root.innerHTML = `<div class="card">${esc(t('loading'))}</div>`;
    const lib = await load('symbols.json').then((r) => r.json());
    let template = null;
    const fresh = () => ({ ...DEFAULTS, types: [...DEFAULTS.types] });
    let answers = fresh();
    let cur = null; // last makeSheet() result
    let advOpen = false;
    let pressed = false; // mouse button (or tap) down
    let refresh = false; // form refresh postponed until the click is over
    let linkHash = ''; // link already opened - Back must not throw away later changes
    let linkBad = false;
    const label = (k) => t(k);
    const box = { x: 0, y: 0, w: SHEET.w, h: SHEET.h };

    /* ---------- form ---------- */

    const why = (r, q, v) => (r.off[q] && r.off[q][v]) || null;
    const opt = (type, q, v, text, r, { hint, pict, checked, name = q } = {}) => {
        const off = why(r, q, v);
        return `<label class="cfg-o${off ? ' off' : ''}"><input type="${type}" name="${name}" data-q="${q}" value="${v}" id="cfg-${name}-${v}"${checked ? ' checked' : ''}${off ? ' disabled' : ''}>`
            + `<span>${esc(text)}${off ? `<small>${esc(t(off))}</small>` : hint ? `<small>${esc(hint)}</small>` : ''}</span>${pict || ''}</label>`;
    };
    const radio = (q, v, text, r, o = {}) => opt('radio', q, v, text, r, { ...o, checked: String(r.a[q]) === String(v) });
    const check = (q, text, r, o = {}) => opt('checkbox', q, true, text, r, { ...o, checked: r.a[q] === true && !why(r, q, true) });
    const set = (title, inner) => `<fieldset><legend>${esc(title)}</legend><div>${inner}</div></fieldset>`;
    const hint = (s) => `<p class="cfg-h">${esc(s)}</p>`;
    const row = (inner) => `<div class="cfg-row">${inner}</div>`;
    const unitsText = (r) => (r.sdn ? t('hSdnHubs', { n: r.sdn.hubs }) : t('hUnits', { n: r.units }));
    const number = (q, max, title, r) => `<input type="number" min="1" max="${max}" inputmode="numeric" data-text="${q}" id="cfg-${q}" aria-label="${esc(title)}" value="${r.a[q]}">`;
    const floorsSet = (r) => set(t('qFloors'), row(radio('floors', 'one', t('oOneFloor'), r) + radio('floors', 'more', t('oMoreFloors'), r))
        + (r.a.floors === 'more' ? `<input type="number" min="2" max="99" inputmode="numeric" data-text="storeys" id="cfg-storeys" aria-label="${esc(t('qFloors'))}" value="${r.a.storeys}">` : ''));

    /** Questions between the motor and the weather station: SDN motors. */
    function sdnForm(r) {
        const { a } = r;
        const dc = a.supply === 'dc';
        const psus = SDN_MOTORS[a.sdnMotor];
        return [
            dc ? set(t('qSdnMotor'), radio('sdnMotor', 's30', 'Sonesse 30 RS485', r) + radio('sdnMotor', 'ultra', 'Sonesse ULTRA 50 RS485 DC', r) + radio('sdnMotor', 'any', t('oSdnAny'), r)
                + (psus.length > 1 ? `<div class="cfg-l">${esc(t('qSdnPsu'))}${psus.map((k) => radio('sdnPsu', k, `${SDN_PSU[k].name} (${SDN_PSU[k].ref})`, r, { hint: t('hSdnPsu', { n: SDN_PSU[k].n }) })).join('')}</div>` : '')) : '',
            set(t('qTotal'), number('total', 9999, t('qTotal'), r) + `<p class="cfg-h" id="cfg-units">${esc(unitsText(r))}</p>` + hint(t('hReserve')) + hint(t('hSdnLimit'))),
            floorsSet(r),
            set(t('qSdnDrawn'), row([1, 2, 3].map((n) => radio('drawn', n, String(n), r)).join('')) + hint(t('hSdnDrawn'))),
            set(t('qSdnPos'), radio('sdnNear', false, t('oSdnFar'), r, { hint: t('hSdnFar') }) + radio('sdnNear', true, t('oSdnNear'), r, { hint: t('hSdnNear') })),
            set(t('qKeypads'), check('keypad', t('oKeypad'), r, { hint: t('hKeypad') }) + (a.keypad ? `<label class="cfg-l">${esc(t('qKeypadN'))}<br>${number('keypads', SDN.keypads, t('qKeypadN'), r)}</label>` : '')),
        ];
    }

    /** io motors: only the TaHoma units are counted. */
    function ioForm(r) {
        const power = { ac: '230 V AC', dc: '24 V DC', bat: t('oBattery') };
        return [
            set(t('qSupply'), row(IO_POWER.map((p) => radio('ioPower', p, power[p], r)).join(''))),
            set(t('qTahoma'), Object.keys(TAHOMA).map((k) => radio('tahoma', k, `${TAHOMA[k].name} (${TAHOMA[k].ref})`, r, { hint: t(k === 'din' ? 'hTahomaDin' : 'hTahomaSwitch') })).join('')),
            set(t('qTahomas'), row([1, 2, 3].map((n) => radio('tahomas', n, String(n), r)).join('')) + hint(t('hTahomas'))),
            set(t('qAmy'), check('amy', `${AMY.name} (${AMY.ref})`, r)),
        ];
    }

    function form(r) {
        const { a } = r;
        const dc = a.supply === 'dc';
        const pers = dc ? [4] : PER[a.place];
        const ctrlName = (k) => `${CTRL[k].name.replace('animeo IB+ ', '')} (${CTRL[k].ref.split(' ')[0]})`;
        const typeSelect = (i) => `<label class="cfg-l">${esc(t('qType', { n: i + 1 }))}<select data-type="${i}" id="cfg-type-${i}">`
            + `<option value="">${esc(t('oSame'))}</option>`
            + Object.keys(CTRL).map((k) => {
                const off = why(r, 'types', k);
                return `<option value="${k}"${a.types[i] === k ? ' selected' : ''}${off ? ' disabled' : ''}>${esc(ctrlName(k))}${off ? ' - ' + esc(t(off)) : ''}</option>`;
            }).join('') + '</select></label>';
        const times = (n, s) => (n > 1 ? `${n}\u00d7 ${s}` : s);
        const many = r.choices.includes('soliris'); // more than one wind sensor
        const plain = { compact: 'animeo Compact Sensor', m13: 'M13', wsc11: 'Thies WSC11' };
        // What the choice s stands for, also when it is not the one taken
        const stationName = (s) => {
            if (s === 'osb') return 'Outside Sensor Box' + (many && a.winds > 2 ? ' + Extension' : '');
            if (s === 'wsc11x2') return times(2, plain.wsc11);
            if (s !== 'soliris' && !(many && s === 'wsc11')) return plain[s];
            const base = s === 'wsc11' ? s : a.dir ? 'm13' : a.sun || a.rain || a.temp ? 'compact' : null;
            return base ? `${plain[base]} + ${times(a.winds - 1, 'Soliris Sensor WT')}` : times(a.winds, 'Soliris Sensor WT');
        };
        const used = r.choices.length ? a.station : r.station;
        const bmsName = { none: t('oNone'), ...BMS_NAMES };
        return [
            set(t('qMotor'), radio('motor', 'wt', t('oWt'), r) + radio('motor', 'sdn', t('oSdn'), r) + radio('motor', 'io', t('oIo'), r)),
            r.io ? '' : set(t('qSupply'), row(radio('supply', 'ac', '230 V AC', r) + radio('supply', 'dc', '24 V DC', r))),
            ...(r.io ? ioForm(r) : r.sdn ? sdnForm(r) : [
            dc ? set(t('qDcUnit'), radio('dcUnit', 'dc', t('oDc'), r) + radio('dcUnit', 'dce', t('oDce'), r)
                + (a.dcUnit === 'dce' ? check('encoder', t('oEncoder'), r) : '')) : '',
            set(t('qPlace'), ['box', 'wall', 'board'].map((p) => {
                const k = p[0].toUpperCase() + p.slice(1);
                return radio('place', p, t('o' + k), r, { hint: t('h' + k), pict: PIC[p] });
            }).join('') + (a.place === 'box' ? check('design', t('oDesign'), r, { hint: t('hDesign') }) : '')),
            set(t('qPer'), row(pers.map((p) => radio('per', p, String(p), r)).join('')) + hint(ctrlName(r.first))),
            set(t('qTotal'), `<input type="number" min="1" max="9999" inputmode="numeric" data-text="total" id="cfg-total" aria-label="${esc(t('qTotal'))}" value="${a.total}">`
                + `<p class="cfg-h" id="cfg-units">${esc(unitsText(r))}</p>` + (CTRL[r.first].m > 1 && r.bus === 'ib' ? hint(t('hReserve')) : '') + (r.bus === 'ib' ? hint(t('hLimit')) : '')),
            floorsSet(r),
            set(t('qDrawn'), row([1, 2, 3].map((n) => radio('drawn', n, String(n), r)).join(''))
                + Array.from({ length: Math.max(0, a.drawn - 1) }, (_, i) => typeSelect(i + 1)).join('') + hint(t('hDrawn'))),
            set(t('qButtons'), check('localButtons', t('oLocal'), r) + check('groupButton', t('oGroup'), r)),
            ]),
            set(t('qWeather'), check('weather', t('oWeather'), r)
                + (a.weather ? row(['wind', 'sun', 'rain', 'temp', 'dir'].map((q) => check(q, t('o' + q[0].toUpperCase() + q.slice(1)), r)).join(''))
                    + (a.wind ? `<div class="cfg-l">${esc(t('qWinds'))}${row(Array.from({ length: LIMIT.winds }, (_, i) => radio('winds', i + 1, String(i + 1), r)).join(''))}</div>` : '')
                    + (r.station === 'osb' && a.wind ? check('heat', t('oHeat'), r, { hint: t('hHeat') }) : '')
                    + (r.io && (a.rain || a.temp) ? hint(t('hIoSensors')) : '') + (r.io && a.wind ? hint(t('nIoWind')) : '')
                    + (r.station ? hint(t('hStation', { s: stationName(used) })) : '')
                    + (r.choices.length ? `<label class="cfg-l">${esc(t(many ? 'qWindBy' : 'qStation'))}<select data-text="station" id="cfg-station">${r.choices.map((s) => `<option value="${s}"${a.station === s ? ' selected' : ''}>${esc(stationName(s))}</option>`).join('')}</select></label>` : '') : '')),
            set(t('qExtras'), check('dioButton', t('oDioButton'), r) + check('dioAlarm', t('oDioAlarm'), r) + check('dioLock', t('oDioLock'), r) + check('surge', t('oSurge'), r)),
            set(t('qBms'), `<select data-text="bms" id="cfg-bms" aria-label="${esc(t('qBms'))}">${BMS.map((b) => {
                const off = why(r, 'bms', b);
                return `<option value="${b}"${a.bms === b ? ' selected' : ''}${off ? ' disabled' : ''}>${esc(bmsName[b])}${off ? ' - ' + esc(t(off)) : ''}</option>`;
            }).join('')}</select>`),
            set(t('qSheet'), ['project', 'author'].map((q) => `<label class="cfg-l">${esc(t(q === 'project' ? 'tProject' : 'tAuthor'))}<input type="text" maxlength="${TEXT_MAX[q]}" data-text="${q}" id="cfg-${q}" value="${esc(a[q])}"></label>`).join('') + hint(t('hSheet'))),
            `<details id="cfg-adv"${advOpen ? ' open' : ''}><summary>${esc(t('qAdvanced'))}</summary>`
                + (r.sdn || r.io ? '' : set(t('qRepeaters'), row(Array.from({ length: LIMIT.repeaters + 1 }, (_, i) => radio('repeaters', i, String(i), r)).join('')) + hint(t('hRepeaters'))))
                + `<fieldset>${check('ce', t('oCe'), r, { hint: t('hCe') })}</fieldset>`
                + (r.sdn || r.io ? '' : `<fieldset>${check('feedback', t('oFeedback'), r)}</fieldset>`) + '</details>',
            `<button type="button" id="cfg-reset">${esc(t('bReset'))}</button>`,
        ].join('');
    }

    /* ---------- drawing ---------- */

    const $ = (id) => root.querySelector('#' + id);

    function applyBox() {
        const svg = $('cfg-sheet').firstElementChild;
        if (svg) svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
    }

    /** Redraw; the form is rebuilt too unless the user is typing in it. */
    function update(keepForm, changed) {
        cur = makeSheet(answers, lang, lib);
        const { r } = cur;
        // Take over what the rules corrected - a typed number stays as typed
        answers = { ...r.a, ...(keepForm ? { total: answers.total, storeys: answers.storeys, keypads: answers.keypads } : {}), types: [...r.a.types] };
        $('cfg-sheet').innerHTML = renderSvg(cur.sheet, lib, label);
        applyBox();
        const notes = [...(linkBad ? ['linkBad'] : []), ...r.notices].map((k) => `<div class="cfg-notice">${esc(t(k))}</div>`).join('');
        if ($('cfg-notices').innerHTML !== notes) $('cfg-notices').innerHTML = notes;
        if (keepForm) { if ($('cfg-units')) $('cfg-units').textContent = unitsText(r); return; }
        $('cfg-form').innerHTML = form(r);
        const el = changed && document.getElementById(changed);
        if (el) el.focus({ preventScroll: true });
    }

    function onInput(e) {
        const el = e.target;
        const id = el.id;
        linkBad = false;
        if (el.dataset.type) {
            answers.types[+el.dataset.type] = el.value || null;
            return update(false, id);
        }
        if (el.dataset.text) {
            answers[el.dataset.text] = el.value;
            if (el.tagName !== 'INPUT') return update(false, id);
            if (e.type === 'input') return update(true);
            // Leaving the field refreshes the choices that depend on it - but
            // when it was left by pressing on another choice, only after that
            // click, which would otherwise hit an element already replaced.
            if (pressed) refresh = true; else update(false);
            return undefined;
        }
        const q = el.dataset.q;
        if (!q || e.type === 'input') return undefined;
        answers[q] = el.type === 'checkbox' ? el.checked : q === 'sdnNear' ? el.value === 'true' : el.value;
        return update(false, id);
    }

    const fileName = (ext) => {
        const p = answers.project.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
        return `BuCo-ESP32-${p || 'wiring'}.${ext}`;
    };

    async function saveDxf(btn) {
        btn.disabled = true;
        try {
            template = template || await load('template.dxf').then((r) => r.text());
            const url = URL.createObjectURL(new Blob([renderDxf(cur.sheet, lib, template, label)], { type: 'application/dxf' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName('dxf');
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
        } catch (err) {
            console.error(err);
            alert(t('loadFailed'));
        }
        btn.disabled = false;
    }

    /** Answers from a link (#wiring?...) opened now; true when there was one. */
    function openLink() {
        const { hash } = location;
        if (!hash.startsWith('#wiring?') || hash === linkHash) return false;
        linkHash = hash;
        const a = fromQuery(hash.slice('#wiring?'.length));
        linkBad = !a;
        if (a) answers = a;
        return true;
    }

    async function share(btn) {
        const url = `${location.origin}${location.pathname}#wiring?${toQuery(cur.r.a)}`;
        if (navigator.share && matchMedia('(pointer: coarse)').matches) {
            // Phones: the usual choice of apps. Closing it is no error.
            try { await navigator.share({ title: `BuCo ESP32: ${t('tTitle')}`, url }); return; } catch (err) { if (err.name === 'AbortError') return; }
        }
        try {
            await navigator.clipboard.writeText(url);
        } catch (err) {
            window.prompt(t('bShare'), url);
            return;
        }
        btn.textContent = t('bShared');
        setTimeout(() => { btn.textContent = t('bShare'); }, 2500);
    }

    function print() {
        const page = `<!DOCTYPE html><title>${esc(fileName('pdf').slice(0, -4))}</title><style>@page{size:A3 landscape;margin:0}html,body{margin:0}svg{display:block;width:100vw;max-height:99.8vh}</style>${renderSvg(cur.sheet, lib, label)}`;
        if (matchMedia('(pointer: coarse)').matches) {
            // Phones print only a real page, not a frame
            const w = window.open('', '_blank');
            if (w) { w.document.write(page); w.document.close(); w.focus(); setTimeout(() => w.print(), 300); return; }
        }
        const old = document.getElementById('cfg-print');
        if (old) old.remove();
        const f = document.createElement('iframe');
        f.id = 'cfg-print';
        f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
        document.body.appendChild(f);
        f.contentDocument.write(page);
        f.contentDocument.close();
        setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); }, 200);
    }

    /* ---------- zoom and pan ---------- */

    function zoomAt(k, px = 0.5, py = 0.5) {
        const w = Math.min(SHEET.w, Math.max(SHEET.w / 16, box.w / k));
        const h = w * SHEET.h / SHEET.w;
        box.x += (box.w - w) * px;
        box.y += (box.h - h) * py;
        box.w = w;
        box.h = h;
        clamp();
    }
    function clamp() {
        box.x = Math.min(SHEET.w - box.w, Math.max(0, box.x));
        box.y = Math.min(SHEET.h - box.h, Math.max(0, box.y));
        applyBox();
    }
    function bindSheet() {
        const el = $('cfg-sheet');
        const fingers = new Map();
        const rel = (x, y) => { const b = el.getBoundingClientRect(); return [(x - b.left) / b.width, (y - b.top) / b.height]; };
        el.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), ...rel(e.clientX, e.clientY)); }, { passive: false });
        el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); });
        el.addEventListener('pointermove', (e) => {
            const old = fingers.get(e.pointerId);
            if (!old) return;
            const now = [e.clientX, e.clientY];
            const other = [...fingers].find(([id]) => id !== e.pointerId);
            const b = el.getBoundingClientRect();
            const share = other ? 2 : 1; // two fingers: each moves the sheet by half
            box.x -= (now[0] - old[0]) / b.width * box.w / share;
            box.y -= (now[1] - old[1]) / b.height * box.h / share;
            if (other) {
                const d = (p) => Math.hypot(p[0] - other[1][0], p[1] - other[1][1]) || 1;
                zoomAt(d(now) / d(old), ...rel((now[0] + other[1][0]) / 2, (now[1] + other[1][1]) / 2));
            } else clamp();
            fingers.set(e.pointerId, now);
        });
        ['pointerup', 'pointercancel'].forEach((n) => el.addEventListener(n, (e) => fingers.delete(e.pointerId)));
    }

    function render() {
        root.innerHTML = `<div class="card"><h2>${esc(t('title'))}</h2><p style="margin:0">${esc(t('intro'))}</p></div>`
            + '<div class="cfg"><form class="cfg-form" id="cfg-form"></form><div class="cfg-view"><div id="cfg-notices" aria-live="polite"></div>'
            + `<div class="cfg-bar"><button type="button" class="main" data-do="dxf">${esc(t('bDxf'))}</button><button type="button" data-do="print">${esc(t('bPrint'))}</button><button type="button" data-do="share" title="${esc(t('hShare'))}" aria-live="polite">${esc(t('bShare'))}</button><button type="button" data-do="settings">${esc(settingsTexts(lang)('bOpen'))}</button>`
            + `<button type="button" class="z" data-do="in" aria-label="+">+</button><button type="button" class="z" data-do="out" aria-label="-">&minus;</button><button type="button" data-do="fit">${esc(t('bFit'))}</button></div>`
            + `<div class="cfg-sheet" id="cfg-sheet"></div><p class="cfg-h">${esc(t('hZoom'))}</p></div></div>`;
        const f = $('cfg-form');
        f.addEventListener('mousedown', () => { pressed = true; });
        f.addEventListener('submit', (e) => e.preventDefault());
        f.addEventListener('input', onInput);
        f.addEventListener('change', onInput);
        f.addEventListener('toggle', (e) => { if (e.target.id === 'cfg-adv') advOpen = e.target.open; }, true);
        f.addEventListener('click', (e) => { if (e.target.id === 'cfg-reset') { linkBad = false; answers = fresh(); update(); } });
        root.querySelector('.cfg-bar').addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b) return;
            ({
                dxf: () => saveDxf(b), print, share: () => share(b), settings: () => openSettings(lang, 'wiring'), in: () => zoomAt(1.5), out: () => zoomAt(1 / 1.5),
                fit: () => zoomAt(0.001),
            })[b.dataset.do]();
        });
        bindSheet();
        update();
    }

    // For the common settings file (settings/ui.js)
    sources.wiring = () => {
        const { r } = cur, { a } = r, still = ['project', 'author'], first = fresh();
        const station = { compact: 'animeo Compact Sensor', m13: 'M13', osb: 'Outside Sensor Box', wsc11: 'Thies WSC11' }[r.station];
        return {
            r, changed: Object.keys(first).some((k) => !still.includes(k) && String(answers[k]) !== String(first[k])),
            names: [r.sdn && t('oSdn'), r.io && t('oIo'), station && `${r.wsc > 1 ? '2\u00d7 ' : ''}${station}`, r.soliris && `${r.soliris}\u00d7 Soliris Sensor WT`, a.dioButton && t('oDioButton'), a.dioAlarm && t('oDioAlarm'), a.dioLock && t('oDioLock'), a.bms !== 'none' && BMS_NAMES[a.bms]].filter(Boolean),
        };
    };

    document.addEventListener('mouseup', () => {
        pressed = false;
        setTimeout(() => { if (refresh) { refresh = false; update(false, document.activeElement && document.activeElement.id); } }, 0);
    }, true);

    window.addEventListener('hashchange', () => { if (openLink()) update(); });
    openLink();
    render();
    return { setLang(l) { lang = l; t = texts(l); render(); } };
}
