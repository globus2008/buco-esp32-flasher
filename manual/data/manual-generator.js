/**
 * Installation manual generator - runtime part.
 *
 * Used by two pages: the device's own Settings -> Options -> Operating manual
 * (operating-manual.js) and the tab "User manual" of the public flasher page
 * (flasher/manual/ui.js, its data: scripts/make_install_manual.py).
 * Each of them fills window.IM_DATA first:
 *   { version, languages: [..], dict: {lang: {key: text}}, help: {id: html},
 *     nav: [{kind, level, titleKey, view, helpId, modes}], shots: {lang: {view: url}} }
 *
 * Input: a BuCo ESP32 backup ("Copy to computer" on Load/Save, format
 * "buco-backup") or a Touch BuCo configuration file (converted with the
 * unchanged data/js/touch-buco.js).
 * Output: an operating manual for exactly that installation - only the
 * functions it uses, each zone's own parameters highlighted (<mark class="inst">)
 * so a technician can check them quickly.
 *
 * Split on purpose: everything above "DOM part" is pure (no document/window
 * access) so scripts/install_manual/test_generator.mjs can run it in Node.
 *
 * Hand-synced with data/js/app.js: IM_TILT_PRODUCTS (ZONE_TILT_CAPABLE_PRODUCTS),
 * IM_NO_RUNTIME_PRODUCTS (ZONE_NO_RUNTIME_PRODUCTS), the unit conversions
 * (formatWindSpeed()/formatTemperature()) and the weather sensor layout.
 * A new function page needs an entry in IM_FEATURES, or it never appears.
 */
'use strict';

// ---------------------------------------------------------------------------
// Tables mirrored from app.js
// ---------------------------------------------------------------------------

const IM_TILT_PRODUCTS = new Set([
    'Venetian blind 90°/0°',
    'Venetian blind 90°/-90°',
    'Venetian blind 90°/0° (end positions only)',
    'Venetian blind 90°/-90° (end positions only)',
    'Venetian blind 3EL 90°/0°',
    'Venetian blind DCE 90°/-90°',
    'Interior Vertical Venetian blind 90°/-90°',
    'Louver (tilt only)',
    'Vertical fixed Louvers (tilt only)'
]);
const IM_NO_RUNTIME_PRODUCTS = new Set(['Louver (tilt only)', 'Vertical fixed Louvers (tilt only)']);

const IM_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const IM_MONTH_KEYS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

const IM_WEATHER_KEYS = {
    weather_solar_radiation: 'solar_radiation',
    weather_rain: 'rain',
    weather_temperature: 'temperature',
    weather_wind_speed: 'wind_speed',
    weather_wind_direction: 'wind_direction'
};

/**
 * Pages whose help page has another name than the view (their own
 * window.currentHelpPageId). Only the device page reads this - the standalone
 * build resolves it from data/js and fails if this table disagrees.
 */
const IM_HELP_IDS = {
    'sensors-status': 'sensors',
    'switches-status': 'sensors',
    'rs485-status': 'sensors',
    'log-event': 'log'
};

const IM_SOURCE_ESP = 'esp';
const IM_SOURCE_TB = 'touchBuco';

// ---------------------------------------------------------------------------
// i18n
// ---------------------------------------------------------------------------

let imLang = 'en';
const imMissingKeys = new Set();

function imData() {
    return (typeof window !== 'undefined' && window.IM_DATA) || globalThis.IM_DATA;
}

function imRaw(key) {
    const dict = imData().dict;
    const active = dict[imLang] || {};
    if (Object.prototype.hasOwnProperty.call(active, key)) return active[key];
    const en = dict.en || {};
    if (Object.prototype.hasOwnProperty.call(en, key)) return en[key];
    return null;
}

/** t() with English fallback; a missing key becomes a visible marker. Values are raw HTML. */
function imT(key, vars) {
    let value = imRaw(key);
    if (value === null) {
        imMissingKeys.add(key);
        return '[MISSING: ' + imEsc(key) + ']';
    }
    if (vars) {
        value = value.replace(/\{(\w+)\}/g, (m, name) =>
            Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m);
    }
    return value;
}

