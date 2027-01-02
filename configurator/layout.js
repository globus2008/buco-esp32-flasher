/**
 * Wiring configurator - places the devices of a resolved configuration
 * (rules.js) and draws the wires. t(key) = text in the page language.
 *
 *   station (roof)
 *   PSU, EQSP32RE, router | riser (several floors) | controllers | repeaters
 *   DIO inputs             ------------- bus ---------------->
 *
 * Terminal wiring follows the instruction drawings BCESP-SEN-01/02/03,
 * MOCO-01, WIRE-01/02 and Somfy ESY 07 018 / ESY 07 013 / DSY 07 011 / 5183525.
 */
import { Drawing } from './model.js';
import { CTRL, WIND_PINS, dcSupplies } from './rules.js';

const BUS = [-112, -118, -124, -130]; // C, up, down, pulse
const LINK = [-101, -105]; // group button: up, down
const IB = ['C', 'UP', 'DN', 'BUS'];
const MOTOR_Y = 165;
const T = 3; // text height

export function build(lib, r, t) {
    const d = new Drawing(lib);
    const { a } = r;
    // The M13 comes with a Supply Box: the first device on the IB+ bus, it
    // powers the station and restarts it when it does not answer
    const box13 = r.station === 'm13';
    if (box13) d.place('sbx', 'supply_m13', 206, 0);
    const right = bucoColumn(d, r, t) + (box13 ? 138 : 0);
    if (r.sdn) {
        if (box13) mainsStub(d, 'sbx', ['PE', 'L', 'N'], 1);
        sdnBus(d, r, t, right);
        return d;
    }
    if (r.io) {
        if (box13) mainsStub(d, 'sbx', ['PE', 'L', 'N'], 1);
        ioRow(d, r, t, right + 40);
        return d;
    }
    let x = right + 30;
    // Bus sources of the four conductors: terminal ref, [x, y] of a tap or null
    // The EQSP32CE has no second port: its bus starts at 485A/485B on top
    const [p1, p2] = a.ce ? [{ path: ['buco.485A', { y: 94 }, { x: 122 }] }, { path: ['buco.485B', { y: 90 }, { x: 118 }] }] : ['buco.CANH', 'buco.CANL'];
    let src = r.bus === 'ib' ? [p1, null, null, p2] : [p1, p2];
    if (box13) {
        mainsStub(d, 'sbx', ['PE', 'L', 'N'], 1);
        if (r.bus === 'ib') src = busThrough(d, 'sbx', src).map((s, i) => (src[i] ? s : null)); // C and data only, as in its guide
    }
    d.text('J-Y(St)Y 2x2x0,8', x - 4, BUS[0] + 2, T, 'rb');
    if (r.bus === 'ib' && a.floors === 'more') {
        src = riser(d, src, x, t);
        x += 90;
    }

    // Controllers from left to right
    const supplies = dcSupplies(r.ctrls, r.repAfter);
    let section = 1;
    const sectionText = () => { if (r.repeaters) d.text(t('dSection', { n: section++ }), x, BUS[3] - 4, T, 'lt'); };
    sectionText();
    const units = [];
    const group = groupInputs(r);
    r.ctrls.forEach((key, i) => {
        const id = 'c' + (i + 1);
        const sup = supplies.find((s) => s[0] === i);
        if (sup) {
            d.place('ps' + (i + 1), 'power45', x, 0);
            mainsStub(d, 'ps' + (i + 1), ['N1', 'L1'], -1);
            x += 92;
        } else x += LEFT[key] || 0;
        const u = controller(d, id, key, x, { a, t, group: group.filter((g) => g.c === i), first: i === 0 });
        units.push(u);
        if (sup) dcFeed(d, 'ps' + (i + 1), 'GND1', 'V1', id, 18, 12);
        else if (key === 'dc4_wm') dcFeed(d, 'c' + i, 'GND2', 'V2', id, 30, 24);
        if (r.bus === 'ib') src = busThrough(d, id, src);
        x = u.right + 34;
        const n = r.repAfter.indexOf(i);
        if (n >= 0) {
            const rep = 'rep' + (n + 1);
            d.place(rep, 'repeater', x, 0);
            mainsStub(d, rep, ['L1', 'N1', 'PE1'], 1);
            src = busThrough(d, rep, src);
            x += 151 + 34;
            if (i < r.ctrls.length - 1) sectionText();
        }
    });
    if (r.bus === 'ib') {
        const last = r.repAfter.includes(r.ctrls.length - 1); // the drawing ends with a repeater
        if (r.repeaters || r.units > r.ctrls.length) {
            const end = x + 6;
            src.forEach((s, i) => { if (s) d.wire('BUS_IB', [s, { y: BUS[i] }, { x: end }]); });
            d.text(last ? t('dSection', { n: section }) : r.repeaters ? t('dMoreUnits') : `${t('dMoreUnits')}: ${r.units - r.ctrls.length}`, end - 2, BUS[3] - (r.repeaters ? 10 : 4), T, 'rt');
        }
    } else rs485(d, r, t, src);
    groupLink(d, units, group, t);
    return d;
}

/* ---------- building blocks ---------- */

/** Short mains stubs with label, up (+1) or down (-1). */
function mainsStub(d, id, terms, dir) {
    const p = terms.map((k) => d.at(`${id}.${k}`));
    const y = p[0][1] + dir * 24;
    terms.forEach((k) => d.wire('MAINS_230V', [`${id}.${k}`, { y }]));
    d.text('230V AC', (p[0][0] + p[p.length - 1][0]) / 2, y + dir * 3, T, dir > 0 ? 'cb' : 'ct');
}

/** Labelled ends of a mains line leaving to the left. */
function mainsLeft(d, x, rows) {
    rows.forEach(([name, y]) => d.text(name, x - 2, y, T, 'rm'));
    d.text('230V AC', x - 2, Math.max(...rows.map((q) => q[1])) + 5, T, 'rb');
}

