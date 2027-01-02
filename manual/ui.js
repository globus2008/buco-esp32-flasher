/**
 * User manual of one installation, made from a BuCo ESP32 backup or a Touch BuCo configuration file.
 *
 * The manual itself comes from the device's own code (data/js/manual-generator.js, touch-buco.js) and texts.
 * scripts/make_install_manual.py puts copies of them, the help pages and the screenshots into data/ here - not in
 * this repo, rebuilt for every firmware. The file the user loads stays in the browser, nothing is sent anywhere.
 * The manual is written into a frame, so its styles (also those for printing) and the page's never meet.
 */
const NAMES = { en: 'English', cs: 'Čeština', de: 'Deutsch', fr: 'Français', hr: 'Hrvatski', hu: 'Magyar', pl: 'Polski', sk: 'Slovenčina' };
const CSS = `
.um-drop{border:2px dashed #cbd5e1;border-radius:10px;padding:18px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;color:#4b5563}
.um-drop.over{border-color:#2563eb;background:#eff6ff}.um-drop input{position:absolute;opacity:0;width:1px;height:1px}
.um-btn{display:inline-block;font:inherit;font-size:.95rem;font-weight:600;background:#2563eb;color:#fff;border:0;border-radius:6px;padding:9px 16px;cursor:pointer}
.um-btn:hover{background:#1d4ed8}.um-btn:disabled{opacity:.45;cursor:default}.um-drop input:focus-visible+.um-btn{outline:3px solid #93c5fd}
.um-file{width:100%;font-weight:600;color:#1f2937;overflow-wrap:anywhere}.um-file:empty{display:none}
.um-row{display:flex;flex-wrap:wrap;gap:12px 18px;align-items:center;margin-top:16px}.um-row label{min-width:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.um-row input[type=text],.um-row select{font:inherit;padding:6px 8px;border:1px solid #d1d5db;border-radius:6px;background:#fff;max-width:100%}.um-row input[type=text]{width:320px;box-sizing:border-box}
.um-error{margin-top:14px;background:#fee2e2;color:#991b1b;padding:10px 14px;border-radius:8px}
.um-frame{display:block;width:100%;height:85vh;border:1px solid #e5e7eb;border-radius:10px;background:#f4f6f8;margin-bottom:20px}
.um-wrap [hidden]{display:none}`;
const at = (path) => new URL('./data/' + path, import.meta.url).href;

