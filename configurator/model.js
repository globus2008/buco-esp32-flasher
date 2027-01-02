/**
 * Wiring configurator - drawing model.
 *
 * A drawing is plain data, used by BOTH renderers (render-svg.js for the live
 * preview and print, render-dxf.js for AutoCAD), so preview and export can not
 * differ:
 *   items  [{id, sym, x, y}]              placed symbols (symbols.json)
 *   wires  [{layer, pts, from, to}]       from/to = "item.terminal" or null
 *   dots   [{x, y, layer}]                junction of wires
 *   lines  [{layer, pts}]                 other graphics
 *   texts  [{x, y, h, rot, align, s, layer}]
 * Everything is built in drawing units "u" (see build_symbols.py) and scaled
 * onto the A3 sheet in mm by toSheet().
 */
export const SHEET = { w: 420, h: 297, margin: 10, stamp: 16 };

const LINE_H = 4.2;

export class Drawing {
    constructor(lib) {
        this.lib = lib;
        this.items = [];
        this.wires = [];
        this.dots = [];
        this.lines = [];
        this.texts = [];
        this.byId = {};
    }

    place(id, sym, x, y) {
        if (!this.lib.symbols[sym]) throw new Error('unknown symbol ' + sym);
        if (this.byId[id]) throw new Error('duplicate item ' + id);
        const it = { id, sym, x, y };
        this.items.push(it);
        this.byId[id] = it;
        return it;
    }

    /** Sheet position of "item.terminal" (terminal names may contain dots). */
    at(ref) {
        const i = ref.indexOf('.');
        const it = this.byId[ref.slice(0, i)];
        const t = it && this.lib.symbols[it.sym].terminals[ref.slice(i + 1)];
        if (!t) throw new Error('unknown terminal ' + ref);
        return [it.x + t[0], it.y + t[1]];
    }

    /**
     * Wire along right angles. path entries:
     *   "item.terminal"       a terminal
     *   [x, y]                a point
     *   {x} / {y}             go horizontally / vertically to that coordinate
     *   {tap: [x, y], layer}  start on another wire (draws the junction dot)
     *   {path: [...]}         several of the above
     *   dot: layer            on the last {x}/{y}: ends on another wire
     * A missing corner in front of a point is added; the wire arrives
     * vertically.
     */
    wire(layer, steps) {
        const path = steps.flatMap((p) => p.path || [p]);
        const pts = [];
        path.forEach((p) => {
            const last = pts[pts.length - 1];
            let q;
            if (typeof p === 'string') q = this.at(p);
            else if (Array.isArray(p)) q = p;
            else if (p.tap) q = p.tap;
            else q = [p.x !== undefined ? p.x : last[0], p.y !== undefined ? p.y : last[1]];
            if (last && Math.abs(last[0] - q[0]) > 1e-6 && Math.abs(last[1] - q[1]) > 1e-6) pts.push([q[0], last[1]]);
            pts.push(q);
            if (p.tap || p.dot) this.dot(p.dot || p.layer, q[0], q[1]);
        });
        const ref = (p) => (typeof p === 'string' ? p : null);
        const clean = pts.filter((p, i) => !i || Math.abs(p[0] - pts[i - 1][0]) + Math.abs(p[1] - pts[i - 1][1]) > 1e-6);
        const w = { layer, pts: clean, from: ref(path[0]), to: ref(path[path.length - 1]) };
        this.wires.push(w);
        return w;
    }

    dot(layer, x, y) { this.dots.push({ layer, x, y }); }

    line(layer, pts) { this.lines.push({ layer, pts }); }

    text(s, x, y, h, align = 'lb', rot = 0, layer = 'NOTES') {
        this.texts.push({ s, x, y, h, rot, align, layer });
    }

    bounds() {
        let b = [Infinity, Infinity, -Infinity, -Infinity];
        const add = (x, y) => { b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; };
        this.items.forEach((it) => {
            const s = this.lib.symbols[it.sym].box;
            add(it.x + s[0], it.y + s[1]);
            add(it.x + s[2], it.y + s[3]);
        });
        [...this.wires, ...this.lines].forEach((w) => w.pts.forEach((p) => add(p[0], p[1])));
        this.texts.forEach((t) => textBox(t).forEach((p) => add(p[0], p[1])));
        return b;
    }

