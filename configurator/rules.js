/**
 * Wiring configurator - all decisions, no DOM and no drawing.
 *
 * resolve(answers) returns
 *   a         the valid answers (an impossible one falls back to a possible one)
 *   off       {question: {value: reasonKey}}  choices that are not possible now
 *   notices   [textKey]  answers that had to be changed / warnings
 *   ctrls     ['ac4_wm', ...]  Motor Controllers on the drawing
 *   units     estimated number of Motor Controllers, repeaters, station, ...
 *   station   station on the sensor bus, 'soliris' (only sensors on DIO) or null
 *   power45   Power 4,5 for the OSB: 0 (the BuCo supply is enough), 1, or 2 (own one for the Extension)
 *   soliris / wsc / ext   Soliris sensors on DIO, WSC11 stations, OSB Extension
 *   sdn       SDN motors only: hubs, motors, supplies and keypads, see resolveSdn(); ctrls is then empty
 *   io        io radio motors only: {n, unit, power, amy}, TaHoma units instead of controllers; ctrls is then empty
 * Text keys live in texts.js.
 */

/** sym = symbols.json, m = motors, b = push-button inputs, rs = RS485 terminals */
export const CTRL = {
    uno: { sym: 'smoove_uno', ref: '1811203 / 1811204 / 1811205', name: 'Smoove Uno IB+ (Pure / Silver / Black)', m: 1, b: 0, rs: false, supply: 'ac', place: 'box' },
    iwm: { sym: 'moco1ac_iwm', ref: '1860328', name: 'animeo IB+ 1AC Motor Controller IWM', m: 1, b: 1, rs: false, supply: 'ac', place: 'box' },
    ac2_wm: { sym: 'moco2ac_wm', ref: '1860209', name: 'animeo IB+ 2AC Motor Controller WM', m: 2, b: 2, rs: false, supply: 'ac', place: 'wall' },
    ac4_wm: { sym: 'moco4ac_wm', ref: '1860049', name: 'animeo IB+ 4AC Motor Controller WM', m: 4, b: 4, rs: true, supply: 'ac', place: 'wall' },
    ac2_drm: { sym: 'moco2ac_drm', ref: '1860210', name: 'animeo IB+ 2AC Motor Controller DRM', m: 2, b: 2, rs: false, supply: 'ac', place: 'board' },
    ac4_drm: { sym: 'moco4ac_drm', ref: '1860081', name: 'animeo IB+ 4AC Motor Controller DRM', m: 4, b: 4, rs: true, supply: 'ac', place: 'board' },
    ac6_drm: { sym: 'moco6ac_drm', ref: '1870399', name: 'animeo IB+ 6AC Motor Controller DRM', m: 6, b: 6, rs: false, supply: 'ac', place: 'board' },
    dc4_wm: { sym: 'moco4dc_wm', ref: '1870451', name: 'animeo IB+ 4DC Motor Controller WM', m: 4, b: 4, rs: true, supply: 'dc', place: 'wall' },
    dce4_wm: { sym: 'moco4dce_wm', ref: '1860087', name: 'animeo IB+ 4DC/E Motor Controller WM', m: 4, b: 4, rs: true, supply: 'dc', place: 'wall', dce: true },
    dce4_drm: { sym: 'moco4dce_drm', ref: '1860200', name: 'animeo IB+ 4DC/E Motor Controller DRM', m: 4, b: 4, rs: true, supply: 'dc', place: 'board', dce: true },
};

/** Motors per unit that exist for a placement (230 V AC). */
export const PER = { box: [1], wall: [2, 4], board: [2, 4, 6] };

export const LIMIT = { units: 100, metres: 1000, repeaters: 2, rs485: 4, drawn: 3, winds: 4, wsc: 2 };
// winds: the EQSP32 counts pulses on at most 4 inputs at once (library, PCC);
// wsc: stations the firmware reads (WSC11_STATION_MAX in sensorbus_manager.cpp)

/**
 * Somfy Digital Network (SDN Bus Wiring Guide DOC114316/7): one line without branches, a passive hub with six sockets
 * for every four devices, 120 Ohm at both ends. motors = what BuCo ESP32 can store (SDN_MAX_NODES in sdn_bus.h), the
 * bus itself would take 254. keypads = 10 mA each from the 1 A supply of the bus.
 */