function dcFeed(d, from, g, v, to, up1, up2) {
    const y = 87;
    d.wire('DC_24V', [`${from}.${g}`, { y: y + up1 }, `${to}.GND1`]);
    d.wire('DC_24V', [`${from}.${v}`, { y: y + up2 }, `${to}.V1`]);
}

/**
 * Wires [{from: ref, to: ref}] through a horizontal channel starting at y0
 * (step > 0 upwards, < 0 downwards), one level each, so that no two verticals
 * can lie on each other.
 */
function channel(d, layer, wires, y0, step) {
    const w = wires.map((q) => ({ ...q, x: d.at(q.from)[0], X: q.X === undefined ? d.at(q.to)[0] : q.X }));
    const pref = (p, q) => (p.X >= p.x) - (q.X >= q.x) || (p.X >= p.x ? q.x - p.x : p.x - q.x);
    let rest = w.sort(pref);
    let y = y0;
    while (rest.length) {
        // i may take the lowest free level unless its target column still has a source below it
        const n = rest.find((i) => !rest.some((j) => j !== i && Math.abs(j.x - i.X) < 1)) || rest[0];
        d.wire(layer, [n.from, { y }, { x: n.X }, ...(n.tail || [n.to])]);
        rest = rest.filter((q) => q !== n);
        y += step;
    }
    return y;
}

/** Shift of a pin pattern that keeps it farthest from the given columns. */
function bestShift(pins, cols, range) {
    let best = [0, -1];
    for (let s = 0; s <= range; s += 0.5) {
        const m = Math.min(...pins.flatMap((p) => cols.map((c) => Math.abs(p + s - c))));
        if (m > best[1] + 1e-6) best = [s, m];
    }
    return best[0];
}

/** Continue the bus into and out of a device; returns the new sources. */
function busThrough(d, id, src) {
    const terms = d.lib.symbols[d.byId[id].sym].terminals;
    return src.map((s, i) => {
        const inp = `${id}.IN.${IB[i]}`;
        const x = d.at(inp)[0];
        if (s) d.wire('BUS_IB', [s, { y: BUS[i] }, { x }, inp]);
        if (terms['OUT.' + IB[i]]) return `${id}.OUT.${IB[i]}`;
        // Single terminal block: the line is tapped below the device
        if (!s) d.wire('BUS_IB', [inp, { y: BUS[i] }]);
        return { tap: [x, BUS[i]], layer: 'BUS_IB' };
    });
}

/* ---------- control unit ---------- */

function bucoColumn(d, r, t) {
    const { a } = r;
    d.place('psu', 'psu24', 0, 0);
    d.place('buco', a.ce ? 'eqsp32ce' : 'eqsp32re', 46, 0);
    mainsStub(d, 'psu', ['N', 'L'], -1);
    const [gx, gy] = d.at('buco.GND');
    const [vx] = d.at('buco.V+');
    d.wire('DC_24V', ['psu.GND', { y: gy + 18 }, 'buco.GND']);
    d.wire('DC_24V', ['psu.V+', { y: gy + 12 }, 'buco.V+']);

    // Network and building management
    d.place('router', 'router', 130, d.at('buco.ETH')[1] - 7);
    d.wire('ETHERNET', ['buco.ETH', 'router.1']);
    let right = 190;
    const bmsName = { knx: 'KNX/IP', bacnet: 'BACnet/IP', modbustcp: 'Modbus TCP', ha: 'Home Assistant (MQTT)', modbusrtu: 'Modbus RTU' }[a.bms];
    if (a.bms === 'modbusrtu' && r.io && r.station && r.station !== 'soliris') {
        // The station has the first port
        d.place('bms', 'bms', 130, -50);
        d.wire('BUS_RS485', ['buco.CANH', { y: -46 }, [130, -46]]);
        d.wire('BUS_RS485', ['buco.CANL', { y: -40 }, [130, -40]]);
        d.text(bmsName, 158, -43, T, 'cm');
        d.text(t('dBms'), 158, -53, T, 'ct');
    } else if (a.bms === 'modbusrtu') {
        d.place('bms', 'bms', 130, 118);
        d.wire('BUS_RS485', ['buco.485A', { y: 128.5 }, [130, 128.5]]);
        d.wire('BUS_RS485', ['buco.485B', { y: 122 }, [130, 122]]);
        d.text(bmsName, 158, 125, T, 'cm');
        d.text(t('dBms'), 158, 135, T, 'cb');
    } else if (bmsName) {
        d.place('bms', 'bms', 130, 6);
        d.wire('ETHERNET', ['router.3', { y: 29 }, 'bms.1']);
        d.text(bmsName, 158, 13, T, 'cm');
        d.text(t('dBms'), 158, 3, T, 'ct');
    }

    station(d, r, t, gx, vx, gy);

    // DIO inputs; their common wire is +5 V
    const y5 = -44;
    const [x5] = d.at('buco.5V');
    let left5 = null;
    const to5 = (x) => { left5 = Math.min(left5 === null ? x : left5, x); if (x !== x5) d.dots.push({ layer: 'BUTTON_CABLE', x, y: y5 }); };
    if (r.station === 'soliris' && r.soliris === 1) {
        d.place('so1', 'soliris', -24.66, 150);
        d.text('Soliris Sensor WT', -24, 202, T + 0.2, 'lb');
        d.text('9154080', -24, 197, T + 0.2, 'lb');
        d.wire('BUTTON_CABLE', ['so1.3', { x: -28 }, { y: y5 }]);
        d.wire('BUTTON_CABLE', ['so1.2', { y: -38 }, 'buco.' + WIND_PINS[0]]);
        to5(-28);
    } else if (r.soliris) {
        // Column left of the supply, the top one on the first input
        const trunk = -142;
        for (let i = 1; i <= r.soliris; i++) {
            const y = -15 + 55 * (r.soliris - i);
            d.place('so' + i, 'soliris', -133, y);
            d.text(`Soliris Sensor WT ${i}, 9154080`, -132, y + 43, T, 'lb');
            d.wire('BUTTON_CABLE', [`so${i}.3`, { y: y - 7 }, i === 1 ? { x: trunk } : { x: trunk, dot: 'BUTTON_CABLE' }, ...(i === 1 ? [{ y: y5 }] : [])]);
            d.wire('BUTTON_CABLE', [`so${i}.2`, { y: y - 4 }, { x: -4 - 4 * i }, { y: -27 - 3 * i }, 'buco.' + WIND_PINS[i - 1]]);
        }
        to5(trunk);
    }
    let x = 10;
    let lvl = -112;
    const label = (s, cx, y) => wrap(s, 15).reverse().forEach((l, i) => d.text(l, cx, y + i * 5, T, 'cb'));
    if (a.dioButton) {
        d.place('cb', 'button', x, -100);
        d.wire('BUTTON_CABLE', ['cb.C', { y: -106 }, { x: x - 5 }, { y: y5 }]);
        d.wire('BUTTON_CABLE', ['cb.UP', { y: -109 }, 'buco.DIO9']);
        d.wire('BUTTON_CABLE', ['cb.DN', { y: -106 }, 'buco.DIO10']);
        to5(x - 5);
        label(t('dCentral'), x + 14, -69);
        x -= 48;
    }
    [['dioAlarm', 'DIO12', 'dAlarm'], ['dioLock', 'DIO13', 'dLock']].forEach(([q, pin, key]) => {
        if (!a[q]) return;
        d.place(q, 'contact', x + 8, -100);
        d.wire('BUTTON_CABLE', [`${q}.1`, { y: -105 }, { x: x + 1 }, { y: y5 }]);
        d.wire('BUTTON_CABLE', [`${q}.2`, { y: lvl }, 'buco.' + pin]);
        to5(x + 1);
        label(t(key), x + 18, -91);
        lvl -= 4;
        x -= 42;
    });
    if (left5 !== null) {
        d.wire('BUTTON_CABLE', ['buco.5V', { y: y5 }, { x: left5 }]);
        d.dots = d.dots.filter((q) => !(q.layer === 'BUTTON_CABLE' && q.y === y5 && q.x === left5));
    }
    return right;
}

