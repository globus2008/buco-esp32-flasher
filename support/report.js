/**
 * Error report - everything that needs no page: what may leave the computer (filter of the
 * backup, masking), the limits and the report itself. Tests: scripts/support/test_report.mjs.
 */
export const AREAS = ['install', 'control', 'automation', 'sensors', 'gateways', 'tahoma', 'network', 'restarts', 'page', 'other'];
export const CONTROLS = ['ibplus', 'sdn', 'tahoma', 'unknown'];
export const MODELS = ['EQSP32RE', 'EQSP32CE', 'unknown'];
export const FREQUENCIES = ['always', 'sometimes', 'once'];
/** Hand-synced with LIMITS in scripts/support/Code.gs. */
export const LIMITS = { text: 5000, email: 200, log: 1300000, backup: 3000000, events: 1500000, total: 6000000 };

/** Who cannot install the firmware cannot run the newest one; an error of this page has nothing to do with it. */
export const needsNewest = (area) => area !== 'install' && area !== 'page';
/** An error of this page needs no data of a device. */
export const needsDevice = (area) => area !== 'page';

/** "1.0.9" < "1.0.10": < 0, 0 or > 0. */
export function compareVersions(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    return 0;
}
/** Only a known version can be too old. */
export const isOlder = (version, newest) => !!version && !!newest && compareVersions(version, newest) < 0;

/**
 * The version that changed default values last = `since` of the newest table in data/js/config-defaults.js
 * (test_report.mjs and the firmware build compare them).
 */
export const DEFAULTS_SINCE = '1.0.386';
/**
 * A backup of an older version: 'refused' when default values have changed since then, 'old' = only a warning, '' = fine.
 * The published firmware may not have the changed values yet, then they say nothing about the backup.
 */
export function backupAge(firmware, newest, area, since = DEFAULTS_SINCE) {
    if (!needsNewest(area) || !isOlder(firmware, newest)) return '';
    return isOlder(firmware, since) && !isOlder(newest, since) ? 'refused' : 'old';
}