export const SDN = { ports: 4, motors: 128, metres: 1200, stub: 10, keypads: 100, drawn: 3 };

/**
 * 24V supplies of SDN motors (Somfy matrix 5065265E): n = motors on one supply, per = motors on one hub, so that no
 * supply serves two hubs. 'any' = the motor is not known: no order number, the size has to be judged.
 */
export const SDN_PSU = {
    p27: { sym: 'psu_mot_27', ref: '1870156', name: 'Power 2,7 DC 230V/24V', n: 2, per: 4 },
    p45: { sym: 'psu_mot_45', ref: '1860093', name: 'animeo IB+ Power 4,5 DC', n: 3, per: 3 },
    p15: { sym: 'psu_mot_15', ref: '1870149', name: 'Power 1,5 DC 230V/24V', n: 1, per: 4 },
    ultra: { sym: 'psu_mot_ultra', ref: '1822658', name: 'Power Supply Ultra 24V DC EU', n: 1, per: 4 },
    any: { sym: 'psu_mot_any', ref: '-', key: 'pSdnPsu', n: 4, per: 4 },
};
/** Supplies that go with a 24V motor, the first one is preselected. */
export const SDN_MOTORS = { s30: ['p27', 'p45', 'p15'], ultra: ['ultra'], any: ['any'] };

/**
 * io radio motors: BuCo ESP32 reaches them through TaHoma units in the same network. Only the units are counted, mostly
 * one per flat; the motors on the drawing are an example (user, 2027-01-02).
 */
export const TAHOMA = {
    din: { sym: 'tahoma_din', ref: '1870890', name: 'TaHoma DIN-Rail-S', width: 98.8 },
    switch: { sym: 'tahoma_switch', ref: '1870594', name: 'TaHoma switch', width: 97.2 },
};
export const AMY = { ref: '1871084', name: 'Amy 1 A/M Modes io' };
export const IO_POWER = ['ac', 'dc', 'bat'];

/** Inputs of the Soliris wind sensors; the other DIO have fixed uses. */
export const WIND_PINS = ['DIO11', 'DIO14', 'DIO15', 'DIO16'];

export const DEFAULTS = {
    motor: 'wt', supply: 'ac', dcUnit: 'dc', encoder: false,
    place: 'box', design: false, per: 1, total: 8, floors: 'one', storeys: 2,
    drawn: 2, types: [null, null, null],
    localButtons: true, groupButton: false,
    weather: true, wind: true, sun: true, rain: false, temp: false, dir: false, winds: 1, heat: true, station: 'm13',
    dioButton: false, dioAlarm: false, dioLock: false, surge: false, bms: 'none',
    ce: false, feedback: false, repeaters: 0,
    sdnMotor: 's30', sdnPsu: 'p27', sdnNear: false, keypad: false, keypads: 1,
    ioPower: 'ac', tahoma: 'din', tahomas: 1, amy: false,
    project: '', author: '',
};

export const BMS = ['none', 'knx', 'bacnet', 'modbustcp', 'ha', 'modbusrtu'];

export function firstType(a) {
    if (a.supply === 'dc') return a.dcUnit === 'dc' ? 'dc4_wm' : a.place === 'board' ? 'dce4_drm' : 'dce4_wm';
    if (a.place === 'box') return a.design ? 'iwm' : 'uno';
    return `ac${a.per}_${a.place === 'wall' ? 'wm' : 'drm'}`;
}

/** Stations to choose from; [] = the lowest one that offers everything is taken. */
export function stationChoices(a) {
    if (!a.weather || (a.ce && a.motor !== 'io')) return [];
    // wsc11 = one station, further wind sensors are Soliris; wsc11x2 = two stations
    if (a.wind && a.winds > 1) return ['soliris', 'osb', 'wsc11', ...(a.winds === LIMIT.wsc ? ['wsc11x2'] : [])];
    return a.dir ? ['m13', 'osb', 'wsc11'] : [];
}

