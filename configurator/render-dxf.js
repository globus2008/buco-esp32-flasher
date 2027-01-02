/**
 * Drawing model (toSheet() result) -> DXF (AutoCAD 2010, UTF-8).
 *
 * template.dxf (scripts/configurator/build_symbols.py) already holds the
 * layers, line types, text style, plot layout and every symbol as a block.
 * Only entities are appended to its ENTITIES section, so the file structure is
 * always the one written by a real CAD library.
 */
const f = (v) => (Math.round(v * 1e6) / 1e6).toString();

export function renderDxf(sheet, lib, template, label = (k) => k) {
    const lines = template.split(/\r?\n/);
    // Group codes sit on even lines, values on odd ones.
    const find = (from, ...pairs) => {
        for (let i = from; i < lines.length - 1; i += 2) {
            let ok = true;
            for (let j = 0; j < pairs.length && ok; j++) {
                ok = +lines[i + 2 * j] === pairs[j][0] && lines[i + 2 * j + 1] === pairs[j][1];
            }
            if (ok) return i;
        }
        throw new Error('template.dxf: ' + JSON.stringify(pairs) + ' not found');
    };
    const value = (from, code) => {
        for (let i = from; i < lines.length - 1; i += 2) if (+lines[i] === code) return lines[i + 1];
        throw new Error('template.dxf: group ' + code + ' not found');
    };

    const seedAt = find(0, [9, '$HANDSEED']) + 3;
    let handle = parseInt(lines[seedAt], 16);
    let rec = find(0, [0, 'TABLE'], [2, 'BLOCK_RECORD']);
    let owner = null;
    while (owner === null) {
        rec = find(rec + 2, [0, 'BLOCK_RECORD']);
        if (/^\*model_space$/i.test(value(rec, 2))) owner = value(rec, 5);
    }

    const out = [];
    const ent = (type, layer, sub, ...groups) => {
        out.push('0', type, '5', (handle++).toString(16).toUpperCase(), '330', owner, '100', 'AcDbEntity', '8', layer, '100', sub);
        groups.forEach(([c, v]) => out.push(String(c), typeof v === 'number' ? f(v) : v));
    };
    const poly = (w) => ent('LWPOLYLINE', w.layer, 'AcDbPolyline', [90, String(w.pts.length)], [70, '128'],
        ...w.pts.flatMap((p) => [[10, p[0]], [20, p[1]]]));
    const text = (t) => ent('TEXT', t.layer, 'AcDbText', [10, t.x], [20, t.y], [30, 0], [40, t.h],
        [1, t.s.replace(/[\r\n]+/g, ' ')], [50, t.rot], [7, 'CFG'], [72, { l: '0', c: '1', r: '2' }[t.align[0]]],
        [11, t.x], [21, t.y], [31, 0], [100, 'AcDbText'], [73, { b: '1', m: '2', t: '3' }[t.align[1]]]);

    sheet.items.forEach((i) => {
        ent('INSERT', 'DEVICES', 'AcDbBlockReference', [2, i.sym.toUpperCase()], [10, i.x], [20, i.y], [30, 0], [41, i.k], [42, i.k], [43, i.k]);
        lib.symbols[i.sym].labels.forEach(([key, x, y, h, rot, align]) => text({
            layer: 'DEVICE_TEXT', x: i.x + x * i.k, y: i.y + y * i.k, h: h * i.k, rot, align, s: label(key),
        }));
    });
    sheet.wires.forEach(poly);
    sheet.lines.forEach(poly);
    sheet.dots.forEach((d) => {
        // Donut: closed polyline of two half circles with full width.
        const r = d.r / 2;
        ent('LWPOLYLINE', d.layer, 'AcDbPolyline', [90, '2'], [70, '1'], [43, d.r], [10, d.x - r], [20, d.y], [42, 1], [10, d.x + r], [20, d.y], [42, 1]);
    });
    sheet.texts.forEach((t) => { if (t.s) text(t); });

    lines[seedAt] = handle.toString(16).toUpperCase();
    const end = find(find(0, [0, 'SECTION'], [2, 'ENTITIES']), [0, 'ENDSEC']);
    lines.splice(end, 0, ...out);
    return lines.join('\r\n');
}
