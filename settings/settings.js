/**
 * One settings file for BuCo ESP32 from the building model and the wiring diagram. Pure.
 *
 * The file holds only what the page knows; BuCo ESP32 adds the rest from its own configuration when it is loaded
 * (Load/Save -> Copy from computer, lsCompletePlan() in data/js/load-save.js). It is therefore not a buco-backup.
 */
export const FORMAT = 'buco-settings';
export const VERSION = 1;

/** End products as "location|name", in the order and with the names and icons of data/js/end-products.js. */
export const PRODUCTS = {
    Outside: { 'Venetian blind 90°/0°': 'bi-view-stacked', 'Venetian blind 90°/-90°': 'bi-justify', 'Venetian blind 90°/0° (end positions only)': 'bi-chevron-bar-expand', 'Venetian blind 90°/-90° (end positions only)': 'bi-arrows-expand-vertical', 'Venetian blind 3EL 90°/0°': 'bi-layout-three-columns', 'Louver (tilt only)': 'bi-arrow-left-right', 'Vertical fixed Louvers (tilt only)': 'bi-distribute-vertical', Screen: 'bi-square', 'Zip Screen': 'bi-square-fill', 'Roller Shutter': 'bi-layers-fill', 'Drop arm awning': 'bi-umbrella', 'Fold arm awning': 'bi-umbrella-fill', Markisolette: 'bi-box-seam', 'Window open outwards': 'bi-box-arrow-up-right' },
    Inside: { 'Venetian blind 90°/0°': 'bi-view-stacked', 'Venetian blind 90°/-90°': 'bi-justify', 'Venetian blind 90°/0° (end positions only)': 'bi-chevron-bar-expand', 'Venetian blind 90°/-90° (end positions only)': 'bi-arrows-expand-vertical', 'Venetian blind DCE 90°/-90°': 'bi-grid-3x2', 'Interior Vertical Venetian blind 90°/-90°': 'bi-distribute-horizontal', 'Interior Roller blind': 'bi-arrow-bar-down', 'Interior Plisseé': 'bi-bar-chart-steps', 'Interior Curtain': 'bi-columns-gap', 'Window open inwards': 'bi-box-arrow-in-down-left' },
};
export const PRODUCT = 'Outside|Venetian blind 90°/0°';
export const isProduct = (p) => { const [l, n] = String(p).split('|'); return !!(PRODUCTS[l] && PRODUCTS[l][n]); };

/** Zone ids of the device: 40 is reserved for the Error zone (zoneIdForOrder() in data/js/app.js). */
export const zoneId = (order) => order + (order <= 8 ? 31 : 32);

const WIND_PINS = ['DIO11', 'DIO14', 'DIO15', 'DIO16']; // as drawn, WIND_PINS in configurator/rules.js
const BACNET_ZONES = 27; // more do not fit into the memory (usage_limits.cpp)

/**
 * Where the sun sensors 1, 2, ... of a station look when it is mounted as prescribed, degrees from north (user,
 * 2026-12-28). The M8 is no longer offered; it has four from north by 90 degrees, like the WSC11.
 */
const SUN_LOOKS = { compact: [90, 180, 270], m13: [0, 45, 90, 135, 180, 225, 270, 315], wsc11: [0, 90, 180, 270] };
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** Sensor keys of the device behind the drawn sensors. */
export function sensorsOf(r) {
    const { a, station } = r, wind = [], sun = [], out = { wind, sun, dir: null, rain: null, temp: null, looks: null };
    if (!station) return out;
    const devices = station === 'wsc11' ? Array.from({ length: r.wsc }, (_, i) => `WSC${i + 1}`) : station === 'soliris' ? [] : ['OSB1'];
    if (a.wind) {
        if (station === 'osb') for (let i = 0; i < a.winds; i++) wind.push(`OSB${1 + (i >> 1)}-WIND${1 + (i & 1)}`);
        else wind.push(...devices.map((d) => `${d}-WIND1`));
        wind.push(...WIND_PINS.slice(0, r.soliris));
    }
    if (!devices.length) return out;
    // The Outside Sensor Box is drawn with one sun sensor, which serves every zone.
    if (a.sun) { out.looks = SUN_LOOKS[station] || null; sun.push(...(out.looks || [0]).map((_, i) => `${devices[0]}-SUN${i + 1}`)); }
    if (a.dir) out.dir = `${devices[0]}-WINDDIR`;
    if (a.rain) out.rain = `${devices[0]}-RAIN`;
    if (a.temp) out.temp = `${devices[0]}-TEMP_OUT`;
    return out;
}