/** Station for the ticked sensors. Further wind sensors: Soliris on DIO, OSB (+ Extension) or WSC11. */
export function stationFor(a) {
    if (!a.weather || !(a.wind || a.sun || a.rain || a.temp || a.dir)) return null;
    if (stationChoices(a).includes(a.station) && a.station !== 'soliris') return a.station.replace('x2', '');
    if (a.dir) return 'm13';
    return a.sun || a.rain || a.temp ? 'compact' : 'soliris';
}

/**
 * Controllers for the whole project, the formula of the Building model tab (mocoCount() in building/windows.js):
 * rounded up per storey, 10 % reserve on the sum. The motors are spread evenly over the storeys. A unit for one motor
 * is simply as many pieces as there are motors.
 */
export function estimateUnits(motors, per, storeys = 1) {
    if (per === 1) return motors;
    const low = Math.floor(motors / storeys), more = motors % storeys;
    const sum = more * Math.ceil((low + 1) / per) + (storeys - more) * Math.ceil(low / per);
    return Math.ceil(sum * 11 / 10);
}

export function repeatersFor(units) {
    return units <= 100 ? 0 : units <= 200 ? 1 : units <= 300 ? 2 : null; // null = not possible
}

/**
 * SDN: hubs instead of Motor Controllers.
 *   hubs      estimate for the whole project, with the reserve of estimateUnits()
 *   drawn     [motors on hub 1, 2, ...], the DecoFlex keypad is on hub 1
 *   more      the line goes on between the last two drawn hubs
 *   psu       supply of the 24V motors (SDN_PSU) or null
 *   supplies  their number in the whole project, null = has to be judged
 *   terms     RJ45 terminators (the third place is the resistor at BuCo ESP32)
 */
function resolveSdn(a, block, note) {
    const dc = a.supply === 'dc';
    if (!SDN_MOTORS[a.sdnMotor]) a.sdnMotor = 's30';
    if (!SDN_MOTORS[a.sdnMotor].includes(a.sdnPsu)) [a.sdnPsu] = SDN_MOTORS[a.sdnMotor];
    a.keypads = Math.min(SDN.keypads, Math.max(1, Math.floor(+a.keypads) || 1));
    const psu = dc ? SDN_PSU[a.sdnPsu] : null;
    const per = psu ? psu.per : SDN.ports;
    const keypads = a.keypad ? a.keypads : 0;
    const other = keypads + (a.sdnNear ? 1 : 0); // sockets taken by other devices
    const storeys = a.floors === 'more' ? a.storeys : 1;
    const hubs = Math.max(estimateUnits(a.total, per, storeys), estimateUnits(a.total + other, SDN.ports, storeys));
    const least = Math.max(Math.ceil(a.total / per), Math.ceil((a.total + other) / SDN.ports));
    const first = Math.min(per, SDN.ports - (a.sdnNear ? 1 : 0) - (keypads ? 1 : 0));
    const room = (n) => first + (n - 1) * per;
    const all = least <= SDN.drawn && keypads <= 1 && room(least) >= a.total; // everything can be shown

    const maxDrawn = Math.min(SDN.drawn, Math.max(least, all ? 1 : 2));
    const minDrawn = Math.min(2, maxDrawn); // the last hub carries the terminator
    for (let i = 1; i <= SDN.drawn; i++) {
        if (i > maxDrawn) block('drawn', i, 'sdnFewHubs');
        else if (i < minDrawn) block('drawn', i, 'sdnLastHub');
    }
    const n = Math.min(maxDrawn, Math.max(minDrawn, +a.drawn || 1));
    a.drawn = n;
    const more = !(all && n === least);
    let rest = a.total;
    const drawn = Array.from({ length: n }, (_, i) => {
        const m = Math.min(i ? per : first, Math.max(1, rest - (more ? 0 : n - 1 - i)));
        rest -= m;
        return m;
    });
    if (a.total > SDN.motors) note('sdnMany');
    if (keypads) note('sdnKeypad');
    const shown = psu ? drawn.reduce((s, m) => s + Math.ceil(m / psu.n), 0) : 0;
    return {
        hubs, drawn, more, keypads, psu, terms: a.sdnNear ? 2 : 1,
        supplies: !psu || a.sdnPsu === 'any' ? null : Math.max(shown, Math.ceil(a.total / psu.n)),
    };
}

