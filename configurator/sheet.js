/** Answers + language -> finished A3 sheet (input of both renderers). */
import { resolve, partsList } from './rules.js';
import { build, wrap } from './layout.js';
import { texts } from './texts.js';

export const VERSION = '1.0';
const NOTE_CHARS = 138; // fits left of the parts list

export function sheetNotes(r, t) {
    const n = [];
    if (r.a.groupButton) n.push(t('nGroup'));
    if (r.a.ce && !r.io) n.push(t(r.sdn ? 'nCeSdn' : 'nCe'));
    if (r.wsc > 1) n.push(t('nWscId'));
    if (r.sdn) {
        n.push(t('nSdnLine'), t('nSdnWires'), t(r.sdn.psu ? 'nSdnPsu' : 'nSdnPe'));
        if (r.sdn.keypads) n.push(t('nSdnKeypad'));
        if (r.notices.includes('sdnMany')) n.push(t('sdnMany'));
    } else if (r.io) {
        n.push(t('nIoNet'), t('nIoPair'));
        if (r.station && r.a.wind) n.push(t('nIoWind'));
    } else if (r.bus === 'ib') n.push(t('nIb'), t('nLoop'));
    else n.push(t('nRs485'));
    if (r.station === 'm13') n.push(t(r.bus === 'ib' ? 'nBox' : 'nBoxRs'));
    if (r.notices.includes('tooMany')) n.push(t('nTooMany'));
    if (r.notices.includes('dceWarn')) n.push(t('nDce'));
    if (r.ctrls.includes('dc4_wm')) n.push(t('nPower45'));
    n.push(r.io ? t('nIoParts') : r.sdn ? t('nSdnEstimate', { t: r.a.total, n: r.sdn.hubs }) : t('nEstimate', { t: r.a.total, n: r.units }));
    return n.flatMap((s) => wrap(s, NOTE_CHARS));
}

export function makeSheet(answers, lang, lib, date = new Date()) {
    const t = texts(lang);
    const r = resolve(answers);
    const drawing = build(lib, r, t);
    const parts = {
        head: [t('pHeadRef'), r.io ? t('pHeadName') : `${t('pHeadName')} - ${t('pWhole')}`, t('pHeadN')],
        rows: partsList(r).map((p) => [p.ref, p.name || t(p.key), String(p.n)]),
    };
    const sheet = drawing.toSheet({
        contentLabel: t('tContent'), content: `BuCo ESP32: ${t('tTitle')}`, note: t('tNote'),
        projectLabel: t('tProject'), project: r.a.project, authorLabel: t('tAuthor'), author: r.a.author,
        dateLabel: t('tDate'), date: `${date.getDate()}.${date.getMonth() + 1}.${date.getFullYear()}`,
        versionLabel: t('tVersion'), version: VERSION,
    }, sheetNotes(r, t), parts);
    return { r, t, drawing, sheet };
}