/** Plain-text version of imT() (tags stripped, a few entities decoded). */
function imText(key, vars) {
    return imT(key, vars).replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ').replace(/&deg;/g, '°').replace(/&rarr;/g, '→')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function imEsc(s) {
    return String(s === undefined || s === null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Values - every installation-specific value goes through hl()
// ---------------------------------------------------------------------------

function hl(text) {
    return '<mark class="inst">' + imEsc(text) + '</mark>';
}

function imNum(n, decimals) {
    const v = Number(n);
    if (!isFinite(v)) return '?';
    const fixed = v.toFixed(decimals);
    return decimals > 0 ? fixed.replace(/\.?0+$/, '') : fixed;
}

function fmtWind(kmh, m) {
    const v = Number(kmh) || 0;
    switch (m.units.windSpeedUnit) {
        case 'ms': return hl(imNum(v / 3.6, 1) + ' m/s');
        case 'mph': return hl(imNum(v * 0.621371, 1) + ' mph');
        default: return hl(imNum(v, 1) + ' km/h');
    }
}

function fmtTemp(c, m) {
    const v = Number(c) || 0;
    return m.units.temperatureUnit === 'f'
        ? hl(imNum(v * 9 / 5 + 32, 1) + ' °F')
        : hl(imNum(v, 1) + ' °C');
}

function fmtTempDelta(c, m) {
    const v = Number(c) || 0;
    return m.units.temperatureUnit === 'f' ? hl(imNum(v * 9 / 5, 1) + ' °F') : hl(imNum(v, 1) + ' °C');
}

function fmtLength(mm, m) {
    const v = Number(mm) || 0;
    return m.units.lengthUnit === 'inch' ? hl(imNum(v / 25.4, 1) + ' in') : hl(imNum(v, 0) + ' mm');
}

function fmtKlux(v) { return hl(imNum(v, 1) + ' kLux'); }
function fmtSec(v) { return hl(imNum(v, 0) + ' s'); }
function fmtMin(v) { return hl(imNum(v, 0) + ' min'); }
function fmtHours(v) { return hl(imNum(v, 0) + ' h'); }
function fmtPct(v) { return hl(imNum(v, 0) + ' %'); }
function fmtDeg(v) { return hl(imNum(v, 0) + '°'); }
function fmtMonth(n) {
    const name = IM_MONTH_KEYS[(Number(n) || 1) - 1] || IM_MONTH_KEYS[0];
    return hl(imText('sun.month' + name));
}

function imZoneHasTilt(zone) { return IM_TILT_PRODUCTS.has(zone.productName); }
function imZoneHasPosition(zone) { return !IM_NO_RUNTIME_PRODUCTS.has(zone.productName); }

/** "Position 100 % / 45°" respecting what the product can do. */
function fmtPosAngle(zone, pos, angle) {
    const parts = [];
    if (imZoneHasPosition(zone)) parts.push(imNum(pos, 0) + ' %');
    if (imZoneHasTilt(zone)) parts.push(imNum(angle, 0) + '°');
    return hl(parts.join(' / ') || '-');
}

/** A function's activate/deactivate action as text, with its own position where relevant. */
function fmtAction(zone, action, pos, angle) {
    if (!action) return hl(imText('zoneFunctionActions.noAction'));
    const name = imText('zoneFunctionActions.' + action);
    if (action === 'position') return hl(name) + ' ' + fmtPosAngle(zone, pos, angle);
    if (action === 'standardPosition') {
        return hl(name) + ' ' + fmtPosAngle(zone, zone.standardPositionPosition, zone.standardPositionAngle);
    }
    return hl(name);
}

/** Delay in the unit the function stores it (Sun can be seconds or minutes). */
function fmtDelay(fn, base, defUnit) {
    const unit = fn[base + 'Unit'] || defUnit;
    if (unit === 'sec' && fn[base + 'Sec'] !== undefined) return fmtSec(fn[base + 'Sec']);
    if (fn[base + 'Min'] !== undefined) return fmtMin(fn[base + 'Min']);
    if (fn[base + 'Sec'] !== undefined) return fmtSec(fn[base + 'Sec']);
    return hl('-');
}

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

/**
 * Detects the input and returns {source, files, name}. Throws an Error whose
 * `code` is an installManual.err* suffix.
 */
function imParseInput(text) {
    let doc;
    try {
        doc = JSON.parse(text);
    } catch (e) {
        const err = new Error('not JSON'); err.code = 'NotJson'; throw err;
    }
    if (doc && doc.format === 'buco-backup' && doc.files && typeof doc.files === 'object') {
        const meta = doc.meta || {};
        return { source: IM_SOURCE_ESP, files: doc.files, firmware: meta.firmware || '',
            createdAt: meta.createdAt || '' };
    }
    if (typeof tbLooksLikeTouchBuco === 'function' && tbLooksLikeTouchBuco(doc)) {
        const parsed = tbParseTouchBucoFile(text);
        return { source: IM_SOURCE_TB, files: parsed.files,
            firmware: '', createdAt: '',
            // Touch BuCo's alarm inputs are panel-wide (m_In1Ena/m_In2Ena); every
            // zone's m_AlarmEnabled is true by default, so it alone says nothing.
            tbAlarmInputs: !!(Number(doc.m_In1Ena) || Number(doc.m_In2Ena)),
            tbZones: (doc.zones || []).slice() };
    }
    const err = new Error('unknown'); err.code = 'Unknown'; throw err;
}

/**
 * Touch BuCo keeps a security function's ON action as m_*OnPosAngUsed. Every
 * known export holds 1; read like Lock Timer's m_timerOnPosAngleUsed, which a
 * Demo export settled (0 Lock Only, 1 Up Priority, 2 Down Priority) - the same
 * encoding is ASSUMED here, not yet confirmed for these four fields.
 */
const IM_TB_PRIORITY = { 0: 'lockOnly', 1: 'upPriority', 2: 'downPriority' };
const IM_TB_ON_ACTION_FIELDS = [
    ['alarm', 'activateAction', 'm_AlarmOnPosAngUsed'],
    ['wind', 'activateAction', 'm_WindOnPosAngUsed'],
    ['snowFrostIceRain', 'activateAction', 'm_RainSnowOnPosAngUsed'],
    ['snowFrostIceRain', 'frostIceActivateAction', 'm_FrostIceOnPosAngUsed']
];

/** Defaults app.js's ensureZoneFunctionDefaults() would fill in for a missing action. */
const IM_ACTION_DEFAULTS = {
    alarm: ['upPriority', 'noAction'], error: ['upPriority', 'noAction'], wind: ['upPriority', 'noAction'],
    snowFrostIceRain: ['upPriority', 'noAction'], sunProtection: ['position', 'standardPosition'],
    blockHeat: ['position', 'standardPosition'], solarHeating: ['position', 'standardPosition'],
    maintainHeat: ['position', 'standardPosition'], cooling: ['position', 'noAction']
};

function imApplyActionDefaults(zone, tbZone) {
    const fns = zone.functions;
    if (tbZone) {
        IM_TB_ON_ACTION_FIELDS.forEach(([key, field, tbField]) => {
            const action = IM_TB_PRIORITY[Number(tbZone[tbField])];
            if (action) (fns[key] = fns[key] || {})[field] = action;
        });
    }
    Object.keys(IM_ACTION_DEFAULTS).forEach(key => {
        const f = fns[key] = fns[key] || {};
        if (!f.activateAction) f.activateAction = IM_ACTION_DEFAULTS[key][0];
        if (!f.deactivateAction) f.deactivateAction = IM_ACTION_DEFAULTS[key][1];
    });
    const sfir = fns.snowFrostIceRain;
    if (!['lockOnly', 'upPriority', 'downPriority'].includes(sfir.frostIceActivateAction)) sfir.frostIceActivateAction = 'upPriority';
}

function imBuildModel(input) {
    const files = input.files || {};
    const container = files['zones.json'] || {};
    const count = Number(container.zoneCount) || (container.zoneIndex || []).length;
    const zones = (container.zoneIndex || [])
        .slice()
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .slice(0, count)
        .map(entry => files['zones/' + entry.zoneId + '.json'])
        .filter(z => z && typeof z === 'object');
    zones.forEach((z, i) => {
        if (!z.functions) z.functions = {};
        if (!z.zoneName) z.zoneName = 'Zone ' + (i + 1);
        imApplyActionDefaults(z, input.tbZones ? input.tbZones[i] : null);
    });
    const locale = container.localeSettings || {};
    const ct = (files['control-type.json'] || {}).controlType;
    const network = files['network.json'] || {};
    return {
        source: input.source,
        firmware: input.firmware || '',
        createdAt: input.createdAt || '',
        container: container,
        zones: zones,
        hardware: (files['hardware.json'] || {}).io || [],
        rs485: files['rs485.json'] || null,
        weather: files['weather.json'] || null,
        schedules: {
            timer: files['timer.json'] || { zones: {} },
            lockTimer: files['lock-timer.json'] || { zones: {} },
            energyTimer: files['energy-timer.json'] || { zones: {} },
            resetToAuto: files['reset-to-auto.json'] || { zones: {} },
            shading: Object.fromEntries(Object.keys(files).map(p => [p.match(/^schedules\/shading-(\d+)\.json$/), files[p]])
                .filter(([hit, doc]) => hit && doc && doc.days && Object.keys(doc.days).length).map(([hit, doc]) => [hit[1], doc]))
        },
        controlType: (ct === 'tahoma' || ct === 'sdn') ? ct : 'ibplus',
        activeGateway: network.activeGateway || 'none',
        tbAlarmInputs: !!input.tbAlarmInputs,
        advanced: container.advancedSettings || {},
        units: {
            windSpeedUnit: locale.windSpeedUnit || 'kmh',
            temperatureUnit: locale.temperatureUnit || 'c',
            lengthUnit: locale.lengthUnit || 'mm'
        },
        language: locale.language || 'en'
    };
}

function imFn(zone, key) { return (zone.functions && zone.functions[key]) || {}; }
function imFnOn(zone, key) {
    const f = imFn(zone, key);
    return !!f.state && f.state !== 'unused';
}

/** A selected sensor. Test Mode's virtual ones ("test_*") give no value in normal operation, so they do not count. */
function imRealKey(k) { return !!k && !String(k).startsWith('test_'); }
function imHas(v) { return Array.isArray(v) ? v.some(imRealKey) : imRealKey(v); }

/**
 * What a function needs before it can ever activate - without it the
 * watcher never fires ("no data, no activation"), so the manual must not
 * describe it even when its on/off switch is ticked.
 */
const IM_REQUIRES = {
    alarm: (f, m) => m.source === IM_SOURCE_TB ? m.tbAlarmInputs : imHas(f.alarmInputPins),
    wind: f => imHas(f.windInputPins),
    sunProtection: f => imHas(f.sunInputPins),
    blockHeat: f => imHas(f.sunInputPins) && imHas(f.tempSensorPin),
    solarHeating: f => imHas(f.sunInputPins) && imHas(f.insideInputPins),
    maintainHeat: f => imHas(f.sunInputPins) && imHas(f.insideInputPins) && imHas(f.outsideInputPins),
    cooling: f => imHas(f.insideSensorPin) && imHas(f.outsideSensorPin)
};

/** Switched on for this zone AND able to activate. */
function imFnUsed(zone, key, m) {
    if (!imFnOn(zone, key)) return false;
    const req = IM_REQUIRES[key];
    return !req || !!req(imFn(zone, key), m);
}

/** The zone's schedule days, or null when no slot is used. */
function imScheduleDays(m, kind, zone) {
    const file = m.schedules[kind] || {};
    const entry = (file.zones || {})[String(zone.zoneId)];
    if (!entry || !entry.days) return null;
    const used = IM_DAYS.some(d => (entry.days[d] || []).some(s => s && s.mode && s.mode !== 'notUsed'));
    return used ? entry.days : null;
}

// -- sensors ---------------------------------------------------------------

function imSensorName(m, key) {
    if (!key) return null;
    const pin = m.hardware.find(p => p.pin === key);
    if (pin) return (pin.name || pin.typeLabel || key) + ' (' + key + ')';
    if (IM_WEATHER_KEYS[key]) {
        const ws = m.weather && (m.weather.sensors || []).find(s => s.key === IM_WEATHER_KEYS[key]);
        return (ws && ws.name) || ('WF ' + IM_WEATHER_KEYS[key]);
    }
    if (/^WSC\d-FACADE$/.test(key)) return key.slice(0, 4) + ' ' + imT('sunSensors.facade');
    const names = (m.rs485 && m.rs485.names) || {};
    return names[key] ? names[key] + ' (' + key + ')' : key;
}

function fmtSensors(m, keys) {
    const list = (Array.isArray(keys) ? keys : [keys]).filter(imRealKey);
    if (!list.length) return '<span class="warn">' + imT('installManual.noSensor') + '</span>';
    return list.map(k => hl(imSensorName(m, k))).join(', ');
}

/** Configured ADIO/DIO pins of one kind (ignores unused pins). */
function imPins(m, kind) {
    return m.hardware.filter(p => p.kind === kind && p.type && p.type !== 'unused');
}

/** Enabled RS485 sensor keys (same derivation as app.js's getRs485SensorsByCategory()). */
function imRs485Keys(m) {
    const c = m.rs485;
    if (!c) return [];
    const keys = [];
    const product = c.outsideProduct || 'none';
    if (product === 'wsc11') {
        const n = Math.max(1, Math.min(2, Number((c.wsc11 || {}).count) || 1));
        for (let s = 1; s <= n; s++) {
            ['SUN1', 'SUN2', 'SUN3', 'SUN4', 'WIND1', 'WINDDIR', 'TEMP_OUT', 'RAIN', 'RADIATION']
                .forEach(ch => keys.push('WSC' + s + '-' + ch));
        }
        return keys;
    }
    if (product !== 'none') {
        const o = c.osbSensors || {};
        for (let i = 1; i <= 8; i++) if (o['sun' + i]) keys.push('OSB1-SUN' + i);
        if (o.wind1) keys.push('OSB1-WIND1');
        if (o.wind2) keys.push('OSB1-WIND2');
        if (o.windDir) keys.push('OSB1-WINDDIR');
        if (o.tempOut) keys.push('OSB1-TEMP_OUT');
        if (o.rain) keys.push('OSB1-RAIN');
        if (product === 'osb' && c.osbExtension) {
            const e = c.osbExtSensors || {};
            for (let i = 1; i <= 4; i++) if (e['sun' + i]) keys.push('OSB2-SUN' + i);
            if (e.wind1) keys.push('OSB2-WIND1');
            if (e.wind2) keys.push('OSB2-WIND2');
        }
    }
    if (c.insideBox1) {
        const t = c.isb1Temp || {};
        if (t.temp1) keys.push('ISB1-TEMP_IN1');
        if (t.temp2) keys.push('ISB1-TEMP_IN2');
    }
    if (c.insideBox2) {
        const t = c.isb2Temp || {};
        if (t.temp1) keys.push('ISB2-TEMP_IN1');
        if (t.temp2) keys.push('ISB2-TEMP_IN2');
    }
    return keys;
}

/**
 * Touch BuCo has no per-zone rain/temperature picker for Rain/Snow and
 * Frost/Ice - it uses the weather station's own channel. These return the
 * sensors a zone really uses, in either product.
 */
function imStationKey(m, key) {
    return imRs485Keys(m).indexOf(key) !== -1 ? [key] : [];
}
function imRainKeys(m, pins) {
    return m.source === IM_SOURCE_TB ? imStationKey(m, 'OSB1-RAIN') : (pins || []);
}
function imOutTempKeys(m, pins) {
    return m.source === IM_SOURCE_TB ? imStationKey(m, 'OSB1-TEMP_OUT') : [].concat(pins || []).filter(Boolean);
}

function imWeatherOn(m) {
    return !!m.advanced.useWeatherForecast && !!m.weather;
}

// ---------------------------------------------------------------------------
// Rendering helpers for the "In this installation" blocks
// ---------------------------------------------------------------------------

function imZoneHeading(zone) {
    return '<h5 class="zone">' + imEsc(zone.zoneName) + ' <span class="product">(' +
        imEsc(zone.productName || '') + ')</span></h5>';
}

/** rows = [[labelHtml, valueHtml], ...] */
function imTable(rows) {
    return '<table class="params"><tbody>' +
        rows.filter(Boolean).map(r => '<tr><th>' + r[0] + '</th><td>' + r[1] + '</td></tr>').join('') +
        '</tbody></table>';
}

function imPara(html) { return '<p class="inst-text">' + html + '</p>'; }

function imSlotTime(slot) {
    let base;
    if (slot.timeMode === 'dusk') base = imText('common.dusk');
    else if (slot.timeMode === 'dawn') base = imText('common.dawn');
    else base = slot.time || '00:00';
    if (slot.timeMode === 'dusk' || slot.timeMode === 'dawn') {
        if (slot.diffTimeUsed && Number(slot.diffTimeMinutes)) {
            const d = Number(slot.diffTimeMinutes);
            base += ' ' + (d > 0 ? '+' : '') + d + ' min';
        }
        if (slot.lockTimeUsed && slot.lockTimeValue) {
            base += ' (' + imText('installManual.notEarlierThan', { time: slot.lockTimeValue }) + ')';
        }
    }
    return hl(base);
}

/** One weekly schedule as a compact table; describeSlot(slot) -> html. */
function imScheduleTable(days, describeSlot) {
    let rows = '';
    IM_DAYS.forEach(d => {
        const slots = (days[d] || []).filter(s => s && s.mode && s.mode !== 'notUsed');
        if (!slots.length) return;
        rows += '<tr><th>' + imT('days.' + d + '.full') + '</th><td>' +
            slots.map(s => imSlotTime(s) + ' &ndash; ' + describeSlot(s)).join('<br>') + '</td></tr>';
    });
    return '<table class="params schedule"><tbody>' + rows + '</tbody></table>';
}

// ---------------------------------------------------------------------------
// Feature describers. used(m) decides whether the chapter appears;
// install(m) is the "In this installation" block; dropSections(m) lists help
// <h4> keys whose section does not apply to this installation.
// ---------------------------------------------------------------------------

function imZonesWith(m, pred) { return m.zones.filter(pred); }

function imPerZone(zones, fn) {
    return zones.map(z => '<div class="zone-block">' + imZoneHeading(z) + fn(z) + '</div>').join('');
}

const IM_FEATURES = {};

IM_FEATURES['home'] = {
    used: () => true,
    install: m => imTable(m.zones.map(z => [imEsc(z.zoneName), hl(z.productName || '-')]))
};

IM_FEATURES['control'] = { used: () => true };

IM_FEATURES['area-control'] = {
    used: m => imAreas(m).length > 0,
    install: m => imTable(imAreas(m).map(a => [hl(a.name),
        a.zoneIds.map(id => {
            const z = m.zones.find(zz => zz.zoneId === id);
            return z ? imEsc(z.zoneName) : '';
        }).filter(Boolean).join(', ')]))
};

function imAreas(m) {
    return (m.container.areas || []).filter(a => a.visibleInControl !== false &&
        Array.isArray(a.zoneIds) && a.zoneIds.length && !(a.zoneIds.length === 1 && a.zoneIds[0] === 0));
}

function imPinTable(m, kind) {
    return imTable(imPins(m, kind).map(p => [hl(p.name || p.typeLabel || p.pin), imEsc(p.pin + ' - ' + (p.typeLabel || p.type))]));
}

IM_FEATURES['sensors-status'] = { used: m => imPins(m, 'ADIO').length > 0, install: m => imPinTable(m, 'ADIO') };
IM_FEATURES['switches-status'] = { used: m => imPins(m, 'DIO').length > 0, install: m => imPinTable(m, 'DIO') };
IM_FEATURES['rs485-status'] = {
    used: m => imRs485Keys(m).length > 0,
    install: m => imTable(imRs485Keys(m).map(k => [hl(imSensorName(m, k)), imEsc(k)]))
};
IM_FEATURES['weather-status'] = {
    used: m => imWeatherOn(m),
    install: m => imTable(((m.weather && m.weather.sensors) || []).filter(s => s.enabled)
        .map(s => [hl(s.name || s.typeLabel || s.key), imEsc(s.typeLabel || s.key)]))
};

IM_FEATURES['log-event'] = { used: () => true };

// -- Security ------------------------------------------------------------------

IM_FEATURES['security-alarm'] = {
    used: m => imZonesWith(m, z => imFnUsed(z, 'alarm', m)).length > 0,
    install: m => imPerZone(imZonesWith(m, z => imFnUsed(z, 'alarm', m)), z => {
        const f = imFn(z, 'alarm');
        return (m.source === IM_SOURCE_TB ? '' : imTable([
            [imT('installManual.sensors'), fmtSensors(m, f.alarmInputPins)]
        ])) + imPara(imT('installManual.alarmText', {
            on: fmtAction(z, f.activateAction, f.activatePosition, f.activateAngle),
            off: fmtAction(z, f.deactivateAction, f.deactivatePosition, f.deactivateAngle)
        }));
    })
};

function imWindZones(m) { return imZonesWith(m, z => imFnUsed(z, 'wind', m)); }

IM_FEATURES['security-wind'] = {
    used: m => imWindZones(m).length > 0,
    dropSections: m => imWindZones(m).some(z => imFn(z, 'wind').windDirEnabled) ? [] :
        ['help.securityWind.directionHeading', 'help.securityWind.directionSensorHeading', 'help.securityWind.directionAreaHeading'],
    install: m => imPerZone(imWindZones(m), z => {
        const f = imFn(z, 'wind');
        let html = imTable([
            [imT('installManual.sensors'), fmtSensors(m, f.windInputPins)],
            [imT('installManual.threshold'), fmtWind(f.windThresholdKmh, m)],
            [imT('installManual.delayOn'), fmtSec(f.delayOnSec)],
            [imT('installManual.delayOff'), fmtMin(f.delayOffMin)]
        ]);
        html += imPara(imT('installManual.windText', {
            sensors: fmtSensors(m, f.windInputPins),
            threshold: fmtWind(f.windThresholdKmh, m),
            delayOn: fmtSec(f.delayOnSec),
            delayOff: fmtMin(f.delayOffMin),
            action: fmtAction(z, f.activateAction, f.activatePosition, f.activateAngle)
        }));
        if (f.windDirEnabled) {
            html += imPara(imT('installManual.windDirText', {
                sensor: fmtSensors(m, f.windDirPin),
                from: fmtDeg(f.windDirFromDeg),
                to: fmtDeg(f.windDirToDeg),
                threshold: fmtWind(Math.min(Number(f.windDirThresholdKmh) || 0, Number(f.windThresholdKmh) || 0), m),
                delayOn: fmtSec(f.windDirDelayOnSec),
                delayOff: fmtMin(f.windDirDelayOffMin)
            }));
        }
        return html;
    })
};

function imRainZones(m) {
    return imZonesWith(m, z => {
        const f = imFn(z, 'snowFrostIceRain');
        return !!(f.rainEnabled || f.snowEnabled) && imHas(imRainKeys(m, f.rainInputPins));
    });
}

IM_FEATURES['security-rain-snow'] = {
    used: m => imRainZones(m).length > 0,
    install: m => imPerZone(imRainZones(m), z => {
        const f = imFn(z, 'snowFrostIceRain');
        const out = [];
        if (f.rainEnabled) out.push(imPara(imT('installManual.rainText', {
            sensors: fmtSensors(m, imRainKeys(m, f.rainInputPins)), delayOn: fmtSec(f.delayOnSec), delayOff: fmtMin(f.delayOffMin),
            action: fmtAction(z, f.activateAction, f.activatePosition, f.activateAngle)
        })));
        if (f.snowEnabled) out.push(imPara(imT('installManual.snowText', {
            rain: fmtSensors(m, imRainKeys(m, f.rainInputPins)), temp: fmtSensors(m, imOutTempKeys(m, f.tempInputPins)),
            delayOn: fmtSec(f.delayOnSec), delayOff: fmtMin(f.delayOffMin),
            action: fmtAction(z, f.activateAction, f.activatePosition, f.activateAngle)
        })));
        return out.join('');
    })
};

function imFrostZones(m) {
    return imZonesWith(m, z => {
        const f = imFn(z, 'snowFrostIceRain');
        return !!f.frostIceEnabled && imHas(imOutTempKeys(m, f.frostIceTempPin));
    });
}

IM_FEATURES['security-frost-ice'] = {
    used: m => imFrostZones(m).length > 0,
    install: m => imPerZone(imFrostZones(m), z => {
        const f = imFn(z, 'snowFrostIceRain');
        const ice = !!f.iceEnabled && !f.frostEnabled;
        const vars = {
            temp: fmtSensors(m, imOutTempKeys(m, f.frostIceTempPin)), threshold: fmtTemp(f.frostIceThresholdC, m),
            release: fmtTemp((Number(f.frostIceThresholdC) || 0) + 2, m),
            rain: fmtSensors(m, imRainKeys(m, f.frostIceRainPin)), hours: fmtHours(f.rainHistoryHours),
            delayOn: fmtSec(f.frostIceDelayOnSec), delayOff: fmtMin(f.frostIceDelayOffMin),
            action: fmtAction(z, f.frostIceActivateAction, 0, 0)
        };
        return imPara(imT(ice ? 'installManual.iceText' : 'installManual.frostText', vars));
    })
};

function imLockTimerZones(m) { return imZonesWith(m, z => imFnOn(z, 'lockTimer') && imScheduleDays(m, 'lockTimer', z)); }

IM_FEATURES['lock-timer'] = {
    used: m => imLockTimerZones(m).length > 0,
    install: m => imPerZone(imLockTimerZones(m), z => imScheduleTable(imScheduleDays(m, 'lockTimer', z), s => {
        if (s.mode === 'onTime') return hl(imText('lockTimer.timerOnTitle')) + ' &ndash; ' + hl(imText('zoneFunctionActions.' + (s.action || 'lockOnly')));
        let txt = hl(imText('lockTimer.timerOffTitle'));
        if (s.positionAngleUsed) txt += ' &ndash; ' + fmtPosAngle(z, s.position, s.angle);
        return txt;
    }))
};

/** As windInactivityHours() in app.js, which the public page does not load. */
function fmtWindInactivityHours(m) {
    const hours = Math.round(Number(m.advanced.windInactivityHours ?? 48));
    return Number.isFinite(hours) ? Math.min(336, Math.max(12, hours)) : 48;
}

IM_FEATURES['security-error'] = {
    used: m => !m.advanced.disableWindActivityErrorCheck &&
        m.zones.some(z => imHas(imFn(z, 'wind').windInputPins)),
    install: m => imPerZone(m.zones.filter(z => imHas(imFn(z, 'wind').windInputPins)), z => {
        const f = imFn(z, 'error');
        return imPara(imT('installManual.errorText', {
            hours: fmtWindInactivityHours(m),
            sensors: fmtSensors(m, imFn(z, 'wind').windInputPins),
            action: fmtAction(z, f.activateAction || 'upPriority', 0, 0)
        }));
    })
};

// -- Comfort -------------------------------------------------------------------

function imTimerZones(m) { return imZonesWith(m, z => imFnOn(z, 'timer') && imScheduleDays(m, 'timer', z)); }

IM_FEATURES['timer'] = {
    used: m => imTimerZones(m).length > 0,
    install: m => imPerZone(imTimerZones(m), z => imScheduleTable(imScheduleDays(m, 'timer', z), s => {
        const title = s.mode === 'onTime' ? 'timer.timerOnTitle' : s.mode === 'offTime' ? 'timer.timerOffTitle' : 'timer.singleEventTitle';
        const action = s.action || 'position';
        const command = action === 'position' ? fmtPosAngle(z, s.position, s.angle)
            : action === 'standardPosition' ? fmtAction(z, action)
            : hl(imText(action === 'up' ? 'common.actionUp' : action === 'down' ? 'common.actionDown' : 'zoneFunctionActions.' + action));
        return hl(imText(title)) + ' &ndash; ' + command;
    }))
};

function imSunZones(m) { return imZonesWith(m, z => imFnUsed(z, 'sunProtection', m)); }

/** Shadow data of the zone, used and not switched off (Comfort -> Sun -> Shadow Management). */
function imSunShadow(m, z) { return imFn(z, 'sunProtection').shadowEnabled !== false && !!m.schedules.shading[z.zoneId]; }

IM_FEATURES['sun'] = {
    used: m => imSunZones(m).length > 0,
    dropSections: m => {
        const zones = imSunZones(m);
        const drop = [];
        if (!zones.some(z => imFn(z, 'sunProtection').preOpenSlatsEnabled)) drop.push('help.sun.preOpenHeading');
        if (!m.advanced.useTemperatureLimitForSun || !zones.some(z => imFn(z, 'sunProtection').temperatureLimitEnabled)) {
            drop.push('help.sun.tempLimitHeading', 'help.sun.tempSensorsHeading');
        }
        if (!zones.some(z => imFn(z, 'sunProtection').activateAction === 'sunTracking')) drop.push('help.sun.trackingHeading');
        const shaded = zones.filter(z => imSunShadow(m, z)).length;
        if (!shaded) drop.push('help.sun.shadowHeading');
        if (shaded === zones.length) drop.push('help.sun.azimuthHeading', 'help.sun.elevationHeading');
        return drop;
    },
    install: m => imPerZone(imSunZones(m), z => {
        const f = imFn(z, 'sunProtection');
        const shadow = imSunShadow(m, z);
        const rows = [
            [imT('installManual.sensors'), fmtSensors(m, f.sunInputPins)],
            [imT('installManual.thresholdOnOff'), fmtKlux(f.thresholdOnKlux) + ' / ' + fmtKlux(f.thresholdOffKlux)],
            [imT('installManual.delayOn'), fmtDelay(f, 'delayOn', 'min')],
            [imT('installManual.delayOff'), fmtDelay(f, 'delayOff', 'min')],
            [imT('installManual.season'), fmtMonth(f.seasonFromMonth) + ' &ndash; ' + fmtMonth(f.seasonToMonth)],
            shadow ? null : [imT('installManual.azimuth'), fmtDeg(f.azimuthFromDeg) + ' &ndash; ' + fmtDeg(f.azimuthToDeg)],
            shadow ? null : [imT('installManual.elevation'), fmtDeg(f.elevationFromDeg) + ' &ndash; ' + fmtDeg(f.elevationToDeg)]
        ];
        if (m.advanced.useTemperatureLimitForSun && f.temperatureLimitEnabled) {
            rows.push([imT('installManual.tempLimit'), fmtTemp(f.temperatureFromC, m) + ' (' + fmtSensors(m, f.tempInputPins) + ')']);
        }
        let html = imTable(rows);
        html += imPara(imT('installManual.sunText', {
            sensors: fmtSensors(m, f.sunInputPins),
            on: fmtKlux(f.thresholdOnKlux), off: fmtKlux(f.thresholdOffKlux),
            delayOn: fmtDelay(f, 'delayOn', 'min'), delayOff: fmtDelay(f, 'delayOff', 'min'),
            onAction: fmtAction(z, f.activateAction, f.activatePosition, f.activateAngle),
            offAction: fmtAction(z, f.deactivateAction, f.deactivatePosition, f.deactivateAngle)
        }));
        if (m.advanced.useTemperatureLimitForSun && f.temperatureLimitEnabled) {
            html += imPara(imT('installManual.sunTempText', { temp: fmtTemp(f.temperatureFromC, m) }));
        }
        if (f.activateAction === 'sunTracking') {
            const st = f.sunTracking || {};
            const tilt = imZoneHasTilt(z);
            html += imTable([
                [imT('installManual.trackingUpdate'), fmtMin(st.updateTimeMinutes)],
                [imT('installManual.trackingOrientation'), fmtDeg(st.orientationDeg)],
                [imT('installManual.trackingStep'), tilt ? fmtDeg(st.minimumStepDeg) : fmtPct(st.minimumStepPercent)],
                tilt ? [imT('installManual.trackingSlatRatio'), hl(imNum(st.slatRatio, 2))] : null,
                tilt ? null : [imT('installManual.trackingScreen'), fmtLength(st.screenLengthMm, m) + ' / ' + fmtLength(st.sunDepthMm, m)]
            ]);
        }
        if (shadow) html += imPara(imT('installManual.sunShadowText'));
        if (f.preOpenSlatsEnabled) html += imPara(imT('installManual.sunPreOpenText'));
        return html;
    })
};

// -- Energy --------------------------------------------------------------------

function imEnergyTimerZones(m) { return imZonesWith(m, z => imFnOn(z, 'energyTimer') && imScheduleDays(m, 'energyTimer', z)); }

const IM_ENERGY_MODE_KEYS = {
    standard: 'energyMode.modeStandard', automatic: 'energyMode.modeAutomatic',
    manualPriority: 'energyMode.modeManualPriority', comfort: 'energyMode.modeComfort'
};

IM_FEATURES['energy-mode'] = {
    used: m => imEnergyTimerZones(m).length > 0,
    extraHelp: ['energy-timer'],
    install: m => imPerZone(imEnergyTimerZones(m), z => imScheduleTable(imScheduleDays(m, 'energyTimer', z),
        s => hl(imText(IM_ENERGY_MODE_KEYS[s.mode] || 'energyMode.modeStandard'))))
};

function imSensorPinsZones(m, key) { return imZonesWith(m, z => imFnUsed(z, key, m)); }

/** One sentence on the automatic season, '' while it is off. */
function imSeason(m) {
    const a = m.advanced || {};
    if (!a.autoSeason) return '';
    return imPara(imT('installManual.autoSeason', { heating: fmtTemp(a.seasonHeatingBelowC ?? 15, m), summer: fmtTemp(a.seasonSummerAboveC ?? 20, m) }));
}

IM_FEATURES['block-heat'] = {
    used: m => imSensorPinsZones(m, 'blockHeat').length > 0,
    install: m => imSeason(m) + imPerZone(imSensorPinsZones(m, 'blockHeat'), z => {
        const f = imFn(z, 'blockHeat');
        return imPara(imT('installManual.blockHeatText', {
            sun: fmtSensors(m, f.sunInputPins), sunOn: fmtKlux(f.thresholdOnKlux), sunOff: fmtKlux(f.thresholdOffKlux),
            temp: fmtSensors(m, f.tempSensorPin), tempOn: fmtTemp(f.tempThresholdOnC, m), tempOff: fmtTemp(f.tempThresholdOffC, m),
            delayOn: fmtMin(f.delayOnMin), delayOff: fmtMin(f.delayOffMin),
            onAction: fmtAction(z, f.activateAction, f.activatePosition, f.activateAngle),
            offAction: fmtAction(z, f.deactivateAction, f.deactivatePosition, f.deactivateAngle)
        }));
    })
};

IM_FEATURES['solar-heating'] = {
    used: m => imSensorPinsZones(m, 'solarHeating').length > 0,
    install: m => imSeason(m) + imPerZone(imSensorPinsZones(m, 'solarHeating'), z => {
        const f = imFn(z, 'solarHeating');
        return imPara(imT('installManual.solarHeatingText', {
            sun: fmtSensors(m, f.sunInputPins), sunOn: fmtKlux(f.thresholdOnKlux), sunOff: fmtKlux(f.thresholdOffKlux),
            inside: fmtSensors(m, f.insideInputPins), insideOn: fmtTemp(f.insideThresholdOnC, m), insideOff: fmtTemp(f.insideThresholdOffC, m),
            delayOn: fmtMin(f.delayOnMin), delayOff: fmtMin(f.delayOffMin),
            onAction: fmtAction(z, f.activateAction, f.activatePosition, f.activateAngle),
            offAction: fmtAction(z, f.deactivateAction, f.deactivatePosition, f.deactivateAngle)
        }));
    })
};

IM_FEATURES['maintain-heat'] = {
    used: m => imSensorPinsZones(m, 'maintainHeat').length > 0,
    install: m => imPerZone(imSensorPinsZones(m, 'maintainHeat'), z => {
        const f = imFn(z, 'maintainHeat');
        return imPara(imT('installManual.maintainHeatText', {
            sun: fmtSensors(m, f.sunInputPins), sunOn: fmtKlux(f.thresholdOnKlux), sunOff: fmtKlux(f.thresholdOffKlux),
            inside: fmtSensors(m, f.insideInputPins), insideTemp: fmtTemp(f.insideThresholdC, m),
            outside: fmtSensors(m, f.outsideInputPins), delta: fmtTempDelta(f.deltaThresholdC, m),
            delayOn: fmtMin(f.delayOnMin), delayOff: fmtMin(f.delayOffMin),
            onAction: fmtAction(z, f.activateAction, f.activatePosition, f.activateAngle),
            offAction: fmtAction(z, f.deactivateAction, f.deactivatePosition, f.deactivateAngle)
        }));
    })
};

IM_FEATURES['cooling'] = {
    used: m => imSensorPinsZones(m, 'cooling').length > 0,
    install: m => imPerZone(imSensorPinsZones(m, 'cooling'), z => {
        const f = imFn(z, 'cooling');
        return imPara(imT('installManual.coolingText', {
            outside: fmtSensors(m, f.outsideSensorPin), outsideOn: fmtTemp(f.outsideOnC, m), outsideOff: fmtTemp(f.outsideOffC, m),
            inside: fmtSensors(m, f.insideSensorPin), insideOn: fmtTemp(f.insideOnC, m), insideOff: fmtTemp(f.insideOffC, m),
            deltaOn: fmtTempDelta(f.deltaOnC, m), deltaOff: fmtTempDelta(f.deltaOffC, m),
            delayOn: fmtMin(f.delayOnMin), delayOff: fmtMin(f.delayOffMin),
            onAction: fmtAction(z, 'position', f.activatePosition, f.activateAngle),
            offAction: fmtAction(z, f.deactivateAction, f.deactivatePosition, f.deactivateAngle)
        }));
    })
};

function imResetZones(m) { return imZonesWith(m, z => imFnOn(z, 'resetToAuto') && imScheduleDays(m, 'resetToAuto', z)); }

IM_FEATURES['reset-to-auto'] = {
    used: m => imResetZones(m).length > 0,
    install: m => imPerZone(imResetZones(m), z => imScheduleTable(imScheduleDays(m, 'resetToAuto', z), s =>
        hl(imText('resetToAuto.resetTitle')) + (s.updatePositionAngle ? ' + ' + hl(imText('resetToAuto.updatePosAngle')) : '')))
};

// -- Options -------------------------------------------------------------------

IM_FEATURES['location'] = {
    used: m => imSunZones(m).length > 0 || m.zones.some(z => ['timer', 'lockTimer', 'energyTimer', 'resetToAuto']
        .some(k => imFnOn(z, k) && imScheduleDays(m, k, z) && IM_DAYS.some(d =>
            ((imScheduleDays(m, k, z) || {})[d] || []).some(s => s && (s.timeMode === 'dusk' || s.timeMode === 'dawn'))))),
    install: m => {
        const loc = m.container.location || {};
        return imTable([[imT('installManual.latitude'), hl(imNum(loc.latitude, 4) + '°')],
            [imT('installManual.longitude'), hl(imNum(loc.longitude, 4) + '°')]]);
    }
};

function imStandardPositionZones(m) {
    return m.zones.filter(z => Object.keys(z.functions || {}).some(k => {
        const f = z.functions[k];
        return f && f.state && f.state !== 'unused' &&
            (f.activateAction === 'standardPosition' || f.deactivateAction === 'standardPosition');
    }) || (imFnOn(z, 'timer') && Object.values(imScheduleDays(m, 'timer', z) || {}).some(slots =>
        slots.some(s => s && s.mode !== 'notUsed' && s.action === 'standardPosition'))));
}

IM_FEATURES['standard-position'] = {
    used: m => imStandardPositionZones(m).length > 0,
    install: m => imTable(imStandardPositionZones(m).map(z =>
        [imEsc(z.zoneName), fmtPosAngle(z, z.standardPositionPosition, z.standardPositionAngle)]))
};

IM_FEATURES['date-time-settings'] = {
    used: m => m.source === IM_SOURCE_ESP,
    install: m => {
        const dt = m.container.dateTime || {};
        return imTable([[imT('installManual.timezone'), hl(dt.timezoneIana || '-')],
            [imT('installManual.timeSource'), hl(imText(dt.syncFromWeatherStation ? 'installManual.timeFromSensor'
                : dt.syncOverInternet === false ? 'installManual.timeManual' : 'installManual.timeInternet'))]]);
    }
};

IM_FEATURES['heartbeat'] = {
    used: m => m.zones.some(z => imFnOn(z, 'heartbeat')),
    install: m => imTable(m.zones.filter(z => imFnOn(z, 'heartbeat')).map(z => [imEsc(z.zoneName), hl(imText('common.enable'))]))
};

const IM_GATEWAY_NAMES = {
    bacnet: 'BACnet/IP', knx: 'KNX/IP', homeassistant: 'Home Assistant (MQTT)', modbus: 'Modbus'
};

IM_FEATURES['gateway-setting'] = {
    used: m => m.activeGateway && m.activeGateway !== 'none' && !!IM_GATEWAY_NAMES[m.activeGateway],
    install: m => imPara(imT('installManual.gatewayText', { gateway: hl(IM_GATEWAY_NAMES[m.activeGateway]) }))
};

IM_FEATURES['load-save'] = { used: m => m.source === IM_SOURCE_ESP };

// ---------------------------------------------------------------------------
// Chapter plan (pure)
// ---------------------------------------------------------------------------

/** Views a Touch BuCo manual covers - the rest describe the BuCo ESP32 web UI itself. */
const IM_TB_VIEWS = new Set(['security-alarm', 'security-wind', 'security-rain-snow', 'security-frost-ice',
    'lock-timer', 'security-error', 'timer', 'sun', 'energy-mode', 'block-heat', 'solar-heating',
    'maintain-heat', 'cooling', 'reset-to-auto', 'location', 'standard-position', 'heartbeat']);

function imViewAllowed(node, m) {
    return !node.modes || node.modes.indexOf(m.controlType) !== -1;
}

/**
 * Ordered chapters: [{view, helpId, titleKey, breadcrumbKeys, feature}], sidebar
 * order, one per help page (several sidebar pages share one help page).
 */
function imPlanChapters(m) {
    const nav = imData().nav;
    const chapters = [];
    const seenHelp = new Set();
    nav.forEach(node => {
        if (node.kind !== 'leaf' || !node.view) return;
        const feature = IM_FEATURES[node.view];
        if (!feature) return;
        if (!imViewAllowed(node, m)) return;
        if (m.source === IM_SOURCE_TB && !IM_TB_VIEWS.has(node.view)) return;
        if (seenHelp.has(node.helpId)) return;
        if (!feature.used(m)) return;
        seenHelp.add(node.helpId);
        // The help page's own <h2> key names a shared chapter well ("Log" for all
        // four Log pages), but for single pages it is often a long page title
        // ("Options - Basic Settings - Date/Time") - prefer the menu name then.
        const titleKey = (node.chapterTitleKey && /^nav\./.test(node.chapterTitleKey))
            ? node.chapterTitleKey : node.titleKey;
        chapters.push({ view: node.view, helpId: node.helpId, titleKey: titleKey,
            breadcrumbKeys: node.breadcrumbKeys || [], feature: feature });
    });
    return chapters;
}

// ---------------------------------------------------------------------------
// DOM part (browser only)
// ---------------------------------------------------------------------------

/** English value of a key, used to spot BuCo-ESP32-only navigation text. */
function imEnglish(key) {
    const en = imData().dict.en || {};
    return en[key] || '';
}

function imIsEspSpecific(key) {
    if (/navHint$|livePanel$/.test(key)) return true;
    const en = imEnglish(key);
    return /-(?:&gt;|>)|&rarr;|→|slider|carousel|arrows?\b|dropdown|button/i.test(en);
}

/**
 * Translated help template as HTML: <h2> dropped, sections in dropSections
 * removed, "Enabling the function" sections removed (the manual already says
 * which zones use it), and for Touch BuCo every BuCo-ESP32 navigation sentence
 * removed.
 */
function imRenderHelp(helpId, dropSections, m) {
    const raw = imData().help[helpId];
    if (!raw) return '';
    const tpl = document.createElement('template');
    tpl.innerHTML = raw;
    const frag = tpl.content;
    frag.querySelectorAll('[data-browser-build-only],[data-pc-gateway-only]').forEach(el => el.remove());
    const drop = new Set(dropSections || []);
    let dropping = false;
    Array.from(frag.children).forEach(el => {
        const tag = el.tagName.toLowerCase();
        const key = el.getAttribute('data-i18n') || '';
        if (tag === 'h2') { el.remove(); return; }
        if (tag === 'h3' || tag === 'h4') {
            dropping = drop.has(key) || /^help\.common\.enabling/.test(key) || /\.enabling\w*Heading$/.test(key) ||
                /copyingHeading$/.test(key) || (m.controlType !== 'tahoma' && /\.tahomaHeading$/.test(key)) ||
                (m.source === IM_SOURCE_TB && imIsEspSpecific(key));
        }
        if (dropping) { el.remove(); return; }
        if (key && m.source === IM_SOURCE_TB && imIsEspSpecific(key)) { el.remove(); return; }
        if (key && /navHint$/.test(key)) { el.remove(); }
    });
    frag.querySelectorAll('[data-i18n]').forEach(el => {
        el.innerHTML = imT(el.getAttribute('data-i18n'));
    });
    frag.querySelectorAll('[data-i18n-attr]').forEach(el => {
        el.getAttribute('data-i18n-attr').split(',').forEach(pair => {
            const [attr, key] = pair.split(':').map(s => s && s.trim());
            if (attr && key) el.setAttribute(attr, imText(key));
        });
    });
    frag.querySelectorAll('h3').forEach(h => {
        const h4 = document.createElement('h4');
        h4.innerHTML = h.innerHTML;
        h.replaceWith(h4);
    });
    const div = document.createElement('div');
    div.appendChild(frag);
    return div.innerHTML;
}

/** Title page line with the name typed on the start screen; empty without one. */
function imProjectHtml(name) {
    return name ? imT('installManual.project') + ' ' + hl(name) : '';
}

function imRenderManual(m, opts) {
    imMissingKeys.clear();
    const chapters = imPlanChapters(m);
    const espSource = m.source === IM_SOURCE_ESP;
    const product = espSource ? 'BuCo ESP32' : 'Touch BuCo';
    const shots = (imData().shots || {})[imLang] || (imData().shots || {}).en || {};
    const date = new Date().toLocaleDateString(imLang);

    let toc = '';
    let body = '';
    chapters.forEach((ch, i) => {
        const num = i + 1;
        const anchor = 'ch-' + ch.helpId;
        const title = imT(ch.titleKey);
        toc += '<li><a href="#' + anchor + '"><span class="num">' + num + '</span>' + title + '</a></li>';
        let html = '<section class="chapter" id="' + anchor + '"><h2>' + num + ' ' + title + '</h2>';
        if (espSource && ch.breadcrumbKeys.length > 1) {
            html += '<p class="path">' + imT('installManual.menuPath') + ' ' +
                ch.breadcrumbKeys.map(k => imT(k)).join(' &rarr; ') + '</p>';
        }
        if (opts.screenshots && shots[ch.view]) {
            html += '<figure><img src="' + shots[ch.view] + '" alt="' + imEsc(imText(ch.titleKey)) + '">' +
                '<figcaption>' + imT('installManual.figureNote') + '</figcaption></figure>';
        }
        const drop = ch.feature.dropSections ? ch.feature.dropSections(m) : [];
        html += '<div class="help">' + imRenderHelp(ch.helpId, drop, m) + '</div>';
        (ch.feature.extraHelp || []).forEach(id => {
            html += '<div class="help">' + imRenderHelp(id, drop, m).replace(/^/, '') + '</div>';
        });
        if (ch.feature.install) {
            html += '<div class="installation"><h3>' + imT('installManual.inThisInstallation') + '</h3>' +
                ch.feature.install(m) + '</div>';
        }
        html += '</section>';
        body += html;
    });

    const zonesTable = imTable(m.zones.map((z, i) => [imEsc((i + 1) + '. ' + z.zoneName),
        hl(z.productName || '-')]));
    const header =
        '<header class="doc">' +
        '<h1>' + imT('installManual.docTitle', { product: product }) + '</h1>' +
        '<p class="subtitle" id="im-project">' + imProjectHtml(opts.projectName) + '</p>' +
        '<p class="meta">' + imT(opts.onDevice ? 'installManual.generatedOnDevice' : 'installManual.generated', { date: imEsc(date), version: imEsc(imData().version) }) +
        (m.firmware ? ' &middot; ' + imT('installManual.backupFirmware', { version: imEsc(m.firmware) }) : '') + '</p>' +
        '<p>' + imT(espSource ? 'installManual.introEsp' : 'installManual.introTb') + '</p>' +
        '<p>' + imT('installManual.introHighlight', { sample: hl('35 kLux') }) + '</p>' +
        (espSource ? '<p class="note">' + imT('installManual.introService') + '</p>' : '') +
        (!espSource && opts.screenshots ? '<p class="note">' + imT('installManual.tbScreenshotsNote') + '</p>' : '') +
        '<h3>' + imT('installManual.zonesHeading', { count: m.zones.length }) + '</h3>' + zonesTable +
        '</header>';
    return header + '<nav class="toc"><h2>' + imT('manual.tableOfContents') + '</h2><ol>' + toc + '</ol></nav>' + body;
}

if (typeof module !== 'undefined') {
    module.exports = { imParseInput, imBuildModel, imPlanChapters, IM_FEATURES, imT,
        setLang: l => { imLang = l; }, imMissingKeys };
}