function resolveIo(a) {
    if (!IO_POWER.includes(a.ioPower)) a.ioPower = 'ac';
    if (!TAHOMA[a.tahoma]) a.tahoma = 'din';
    a.tahomas = Math.min(LIMIT.drawn, Math.max(1, Math.floor(+a.tahomas) || 1));
    return { n: a.tahomas, unit: TAHOMA[a.tahoma], power: a.ioPower, amy: !!a.amy };
}

export function resolve(input) {
    const a = { ...DEFAULTS, ...input, types: [...(input.types || DEFAULTS.types)] };
    const off = {};
    const notices = [];
    const block = (q, v, why) => { (off[q] = off[q] || {})[v] = why; };
    const note = (k) => { if (!notices.includes(k)) notices.push(k); };

    a.motor = ['sdn', 'io'].includes(a.motor) ? a.motor : 'wt';
    const isSdn = a.motor === 'sdn';

    // Where the Motor Controller sits, and which one it is
    if (a.supply === 'dc') {
        block('place', 'box', 'noDcBox');
        if (a.dcUnit !== 'dce') block('place', 'board', 'noDcBoard');
        if (off.place[a.place]) a.place = 'wall';
        a.per = 4;
    } else if (!PER[a.place].includes(+a.per)) {
        a.per = a.place === 'box' ? 1 : 4;
    }
    a.per = +a.per;
    a.total = Math.min(9999, Math.max(1, Math.floor(+a.total) || 1));
    const first = firstType(a);
    a.storeys = Math.min(99, Math.max(2, Math.floor(+a.storeys) || 2));
    if (isSdn) return finish(a, off, notices, block, note, { ctrls: [], first, pieces: {}, units: 0, repeaters: 0, repAfter: [], bus: 'sdn', sdn: resolveSdn(a, block, note) });
    if (a.motor === 'io') return finish(a, off, notices, block, note, { ctrls: [], first, pieces: {}, units: 0, repeaters: 0, repAfter: [], bus: 'lan', sdn: null, io: resolveIo(a) });
    const least = Math.ceil(a.total / CTRL[first].m); // every unit full, no reserve

    const maxDrawn = Math.min(LIMIT.drawn, least);
    for (let i = maxDrawn + 1; i <= LIMIT.drawn; i++) block('drawn', i, 'fewUnits');
    a.drawn = Math.min(maxDrawn, Math.max(1, +a.drawn || 1));
    a.types[0] = null;
    a.types = a.types.map((t) => (CTRL[t] ? t : null));
    let ctrls = Array.from({ length: a.drawn }, (_, i) => a.types[i] || first);

    // Position feedback = the only reason to use RS485 instead of IB+
    const whyNot = a.floors === 'more' ? 'fbFloors' : !CTRL[first].rs ? 'fbType' : least > LIMIT.rs485 ? 'fbUnits' : null;
    if (whyNot) {
        block('feedback', true, whyNot);
        if (a.feedback) note('fbOff');
        a.feedback = false;
    }
    if (a.feedback) {
        Object.keys(CTRL).filter((k) => !CTRL[k].rs).forEach((k) => block('types', k, 'fbType'));
        if (ctrls.some((k) => !CTRL[k].rs)) {
            a.types = a.types.map((t) => (t && !CTRL[t].rs ? null : t));
            ctrls = ctrls.map((k) => (CTRL[k].rs ? k : first));
            note('typeChanged');
        }
        note('fbUnofficial');
    }
    if (ctrls.some((k) => CTRL[k].dce)) note('dceWarn');

    // Pieces of every type in the whole project: other types only as drawn, the first one controls the rest.
    // At most 4 units on RS485 are counted exactly.
    const pieces = {};
    ctrls.forEach((k) => { pieces[k] = (pieces[k] || 0) + 1; });
    const rest = Math.max(0, a.total - ctrls.reduce((n, k) => n + (k === first ? 0 : CTRL[k].m), 0));
    pieces[first] = Math.max(pieces[first], a.feedback ? Math.ceil(rest / CTRL[first].m) : estimateUnits(rest, CTRL[first].m, a.floors === 'more' ? a.storeys : 1));
    const units = Object.values(pieces).reduce((n, k) => n + k, 0);

    // Repeaters (IB+ only)
    const need = repeatersFor(units);
    if (need === null) note('tooMany');
    const minRep = need === null ? LIMIT.repeaters : need;
    for (let i = 0; i < minRep; i++) block('repeaters', i, 'repNeeded');
    if (least < 2) block('repeaters', 2, 'fewUnits');
    const repeaters = a.feedback ? 0 : Math.max(minRep, Math.min(least < 2 ? 1 : LIMIT.repeaters, +a.repeaters || 0));
    // Never one repeater right behind the other: each closes a section with controllers of its own (user, 2026-12-28)
    if (repeaters > 1) {
        if (a.drawn < 2) return resolve({ ...input, drawn: 2 });
        block('drawn', 1, 'repBetween');
    }
    const repAfter = Array.from({ length: repeaters }, (_, i) => Math.max(0, ctrls.length - 1 - repeaters) + i);
    if (a.feedback) [1, 2].forEach((i) => block('repeaters', i, 'repIbOnly'));
    a.repeaters = repeaters;

    // Push-buttons: a group needs two inputs
    if (!ctrls.some((k) => CTRL[k].b)) block('localButtons', true, 'unoButtons');
    if (ctrls.reduce((n, k) => n + CTRL[k].b, 0) < 2) {
        block('groupButton', true, ctrls.some((k) => CTRL[k].b) ? 'oneInput' : 'unoGroup');
        a.groupButton = false;
    }

    return finish(a, off, notices, block, note, { ctrls, first, pieces, units, repeaters, repAfter, bus: a.feedback ? 'rs485' : 'ib', sdn: null });
}