/** Sun sensors for a zone looking to dir: the nearest one, or both when it lies between two. A roof takes all. */
function sunFor(s, dir) {
    if (!s.looks || !dir) return [...s.sun];
    const apart = s.looks.map((d) => Math.abs(((d - DIRS.indexOf(dir) * 45 + 540) % 360) - 180)), least = Math.min(...apart);
    return s.sun.filter((_, i) => apart[i] === least);
}

function hardware(r) {
    const { a } = r, io = [];
    for (let n = 1; n <= 16; n++) io.push({ pin: (n <= 8 ? 'ADIO' : 'DIO') + n, kind: n <= 8 ? 'ADIO' : 'DIO', type: 'unused', typeLabel: 'Unused', direction: null, unit: null, name: (n <= 8 ? 'ADIO' : 'DIO') + n, nameCustomized: false, value: null, config: {} });
    const set = (pin, type, typeLabel, config, more = '', unit = null) => Object.assign(io.find((p) => p.pin === pin), { type, typeLabel, direction: 'input', unit, name: `${pin} ${typeLabel}${more}`, config });
    if (a.dioButton) {
        set('DIO9', 'blind_button_area', 'Blind Button for Area', { areaId: 1, command: 'up' }, ' - Up');
        set('DIO10', 'blind_button_area', 'Blind Button for Area', { areaId: 1, command: 'down' }, ' - Down');
    }
    // Drawn as contacts that close; with "NC" an input not wired yet would lock every product.
    if (a.dioAlarm) set('DIO12', 'alarm_input', 'Alarm Input (Dry Contact)', { contactType: 'NO' });
    if (a.dioLock) set('DIO13', 'lock_area_dry_contact', 'Lock Area Dry Contact', { areaId: 1, contactType: 'NO' });
    if (a.wind) WIND_PINS.slice(0, r.soliris).forEach((p) => set(p, 'wind_pulse_hz', 'Wind Sensor', { model: 'soliris_wt' }, '', 'km/h'));
    return { io };
}

function rs485(r) {
    const { a, station } = r, osb = station === 'osb', n = a.wind ? a.winds : 0;
    const off = (k) => Object.fromEntries(k.map((x) => [x, false])), suns = (m) => Array.from({ length: m }, (_, i) => `sun${i + 1}`);
    return {
        master: true, outsideProduct: station === 'soliris' ? null : station, osbExtension: osb && r.ext,
        osbSensors: { ...off([...suns(8), 'wind1', 'wind2', 'windDir', 'tempOut', 'rain']), ...(osb ? { sun1: !!a.sun, wind1: n > 0, wind2: n > 1, windDir: !!a.dir, tempOut: !!a.temp, rain: !!a.rain } : {}) },
        osbExtSensors: { ...off([...suns(4), 'wind1', 'wind2']), ...(osb && r.ext ? { wind1: n > 2, wind2: n > 3 } : {}) },
        insideBox1: false, insideBox2: false, isb1Temp: off(['temp1', 'temp2']), isb2Temp: off(['temp1', 'temp2']),
        wsc11: { count: r.wsc || 1, ids: [1, 2] }, names: {},
    };
}

/** The terminals as drawn: on the EQSP32RE the motor bus is on CAN H / CAN L (port 2), on the EQSP32CE on 485A / 485B. */
function ports(r) {
    if (r.io) {
        // No motor bus: the station has port 1, Modbus RTU takes the port that is left
        const sensors = r.station && r.station !== 'soliris', rtu = r.a.bms === 'modbusrtu';
        return { port1: sensors ? 'sensors' : rtu ? 'modbus' : 'none', port2: sensors && rtu ? 'modbus' : 'none' };
    }
    const motor = { ib: 'ibplus', rs485: 'moco-rs485', sdn: 'sdn' }[r.bus];
    if (r.a.ce) return { port1: motor, port2: 'none' };
    return { port1: r.a.bms === 'modbusrtu' ? 'modbus' : r.station && r.station !== 'soliris' ? 'sensors' : 'none', port2: motor };
}

/** Gateway settings, or null when the user has to choose the gateway in the device. */
function gateway(bms, zones) {
    if (bms === 'ha' || (bms === 'bacnet' && zones > BACNET_ZONES)) return null; // no broker address / not enough memory
    return { none: { activeGateway: 'none' }, knx: { activeGateway: 'knx' }, bacnet: { activeGateway: 'bacnet' }, modbustcp: { activeGateway: 'modbus', modbusTransport: 'tcp' }, modbusrtu: { activeGateway: 'modbus', modbusTransport: 'rtu' } }[bms];
}