export function wrap(s, n) {
    const out = [''];
    s.split(' ').forEach((w) => {
        const l = out[out.length - 1];
        if (l && (l + ' ' + w).length > n) out.push(w);
        else out[out.length - 1] = l ? l + ' ' + w : w;
    });
    return out;
}

function station(d, r, t, gx, vx, gy) {
    const { a, station: st } = r;
    if (!st || st === 'soliris') return;
    const name = (lines, x, y, al = 'lb') => lines.forEach((l, i) => d.text(l, x, y - i * 5, T + 0.2, al));
    const row = r.wsc > 1; // stations side by side above the controllers
    const osb = st === 'osb';
    const heated = r.power45 > 0;
    const sg = a.surge;
    const y0 = row ? 246 : (osb ? 236 : sg ? 214 : 122) + (st === 'wsc11' ? 8 : 0);
    const [sym, x0, names] = {
        compact: ['compact', 74, ['animeo Compact Sensor', '9015047']], m13: ['m13', 50.39, ['animeo M13', '9029485']],
        wsc11: ['wsc11', row ? 92 : 53, ['Thies WSC11', '4.9056.11.001', ...(row ? ['ID 1'] : [])]], osb: ['osb', 50, null],
    }[st];
    d.place('ws', sym, x0, y0);
    const box = d.lib.symbols[sym].box;
    if (names) name(names, x0 + box[2] + 4, y0 + 60);

    // Supply: from the BuCo supply, or Power 4,5 when heated sensors are used
    const [tv, tg, ta, tb] = osb ? ['P1', 'P2', 'A', 'B'] : ['V+', 'GND', 'A', 'B'];
    const lv = row ? 218 : osb ? 212 : 188;
    const lg = row ? 212 : osb ? 206 : 182;
    let v;
    let g;
    if (heated) {
        d.place('ps0', 'power45', -90, 0);
        mainsStub(d, 'ps0', ['N1', 'L1'], -1);
        v = 'ps0.V1';
        g = 'ps0.GND1';
    } else if (st === 'm13') {
        v = 'sbx.M+';
        g = 'sbx.M-';
    } else {
        v = { tap: [vx, gy + 12], layer: 'DC_24V' };
        g = { tap: [gx, gy + 18], layer: 'DC_24V' };
    }
    if (sg) {
        d.place('sp', 'surge_power', 66, 120);
        d.wire('DC_24V', [v, ...(heated ? [{ y: 108 }] : st === 'm13' ? [{ y: 100 }] : []), { x: d.at('sp.3')[0] }, 'sp.3']);
        d.wire('DC_24V', [g, ...(heated ? [{ y: 113 }] : st === 'm13' ? [{ y: 105 }] : []), { x: d.at('sp.4')[0] }, 'sp.4']);
        d.wire('MAINS_230V', ["sp.PE'", { y: 184 }]);
        d.text('PE', d.at('sp.PE')[0] - 1.5, 181, T, 'rb');
        d.text('9025707', 64, 150, T, 'rm');
        v = 'sp.1';
        g = 'sp.2';
        d.wire('DC_24V', [v, { y: lv }, 'ws.' + tv]);
        d.wire('DC_24V', [g, { y: lg }, 'ws.' + tg]);
    } else if (osb || row) {
        d.wire('DC_24V', [v, { y: lv }, 'ws.' + tv]);
        d.wire('DC_24V', [g, { y: lg }, 'ws.' + tg]);
    } else {
        d.wire('DC_24V', [v, ...(st === 'm13' ? [{ y: 100 }] : []), { x: d.at('ws.V+')[0] }, 'ws.V+']);
        d.wire('DC_24V', [g, ...(st === 'm13' ? [{ y: 105 }] : []), { x: d.at('ws.GND')[0] }, 'ws.GND']);
    }
    if (heated) {
        d.wire('DC_24V', [{ tap: [d.at('ws.P1')[0], lv], layer: 'DC_24V' }, { x: d.at('ws.H1')[0] }, 'ws.H1']);
        d.wire('DC_24V', [{ tap: [d.at('ws.P2')[0], lg], layer: 'DC_24V' }, { x: d.at('ws.H2')[0] }, 'ws.H2']);
    }

    // Sensor bus
    let A = 'buco.485A';
    let B = 'buco.485B';
    if (sg) {
        d.place('sb', 'surge_bus', 96.6, 125);
        d.wire('BUS_RS485', [A, { y: 118 }, "sb.1'"]);
        d.wire('BUS_RS485', [B, { y: 118 }, "sb.2'"]);
        d.text('9025706', 115, 148, T, 'lm');
        // IN (1, 2) = unprotected side, towards the sensor line
        A = 'sb.1';
        B = 'sb.2';
    }
    const la = row ? 230 : osb ? 224 : sg ? 182 : 110;
    const lb = row ? 224 : osb ? 218 : sg ? 188 : 114;
    d.wire('BUS_RS485', [A, { y: la }, 'ws.' + ta]);
    d.wire('BUS_RS485', [B, { y: lb }, 'ws.' + tb]);
    if (osb) {
        d.text('J-Y(St)Y 2x2x0,8, max. 500 m', 200, 226, T, 'cb');
        let last = 'ws';
        if (r.ext) {
            last = 'wx';
            d.place('wx', 'osb_ext', 402, y0);
            d.wire('BUS_RS485', ['ws.A2', { y: la }, 'wx.A']);
            d.wire('BUS_RS485', ['ws.B2', { y: lb }, 'wx.B']);
            if (r.power45 === 2) extSupply(d, sg);
            else {
                // One supply for both boxes, on above the motors
                const [vs, gs] = heated ? ['ws.H1', 'ws.H2'] : ['ws.P1', 'ws.P2'];
                d.wire('DC_24V', [{ tap: [d.at(sg ? 'sp.1' : vs)[0], lv], layer: 'DC_24V' }, 'wx.P1']);
                d.wire('DC_24V', [{ tap: [d.at(gs)[0], 215], layer: 'DC_24V' }, 'wx.P2']);
            }
        }
        const xr = d.byId[last].x + d.lib.symbols[d.byId[last].sym].box[2];
        d.place('rs', 'resistor', xr, 222);
        d.wire('BUS_RS485', [last + '.A2', { y: 230 }, { x: xr + 22 }, { y: d.at('rs.2')[1] }, 'rs.2']);
        d.wire('BUS_RS485', [last + '.B2', { y: d.at('rs.1')[1] }, 'rs.1']);
        osbSensors(d, a, t, y0);
    } else if (st === 'wsc11') {
        // Terminating resistor at the station (BCESP-SEN-03)
        let end = 'ws';
        for (let i = 2; i <= r.wsc; i++) {
            const prev = end;
            end = 'ws' + i;
            d.place(end, sym, x0 + 150 * (i - 1), y0);
            name([names[0], names[1], 'ID ' + i], d.byId[end].x + box[2] + 4, y0 + 60);
            [['DC_24V', 'V+', lv], ['DC_24V', 'GND', lg], ['BUS_RS485', 'A', la], ['BUS_RS485', 'B', lb]]
                .forEach(([layer, k, y]) => d.wire(layer, [{ tap: [d.at(`${prev}.${k}`)[0], y], layer }, `${end}.${k}`]));
        }
        const [ax, ay] = d.at(end + '.A');
        const [bx] = d.at(end + '.B');
        d.place('rs', 'resistor', bx + 8, ay - 9);
        const ya = ay - 11.5;
        d.wire('BUS_RS485', [{ tap: [ax, ya], layer: 'BUS_RS485' }, { x: bx + 28 }, { y: d.at('rs.2')[1] }, 'rs.2']);
        d.wire('BUS_RS485', [{ tap: [bx, d.at('rs.1')[1]], layer: 'BUS_RS485' }, 'rs.1']);
    }
}