/** The part common to all motors: weather station, ports and building management. */
function finish(a, off, notices, block, note, motors) {
    const sdn = motors.bus === 'sdn';
    const { io = null } = motors;
    const cePort = sdn ? 'cePortSdn' : 'cePort';
    // Weather station and the second RS485 port. The EQSP32CE has one port,
    // taken by the Motor Controllers: only sensors on the DIO inputs are left.
    // With io motors it is free for the station.
    a.winds = Math.min(LIMIT.winds, Math.max(1, Math.floor(+a.winds) || 1));
    if (a.ce && !io) {
        const bus = ['sun', 'rain', 'temp', 'dir'];
        bus.forEach((q) => block(q, true, cePort));
        if (a.weather && bus.some((q) => a[q])) note(sdn ? 'ceSensorsSdn' : 'ceSensors');
        bus.forEach((q) => { a[q] = false; });
    }
    const choices = stationChoices(a);
    if (a.station === 'wsc11x2' && !choices.includes('wsc11x2')) a.station = 'wsc11';
    if (choices.length && !choices.includes(a.station)) a.station = choices[0];
    const station = stationFor(a);
    const winds = station && a.wind ? a.winds : 0;
    const wsc = station !== 'wsc11' ? 0 : a.station === 'wsc11x2' ? 2 : 1;
    const soliris = station === 'soliris' ? winds : ['compact', 'm13', 'wsc11'].includes(station) ? Math.max(0, winds - (wsc || 1)) : 0;
    const ext = station === 'osb' && winds > 2;
    // Only heated sensors need Power 4,5; one supply feeds both boxes unless
    // up to four wind sensors are heated (user, 2026-12-25)
    const heated = winds > 0 && a.heat;
    const power45 = station !== 'osb' ? 0 : heated && ext ? 2 : heated || a.rain ? 1 : 0;
    if (a.weather && !station) note('noSensor');
    const portBusy = station !== null && station !== 'soliris';
    if (io) {
        // The inputs start nothing in this control type, and several TaHoma units leave no memory for a gateway
        ['dioButton', 'dioAlarm', 'dioLock'].forEach((q) => { block(q, true, 'ioDio'); a[q] = false; });
        if (io.n > 1) {
            BMS.filter((b) => b !== 'none').forEach((b) => block('bms', b, 'ioGateway'));
            if (BMS.includes(a.bms) && a.bms !== 'none') note('ioGatewayOff');
            a.bms = 'none';
        }
    }
    if (io && !a.ce) { /* Modbus RTU has the second port */ } else if (a.ce && !io) {
        block('bms', 'modbusrtu', cePort);
        if (a.bms === 'modbusrtu') { a.bms = 'modbustcp'; note(sdn ? 'ceRtuSdn' : 'ceRtu'); }
    } else if (portBusy) {
        block('bms', 'modbusrtu', 'rtuPort');
        if (a.bms === 'modbusrtu') { a.bms = 'modbustcp'; note('rtuToTcp'); }
    }
    if (!BMS.includes(a.bms)) a.bms = 'none';
    if (!portBusy) { block('surge', true, 'surgeStation'); a.surge = false; }

    return { a, off, notices, ...motors, io, station, choices, soliris, wsc, ext, power45 };
}

