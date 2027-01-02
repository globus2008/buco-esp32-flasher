/**
 * Error report (tab #support): form, recording over USB, backup of the device, sending.
 * The form stands in the page once; a change of the language only changes its texts, so nothing
 * that was written gets lost. Rules and limits: report.js, receiver: scripts/support/Code.gs.
 */
import { ENDPOINT } from './config.js';
import { LANGS, TEXTS } from './texts.js';
import { Recorder, serialSupported } from './serial.js';
import * as R from './report.js';

const CSS = `
.sup{max-width:760px;margin:0 auto}.sup .f{margin:0 0 14px}.sup .f>label,.sup .f>b{display:block;font-weight:600;font-size:.92rem;margin-bottom:4px}
.sup select,.sup textarea,.sup input[type=email]{width:100%;box-sizing:border-box;font:inherit;padding:8px 10px;border:1px solid #d1d5db;border-radius:6px;background:#fff;color:#1f2937}
.sup textarea{min-height:76px;resize:vertical}.sup .two{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}
.sup .chk,.sup .f>label.chk{display:flex;gap:10px;align-items:flex-start;font-weight:600;cursor:pointer}.sup .chk input{width:18px;height:18px;margin:3px 0 0;flex-shrink:0}
.sup .note{margin:6px 0 0}.sup .bad>label,.sup .bad>b{color:#b91c1c}.sup .bad select,.sup .bad textarea,.sup .bad input{border-color:#b91c1c;outline-color:#b91c1c}
.sup .err{color:#b91c1c;font-size:.9rem;margin:8px 0 0}.sup .err:empty,.sup .st:empty{display:none}.sup .st{font-size:.9rem;margin:10px 0 0}
.sup button{font:inherit;font-size:.92rem;font-weight:600;padding:8px 16px;border:1px solid #d1d5db;border-radius:6px;background:#fff;color:#1f2937;cursor:pointer}
.sup button:hover:not(:disabled){background:#f3f4f6}.sup button:disabled{opacity:.5;cursor:default}.sup button.go{background:#2563eb;border-color:#2563eb;color:#fff}.sup button.go:hover:not(:disabled){background:#1d4ed8}
.sup .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.sup pre{margin:8px 0 0;max-height:260px;overflow:auto;background:#0f172a;color:#e2e8f0;border-radius:6px;padding:10px;font:12px/1.45 Consolas,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.sup .att{display:flex;align-items:flex-start;gap:10px;padding:8px 0;border-top:1px solid #e5e7eb}.sup .att details{flex:1;min-width:0}.sup .att summary{cursor:pointer}.sup .att button{padding:3px 10px;font-size:.85rem}
.sup .hp{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}.sup [hidden]{display:none!important}
@media(max-width:560px){.sup .two{grid-template-columns:1fr}}`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SEND_TIMEOUT_MS = 90000, SILENT_MS = 10000, PREVIEW = 200000;