/**
 * With heated wind sensors the Extension gets its own Power 4,5 (and surge
 * protection): the current of four heated sensors is not documented.
 */
function extSupply(d, sg) {
    d.place('ps9', 'power45', -162, 0);
    mainsStub(d, 'ps9', ['N1', 'L1'], -1);
    let v = 'ps9.V1';
    let g = 'ps9.GND1';
    if (sg) {
        d.place('sp2', 'surge_power', 20, 120);
        d.wire('DC_24V', [v, { y: 104.5 }, { x: d.at('sp2.3')[0] }, 'sp2.3']);
        d.wire('DC_24V', [g, { y: 116.5 }, { x: d.at('sp2.4')[0] }, 'sp2.4']);
        d.wire('MAINS_230V', ["sp2.PE'", { y: 184 }]);
        d.text('PE', d.at('sp2.PE')[0] - 1.5, 181, T, 'rb');
        d.text('9025707', 18, 150, T, 'rm');
        v = 'sp2.1';
        g = 'sp2.2';
    }
    // Below the motors on the left, above them on the way to the right
    d.wire('DC_24V', [v, { y: 200 }, { x: 88 }, { y: 212 }, 'wx.P1']);
    d.wire('DC_24V', [g, { y: 203 }, { x: 84 }, { y: 215 }, 'wx.P2']);
    d.wire('DC_24V', [{ tap: [d.at('wx.P1')[0], 212], layer: 'DC_24V' }, 'wx.H1']);
    d.wire('DC_24V', [{ tap: [d.at('wx.P2')[0], 215], layer: 'DC_24V' }, 'wx.H2']);
}

