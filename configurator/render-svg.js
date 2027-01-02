/** Drawing model (toSheet() result) -> SVG text. Sheet mm = SVG user units. */
import { SHEET } from './model.js';

const LINE = 0.18; // mm
const EM = 1 / 0.716; // Arial: font size / cap height
const COLORS = {
    DEVICES: '#111', DEVICE_TEXT: '#111', MAINS_230V: '#15803d', DC_24V: '#dc2626', BUS_IB: '#1d4ed8',
    BUS_RS485: '#0891b2', BUS_SDN: '#0369a1', MOTOR_CABLE: '#a21caf', BUTTON_CABLE: '#c2410c', ETHERNET: '#6b7280', NOTES: '#111', FRAME: '#111',
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = (v) => String(Math.round(v * 1000) / 1000);
const pts = (a) => a.map((v) => n(v)).join(' ');

// Symbols keep their y-up coordinates inside a flipped group; a text flips back.
function text(t, flipped) {
    const anchor = { l: 'start', c: 'middle', r: 'end' }[t.align[0]];
    const dy = { b: 0, m: t.h / 2, t: t.h }[t.align[1]];
    const y = flipped ? t.y : SHEET.h - t.y;
    const tr = `translate(${n(t.x)} ${n(y)})${flipped ? ' scale(1 -1)' : ''}${t.rot ? ` rotate(${-t.rot})` : ''}`;
    return `<text transform="${tr}" y="${n(dy)}" font-size="${n(t.h * EM)}" text-anchor="${anchor}">${esc(t.s)}</text>`;
}

function symbol(name, s) {
    let o = `<symbol id="cfg-${name}" overflow="visible">`;
    s.prims.forEach((p) => {
        if (p[0] === 'L') o += `<path d="M${pts(p.slice(1, 3))}L${pts(p.slice(3))}"/>`;
        else if (p[0] === 'C') o += `<circle cx="${p[1]}" cy="${p[2]}" r="${p[3]}"/>`;
        else if (p[0] === 'P') o += `<path d="M${pts(p[2])}${p[1] ? 'Z' : ''}"/>`;
        else if (p[0] === 'F') o += `<path class="f" d="M${pts(p[1])}Z"/>`;
        else o += text({ x: p[1], y: p[2], h: p[3], rot: p[4], align: p[5], s: p[6] }, true);
    });
    return o + '</symbol>';
}

export function renderSvg(sheet, lib, label = (k) => k) {
    const used = [...new Set(sheet.items.map((i) => i.sym))];
    const poly = (w) => 'M' + w.pts.map((p) => `${n(p[0])} ${n(SHEET.h - p[1])}`).join('L');
    const stroke = (layer) => {
        const lt = lib.ltypes[lib.layers[layer].ltype];
        const dash = lt ? ` stroke-dasharray="${lt.map(Math.abs).join(' ')}"` : '';
        return `stroke="${COLORS[layer]}"${dash}`;
    };
    let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET.w} ${SHEET.h}" font-family="Arial, Helvetica, sans-serif">`
        // No stroke rule for the shapes: symbols are drawn through <use>, whose
        // content only INHERITS colour and width (each symbol has its own scale).
        + '<style>path,circle{fill:none}.f{fill:#111;stroke:none}text{fill:#111;stroke:none}</style>'
        + `<rect width="${SHEET.w}" height="${SHEET.h}" fill="#fff"/><defs>`;
    used.forEach((u) => { o += symbol(u, lib.symbols[u]); });
    o += '</defs><g>';
    sheet.items.forEach((i) => {
        o += `<use href="#cfg-${i.sym}" data-item="${esc(i.id)}" stroke="#111" stroke-width="${n(LINE / i.k)}" transform="translate(${n(i.x)} ${n(SHEET.h - i.y)}) scale(${n(i.k * 1000) / 1000} ${n(-i.k * 1000) / 1000})"/>`;
        lib.symbols[i.sym].labels.forEach(([key, x, y, h, rot, align]) => {
            o += text({ x: i.x + x * i.k, y: i.y + y * i.k, h: h * i.k, rot, align, s: label(key) }, false);
        });
    });
    o += `</g><g stroke-width="${LINE}">`;
    sheet.wires.forEach((w) => { o += `<path class="w" ${stroke(w.layer)} d="${poly(w)}"/>`; });
    sheet.lines.forEach((w) => { o += `<path ${stroke(w.layer)} d="${poly(w)}"/>`; });
    sheet.dots.forEach((d) => { o += `<circle cx="${n(d.x)}" cy="${n(SHEET.h - d.y)}" r="${n(d.r)}" style="fill:${COLORS[d.layer]}"/>`; });
    sheet.texts.forEach((t) => { if (t.s) o += text(t, false); });
    return o + '</g></svg>';
}