export async function mount(root, lang) {
    if (!document.getElementById('um-css')) document.head.insertAdjacentHTML('beforeend', `<style id="um-css">${CSS}</style>`);
    const load = async (path, kind, cache) => {
        const r = await fetch(path, { cache });
        if (!r.ok) throw new Error(path + ': HTTP ' + r.status);
        return r[kind]();
    };
    // data.json is always checked for a new version; the other files carry that version in their address.
    const data = await load(at('data.json'), 'json', 'no-cache');
    const v = '?v=' + encodeURIComponent(data.version);
    const script = (name) => new Promise((done, failed) => {
        const el = document.createElement('script');
        el.onload = done;
        el.onerror = () => failed(new Error(name + ' could not be loaded'));
        el.src = at(name) + v;
        document.head.append(el);
    });
    if (typeof imRenderManual === 'undefined') { await script('touch-buco.js'); await script('manual-generator.js'); }
    const css = await load(at('manual.css') + v, 'text');
    const shots = {};
    for (const l of Object.keys(data.shots)) shots[l] = Object.fromEntries(data.shots[l].map((view) => [view, at(`shots/${l}/${view}.jpg`) + v]));
    const hasShots = Object.keys(shots).length > 0;
    const dict = {};
    window.IM_DATA = { ...data, shots, dict };
    const need = async (l) => { dict[l] = dict[l] || await load(at(`dict/${l}.json`) + v, 'json'); };
    await Promise.all([need('en'), need(lang)]);

    root.innerHTML = `<div class="um-wrap"><div class="card"><h2 data-t="appTitle"></h2><p data-t="appIntro"></p>
<div class="um-drop"><label><input type="file" accept=".json,application/json,*/*"><span class="um-btn" data-t="chooseFile"></span></label><span data-t="dropHint"></span><div class="um-file"></div></div>
<div class="um-error" role="alert" hidden></div>
<div class="um-row"><label><span data-t="projectName"></span><input type="text" maxlength="80" autocomplete="off"></label></div>
<div class="um-row"><label><span data-t="language"></span><select>${data.languages.map((l) => `<option value="${l}">${NAMES[l] || l}</option>`).join('')}</select></label>
<label${hasShots ? '' : ' hidden'}><input type="checkbox" checked><span data-t="includeScreenshots"></span></label>
<button type="button" class="um-btn" data-t="print" disabled></button></div></div>
<iframe class="um-frame" hidden></iframe></div>`;
    const $ = (s) => root.querySelector(s);
    const drop = $('.um-drop'), file = $('input[type=file]'), error = $('.um-error'), project = $('input[type=text]');
    const select = $('select'), pictures = $('input[type=checkbox]'), print = $('button'), frame = $('iframe');
    let input = null, html = '', failed = null, run = 0;

    /** Texts around the manual: language of the page. */
    function texts() {
        const t = (k) => dict[lang]?.[k] || dict.en[k] || k;
        const path = [t('nav.options'), t('nav.loadSave'), t('loadSave.copyToComputerButton')].join(' &rarr; ');
        root.querySelectorAll('[data-t]').forEach((el) => { el.innerHTML = t('installManual.' + el.dataset.t).replace('{path}', path); });
        frame.title = t('installManual.appTitle').replace(/<[^>]*>/g, '');
        error.hidden = !failed;
        error.innerHTML = failed ? t('installManual.err' + failed) : '';
    }
    const name = () => project.value.trim();
    const write = (win) => {
        win.document.open();
        win.document.write(html);
        win.document.close();
        nameLine(win.document);
    };
    function nameLine(doc) {
        const line = doc && doc.getElementById('im-project');
        if (line) line.innerHTML = imProjectHtml(name());
    }
    /** The manual: its own language, preset from the backup. */
    async function build() {
        if (!input) return;
        const id = ++run, l = select.value;
        print.disabled = true;
        await need(l);
        if (id !== run) return;
        imLang = l;
        // Built from a copy every time: the generator fills in default values.
        const manual = imRenderManual(imBuildModel(JSON.parse(JSON.stringify(input))), { screenshots: hasShots && pictures.checked, projectName: name() });
        if (imMissingKeys.size) console.warn('Missing texts:', [...imMissingKeys]);
        html = `<!DOCTYPE html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
            + `<title>${imT('nav.operatingManual')}</title><style>${css}</style></head><body><main class="manual">${manual}</main></body></html>`;
        frame.hidden = false;
        write(frame.contentWindow);
        print.disabled = false;
    }
    const rebuild = () => build().catch((e) => { console.error(e); failed = 'NotJson'; texts(); });

    async function open(f) {
        if (!f) return;
        input = null;
        failed = null;
        html = '';
        frame.hidden = true;
        print.disabled = true;
        run++;
        $('.um-file').textContent = f.name;
        try {
            input = imParseInput(await f.text());
            const esp = input.source === IM_SOURCE_ESP, own = imBuildModel(JSON.parse(JSON.stringify(input))).language;
            $('.um-file').textContent = `${f.name} - ${esp ? 'BuCo ESP32' : 'Touch BuCo'}`;
            // A backup knows the language of its installation, a Touch BuCo file does not. The pictures are those of BuCo ESP32.
            if (esp && data.languages.includes(own)) select.value = own;
            pictures.checked = esp;
            await build();
        } catch (e) {
            console.warn(e);
            input = null;
            failed = e.code ? e.code[0].toUpperCase() + e.code.slice(1) : 'Unknown';
        }
        texts();
        if (input) frame.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    file.addEventListener('change', () => { open(file.files[0]); file.value = ''; });
    for (const e of ['dragenter', 'dragover']) drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); });
    for (const e of ['dragleave', 'drop']) drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.remove('over'); });
    drop.addEventListener('drop', (ev) => open(ev.dataTransfer.files[0]));
    select.addEventListener('change', rebuild);
    pictures.addEventListener('change', rebuild);
    project.addEventListener('input', () => { if (html) nameLine(frame.contentDocument); });
    print.addEventListener('click', async () => {
        let win = frame.contentWindow;
        // Phones and tablets tend to print the whole page instead of the frame, so they get a tab of its own.
        if (matchMedia('(pointer: coarse)').matches) {
            const tab = window.open('', '_blank');
            if (tab) { write(tab); win = tab; }
        }
        // Pictures still on their way would be missing on the paper.
        await Promise.all([...win.document.images].map((i) => i.decode().catch(() => {})));
        win.focus();
        win.print();
    });
    select.value = lang;
    texts();
    return {
        async setLang(l) {
            await need(l).catch((e) => console.warn(e)); // English until it can be loaded
            lang = l;
            if (!input) select.value = l;
            texts();
        },
    };
}
