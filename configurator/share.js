/**
 * Link to a drawing: #wiring?place=wall&total=24&v=1. No DOM.
 * The answers stand behind the #, which a browser never sends to the server.
 *
 * Only answers that differ from DEFAULTS are written, so a changed default value (or a renamed answer) would silently
 * change the drawings behind links already sent. Then raise VERSION and keep the old table for reading v=1;
 * test_rules.mjs fails as a reminder.
 */
import { DEFAULTS, CTRL, BMS, SDN_MOTORS, SDN_PSU, TAHOMA, IO_POWER } from './rules.js';

const VERSION = '1';
export const TEXT_MAX = { project: 32, author: 24 };
const VALUES = {
    motor: ['wt', 'sdn', 'io'], supply: ['ac', 'dc'], dcUnit: ['dc', 'dce'], place: ['box', 'wall', 'board'], floors: ['one', 'more'],
    station: ['m13', 'osb', 'wsc11', 'wsc11x2', 'soliris'], bms: BMS,
    sdnMotor: Object.keys(SDN_MOTORS), sdnPsu: Object.keys(SDN_PSU), tahoma: Object.keys(TAHOMA), ioPower: IO_POWER,
};

/** a = the valid answers of resolve() */
export function toQuery(a) {
    const q = new URLSearchParams();
    for (const [k, std] of Object.entries(DEFAULTS)) {
        if (k === 'types') {
            if (a.types.some(Boolean)) q.set(k, a.types.map((x) => x || '').join('.'));
        } else if (String(a[k]) !== String(std)) q.set(k, typeof std === 'boolean' ? (a[k] ? '1' : '0') : a[k]);
    }
    // Last on purpose: a link cut off on the way is recognised, and no name ending with a dot closes it
    q.set('v', VERSION);
    return q.toString();
}

/** Answers of the link; null when it is not complete. Anything unknown in it is ignored. */
export function fromQuery(query) {
    const q = new URLSearchParams(query);
    if (q.get('v') !== VERSION) return null;
    const a = { ...DEFAULTS, types: [...DEFAULTS.types] };
    for (const [k, std] of Object.entries(DEFAULTS)) {
        const s = q.get(k);
        if (s === null) continue;
        if (k === 'types') a.types = a.types.map((_, i) => (Object.keys(CTRL).includes(s.split('.')[i]) ? s.split('.')[i] : null));
        else if (typeof std === 'boolean') a[k] = s === '1';
        else if (typeof std === 'number') { if (/^\d{1,4}$/.test(s)) a[k] = +s; }
        else if (TEXT_MAX[k]) a[k] = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').slice(0, TEXT_MAX[k]);
        else if (VALUES[k].includes(s)) a[k] = s;
    }
    return a;
}
