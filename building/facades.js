/**
 * Building model - facade views for printing: an overview, every direction seen
 * straight from the front, glass roofs from above. Used by ui.js.
 *
 * Every counted window is described on exactly one sheet, so the sums of the
 * sheets are those of the page. Windows hidden behind another part of the
 * building (courtyards, wings) come on a further sheet with that part cut off.
 *
 * frame = { right, up, toward, clip, x0, x1, y0, y1 }: a picture without
 * perspective. toward points from the building to the viewer, everything nearer
 * than clip (measured along toward) is cut off; x and y are metres along right and up.
 */
import { DIRS, azimuth, dirOf, isCounted } from './count.js';
import { products } from './windows.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const R = Math.PI / 180;
/** Sheet and picture in millimetres. */
const SHEET = { w: 420, h: 296 }, PIC = { x: 34, y: 24, w: 272, h: 254 }, SIDE = { x: 314, w: 96, bottom: 284 };
const DPMM = 8;
const SEEN = 0.35; // share of a product that must be visible to be described on a sheet

/** Azimuth in the axes of the model that most of the glass faces. */
function mainAzimuth(panes) {
    const n = new Map();
    for (const w of panes) {
        const a = azimuth(w, 0), k = Math.round(a / 5) % 72, o = n.get(k) || { s: 0, c: 0, area: 0 }, m = w.width * w.height;
        o.s += Math.sin(a * R) * m; o.c += Math.cos(a * R) * m; o.area += m;
        n.set(k, o);
    }
    const b = [...n.values()].reduce((x, y) => (y.area > x.area ? y : x));
    return (Math.atan2(b.s, b.c) / R + 360) % 360;
}
export function facadeAxes(az) { const d = [Math.sin(az * R), Math.cos(az * R), 0]; return { right: [-d[1], d[0], 0], up: [0, 0, 1], toward: d }; }
/** From above, true north at the top. */
export function roofAxes(north) { const u = [-Math.sin(north * R), Math.cos(north * R), 0]; return { right: [u[1], -u[0], 0], up: u, toward: [0, 0, 1] }; }

const half = (w, v) => Math.abs(dot(w.u, v)) * w.width / 2 + Math.abs(dot(w.w, v)) * w.height / 2;
/** Nearest point of a window as it is drawn: on the face of the wall. */
const front = (w, d) => dot(w.c, d) + half(w, d) + dot(w.out, d) * (w.reveal + 0.04);
export function boxOf(panes, ax) {
    const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (const w of panes) {
        const x = dot(w.c, ax.right), y = dot(w.c, ax.up), hx = half(w, ax.right), hy = half(w, ax.up);
        b.x0 = Math.min(b.x0, x - hx); b.x1 = Math.max(b.x1, x + hx); b.y0 = Math.min(b.y0, y - hy); b.y1 = Math.max(b.y1, y + hy);
    }
    return b;
}
function margin(b) { const m = Math.max(2, Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.04); return { x0: b.x0 - m, x1: b.x1 + m, y0: b.y0 - m, y1: b.y1 + m }; }
const median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];

/** A long facade in parts side by side, so that the numbers stay readable. */
function slices(list, ax) {
    const b = boxOf(list.flatMap((p) => p.panes), ax), W = b.x1 - b.x0, scale = PIC.w / (W * 1.08);
    if ((b.y1 - b.y0) * scale > PIC.h) return [list];
    const wide = median(list.flatMap((p) => p.panes.map((w) => 2 * half(w, ax.right)))) * scale;
    const high = Math.floor(PIC.h / ((b.y1 - b.y0) * 1.08 * scale)); // wider than this the height would be the limit
    const n = Math.max(1, Math.min(4, high, Math.ceil(4 / Math.max(wide, 0.1))));
    const out = Array.from({ length: n }, () => []);
    for (const p of list) { const c = boxOf(p.panes, ax); out[Math.min(n - 1, Math.floor(((c.x0 + c.x1) / 2 - b.x0) / W * n))].push(p); }
    return out.filter((l) => l.length);
}