function osbSensors(d, a, t, y0) {
    const top = y0 + 87;
    const put = (q, sym, term, pins, first, id = 's_' + q, dev = 'ws') => {
        if (!a[q]) return;
        const x = d.at(`${dev}.${first}`)[0] - 3.1;
        d.place(id, sym, x, top + 26);
        pins.forEach((p, i) => { if (p) d.wire('BUTTON_CABLE', [`${id}.${i + 1}`, `${dev}.${term}.${p}`]); });
    };
    for (let i = 0; a.wind && i < a.winds; i++) {
        const id = 's_wind' + (i + 1);
        const W = 'W' + (i % 2 + 1);
        const dev = i < 2 ? 'ws' : 'wx';
        if (!a.heat) {
            put('wind', 'osb_wind_plain', W, ['S', 'GND'], W + '.S', id, dev);
            continue;
        }
        put('wind', 'osb_wind', W, ['H1', 'H2', 'C', 'S', null], W + '.H1', id, dev);
        d.wire('MAINS_230V', [id + '.5', { y: top + 12 }]);
        d.text('PE', d.at(id + '.5')[0], top + 11, T, 'ct');
    }
    put('dir', 'osb_wind_dir', 'DIR', ['C', 'S'], 'DIR.C');
    put('rain', 'osb_rain', 'RAIN', ['C', 'S', 'GND'], 'RAIN.C');
    put('sun', 'osb_sun', 'SUN1', ['1', '2'], 'SUN1.1');
    put('temp', 'osb_temp', 'TEMP', ['1', '2'], 'TEMP.1');
}

/** Vertical bus line through the floors; returns the sources for this floor. */
function riser(d, src, x, t) {
    const y = -151;
    d.place('fb1', 'junction', x, y);
    d.place('fb2', 'junction', x, 90);
    const xs = [15, 25, 35, 45].map((q) => x + q);
    const top = 190;
    xs.forEach((q, i) => {
        if (src[i]) d.wire('BUS_IB', [src[i], { y: BUS[i] }, { x: q }]);
        d.wire('BUS_IB', [{ tap: [q, BUS[i]], layer: 'BUS_IB' }, { y: top }]);
        const yb = 90 + (BUS[i] - y);
        d.wire('BUS_IB', [{ tap: [q, yb], layer: 'BUS_IB' }, { x: x + 74 }]);
    });
    d.text(t('dFloorBox'), x + 30, y - 2, T, 'ct');
    wrap(t('dNextFloor'), 14).reverse().forEach((l, i) => d.text(l, x - 4, 78 + 5 * i, T, 'rb'));
    d.text(t('dMoreFloors'), x + 30, top + 3, T, 'cb');
    return xs.map((q, i) => ({ tap: [q, BUS[i]], layer: 'BUS_IB' }));
}

/* ---------- Somfy Digital Network ---------- */

const SY = { bus: -46, stub: -68, motor: 130, psu: 72, l: 66, n: 60 }; // levels below and above the hubs
const PITCH = 52; // distance of the motors on a hub

/**
 * One line from hub to hub (SDN Bus Wiring Guide). BuCo ESP32 is either the
 * first end of the line with a resistor on its terminals, or a stub of the
 * first hub, which then has a terminator in front of it.
 */
function sdnBus(d, r, t, right) {
    const { a, sdn } = r;
    const W = (...p) => d.wire('BUS_SDN', p);
    // Free end of the cable: the three conductors used at BuCo ESP32
    d.place('plug', 'sdn_plug', 170, -60);
    W('buco.GND2', { y: -10 }, { x: 130 }, { y: d.at('plug.8')[1] }, 'plug.8');
    const [yp, ym] = [d.at('plug.1')[1], d.at('plug.2')[1]];
    if (a.ce) {
        W('buco.485A', { y: 94 }, { x: 122 }, { y: yp }, 'plug.1');
        W('buco.485B', { y: 90 }, { x: 118 }, { y: ym }, 'plug.2');
    } else {
        W('buco.CANH', { y: yp }, 'plug.1');
        W('buco.CANL', { y: ym }, 'plug.2');
    }
    if (!a.sdnNear) {
        d.place('term', 'resistor', 138, -76);
        const y = d.at('term.1')[1];
        W({ tap: [134, yp], layer: 'BUS_SDN' }, { y }, 'term.1');
        W({ tap: [158, ym], layer: 'BUS_SDN' }, { y }, 'term.2');
    }
    d.text('CAT5e F/UTP', 170, -72, T, 'lt');
    d.text(a.sdnNear ? 'max. 10 m' : 'max. 1200 m', 170, -77, T, 'lt');

    let x = Math.max(right, 216) + 40;
    let src = 'plug.C';
    if (sdn.keypads) {
        d.place('sp9', 'sdn_psu', x, SY.bus - 15);
        mainsStub(d, 'sp9', ['L', 'N', 'PE'], 1);
        if (a.sdnNear) {
            d.place('t1', 'sdn_term', x - 32, -96);
            W('sp9.IN', { x: d.at('t1.1')[0] }, 't1.1');
        } else W(src, 'sp9.IN');
        src = 'sp9.OUT';
        x += 70;
    }
    const count = sdn.drawn.length;
    sdn.drawn.forEach((motors, i) => {
        const h = 'h' + (i + 1);
        const last = i === count - 1;
        // The hub stands below the middle of its motors
        x += 30;
        const hx = x + Math.max(0, (PITCH * motors - 84) / 2 - 10);
        d.place(h, 'sdn_hub', hx, 0);
        const near = !i && a.sdnNear;
        if (near && !sdn.keypads) {
            d.place('t1', 'sdn_term', hx - 28, -38); // clear of the stub in the next socket
            W(`${h}.D1`, { y: -10 }, { x: d.at('t1.1')[0] }, 't1.1');
        } else if (i && last && sdn.more) {
            // Further hubs between the last two drawn ones
            W(src, { y: SY.bus }, { x: x - 34 });
            W(`${h}.D1`, { y: SY.bus }, { x: x - 22 });
            [x - 34, x - 22].forEach((q) => d.line('NOTES', [[q - 2, SY.bus - 5], [q + 2, SY.bus + 5]]));
            wrap(t('dSdnMore'), 16).forEach((l, k) => d.text(l, x - 28, SY.bus - 8 - 5 * k, T, 'ct'));
        } else W(src, { y: SY.bus }, `${h}.D1`);
        if (near) W('plug.C', { x: 222 }, { y: SY.stub }, `${h}.D2`);
        if (!i && sdn.keypads) {
            d.place('kp', 'decoflex', d.at(`${h}.D5`)[0] - 20, -130);
            W(`${h}.D5`, 'kp.1');
            d.text(t('dSdnKeypads', { n: sdn.keypads }), d.at(`${h}.D5`)[0] + 24, -108, T, 'lb');
        }
        if (last) {
            d.place('tz', 'sdn_term', hx + 72, -38); // clear of the keypad in the socket before
            W(`${h}.D6`, { y: -10 }, { x: d.at('tz.1')[0] }, 'tz.1');
        }
        src = `${h}.D6`;
        sdnMotors(d, r, t, h, x, motors, near ? 3 : 2, i === 0);
        x += Math.max(PITCH * motors, 110);
    });
}