export async function mount(root, lang) {
    if (!document.getElementById('sup-css')) document.head.insertAdjacentHTML('beforeend', `<style id="sup-css">${CSS}</style>`);
    const t = (k, v = {}) => TEXTS[k][Math.max(0, LANGS.indexOf(lang))].replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m));
    if (!ENDPOINT) {
        const show = () => { root.innerHTML = `<div class="sup"><div class="card"><h2>${t('title')}</h2><p>${t('unavailable')}</p></div></div>`; };
        show();
        return { setLang(l) { lang = l; show(); } };
    }

    const options = (name, list, key = (v) => `${name}_${v}`) => `<select id="sup-${name}"><option value="" data-t="choose"></option>${list.map((v) => `<option value="${v}" data-t="${key(v)}"></option>`).join('')}</select>`;
    const field = (name, html, cls = '') => `<div class="f ${cls}" data-f="${name}"><label for="sup-${name}" data-t="${name}"></label>${html}</div>`;
    const area = (name) => field(name, `<textarea id="sup-${name}" maxlength="${R.LIMITS.text}"></textarea>`);
    root.innerHTML = `<div class="sup"><form novalidate autocomplete="on">
<div class="card"><h2 data-t="title"></h2><p class="note" data-h="intro" style="margin:0"></p></div>
<div class="card"><h2 data-t="step1"></h2>
${field('area', options('area', R.AREAS))}
<div class="two" id="sup-device">${field('control', options('control', R.CONTROLS, (v) => (v === 'unknown' ? v : `control_${v}`)))}
${field('model', `<select id="sup-model"><option value="" data-t="choose"></option><option>EQSP32RE</option><option>EQSP32CE</option><option value="unknown" data-t="unknown"></option></select>`)}</div>
${field('frequency', options('frequency', R.FREQUENCIES))}${area('steps')}${area('happened')}${area('expected')}
${field('email', `<input type="email" id="sup-email" autocomplete="email" maxlength="${R.LIMITS.email}">`)}
<div class="hp" aria-hidden="true"><input type="text" id="sup-x7" tabindex="-1" autocomplete="off"></div>
<div data-f="newest"><label class="chk"><input type="checkbox" id="sup-newest"><span></span></label><p class="note" data-h="newestNote"></p></div></div>
<div class="card" id="sup-step2"><h2 data-t="step2"></h2><p data-t="recIntro" style="margin-top:0"></p>
<div id="sup-rec"><div class="warn" data-t="recRestartWarn"></div>
<div class="row"><button type="button" id="sup-start" data-t="recStart"></button><button type="button" id="sup-stop" data-t="recStop"></button><button type="button" id="sup-restart" data-t="recRestart"></button></div>
<p class="st" id="sup-rec-st" role="status"></p><p class="err" id="sup-rec-err"></p><pre id="sup-live" hidden></pre></div>
<div class="warn" id="sup-norec" data-t="recUnsupported"></div></div>
<div class="card" id="sup-step3"><h2 data-t="step3"></h2>
<div class="f"><label for="sup-backup" data-t="backup"></label><input type="file" id="sup-backup" accept=".json,application/json"><p class="note" data-h="backupHow"></p><p class="err" id="sup-backup-err"></p><div class="warn" id="sup-backup-old" role="status" style="margin:8px 0 0" hidden></div></div>
<div class="f" style="margin:0"><label for="sup-events" data-t="events"></label><input type="file" id="sup-events" accept=".csv,text/csv"><p class="note" data-h="eventsHow"></p><p class="err" id="sup-events-err"></p></div></div>
<div class="card"><h2 data-t="step4"></h2><div id="sup-list"></div>
<div class="f" data-f="consent" style="margin-top:16px"><label class="chk"><input type="checkbox" id="sup-consent"><span data-t="consent"></span></label><p class="note" data-t="privacy"></p></div>
<div class="row"><button type="submit" class="go" id="sup-send" data-t="send"></button><button type="button" id="sup-save" data-t="save"></button></div>
<p class="st" id="sup-sending" role="status"></p><p class="err" id="sup-err" role="alert"></p></div></form>
<div class="card" id="sup-done" hidden><h2 data-t="sentTitle"></h2><p id="sup-done-text"></p><button type="button" id="sup-another" data-t="another"></button></div></div>`;

    const $ = (id) => root.querySelector('#sup-' + id);
    const form = root.querySelector('form'), log = new R.LogBuffer();
    let newest = '', backup = null, events = '', id = '', created = '', sentTo = '', sending = false, checked = false, lastLine = 0, live = 0;
    const errors = { rec: '', backup: '', events: '', send: '' }; // keys of texts, so they follow the language

    const recorder = new Recorder((line) => {
        lastLine = Date.now();
        log.add(line, new Date().toTimeString().slice(0, 8) + '.' + String(Date.now() % 1000).padStart(3, '0') + ' ');
    }, (error) => {
        clearInterval(live);
        if (error) errors.rec = 'recLost';
        update();
    });

    const state = () => ({
        area: $('area').value, control: $('control').value, model: $('model').value, frequency: $('frequency').value,
        steps: $('steps').value, happened: $('happened').value, expected: $('expected').value, email: $('email').value,
        newestConfirmed: $('newest').checked, consent: $('consent').checked, website: $('x7').value, newest,
        log: log.lines ? log.text() : '', logFirmware: log.firmware, backup, events,
        lang, browser: navigator.userAgent, created,
    });
    const backupAge = () => (backup ? R.backupAge(backup.firmware, newest, $('area').value) : '');

    /** Number and time stay the same for every attempt, so the receiver knows a repeated report. */
    function number() { if (!id) { id = R.reportId(); created = new Date().toISOString(); } }

    /** Everything that depends on what was filled in. */
    function update() {
        const a = $('area').value, recording = recorder.running;
        $('device').hidden = $('step2').hidden = $('step3').hidden = !R.needsDevice(a);
        root.querySelector('[data-f=newest]').hidden = !R.needsNewest(a);
        root.querySelector('[data-f=newest] span').textContent = t('newest', { v: newest ? ` (${newest})` : '' });
        $('rec').hidden = !serialSupported(); $('norec').hidden = serialSupported();
        $('start').disabled = recording; $('stop').disabled = $('restart').disabled = !recording;
        showLive();
        $('rec-err').textContent = errors.rec ? t(errors.rec) : '';
        const age = backupAge();
        $('backup-old').hidden = age !== 'old';
        $('backup-old').textContent = age === 'old' ? t('backupOld', { v: backup.firmware, n: newest }) : '';
        $('backup-err').textContent = age === 'refused' ? t('backupRefused', { v: backup.firmware, n: newest, d: R.DEFAULTS_SINCE }) : errors.backup ? t(errors.backup) : '';
        $('events-err').textContent = errors.events ? t(errors.events) : '';
        attachments();
        marks();
        $('send').disabled = $('save').disabled = sending;
        $('sending').textContent = sending ? t('sending') : '';
        $('done-text').innerHTML = id && sentTo ? t('sentText', { id: esc(id), email: esc(sentTo) }) : '';
    }

    function showLive() {
        $('live').hidden = !log.lines;
        if (log.lines) { $('live').textContent = log.last(200); $('live').scrollTop = $('live').scrollHeight; }
        const silent = recorder.running && Date.now() - lastLine > SILENT_MS;
        $('rec-st').textContent = !recorder.running ? '' : silent ? t('recSilent') : t('recRunning', { n: log.lines });
    }

    function attachments() {
        const device = R.needsDevice($('area').value);
        const list = !device ? [] : [
            log.lines && !recorder.running && { key: 'log', name: t('recording'), text: log.text() },
            backup && backupAge() !== 'refused' && { key: 'backup', name: t('backup') + (backup.firmware ? ` (${backup.firmware})` : ''), text: backup.text },
            events && { key: 'events', name: t('events'), text: events },
        ].filter(Boolean);
        $('list').innerHTML = `<p style="margin-top:0">${t(list.length ? 'attached' : 'nothing')}</p>${list.map((f) => `<div class="att"><details><summary>${esc(f.name)}, ${Math.max(1, Math.round(R.bytes(f.text) / 1024))} kB</summary><pre></pre></details><button type="button" data-remove="${f.key}">${t('remove')}</button></div>`).join('')}${list.length ? `<p class="note">${t('masked')}</p>` : ''}`;
        $('list').querySelectorAll('pre').forEach((pre, i) => { pre.textContent = list[i].text.slice(0, PREVIEW) + (list[i].text.length > PREVIEW ? '\n...' : ''); });
    }

    /** Red marks appear after the first attempt to send and go away as the fields are filled in. */
    function marks() {
        const f = checked ? state() : null, bad = f ? R.problems(f) : [];
        root.querySelectorAll('[data-f]').forEach((el) => el.classList.toggle('bad', bad.includes(el.dataset.f)));
        root.querySelectorAll('[data-f=newest] .chk,[data-f=consent] .chk').forEach((el) => { el.style.color = el.closest('.bad') ? '#b91c1c' : ''; });
        $('err').textContent = bad.length ? (bad.length === 1 && bad[0] === 'log' ? t('logOld', { v: f.logFirmware, n: newest }) : t('fix') + (bad.includes('log') ? ' ' + t('logOld', { v: f.logFirmware, n: newest }) : '')) : errors.send ? t(errors.send) : '';
        return bad;
    }

    function texts() {
        root.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
        root.querySelectorAll('[data-h]').forEach((el) => { el.innerHTML = t(el.dataset.h); }); // own texts with links
        update();
    }

    $('start').addEventListener('click', async () => {
        if (log.lines && !confirm(t('recReplace'))) return;
        errors.rec = '';
        $('start').disabled = true;
        try {
            await recorder.start();
            log.clear(); // only now: cancelling the list of ports keeps the old recording
            lastLine = Date.now();
            clearInterval(live);
            live = setInterval(showLive, 300);
        } catch (e) {
            if (e.name !== 'NotFoundError') { console.warn(e); errors.rec = 'recOpenFailed'; } // NotFoundError = no port chosen
        }
        update();
    });
    $('stop').addEventListener('click', () => recorder.stop());
    $('restart').addEventListener('click', () => recorder.restart().catch((e) => console.warn(e)));
    window.addEventListener('beforeunload', (e) => { if (recorder.running) e.preventDefault(); });

    function onFile(name, limit, read) {
        $(name).addEventListener('change', async () => {
            const file = $(name).files[0];
            if (!file) return;
            errors[name] = '';
            try {
                if (file.size > limit * 2) throw new Error('tooBig');
                const result = read(await file.text());
                if (R.bytes(result.text === undefined ? result : result.text) > limit) throw new Error('tooBig');
                return result;
            } catch (e) {
                errors[name] = e.message === 'tooBig' ? 'tooBig' : name + 'Wrong';
                read(null);
                $(name).value = '';
            } finally { update(); }
        });
    }
    onFile('backup', R.LIMITS.backup, (text) => {
        backup = text === null ? null : R.readBackup(text);
        if (backup && !$('control').value) $('control').value = backup.control;
        return backup;
    });
    onFile('events', R.LIMITS.events, (text) => { events = text === null ? '' : R.readEvents(text); return events; });

    $('list').addEventListener('click', (e) => {
        const key = e.target.dataset.remove;
        if (key === 'log') log.clear();
        if (key === 'backup') { backup = null; $('backup').value = ''; }
        if (key === 'events') { events = ''; $('events').value = ''; }
        if (key) update();
    });
    form.addEventListener('change', (e) => { if (e.target.type !== 'file') update(); });
    form.addEventListener('input', () => { errors.send = ''; if (checked) marks(); });

    $('save').addEventListener('click', () => {
        number();
        const f = state();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(R.buildReport(f, id), null, 1)], { type: 'application/json' }));
        a.download = `buco-error-report-${id}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (sending) return;
        errors.send = recorder.running ? 'stopFirst' : '';
        checked = true;
        const bad = marks();
        if (bad.length || errors.send) {
            const first = root.querySelector('.bad select,.bad textarea,.bad input');
            if (first) first.focus();
            return;
        }
        sending = true; number();
        const f = state(), body = JSON.stringify(R.buildReport(f, id)), stop = new AbortController(), timer = setTimeout(() => stop.abort(), SEND_TIMEOUT_MS);
        update();
        try {
            if (R.bytes(body) > R.LIMITS.total) throw new Error('too big');
            // text/plain: the receiver cannot answer the question a browser asks before sending JSON elsewhere.
            const r = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, signal: stop.signal });
            const answer = await r.json();
            if (!answer.ok) { errors.send = answer.error === 'limit' ? 'limit' : 'sendFailed'; console.warn('report refused:', answer.error); }
            else { sentTo = f.email.trim(); form.hidden = true; $('done').hidden = false; $('done').scrollIntoView({ block: 'center' }); }
        } catch (err) { console.warn(err); errors.send = 'sendFailed'; }
        clearTimeout(timer);
        sending = false;
        update();
    });

    /** The next report keeps the e-mail, the device and its control type. */
    $('another').addEventListener('click', () => {
        for (const k of ['area', 'frequency', 'steps', 'happened', 'expected', 'backup', 'events']) $(k).value = '';
        $('newest').checked = $('consent').checked = false;
        log.clear(); backup = null; events = ''; id = created = sentTo = ''; checked = false;
        errors.rec = errors.backup = errors.events = errors.send = '';
        form.hidden = false; $('done').hidden = true;
        update();
        root.scrollIntoView();
    });

    texts();
    // Unknown (no answer) = the version is not checked, a report must not depend on it.
    fetch(new URL('../manifest.json', import.meta.url), { cache: 'no-cache' }).then((r) => r.json())
        .then((m) => { if (/^\d+\.\d+\.\d+$/.test(m.version)) { newest = m.version; update(); } })
        .catch((e) => console.warn(e));
    return { setLang(l) { lang = l; texts(); } };
}