/** E-mail addresses, Wi-Fi names and the PIN of a TaHoma box. */
export function maskText(text) {
    return String(text)
        .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '***@***')
        .replace(/(\[ WIFI CLIENT \][^"\n]*")[^\n]*(")/g, '$1***$2')
        .replace(/\b\d{4}-\d{4}-\d{4}\b/g, '****-****-****');
}

const SCHEDULES = 'lock-timer|timer|energy-timer|reset-to-auto|shading';
const KNOWN_FILE = new RegExp(`^(?:(?:zones|hardware|weather|moco-ids|rs485|rs485-ports|control-type|network|${SCHEDULES})\\.json|zones/\\d{1,3}\\.json|schedules/(?:${SCHEDULES})-\\d{1,3}\\.json)$`);
const SECRET_KEY = /password|passwd|token|secret|storedkey|salt|^hausername$/i;

/** A file picked by the visitor -> what of it may be sent. Throws 'notBackup' for anything else. */
export function readBackup(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('notBackup'); }
    if (!data || data.format !== 'buco-backup' || !data.files || typeof data.files !== 'object' || !data.files['zones.json']) throw new Error('notBackup');
    const files = {};
    for (const path of Object.keys(data.files)) if (KNOWN_FILE.test(path)) files[path] = data.files[path];
    const meta = data.meta || {}, firmware = /^\d+\.\d+\.\d+$/.test(meta.firmware) ? meta.firmware : '';
    const clean = { format: data.format, formatVersion: data.formatVersion, meta: { name: meta.name, createdAt: meta.createdAt, firmware, defaultsVersion: meta.defaultsVersion, defaultsSince: meta.defaultsSince }, files };
    const type = (files['control-type.json'] || {}).controlType;
    return {
        firmware,
        control: type === 'sdn' || type === 'tahoma' ? type : 'ibplus', // no file = IB+, as in the firmware
        text: maskText(JSON.stringify(clean, (k, v) => (SECRET_KEY.test(k) ? undefined : v), 1)),
    };
}

/** Log -> Export, category Event or Error. Throws 'notEvents'. */
export function readEvents(text) {
    if (!/^\uFEFF?"?timestamp"?[,;]"?zoneId"?[,;]"?function/.test(text)) throw new Error('notEvents');
    return maskText(text);
}

/** The recording: its beginning (the start of the device) and its end are kept, the middle of a long one is not. */
export class LogBuffer {
    constructor(head = 200000, tail = 1000000) {
        this.max = { head, tail };
        this.clear();
    }
    clear() {
        this.head = []; this.headSize = 0; this.tail = []; this.tailSize = 0; this.first = 0;
        this.dropped = 0; this.lines = 0; this.firmware = '';
    }
    add(line, time = '') {
        // eslint-disable-next-line no-control-regex
        const s = time + maskText(line.replace(/\x1b\[[0-9;]*m/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')).slice(0, 2000);
        const v = /firmware (\d+\.\d+\.\d+)/.exec(s);
        if (v) this.firmware = v[1];
        this.lines++;
        if (!this.tail.length && this.headSize + s.length < this.max.head) { this.head.push(s); this.headSize += s.length + 1; return; }
        this.headSize = this.max.head; // from here on everything goes to the end part
        this.tail.push(s); this.tailSize += s.length + 1;
        while (this.tailSize > this.max.tail) { this.tailSize -= this.tail[this.first].length + 1; this.tail[this.first++] = ''; this.dropped++; }
        if (this.first > 5000) { this.tail = this.tail.slice(this.first); this.first = 0; }
    }
    text() {
        const gap = this.dropped ? [`--- ${this.dropped} lines left out ---`] : [];
        return [...this.head, ...gap, ...this.tail.slice(this.first)].join('\n');
    }
    last(n) { return [...this.head.slice(-n), ...this.tail.slice(this.first)].slice(-n).join('\n'); }
}

export const bytes = (s) => new TextEncoder().encode(s || '').length;
export const isEmail = (s) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(s) && s.length <= LIMITS.email;

/** BR-270101-4F2A; made here, so that a repeated attempt keeps its number. */
export function reportId(now = new Date(), random = crypto.getRandomValues(new Uint8Array(2))) {
    const two = (n) => String(n).padStart(2, '0');
    return `BR-${two(now.getFullYear() % 100)}${two(now.getMonth() + 1)}${two(now.getDate())}-${[...random].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/** What is missing or wrong in the form, in the order of the page. */
export function problems(f) {
    const out = [], device = needsDevice(f.area);
    if (!AREAS.includes(f.area)) out.push('area');
    if (device && !CONTROLS.includes(f.control)) out.push('control');
    if (device && !MODELS.includes(f.model)) out.push('model');
    if (!FREQUENCIES.includes(f.frequency)) out.push('frequency');
    for (const k of ['steps', 'happened', 'expected']) if (!f[k] || !f[k].trim() || f[k].length > LIMITS.text) out.push(k);
    if (!isEmail((f.email || '').trim())) out.push('email');
    if (needsNewest(f.area) && !f.newestConfirmed) out.push('newest');
    // The device itself says that it runs an older firmware.
    if (needsNewest(f.area) && f.log && isOlder(f.logFirmware, f.newest)) out.push('log');
    if (!f.consent) out.push('consent');
    return out;
}

/** The body of the request. `f.backup` is the result of readBackup(), log and events are texts. */
export function buildReport(f, id) {
    const device = needsDevice(f.area), backup = device && f.backup && backupAge(f.backup.firmware, f.newest, f.area) !== 'refused' ? f.backup : null;
    return {
        id,
        website: f.website || '', // a field people do not see; robots fill it in
        report: {
            area: f.area, control: device ? f.control : '', model: device ? f.model : '', frequency: f.frequency,
            steps: f.steps.trim(), happened: f.happened.trim(), expected: f.expected.trim(), email: f.email.trim(),
            newestFirmware: f.newest || '', newestConfirmed: needsNewest(f.area) && !!f.newestConfirmed,
            backupFirmware: backup ? backup.firmware : '', logFirmware: (device && f.log && f.logFirmware) || '',
            pageLanguage: f.lang, browser: f.browser, created: f.created,
        },
        log: (device && f.log) || '', backup: backup ? backup.text : '', events: (device && f.events) || '',
    };
}