/** Parts of the whole project: [{ref, name | key, n}] - key = text key in texts.js. */
export function partsList(r) {
    const { a } = r;
    const out = [{ ref: a.ce ? 'EQSP32CE' : 'EQSP32RE', key: 'pBuco', n: 1 }, { ref: '9017611', key: 'pPsu', n: 1 }];
    Object.entries(r.pieces).forEach(([k, n]) => out.push({ ref: CTRL[k].ref, name: CTRL[k].name, n }));
    if (r.sdn) {
        out.push({ ref: '9019004', key: 'pSdnHub', n: r.sdn.hubs }, { ref: '9019005', key: 'pSdnTerm', n: r.sdn.terms });
        if (!a.sdnNear) out.push({ ref: '-', key: 'pSdnRes', n: 1 });
        if (r.sdn.psu) out.push({ ...r.sdn.psu, n: r.sdn.supplies === null ? '?' : r.sdn.supplies });
        if (r.sdn.keypads) out.push({ ref: '1811289', name: 'DecoFlex 8 - RS485 animeo IP', n: r.sdn.keypads }, { ref: '9019003', key: 'pSdnPsuBus', n: 1 });
    }
    if (r.io) {
        out.push({ ref: r.io.unit.ref, name: r.io.unit.name, n: r.io.n });
        if (r.io.amy) out.push({ ...AMY, n: r.io.n });
    }
    let p45 = Math.max(dcSupplies(r.ctrls, r.repAfter).length, Math.ceil((r.pieces.dc4_wm || 0) / 2));
    const st = {
        compact: ['9015047', 'animeo Compact Sensor'], m13: ['9029485', 'M13 + Supply Box'],
        osb: ['9001606', 'animeo Outside Sensor Box'], wsc11: ['4.9056.11.001', 'Thies WSC11'],
    }[r.station];
    if (st) out.push({ ref: st[0], name: st[1], n: r.wsc || 1 });
    if (r.soliris) out.push({ ref: '9154080', name: 'Soliris Sensor WT', n: r.soliris });
    if (r.station === 'osb') {
        p45 += r.power45;
        if (r.ext) out.push({ ref: '9001607', name: 'animeo Outside Sensor Box Extension', n: 1 });
        [a.heat ? ['wind', '9140180', 'sWind'] : ['wind', '9001608', 'sWindPlain'], ['dir', '9013807', 'sDir'], ['rain', '9016344', 'sRain'], ['sun', '9154043', 'sSun'], ['temp', '9001611', 'sTemp']]
            .forEach(([q, ref, key]) => { if (a[q]) out.push({ ref, key, n: q === 'wind' ? a.winds : 1 }); });
    }
    const same = out.find((p) => p.ref === '1860093'); // also a supply of SDN motors
    if (p45 && same) same.n += p45;
    else if (p45) out.push({ ref: '1860093', name: 'animeo IB+ Power 4,5 DC', n: p45 });
    if (a.surge) out.push({ ref: '9025707', key: 'pSurgePower', n: r.power45 === 2 ? 2 : 1 }, { ref: '9025706', key: 'pSurgeBus', n: 1 });
    if (r.repeaters) out.push({ ref: '9011809', name: 'IB/IB+ Repeater', n: r.repeaters });
    return out;
}

/** One Power 4,5 feeds up to two neighbouring 4DC units, not across a repeater (drawn behind the units in repAfter): [[0, 1], [2]]. */
export function dcSupplies(ctrls, repAfter = []) {
    const out = [];
    ctrls.forEach((k, i) => {
        if (k !== 'dc4_wm') return;
        const last = out[out.length - 1];
        if (last && last.length === 1 && last[0] === i - 1 && !repAfter.includes(i - 1)) last.push(i);
        else out.push([i]);
    });
    return out;
}