/** Motors of one hub: a data cable from the hub each, the supply on common lines. */
function sdnMotors(d, r, t, h, x, motors, port, first) {
    const { a, sdn } = r;
    const id = (k) => `${h}m${k}`;
    const xl = x - 12;
    const dc = !!sdn.psu;
    for (let k = 1; k <= motors; k++) d.place(id(k), dc ? 'motor_sdn_dc' : 'motor_sdn_ac', x + PITCH * (k - 1), SY.motor);
    channel(d, 'BUS_SDN', Array.from({ length: motors }, (_, k) => ({ from: `${h}.P${port + k}`, to: `${id(k + 1)}.D` })), 36, 5);
    // Common lines: the last device brings the line to the left, the others join it
    const common = (layer, refs, y, end) => {
        d.wire(layer, [refs[refs.length - 1], { y }, { x: xl }]);
        refs.slice(0, -1).forEach((q) => d.wire(layer, [q, { y, dot: layer }]));
        return [end, y];
    };
    if (!dc) {
        const M = Array.from({ length: motors }, (_, k) => id(k + 1));
        mainsLeft(d, xl, ['PE', 'N', 'L'].map((k, j) => common('MAINS_230V', M.map((m) => `${m}.${k}`), SY.motor - 24 + 6 * j, k)));
        if (first) d.text('3x1,5', d.at(`${id(motors)}.L`)[0] + 2, SY.motor - 8, T, 'lm');
        return;
    }
    const P = [];
    for (let k = 1; k <= motors; k += sdn.psu.n) {
        const p = `${h}p${k}`;
        P.push(p);
        d.place(p, sdn.psu.sym, x + PITCH * (k - 1) + 9, SY.psu);
        for (let m = k; m < Math.min(motors + 1, k + sdn.psu.n); m++) {
            ['+', '-'].forEach((c, j) => {
                const y = SY.psu + 34 + 14 - 6 * j;
                if (m === k) d.wire('DC_24V', [`${id(m)}.${c}`, { y }, { x: d.at(`${p}.${c}`)[0] }, `${p}.${c}`]);
                else d.wire('DC_24V', [`${id(m)}.${c}`, { y }, m === k + 1 ? { x: d.at(`${id(k)}.${c}`)[0], dot: 'DC_24V' } : { x: d.at(`${id(m - 1)}.${c}`)[0], dot: 'DC_24V' }]);
            });
        }
    }
    mainsLeft(d, xl, [common('MAINS_230V', P.map((p) => `${p}.N`), SY.n, 'N'), common('MAINS_230V', P.map((p) => `${p}.L`), SY.l, 'L')]);
}

/* ---------- io motors through TaHoma units ---------- */

/** TaHoma units in a row, each with two example motors above it; only the mains and the network are wired. */
function ioRow(d, r, t, x0) {
    const { n, unit, power, amy } = r.io;
    const lan = unit.sym === 'tahoma_din';
    const Y = 163; // motors, clear of the supply lines of a second station above
    if (!lan) d.place('wifi', 'wifi', 150, d.at('router.1')[1] + 9);
    for (let i = 0; i < n; i++) {
        const id = 'th' + (i + 1);
        const x = x0 + i * (unit.width + 46);
        d.place(id, unit.sym, x, 0);
        mainsStub(d, id, ['N', 'L'], 1);
        // Nested, so that no two cables cross: the first unit has the outermost port
        if (lan) d.wire('ETHERNET', [`router.${4 + i}`, { y: 36 - 3.5 * i }, { x: 200 - 4 * i }, { y: -14 - 4 * i }, { x: x + unit.width + 8 }, { y: 77 }, `${id}.LAN`]);
        if (n > 1) d.text(`TaHoma ${i + 1}`, x + unit.width / 2, -4, T, 'ct');
        const m = [1, 2].map((k) => `${id}m${k}`);
        m.forEach((q, k) => d.place(q, 'motor_io_' + power, x + 38 * k, Y));
        if (power === 'ac') m.forEach((q) => mainsStub(d, q, ['PE', 'N', 'L'], -1));
        if (power === 'dc') {
            const p = `${id}p`;
            d.place(p, 'psu_mot_any', x + 46, Y - 54);
            mainsStub(d, p, ['L', 'N'], -1);
            ['+', '-'].forEach((c, j) => {
                const y = Y - 6 - 6 * j;
                const px = d.at(`${p}.${c}`)[0];
                d.wire('DC_24V', [`${m[0]}.${c}`, { y }, { x: px }, `${p}.${c}`]);
                d.wire('DC_24V', [`${m[1]}.${c}`, { y, dot: 'DC_24V' }]);
            });
        }
        if (amy) d.place(`${id}amy`, 'amy_io', x + 76, Y + 2);
    }
}

/* ---------- Motor Controllers ---------- */

/** Extra room left of a device for mains lines leaving to the left. */
const LEFT = { uno: 24, iwm: 10, ac2_drm: 24, ac6_drm: 24 };