/**
 * -> { sheets: [{ dir, az, frame, products, cut, part, parts }], lost: [product] }
 * seen(frame) -> share(w): how much of the window is visible in that picture, 0..1
 */
export async function planSheets(data, sel, seen, pause = async () => {}) {
    const all = products(data.wins.filter((w) => isCounted(w, sel)), { motors: sel.motors, limits: sel.limits }), sheets = [], lost = [];
    for (const dir of DIRS) {
        let left = all.filter((p) => dirOf(p.panes[0], sel.north) === dir);
        if (!left.length) continue;
        const roof = dir === 'roof', az = roof ? null : mainAzimuth(left.flatMap((p) => p.panes)), ax = roof ? roofAxes(sel.north) : facadeAxes(az), mine = [];
        const look = (clip) => {
            const share = seen({ ...ax, clip, ...margin(boxOf(left.flatMap((p) => p.panes), ax)) });
            return left.filter((p) => { let a = 0, s = 0; for (const w of p.panes) { const m = w.width * w.height; a += m; s += m * share(w); } return s / a >= SEEN; });
        };
        for (let cut = false; left.length; cut = true) {
            let clip = null, got = [];
            if (!cut) got = look(null);
            else {
                // Cut just in front of the hidden windows, where the most of them appear.
                const at = left.map((p) => Math.max(...p.panes.map((w) => front(w, ax.toward)))).sort((a, b) => b - a), steps = at.filter((v, i) => !i || at[i - 1] - v > 0.05), every = Math.max(1, steps.length / 16);
                const tries = new Set([0]);
                for (let i = 0; i < steps.length; i += every) tries.add(Math.floor(i));
                for (const i of tries) { const g = look(steps[i] + 0.1); if (g.length > got.length) { got = g; clip = steps[i] + 0.1; } }
            }
            await pause();
            if (got.length) {
                for (const l of slices(got, ax)) mine.push({ dir, az: roof ? null : (az + sel.north + 720) % 360, cut, products: l, frame: { ...ax, clip, ...margin(boxOf(l.flatMap((p) => p.panes), ax)) } });
                const on = new Set(got);
                left = left.filter((p) => !on.has(p));
            } else if (cut) { lost.push(...left); break; }
        }
        mine.forEach((s, i) => sheets.push({ ...s, part: i + 1, parts: mine.length }));
    }
    return { sheets, lost };
}

// ----- the pages

