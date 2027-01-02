/**
 * The window that saves one settings file for BuCo ESP32. The two tools of the page put themselves into `sources`;
 * both can be missing, because each is loaded only when its tab is opened:
 *   sources.wiring()    -> { r: resolve() result, changed: bool, names: [string] }
 *   sources.building()  -> { name, count, make: async (progress) => building of buildSettings() } or null = no approved zones
 */
import { buildSettings, PRODUCTS } from './settings.js';
import { texts } from './texts.js';

export const sources = {};
export { texts };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** <option>s of all end products; first = text of an empty choice. */
export function productOptions(t, value, first) {
    return (first ? `<option value="">${esc(first)}</option>` : '') + Object.entries(PRODUCTS).map(([l, list]) => `<optgroup label="${esc(t(l.toLowerCase()))}">${Object.keys(list).map((n) => `<option value="${esc(`${l}|${n}`)}"${value === `${l}|${n}` ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
}

const CSS = `
.stg{border:0;border-radius:12px;padding:20px 24px;width:min(640px,calc(100vw - 32px));max-height:calc(100vh - 32px);box-sizing:border-box;overflow:auto;color:#1f2937;font-size:.92rem;line-height:1.5}
.stg::backdrop{background:rgba(15,23,42,.45)}.stg h2{margin:0 0 6px;font-size:1.2rem}.stg h3{margin:16px 0 4px;font-size:1rem}.stg p{margin:6px 0}
.stg label{display:flex;gap:10px;align-items:flex-start;padding:8px 0;cursor:pointer}.stg label.off{color:#6b7280;cursor:default}.stg input{margin:4px 0 0;width:16px;height:16px;flex:none}.stg small{display:block;color:#6b7280;font-size:.84rem;overflow-wrap:anywhere}
.stg ul{margin:0;padding-left:20px}.stg li{margin:3px 0}
.stg-bar{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}.stg button{font:inherit;font-weight:600;padding:8px 14px;border:1px solid #d1d5db;border-radius:6px;background:#fff;color:#1f2937;cursor:pointer}.stg button.main{background:#1f2937;border-color:#1f2937;color:#fff}.stg button:disabled{color:#9ca3af;background:#f3f4f6;border-color:#d1d5db;cursor:not-allowed}
`;

/** from = the tool it was opened from ('building' | 'wiring'): that one is always ticked. */
export function openSettings(lang, from) {
    const t = texts(lang), b = sources.building ? sources.building() : null, w = sources.wiring ? sources.wiring() : null;
    const use = { building: !!b, wiring: !!w && (from === 'wiring' || w.changed) };
    if (!document.getElementById('stg-css')) document.head.insertAdjacentHTML('beforeend', `<style id="stg-css">${CSS}</style>`);
    const d = document.createElement('dialog');
    d.className = 'stg';
    d.setAttribute('aria-label', t('title'));
    const row = (k, on, text) => `<label class="${on ? '' : 'off'}"><input type="checkbox" data-use="${k}" ${use[k] ? 'checked' : ''} ${on ? '' : 'disabled'}><span><strong>${esc(t(k))}</strong><small>${esc(text)}</small></span></label>`;
    d.innerHTML = `<h2>${esc(t('title'))}</h2><p>${esc(t('intro'))}</p>${row('building', b, b ? t('buildingHas', { name: b.name, n: b.count }) : t('buildingNone'))}${row('wiring', w, w ? t('wiringHas', { list: w.names.join(', ') || t('noSensors') }) : t('wiringNone'))}
<p>${esc(t('how'))}</p><h3>${esc(t('todo'))}</h3><ul data-out="todo"></ul><p data-out="busy" role="status"></p><div class="stg-bar"><button type="button" class="main" data-do="save">${esc(t('bSave'))}</button><button type="button" data-do="close">${esc(t('bClose'))}</button></div>`;
    const $ = (s) => d.querySelector(s), save = $('[data-do=save]');
    let busy = false;
    function list() {
        const any = use.building || use.wiring;
        save.disabled = busy || !any;
        // The list depends only on the number of the zones, not on their content.
        const todo = any ? buildSettings({ building: use.building ? { name: b.name, zones: Array.from({ length: b.count }, () => ({ name: '', dir: null, floors: [] })) } : null, wiring: use.wiring ? w.r : null }).todo : [];
        $('[data-out=todo]').innerHTML = todo.map((k) => `<li data-todo="${k}">${esc(t(k))}</li>`).join('');
    }
    async function make() {
        busy = true;
        list();
        d.querySelectorAll('[data-use]').forEach((el) => { el.disabled = true; });
        try {
            const building = use.building ? await b.make((n, m) => { $('[data-out=busy]').textContent = t('making', { n, m }); }) : null;
            if (use.building && !building) throw new Error('the model was closed');
            if (d.open) {
                const { doc } = buildSettings({ building, wiring: use.wiring ? w.r : null }), a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: 'application/json' }));
                a.download = `${doc.name.replace(/[\\/:*?"<>|]+/g, '-')}-settings.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 10000);
            }
            $('[data-out=busy]').textContent = '';
        } catch (e) { console.error(e); $('[data-out=busy]').textContent = t('failed'); }
        busy = false;
        for (const [k, on] of [['building', b], ['wiring', w]]) $(`[data-use=${k}]`).disabled = !on;
        list();
    }
    d.addEventListener('change', (e) => { use[e.target.dataset.use] = e.target.checked; list(); });
    d.addEventListener('click', (e) => { const k = e.target.dataset && e.target.dataset.do; if (k === 'close' || e.target === d) d.close(); else if (k === 'save') make(); });
    d.addEventListener('close', () => d.remove());
    list();
    document.body.append(d);
    d.showModal();
}