const MOTOR = { ac: ['motor_ac', ['PE', 'N', 'UP', 'DN']], dc: ['motor_dc', ['1', '2']], dce: ['motor_dce', ['1', '2', 'E']] };

function controller(d, id, key, x, { a, t, group, first }) {
    const c = CTRL[key];
    d.place(id, c.sym, x, 0);
    const box = d.lib.symbols[c.sym].box;
    const top = box[3];
    let right = x + box[2];
    const has = (n) => d.lib.symbols[c.sym].terminals[n];
    const [msym, pins] = MOTOR[c.supply === 'ac' ? 'ac' : c.dce && a.encoder ? 'dce' : 'dc'];
    const mt = d.lib.symbols[msym].terminals;
    const placeMotor = (i, mx) => { d.place(`${id}m${i}`, msym, mx, MOTOR_Y); right = Math.max(right, mx + d.lib.symbols[msym].box[2]); };
    const direct = !['uno', 'iwm', 'ac2_drm', 'ac6_drm'].includes(key);

    // Motors
    if (direct) {
        for (let i = 1; i <= c.m; i++) {
            placeMotor(i, d.at(`${id}.M${i}.${pins[0]}`)[0] - mt[pins[0]][0]);
            pins.forEach((k) => d.wire('MOTOR_CABLE', [`${id}.M${i}.${k}`, `${id}m${i}.${k}`]));
        }
        if (key !== 'dc4_wm') mainsStub(d, id, c.supply === 'ac' ? ['L2', 'N1', 'PE1'] : ['L2', 'N1'], 1);
    } else if (key === 'uno') {
        placeMotor(1, x + 33);
        const w = (k, n) => ({ from: `${id}.${n}`, to: `${id}m1.${k}` });
        channel(d, 'MOTOR_CABLE', [w('PE', 'PE1'), w('N', 'M1.N'), w('UP', 'M1.UP'), w('DN', 'M1.DN')], top + 26, 4);
        const xl = x - 10;
        d.wire('MAINS_230V', [`${id}.L1`, { y: top + 8 }, { x: xl }]);
        d.wire('MAINS_230V', [`${id}.N1`, { y: top + 13 }, { x: xl }]);
        d.wire('MAINS_230V', [{ tap: [d.at(`${id}.PE1`)[0], top + 18], layer: 'MAINS_230V' }, { x: xl }]);
        mainsLeft(d, xl, [['L', top + 8], ['N', top + 13], ['PE', top + 18]]);
        d.text('Smoove Uno IB+', x + box[2] + 3, 22, T, 'lb');
        d.text('1811203/204/205', x + box[2] + 3, 17, T, 'lb');
        right = Math.max(right, x + box[2] + 38);
    } else if (key === 'iwm') {
        placeMotor(1, x + 58);
        const w = (k) => ({ from: `${id}.M1.${k}`, to: `${id}m1.${k}` });
        channel(d, 'MOTOR_CABLE', [w('N'), w('UP'), w('DN')], top + 26, 4);
        const xl = x + 10;
        d.wire('MAINS_230V', [`${id}.L1`, { y: top + 8 }, { x: xl }]);
        d.wire('MAINS_230V', [`${id}.N1`, { y: top + 13 }, { x: xl }]);
        d.wire('MOTOR_CABLE', [`${id}m1.PE`, { y: top + 18 }, { x: xl }]);
        mainsLeft(d, xl, [['L', top + 8], ['N', top + 13], ['PE', top + 18]]);
    } else {
        // Motors wider apart than the terminals
        const xl = x - 10;
        const six = key === 'ac6_drm';
        const names = six ? ['UP', 'DN'] : ['PE', 'N', 'UP', 'DN'];
        const step = 38;
        const pat = [];
        for (let i = 0; i < c.m; i++) (six ? pins : names).forEach((k) => pat.push(step * i + mt[k][0]));
        const cols = [];
        for (let i = 1; i <= c.m; i++) names.forEach((k) => cols.push(d.at(`${id}.M${i}.${k}`)[0] - x));
        const start = (six ? 0 : 44) + bestShift(pat.map((p) => p + (six ? 0 : 44)), cols, 16);
        const wires = [];
        for (let i = 1; i <= c.m; i++) {
            placeMotor(i, x + start + step * (i - 1));
            names.forEach((k) => wires.push({ from: `${id}.M${i}.${k}`, to: `${id}m${i}.${k}` }));
        }
        channel(d, 'MOTOR_CABLE', wires, top + (six ? 30 : 32), 3.2);
        if (six) {
            // PE and N of the motors through terminals in the switchboard
            const ends = { N: [top + 14, 'N'], PE: [top + 20, 'PE'] };
            Object.entries(ends).forEach(([k, [y]]) => {
                d.wire('MAINS_230V', [`${id}m6.${k}`, { y }, { x: xl }]);
                for (let i = 1; i < 6; i++) d.wire('MOTOR_CABLE', [`${id}m${i}.${k}`, { y, dot: 'MAINS_230V' }]);
            });
            d.wire('MAINS_230V', [`${id}.L1`, { y: top + 8 }, { x: xl }]);
            d.wire('MAINS_230V', [`${id}.N1`, { y: top + 14, dot: 'MAINS_230V' }]);
            mainsLeft(d, xl, [['L', top + 8], ['N', top + 14], ['PE', top + 20]]);
            d.text(t('dStrip'), x + box[2] + 4, top + 11, T, 'lt');
        } else {
            d.wire('MAINS_230V', [`${id}.PE1`, { y: top + 8 }, { x: xl }]);
            d.wire('MAINS_230V', [`${id}.L1`, { y: top + 14 }, { x: xl }]);
            d.wire('MAINS_230V', [`${id}.N1`, { y: top + 20 }, { x: xl }]);
            mainsLeft(d, xl, [['PE', top + 8], ['L', top + 14], ['N', top + 20]]);
        }
    }
    const cable = c.supply === 'ac' ? 'CXKH-R-J 5x1,5' : c.dce && a.encoder ? 'LIYY 3x0,34, max. 20 m' : '2x0,75, max. 20 m';
    if (first) d.text(cable, d.at(`${id}m${c.m}.${pins[pins.length - 1]}`)[0] + (direct ? 5.5 : 9), direct ? top + (key === 'dc4_wm' ? 34 : 6) : MOTOR_Y - 4, T, direct ? 'lb' : 'rb', 90);

    // Push-buttons
    const joint = {}; // input number -> [up, down] corner a group link starts from
    const linked = group.filter((g) => !g.master).map((g) => g.n);
    const master = group.filter((g) => g.master).map((g) => g.n);
    const list = [];
    for (let i = 1; i <= c.b; i++) if (master.includes(i) || (a.localButtons && !linked.includes(i))) list.push(i);
    const K = ['C', 'UP', 'DN'];
    if (key === 'iwm') {
        list.forEach((i) => {
            d.place(`${id}b${i}`, 'button', x + 109, 32);
            K.forEach((k, j) => d.wire('BUTTON_CABLE', [`${id}.B1.${k}`, { x: x + 94 + 4 * j }, { y: 28 - 2.8 * j }, `${id}b1.${k}`]));
            joint[i] = [[x + 98, 25.2], [x + 102, 22.4]];
            right = Math.max(right, x + 134);
        });
        right = Math.max(right, x + 104);
    } else if (list.length) {
        const wide = !direct;
        const by = key === 'ac6_drm' ? -90 : -70;
        const step = 38;
        const pat = [-9.5, -6, -2.5];
        const bx0 = x + (key === 'ac6_drm' ? 36 : 82);
        const cols = [...list, ...linked].flatMap((i) => K.map((k) => d.at(`${id}.B${i}.${k}`)[0]));
        const sh = wide ? bestShift(list.flatMap((_, n) => pat.map((p) => bx0 + step * n + p)), cols, 12) : 0;
        const wires = [];
        list.forEach((i, n) => {
            const bx = wide ? bx0 + sh + step * n : d.at(`${id}.B${i}.C`)[0] + 20;
            d.place(`${id}b${i}`, 'button', bx, by);
            right = Math.max(right, bx + 25);
            K.forEach((k, j) => {
                const y = by - 4 - 2.8 * j;
                const X = wide ? bx + pat[j] : d.at(`${id}.B${i}.${k}`)[0];
                if (j) (joint[i] = joint[i] || []).push([X, y]);
                if (wide) wires.push({ from: `${id}.B${i}.${k}`, X, tail: [{ y }, `${id}b${i}.${k}`] });
                else d.wire('BUTTON_CABLE', [`${id}.B${i}.${k}`, { y }, `${id}b${i}.${k}`]);
            });
        });
        if (wide) channel(d, 'BUTTON_CABLE', wires, -6, -2.6);
        if (first && direct) d.text('J-Y(St)Y 2x2x0,8, max. 50 m', d.at(`${id}.B${list[list.length - 1]}.DN`)[0] + 5.5, -3, 2.6, 'rb', 90);
    }
    return { id, key, right, joint };
}