/**
 * building = { name, at: [lat, lon] | null, zones: [{ name, dir: 'N'...'NW' | null (roof), floors: [name], product, days }] } or null
 * wiring   = resolve() of configurator/rules.js, or null
 * -> { doc, todo: [text key] } - what the user has to finish in the device
 */
export function buildSettings({ building = null, wiring = null, created = new Date().toISOString().slice(0, 10) }) {
    const files = {}, todo = [], s = wiring && sensorsOf(wiring), zones = building ? building.zones : [];
    if (building) {
        const props = [], byKey = new Map();
        const prop = (category, label) => {
            const k = `${category}|${label}`;
            if (!byKey.has(k)) { byKey.set(k, props.length + 1); props.push({ id: props.length + 1, category, label }); }
            return byKey.get(k);
        };
        zones.forEach((z, i) => {
            const id = zoneId(i + 1), [productLocation, productName] = (isProduct(z.product) ? z.product : PRODUCT).split('|'), f = {};
            if (s) {
                if (s.wind.length) f.wind = { state: 'unused', windInputPins: [...s.wind], ...(s.dir ? { windDirPin: s.dir } : {}) };
                const sun = sunFor(s, z.dir);
                if (sun.length) f.sunProtection = { state: 'unused', sunInputPins: sun };
                if (!wiring.io && (s.rain || s.temp)) f.snowFrostIceRain = { state: 'unused', rainInputPins: s.rain ? [s.rain] : [], tempInputPins: s.temp ? [s.temp] : [], ...(s.temp ? { frostIceTempPin: s.temp } : {}), ...(s.rain ? { frostIceRainPin: s.rain } : {}) };
                if (wiring.a.dioAlarm) f.alarm = { state: 'unused', alarmInputPins: ['DIO12'] };
            }
            files[`zones/${id}.json`] = {
                order: i + 1, zoneId: id, zoneName: z.name, productLocation, productName, productIcon: PRODUCTS[productLocation][productName],
                zonePropertyIds: [...(z.dir ? [prop('orientation', z.dir)] : []), ...z.floors.map((n) => prop('floor', String(n).slice(0, 20)))], functions: f,
            };
            if (z.days) files[`schedules/shading-${id}.json`] = { days: z.days, name: z.name, building: building.name, created };
        });
        files['zones.json'] = {
            zoneCount: zones.length, zoneIndex: zones.map((z, i) => ({ zoneId: zoneId(i + 1), order: i + 1 })), areas: [{ order: 1, zoneIds: [0], name: 'All Zones', visibleInControl: true }],
            zoneProperties: props, nextZonePropertyId: props.length + 1, ...(building.at ? { location: { latitude: +building.at[0].toFixed(5), longitude: +building.at[1].toFixed(5) } } : {}),
        };
        // SDN motors know their end limits; they are assigned to the zones on their own page
        if (wiring && wiring.io) { /* paired in the Somfy app, assigned on the page of the TaHoma devices */ }
        else if (wiring && wiring.sdn) todo.push('dProducts');
        else todo.push('dProducts', 'dTimes', 'dLearn');
    }
    if (wiring) {
        const { a } = wiring, net = gateway(a.bms, zones.length);
        files['hardware.json'] = hardware(wiring);
        files['rs485.json'] = rs485(wiring);
        files['rs485-ports.json'] = ports(wiring);
        files['control-type.json'] = { controlType: wiring.io ? 'tahoma' : wiring.sdn ? 'sdn' : 'ibplus' };
        if (net) files['network.json'] = net;
        if (wiring.sdn) todo.push('dSdnLimits', 'dSdnZones');
        if (wiring.io) todo.push('dTahoma', ...(wiring.io.n > 1 ? ['dTahomaMore'] : []), 'dTahomaZones');
        if (wiring.wsc > 1) todo.push('dStations');
        if (!building) todo.push('dSensors');
        if (s.wind.length) todo.push('dWind');
        if (s.rain && !wiring.io) todo.push('dRain');
        if (s.sun.length) todo.push(!s.looks ? 'dSunOne' : s.looks[0] ? 'dSunEast' : 'dSunNorth');
        if (building || a.sun) todo.push('dSun');
        if (a.dioAlarm || a.dioLock) todo.push('dContacts');
        if (a.dioAlarm) todo.push('dAlarm');
        if (a.bms !== 'none') todo.push(net ? 'dGateway' : a.bms === 'ha' ? 'dBroker' : 'dBacnet');
    }
    if (building && !wiring) todo.push('dSun');
    return { doc: { format: FORMAT, version: VERSION, name: building ? building.name : wiring.a.project || 'BuCo ESP32', created, files }, todo };
}