    /**
     * Scale onto the A3 sheet and add frame, title block and - below the
     * drawing - the notes (left) and the parts list (right).
     */
    toSheet(stamp, notes = [], parts = null) {
        const b = this.bounds();
        const m = SHEET.margin;
        const rows = parts ? parts.rows.length + 1 : 0;
        const foot = Math.max(notes.length, rows) * LINE_H + (notes.length || rows ? 6 : 0);
        const area = [m + 5, m + SHEET.stamp + foot + 5, SHEET.w - m - 5, SHEET.h - m - 5];
        const k = Math.min((area[2] - area[0]) / (b[2] - b[0]), (area[3] - area[1]) / (b[3] - b[1]), 0.75);
        const dx = (area[0] + area[2]) / 2 - k * (b[0] + b[2]) / 2;
        const dy = (area[1] + area[3]) / 2 - k * (b[1] + b[3]) / 2;
        const f = (p) => [p[0] * k + dx, p[1] * k + dy];
        const out = { scale: k, items: [], wires: [], dots: [], lines: [], texts: [] };
        this.items.forEach((it) => {
            const [x, y] = f([it.x, it.y]);
            out.items.push({ id: it.id, sym: it.sym, x, y, k });
        });
        this.wires.forEach((w) => out.wires.push({ ...w, pts: w.pts.map(f) }));
        this.lines.forEach((w) => out.lines.push({ ...w, pts: w.pts.map(f) }));
        this.dots.forEach((d) => { const [x, y] = f([d.x, d.y]); out.dots.push({ layer: d.layer, x, y, r: 0.9 * k }); });
        const addText = (t) => { const [x, y] = f([t.x, t.y]); out.texts.push({ ...t, x, y, h: t.h * k }); };
        this.texts.forEach(addText);
        titleBlock(out, stamp);
        footer(out, notes, parts);
        return out;
    }
}

/** Rough extent of a text (Arial averages 0.62 of the em per character). */
export function textBox(t) {
    const w = t.s.length * t.h / 0.716 * 0.56;
    const x0 = { l: 0, c: -w / 2, r: -w }[t.align[0]];
    const y0 = { b: 0, m: -t.h / 2, t: -t.h }[t.align[1]];
    const a = t.rot * Math.PI / 180;
    return [[x0, y0], [x0 + w, y0 + t.h], [x0, y0 + t.h], [x0 + w, y0]]
        .map(([x, y]) => [t.x + x * Math.cos(a) - y * Math.sin(a), t.y + x * Math.sin(a) + y * Math.cos(a)]);
}

function titleBlock(out, s) {
    const m = SHEET.margin;
    const [x0, y0, x1, y1] = [m, m, SHEET.w - m, SHEET.h - m];
    const top = y0 + SHEET.stamp;
    const mid = y0 + SHEET.stamp / 2;
    const c1 = x1 - 150;
    const c2 = x1 - 62;
    const L = (...pts) => out.lines.push({ layer: 'FRAME', pts });
    const T = (str, x, y, h) => out.texts.push({ s: str, x, y, h, rot: 0, align: 'lm', layer: 'FRAME' });
    L([x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]);
    L([x0, top], [x1, top]);
    L([c1, y0], [c1, top]);
    L([c2, y0], [c2, top]);
    L([c1, mid], [x1, mid]);
    T(s.contentLabel, x0 + 2, top - 3, 1.8);
    T(s.content, x0 + 2, y0 + 7.6, 3.4);
    T(s.note, x0 + 2, y0 + 2.6, 1.7);
    [[c1, mid + 4, s.projectLabel, s.project], [c1, y0 + 4, s.authorLabel, s.author],
        [c2, mid + 4, s.dateLabel, s.date], [c2, y0 + 4, s.versionLabel, s.version]]
        .forEach(([x, y, label, value]) => { T(label, x + 2, y, 1.8); T(value || '', x + 21, y, 2.4); });
}

function footer(out, notes, parts) {
    const top = SHEET.margin + SHEET.stamp + 3;
    const T = (s, x, y, align = 'lb') => out.texts.push({ s, x, y, h: 2.2, rot: 0, align, layer: 'NOTES' });
    notes.forEach((s, i) => T(s, SHEET.margin + 3, top + (notes.length - 1 - i) * LINE_H));
    if (!parts) return;
    const x0 = SHEET.w - SHEET.margin - 150;
    const cols = [x0, x0 + 50, x0 + 142];
    const rows = [parts.head, ...parts.rows];
    rows.forEach((r, i) => {
        const y = top + (rows.length - 1 - i) * LINE_H;
        T(r[0], cols[0], y);
        T(r[1], cols[1], y);
        T(r[2], cols[2] + 5, y, 'rb');
    });
    const yh = top + (rows.length - 1) * LINE_H - 1;
    out.lines.push({ layer: 'NOTES', pts: [[x0, yh], [x0 + 147, yh]] });
}