/** Inputs worked by the group button: [{c: controller index, n: input, master}] */
export function groupInputs(r) {
    if (!r.a.groupButton) return [];
    const withB = r.ctrls.map((k, i) => [i, CTRL[k].b]).filter((q) => q[1]);
    const [i, b] = withB[0];
    if (withB.length > 1) return [{ c: i, n: b, master: true }, { c: withB[1][0], n: 1, master: false }];
    if (b === 6) return [{ c: i, n: 2, master: true }, { c: i, n: 1, master: false }]; // clear of the other buttons
    return [{ c: i, n: b, master: true }, { c: i, n: b - 1, master: false }];
}

/** Only the direction wires are linked; C comes from the first unit alone. */
function groupLink(d, units, group, t) {
    if (!group.length) return;
    const m = group.find((g) => g.master);
    const joint = units[m.c].joint[m.n];
    group.filter((g) => !g.master).forEach((g) => {
        const u = units[g.c];
        ['UP', 'DN'].forEach((k, j) => {
            const path = [`${u.id}.B${g.n}.${k}`];
            if (u.key === 'iwm') path.push({ x: d.byId[u.id].x + 98 + 4 * j });
            const [x, y] = joint[j];
            d.wire('BUTTON_CABLE', [...path, { y: LINK[j] }, { x }, { y, dot: 'BUTTON_CABLE' }]);
        });
    });
    const b = d.byId[`${units[m.c].id}b${m.n}`];
    wrap(t('dGroup'), 11).reverse().forEach((l, i) => d.text(l, b.x + 12, b.y + 30.5 + 5 * i, T, 'cb'));
}

/** RS485 line between the controllers (BCESP-MOCO-01), 120 Ohm at the end. */
function rs485(d, r, t, src) {
    const ys = [-112, -118];
    ['A', 'B'].forEach((k, j) => {
        let s = src[j];
        r.ctrls.forEach((_, i) => {
            const ref = `c${i + 1}.RS.${k}`;
            const x = d.byId[`c${i + 1}`].x + (j ? 264 : 258); // around the last push-button
            d.wire('BUS_RS485', [s, { y: ys[j] }, { x }, { y: j ? -7 : -11 }, ref]);
            s = { tap: [x, ys[j]], layer: 'BUS_RS485' };
        });
    });
    const id = 'c' + r.ctrls.length;
    const ax = d.byId[id].x + 258;
    const bx = ax + 6;
    d.place('term', 'resistor', bx + 6, -95);
    const y = d.at('term.1')[1];
    d.wire('BUS_RS485', [{ tap: [bx, y], layer: 'BUS_RS485' }, 'term.1']);
    d.wire('BUS_RS485', [{ tap: [ax, y - 8], layer: 'BUS_RS485' }, { x: bx + 28 }, { y }, 'term.2']);
    d.text(t('dTerm'), bx + 4, -82, T, 'lb');
}