/** Frame made wider or higher to the shape w x h; the building stays in the middle. */
function shaped(f, w, h) {
    const x = (f.x0 + f.x1) / 2, y = (f.y0 + f.y1) / 2, s = Math.max((f.x1 - f.x0) / w, (f.y1 - f.y0) / h) / 2;
    return { ...f, x0: x - w * s, x1: x + w * s, y0: y - h * s, y1: y + h * s };
}
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const ink = (c) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] > 0.58 ? '#111' : '#fff');
const css = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join()})`;

/**
 * Compass with the building from above in the middle, north at the top; marks
 * are the windows described on the sheet. az = direction the facade faces: an
 * arrow comes from there. size in millimetres.
 */
export function rose({ names, plan, marks = [], dir = null, az = null, size = 62 }) {
    const r = size / 2, q = r * 0.52, at = (a, d) => [r + Math.sin(a * R) * d, r - Math.cos(a * R) * d], f = (v) => v.toFixed(2);
    const ticks = DIRS.slice(0, 8).map((d, i) => {
        const a = i * 45, big = i % 2 === 0, tip = at(a, r * 0.84), b = at(a - (big ? 7 : 5), r * 0.66), c = at(a + (big ? 7 : 5), r * 0.66), n = at(a, r * 0.94), on = d === dir;
        return `<path d="M${tip.map(f)}L${b.map(f)}L${c.map(f)}Z" fill="${on ? '#dc2626' : big ? '#374151' : '#b6bcc6'}"/><text data-rose="${d}" x="${f(n[0])}" y="${f(n[1] + 1.3)}" font-size="${big ? 3.8 : 3}" font-weight="${on || big ? 700 : 400}" fill="${on ? '#dc2626' : '#111'}" text-anchor="middle">${esc(names[i])}</text>`;
    }).join('');
    let arrow = '';
    if (az !== null) {
        const a = at(az, r * 0.65), b = at(az, r * 0.46), c = at(az - 90, 2.6), e = at(az + 90, 2.6), o = [a[0] + c[0] - r, a[1] + c[1] - r], p = [a[0] + e[0] - r, a[1] + e[1] - r];
        arrow = `<path data-arrow="${f(az)}" d="M${b.map(f)}L${o.map(f)}L${p.map(f)}Z" fill="#dc2626"/>`;
    }
    const inner = plan ? `<image href="${plan}" x="${f(r - q * 0.94)}" y="${f(r - q * 0.94)}" width="${f(q * 1.88)}" height="${f(q * 1.88)}" clip-path="circle(${f(q * 0.94)}px at 50% 50%)"/>` : '';
    // marks: [x, y] from -1 to 1 over the picture of the plan
    return `<svg class="rose" viewBox="0 0 ${size} ${size}" style="width:${size}mm;height:${size}mm"><circle cx="${r}" cy="${r}" r="${f(r * 0.66)}" fill="#fff" stroke="#9ca3af" stroke-width=".25"/>${inner}${marks.map(([x, y]) => `<circle cx="${f(r + x * q * 0.94)}" cy="${f(r - y * q * 0.94)}" r=".55" fill="#dc2626"/>`).join('')}${ticks}${arrow}</svg>`;
}

const STYLE = `@page{size:A3 landscape;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#111;font-family:Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.p{position:relative;width:${SHEET.w}mm;height:${SHEET.h}mm;overflow:hidden;break-after:page}.p:last-child{break-after:auto}
.p>*{position:absolute}h1{left:10mm;top:8mm;margin:0;font-size:6.2mm;white-space:nowrap;max-width:290mm;overflow:hidden;text-overflow:ellipsis}h1 small{font-weight:400;font-size:.65em;color:#4b5563}
.pic{object-fit:fill;border:.2mm solid #d1d5db}.side{left:${SIDE.x}mm;top:8mm;width:${SIDE.w}mm}.rose{display:block;margin:0 auto}.face{text-align:center;font-size:3.6mm;margin:0 0 1mm}
table{border-collapse:collapse;width:100%;table-layout:fixed;margin-top:2mm}td,th{text-align:right;padding:0 1mm;border-bottom:.15mm solid #d1d5db;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
td:first-child,th:first-child{text-align:left}th{font-weight:600}col.n{width:20mm}col.k{width:11mm}td b{display:inline-block;min-width:7mm;text-align:center;border-radius:.6mm;line-height:1.15}td.name{text-align:left}
.warn{font-size:3.1mm;line-height:1.35;border:.25mm solid #f59e0b;background:#fff7ed;padding:1.2mm 2mm;margin:0 0 1.5mm}.foot{left:10mm;bottom:5mm;font-size:3mm;color:#4b5563;max-width:296mm}.no{right:10mm;bottom:5mm;font-size:3mm;color:#4b5563}.sum{font-size:4.4mm;margin:1mm 0;text-align:center}`;

/**
 * The whole document. zones = { names, rgb(i), of(w) } or null; view = view3d.js.
 * -> { html, lost } or null when alive() says that the model was closed.
 */
export async function facadePages({ work, t, zones, view, date, alive, pause }) {
    const { data, sel, name } = work, W = data.wins, at = new Map(W.map((w, i) => [w, i])), dirs = t('dirs').split(' ');
    const GREEN = [0.09, 0.4, 0.2], NONE = [0.35, 0.35, 0.38], OFF = [0.87, 0.88, 0.9];
    const zoneOf = (w) => (zones ? zones.of(w) : undefined);
    const colour = (w) => { const z = zoneOf(w); return !zones ? GREEN : z === undefined ? NONE : zones.rgb(z); };
    const pale = (c) => c.map((v) => 0.72 + v * 0.28);
    const plan = await planSheets(data, sel, (f) => {
        const k = Math.min(1800 / (f.x1 - f.x0), 1800 / (f.y1 - f.y0), 60), w = Math.max(16, Math.round((f.x1 - f.x0) * k)), h = Math.max(16, Math.round((f.y1 - f.y0) * k)), n = view.seen(f, w, h);
        const px = w * h / ((f.x1 - f.x0) * (f.y1 - f.y0));
        return (p) => { const a = p.width * p.height * Math.abs(dot(p.out, f.toward)) * px; return a < 1 ? 0 : Math.min(1, n[at.get(p)] / a); };
    }, pause);
    if (!alive()) return null;
    const counted = W.map((w) => isCounted(w, sel)), total = plan.sheets.length + 1, done = plan.sheets.flatMap((s) => s.products), everything = [...done, ...plan.lost];

    // The building from above for the compass: a square with the building in a circle
    const top = roofAxes(sel.north), tb = boxOf(W, top), mx = (tb.x0 + tb.x1) / 2, my = (tb.y0 + tb.y1) / 2;
    const rad = Math.max(3, ...W.map((w) => Math.hypot(dot(w.c, top.right) - mx, dot(w.c, top.up) - my))) * 1.06;
    const planPic = view.capture({ ...top, clip: null, x0: mx - rad, x1: mx + rad, y0: my - rad, y1: my + rad }, 420, 420, () => OFF);
    const marksOf = (l) => l.flatMap((p) => p.panes.map((w) => [(dot(w.c, top.right) - mx) / rad, (dot(w.c, top.up) - my) / rad]));
    const compass = (o) => rose({ names: dirs, plan: planPic, ...o }) + (work.confirmed ? '' : `<div class="warn">${esc(t('vNorth'))}</div>`);

    const sums = (list, key) => { const m = new Map(); for (const p of list) for (const w of p.panes) { const k = key(w), o = m.get(k) || { w: 0, m: 0 }; o.w++; if (w === p.panes[0]) o.m += p.motors; m.set(k, o); } return m; };
    const head = (cols, first) => `<colgroup>${cols}</colgroup><tr>${first}<th>${esc(t('vWindows'))}</th><th>${esc(t('motorsOn'))}</th></tr>`;
    const nums = (o) => `<td>${o.w}</td><td>${o.m}</td>`;
    /** Storeys and zones of a sheet; letters get smaller when there are many rows. */
    function tables(list, room, storeys) {
        const s = storeys ? [...sums(list, (w) => w.storey)].sort((a, b) => data.levels.indexOf(b[0]) - data.levels.indexOf(a[0])) : [], z = zones ? [...sums(list, zoneOf)].sort((a, b) => (a[0] ?? 999) - (b[0] ?? 999)) : [];
        const row = Math.min(5.4, (room - 4) / (s.length + z.length + (storeys ? 2 : 0) + (zones ? 1 : 0)));
        const sum = list.reduce((a, p) => ({ w: a.w + p.panes.length, m: a.m + p.motors }), { w: 0, m: 0 });
        const box = `style="font-size:${(row * 0.66).toFixed(2)}mm;line-height:${(row - 0.15).toFixed(2)}mm"`;
        return (storeys ? `<table ${box}>${head('<col><col class="n"><col class="n">', `<th>${esc(t('storey'))}</th>`)}${s.map(([k, o]) => `<tr><td>${esc(k)}</td>${nums(o)}</tr>`).join('')}<tr data-total="${sum.w},${sum.m}"><th>${esc(t('total'))}</th><th>${sum.w}</th><th>${sum.m}</th></tr></table>` : '')
            + (zones ? `<table ${box}>${head('<col class="k"><col><col class="n"><col class="n">', `<th colspan="2" style="text-align:left">${esc(t('zones'))}</th>`)}${z.map(([k, o]) => { const c = k === undefined ? NONE : zones.rgb(k); return `<tr><td><b style="background:${css(c)};color:${ink(c)}">${k === undefined ? '–' : k + 1}</b></td><td class="name">${esc(k === undefined ? t('vNoZone') : zones.names[k])}</td>${nums(o)}</tr>`; }).join('')}</table>` : '');
    }
    const page = (i, title, small, body) => `<section class="p"><h1 style="font-size:${Math.min(6.2, 290 / (0.56 * (name.length + title.length + 3) + 0.34 * small.length)).toFixed(2)}mm">${esc(name)} – ${esc(title)} <small>${esc(small)}</small></h1>${body}<div class="no">${i} / ${total}</div></section>`;
    const pic = (src, x, y, w, h) => `<img class="pic" src="${src}" alt="" style="left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm">`;

    // Overview
    const warns = [data.open.length && t('wOpen', { list: data.open.join(', ') }), zones && !work.zones.approved && t('vZones'), plan.lost.length && t('vLost', { n: plan.lost.reduce((s, p) => s + p.panes.length, 0) })].filter(Boolean);
    const look = (a) => view.capture({ from: [Math.sin((a - sel.north) * R), Math.cos((a - sel.north) * R), 0.62] }, 145 * DPMM, 124 * DPMM, (i) => (counted[i] ? colour(W[i]) : OFF));
    const corners = [[315, 7], [45, 1], [225, 5], [135, 3]].map(([a, d], i) => { const x = 10 + (i % 2) * 149, y = 20 + (i >> 1) * 132; return pic(look(a), x, y, 145, 124) + `<div style="left:${x + 2}mm;top:${y + 2}mm;font-size:5mm;font-weight:700">${esc(dirs[d])}</div>`; }).join('');
    const pages = [page(1, t('vOverview'), date, `${corners}<div class="side">${compass({})}<p class="sum">${esc(t('vWindows'))}: <b>${everything.reduce((s, p) => s + p.panes.length, 0)}</b> · ${esc(t('motorsOn'))}: <b>${everything.reduce((s, p) => s + p.motors, 0)}</b></p>${warns.map((x) => `<div class="warn">${esc(x)}</div>`).join('')}${zones ? tables(everything, 190 - warns.length * 16 - (work.confirmed ? 0 : 10), false) : ''}</div>`)];

    for (const [i, s] of plan.sheets.entries()) {
        await pause();
        if (!alive()) return null;
        const here = new Set(s.products.flatMap((p) => p.panes)), f = shaped(s.frame, PIC.w, PIC.h), k = PIC.w / (f.x1 - f.x0);
        const src = view.capture(f, PIC.w * DPMM, PIC.h * DPMM, (n) => (!counted[n] ? OFF : here.has(W[n]) ? colour(W[n]) : pale(colour(W[n]))));
        const X = (w) => (dot(w.c, f.right) - f.x0) * k, Y = (w) => (f.y1 - dot(w.c, f.up)) * k, text = [];
        // A number wider than a narrow pane stays readable: it is written on its own colour.
        const put = (x, y, size, z) => text.push(`<text class="z" stroke="${css(zones.rgb(z))}" stroke-width="${(size * 0.22).toFixed(2)}" paint-order="stroke" x="${x.toFixed(2)}" y="${(y + size * 0.36).toFixed(2)}" font-size="${size.toFixed(2)}" fill="${ink(zones.rgb(z))}">${z + 1}</text>`);
        const fits = (w, h, z) => Math.min(3.4, h * 0.8, w * 0.9 / (0.58 * String(z + 1).length));
        /** Size of the number that fits into a pane, also when the pane is turned (glass roofs). */
        const size = (w) => {
            const n = 0.58 * String(zoneOf(w) + 1).length, side = (v) => [Math.abs(dot(v, f.right)), Math.abs(dot(v, f.up))];
            const fit = Math.min(3.4, ...[[w.u, w.width], [w.w, w.height]].map(([v, l]) => { const [a, b] = side(v), q = Math.hypot(a, b) || 1; return 0.9 * l * k * q / ((a * n + b * 0.95) / q); }));
            return Math.max(fit, Math.min(1.5, 2 * half(w, f.up) * k * 0.8));
        };
        if (zones) for (const p of s.products) {
            const same = p.panes.every((w) => zoneOf(w) === zoneOf(p.panes[0]));
            // Panes too small for a number of their own share one.
            if (same && zoneOf(p.panes[0]) !== undefined && p.panes.some((w) => size(w) < 1.4) && p.panes.length > 1) {
                const b = boxOf(p.panes, f), z = zoneOf(p.panes[0]);
                put(((b.x0 + b.x1) / 2 - f.x0) * k, (f.y1 - (b.y0 + b.y1) / 2) * k, fits((b.x1 - b.x0) * k, (b.y1 - b.y0) * k, z), z);
            } else for (const w of p.panes) if (zoneOf(w) !== undefined) put(X(w), Y(w), size(w), zoneOf(w));
        }
        let last = Infinity;
        const names = s.dir === 'roof' ? '' : [...sumsY(s.products, Y)].sort((a, b) => b[1] - a[1]).map(([n, y]) => { if (last - y < 3.2) return ''; last = y; return `<text x="${PIC.x - 1.5}" y="${(PIC.y + y + 1).toFixed(2)}" font-size="2.9" text-anchor="end"><title>${esc(n)}</title>${esc(cut(n, 15))}</text>`; }).join('');
        const title = s.dir === 'roof' ? t('vRoofs') : `${t('vFacade')} ${dirs[DIRS.indexOf(s.dir)]}`;
        const overlay = `<svg viewBox="0 0 ${SHEET.w} ${SHEET.h}" style="left:0;top:0;width:${SHEET.w}mm;height:${SHEET.h}mm">${names}<g transform="translate(${PIC.x} ${PIC.y})" text-anchor="middle" font-weight="700">${text.join('')}</g></svg>`;
        const roseSize = 62, room = SIDE.bottom - 8 - roseSize - 7 - (work.confirmed ? 0 : 10);
        pages.push(page(i + 2, title, [s.parts > 1 && `${s.part} / ${s.parts}`, s.cut && t('vCut')].filter(Boolean).join(' · '), `${pic(src, PIC.x, PIC.y, PIC.w, PIC.h)}${overlay}<div class="side">${compass({ dir: s.dir === 'roof' ? null : s.dir, az: s.az, marks: marksOf(s.products), size: roseSize })}<p class="face">${s.az === null ? '' : `${esc(dirs[DIRS.indexOf(s.dir)])} ${Math.round(s.az) % 360}°`}</p>${tables(s.products, room, true)}</div><div class="foot">${esc(t('vPale'))}</div>`));
    }
    return { html: `<!DOCTYPE html><meta charset="utf-8"><title>${esc(name)} - ${esc(t('vFile'))}</title><style>${STYLE}</style>${pages.join('')}`, lost: plan.lost };
}
/** Storey -> mean height of its windows on the sheet. */
function sumsY(list, Y) {
    const m = new Map();
    for (const p of list) for (const w of p.panes) { const o = m.get(w.storey) || [0, 0]; o[0] += Y(w); o[1]++; m.set(w.storey, o); }
    return [...m].map(([k, [s, n]]) => [k, s / n]);
}
