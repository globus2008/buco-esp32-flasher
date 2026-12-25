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

/** Inputs of the Soliris wind sensors; the other DIO have fixed uses. */
export const WIND_PINS = ['DIO11', 'DIO14', 'DIO15', 'DIO16'];

export const DEFAULTS = {
    motor: 'wt', supply: 'ac', dcUnit: 'dc', encoder: false,
    place: 'box', design: false, per: 1, total: 8, floors: 'one',
    drawn: 2, types: [null, null, null],
    localButtons: true, groupButton: false,
    weather: true, wind: true, sun: true, rain: false, temp: false, dir: false, winds: 1, heat: true, station: 'm13',
    dioButton: false, dioAlarm: false, dioLock: false, surge: false, bms: 'none',
    ce: false, feedback: false, repeaters: 0,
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
    if (!a.weather || a.ce) return [];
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

export function repeatersFor(units) {
    return units <= 100 ? 0 : units <= 200 ? 1 : units <= 300 ? 2 : null; // null = not possible
}

export function resolve(input) {
    const a = { ...DEFAULTS, ...input, types: [...(input.types || DEFAULTS.types)] };
    const off = {};
    const notices = [];
    const block = (q, v, why) => { (off[q] = off[q] || {})[v] = why; };
    const note = (k) => { if (!notices.includes(k)) notices.push(k); };

    block('motor', 'io', 'soon');
    block('motor', 'sdn', 'soon');
    a.motor = 'wt';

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
    const units = Math.ceil(a.total / CTRL[first].m);

    const maxDrawn = Math.min(LIMIT.drawn, units);
    for (let i = maxDrawn + 1; i <= LIMIT.drawn; i++) block('drawn', i, 'fewUnits');
    a.drawn = Math.min(maxDrawn, Math.max(1, +a.drawn || 1));
    a.types[0] = null;
    a.types = a.types.map((t) => (CTRL[t] ? t : null));
    let ctrls = Array.from({ length: a.drawn }, (_, i) => a.types[i] || first);

    // Position feedback = the only reason to use RS485 instead of IB+
    const whyNot = a.floors === 'more' ? 'fbFloors' : !CTRL[first].rs ? 'fbType' : units > LIMIT.rs485 ? 'fbUnits' : null;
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

    // Repeaters (IB+ only)
    const need = repeatersFor(units);
    if (need === null) note('tooMany');
    const minRep = need === null ? LIMIT.repeaters : need;
    for (let i = 0; i < minRep; i++) block('repeaters', i, 'repNeeded');
    const repeaters = a.feedback ? 0 : Math.max(minRep, Math.min(LIMIT.repeaters, +a.repeaters || 0));
    if (a.feedback) [1, 2].forEach((i) => block('repeaters', i, 'repIbOnly'));
    a.repeaters = repeaters;

    // Push-buttons: a group needs two inputs
    if (!ctrls.some((k) => CTRL[k].b)) block('localButtons', true, 'unoButtons');
    if (ctrls.reduce((n, k) => n + CTRL[k].b, 0) < 2) {
        block('groupButton', true, ctrls.some((k) => CTRL[k].b) ? 'oneInput' : 'unoGroup');
        a.groupButton = false;
    }

    // Weather station and the second RS485 port. The EQSP32CE has one port,
    // taken by the Motor Controllers: only sensors on the DIO inputs are left.
    a.winds = Math.min(LIMIT.winds, Math.max(1, Math.floor(+a.winds) || 1));
    if (a.ce) {
        const bus = ['sun', 'rain', 'temp', 'dir'];
        bus.forEach((q) => block(q, true, 'cePort'));
        if (a.weather && bus.some((q) => a[q])) note('ceSensors');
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
    if (a.ce) {
        block('bms', 'modbusrtu', 'cePort');
        if (a.bms === 'modbusrtu') { a.bms = 'modbustcp'; note('ceRtu'); }
    } else if (portBusy) {
        block('bms', 'modbusrtu', 'rtuPort');
        if (a.bms === 'modbusrtu') { a.bms = 'modbustcp'; note('rtuToTcp'); }
    }
    if (!BMS.includes(a.bms)) a.bms = 'none';
    if (!portBusy) { block('surge', true, 'surgeStation'); a.surge = false; }

    return { a, off, notices, ctrls, first, units, repeaters, station, choices, soliris, wsc, ext, power45, bus: a.feedback ? 'rs485' : 'ib' };
}

/** Parts on the drawing: [{ref, name | key, n}] - key = text key in texts.js. */
export function partsList(r) {
    const { a } = r;
    const out = [{ ref: a.ce ? 'EQSP32CE' : 'EQSP32RE', key: 'pBuco', n: 1 }, { ref: '9017611', key: 'pPsu', n: 1 }];
    [...new Set(r.ctrls)].forEach((k) => out.push({ ref: CTRL[k].ref, name: CTRL[k].name, n: r.ctrls.filter((x) => x === k).length }));
    let p45 = dcSupplies(r.ctrls).length;
    const st = {
        compact: ['9015047', 'animeo Compact Sensor'], m13: ['9029485', 'M13'],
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
    if (p45) out.push({ ref: '1860093', name: 'animeo IB+ Power 4,5 DC', n: p45 });
    if (a.surge) out.push({ ref: '9025707', key: 'pSurgePower', n: r.power45 === 2 ? 2 : 1 }, { ref: '9025706', key: 'pSurgeBus', n: 1 });
    if (r.repeaters) out.push({ ref: '9011809', name: 'IB/IB+ Repeater', n: r.repeaters });
    return out;
}

/** One Power 4,5 feeds up to two neighbouring 4DC units: [[0, 1], [2]]. */
export function dcSupplies(ctrls) {
    const out = [];
    ctrls.forEach((k, i) => {
        if (k !== 'dc4_wm') return;
        const last = out[out.length - 1];
        if (last && last.length === 1 && last[0] === i - 1) last.push(i);
        else out.push([i]);
    });
    return out;
}
