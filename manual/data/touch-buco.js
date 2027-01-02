// Touch BuCo configuration export / import.
//
// Converts between a BuCo ESP32 backup (the file set of one Load/Save backup
// slot) and a Somfy Touch BuCo configuration file, in both directions. Used by
// data/js/load-save.js, which owns all the I/O - this module is deliberately
// PURE: no DOM, no fetch(), no t(). Report entries are returned as structured
// {group, level, code, vars} records and are translated by the caller.
//
// That purity is what lets scripts/check_touch_buco.mjs load this file in Node
// and diff its output byte-for-byte against real Touch BuCo exports.
//
// This module is NOT loaded by a <script src> tag in views/load-save.html -
// loadView() only ever executes the FIRST script of a fragment (app.js's
// querySelector('script[src]')), so a second tag would be silently ignored.
// load-save.js pulls it in on demand via loadModuleScript() instead.
//
// Format facts, all verified against 8 real exports (dist/TB config/):
//   - plain JSON, UTF-8, LF, one trailing newline, no BOM, no checksum
//   - 4-space indent, ": " separator, keys ASCII-sorted at EVERY object level
//   - doubles printed like C's "%.17g" (0.1 -> 0.10000000000000001)
//   - i.e. the output of Qt's QJsonDocument::toJson(QJsonDocument::Indented)
//   - exactly 42 root keys; "zones" is always exactly 8 objects of 202 keys
//     (181 scalars + 21 schedule arrays of 6 slots each)
// Touch BuCo accepts any valid JSON, so byte-exactness is not required by the
// device - it is required by our own verification, which is a plain diff.

// ---------------------------------------------------------------------------
// Qt-compatible serializer
// ---------------------------------------------------------------------------

/**
 * Formats one number the way Qt's QJsonDocument does: whole values as bare
 * integers (never "1.0"), everything else as C's "%.17g".
 *
 * toPrecision(17) is the direct JS equivalent of "%.17g" apart from keeping
 * trailing zeros, which are stripped here. The two differ in when they switch
 * to exponential notation, but no value in this format comes close to either
 * threshold (the widest are a latitude and an azimuth in degrees).
 */
function tbFormatNumber(n) {
    if (!isFinite(n)) return '0';
    if (Number.isInteger(n)) return String(n);
    let s = n.toPrecision(17);
    if (s.indexOf('.') !== -1) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
}

/**
 * Serializes a value into Touch BuCo's exact on-disk JSON shape.
 *
 * Keys are sorted HERE rather than relying on object insertion order: every
 * zone is built by spreading a frozen default and then assigning the mapped
 * fields, and an assignment of a key the default does not already carry would
 * append it at the end - silently breaking the ordering with nothing to catch
 * it. Sorting at serialization time makes the builders order-agnostic.
 *
 * Returns the full file content including the trailing newline.
 */
function tbStringify(value) {
    return tbStringifyValue(value, 0) + '\n';
}

function tbStringifyValue(value, depth) {
    const pad = '    '.repeat(depth);
    const padInner = '    '.repeat(depth + 1);

    if (value === null || value === undefined) return 'null';
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'number') return tbFormatNumber(value);
    if (typeof value === 'string') return JSON.stringify(value);

    if (Array.isArray(value)) {
        if (value.length === 0) return '[\n' + pad + ']';
        const items = value.map(v => padInner + tbStringifyValue(v, depth + 1));
        return '[\n' + items.join(',\n') + '\n' + pad + ']';
    }

    const keys = Object.keys(value).sort(); // default sort is code-unit order = ASCII order here
    if (keys.length === 0) return '{\n' + pad + '}';
    const entries = keys.map(k =>
        padInner + JSON.stringify(k) + ': ' + tbStringifyValue(value[k], depth + 1));
    return '{\n' + entries.join(',\n') + '\n' + pad + '}';
}

// ---------------------------------------------------------------------------
// Verified factory defaults
//
// Lifted verbatim from a real export's unused-zone body, which is byte-identical
// across every unused zone of every sample (8 of them, 3 different files) apart
// from m_ZoneName and m_Index. Spreading this default is what supplies the ~149
// zone keys this converter never maps, and it guarantees the 202-key count by
// construction rather than by an enumeration that could drift.
// ---------------------------------------------------------------------------

const TB_ZONE_KEY_COUNT = 202;
const TB_ROOT_KEY_COUNT = 42;
const TB_ZONE_COUNT = 8;          // Touch BuCo's hard maximum; the array is always this long
const TB_SLOTS_PER_DAY = 6;
const TB_ZONE_NAME_MAX = 12;

const TB_TIMER_SLOT_DEFAULT = Object.freeze({
    m_timerAngle: 0,
    m_timerDiffTime: 30,
    m_timerDiffUsed: false,
    m_timerLimitTime: "00:00:00",
    m_timerLimitUsed: false,
    m_timerOnPosAngleUsed: 1,
    m_timerPosAngUsed: false,
    m_timerPosition: 0,
    m_timerSunMode: 0,
    m_timerUsedMode: 0,
    m_timerUsedTime: "00:00:00"
});

// The three weekly schedule families, in the order their keys sort.
const TB_SCHEDULE_FAMILIES = Object.freeze(['m_timerDays', 'm_timerEnergyDays', 'm_timerLockDays']);

// 181 scalar keys.
const TB_ZONE_SCALAR_DEFAULT = Object.freeze({
    m_AlarmEnabled: true,
    m_AlarmOffAngle: 0,
    m_AlarmOffPosAngUsed: 1,
    m_AlarmOffPosition: 0,
    m_AlarmOnPosAngUsed: 1,
    m_AngleTiltModeValue: 0,
    m_AngleUsed: true,
    m_BlockHeatAngle: 90,
    m_BlockHeatEnabled: false,
    m_BlockHeatInsideTempSensUsed: 0,
    m_BlockHeatOffAngle: 0,
    m_BlockHeatOffDelayTime: 15,
    m_BlockHeatOffMode: 1,
    m_BlockHeatOffPosition: 0,
    m_BlockHeatOnDelayTime: 3,
    m_BlockHeatPosition: 100,
    m_BlockHeatSunOffThreshold: 15,
    m_BlockHeatSunOnThreshold: 35,
    m_BlockHeatSunSensUsed: 0,
    m_BlockHeatTemperatureOffThreshold: 20,
    m_BlockHeatTemperatureOnThreshold: 25,
    m_BlockHeatTemperatureSensorUsed: 0,
    m_ComfortResetTime1: "06:00:00",
    m_ComfortResetTime2: "12:00:00",
    m_ComfortResetTime3: "15:00:00",
    m_ComfortResetTime4: "18:00:00",
    m_ComfortResetTime5: "20:00:00",
    m_ComfortResetTime6: "23:00:00",
    m_ComfortResetUpdatePosAng1: false,
    m_ComfortResetUpdatePosAng2: false,
    m_ComfortResetUpdatePosAng3: false,
    m_ComfortResetUpdatePosAng4: false,
    m_ComfortResetUpdatePosAng5: false,
    m_ComfortResetUpdatePosAng6: false,
    m_ComfortResetUseTime1: false,
    m_ComfortResetUseTime2: false,
    m_ComfortResetUseTime3: false,
    m_ComfortResetUseTime4: false,
    m_ComfortResetUseTime5: false,
    m_ComfortResetUseTime6: false,
    m_CoolingAngle: 0,
    m_CoolingEnabled: false,
    m_CoolingInOffTempThreshold: 20,
    m_CoolingInOnTempThreshold: 25,
    m_CoolingInsideTempSensUsed: 0,
    m_CoolingOffAngle: 0,
    m_CoolingOffDelayTime: 15,
    m_CoolingOffDelta: 2,
    m_CoolingOffMode: 1,
    m_CoolingOffPosition: 0,
    m_CoolingOnDelayTime: 3,
    m_CoolingOnDelta: 5,
    m_CoolingOutOffTempThreshold: 30,
    m_CoolingOutOnTempThreshold: 10,
    m_CoolingPosition: 0,
    m_DefaultAngle: 0,
    m_DefaultPosition: 0,
    m_ElectricEndprod: false,
    m_EndprodUsed: 8,
    m_ErrorOnPosition: 0,
    m_FacadeDirection: 180,
    m_FrostIceEnabled: false,
    m_FrostIceOffDelay: 180,
    m_FrostIceOnAngle: 0,
    m_FrostIceOnDelay: 1,
    m_FrostIceOnPosAngUsed: 1,
    m_FrostIceOnPosition: 0,
    m_FrostIceThreshold: 2,
    m_FrostOrIceUsed: true,
    m_HeartbeatMode: false,
    m_IceHistoryTime: 12,
    m_Index: 0,
    m_InsideEndprod: false,
    m_IsRainHistory: false,
    m_MaintainHeatAngle: 90,
    m_MaintainHeatEnabled: false,
    m_MaintainHeatInsideTempSensUsed: 0,
    m_MaintainHeatOffAngle: 0,
    m_MaintainHeatOffDelayTime: 15,
    m_MaintainHeatOffMode: 1,
    m_MaintainHeatOffPosition: 0,
    m_MaintainHeatOnDelayTime: 3,
    m_MaintainHeatPosition: 100,
    m_MaintainHeatSunSensUsed: 0,
    m_MaintainHeatSunThresholdOff: 35,
    m_MaintainHeatSunThresholdOn: 15,
    m_MaintainHeatTemperatureOnOffDelta: 5,
    m_MaintainHeatTemperatureOnOffThreshold: 20,
    m_MoCoBacklash: 0,
    m_MoCoElectricAddTime: 0,
    m_MoCoHardwareModeDcDce: 0,
    m_MoCoImpulseBacklash: 15,
    m_MoCoImpulseMove: 500,
    m_MoCoImpulseTilt: 110,
    m_MoCoInputLink: 0,
    m_MoCoIp1Pos: 100,
    m_MoCoIp1Steps: 45,
    m_MoCoIp2Pos: 0,
    m_MoCoIp2Steps: 0,
    m_MoCoKeyMode: 0,
    m_MoCoRpmDownDce: 0,
    m_MoCoRpmTiltDce: 0,
    m_MoCoRpmUpDce: 0,
    m_MoCoRuntimeDown: 10,
    m_MoCoRuntimeUp: 10,
    m_MoCoTiltSpeed: 100,
    m_MoCoTiltingTime1: 1.5,
    m_MoCoTiltingTime2: 0,
    m_MoCoUpperEndlimitDce: 0,
    m_PositionUsed: true,
    m_RainEnabled: false,
    m_RainOffDelay: 15,
    m_RainOnDelay: 3,
    m_RainSnowOnPosAngUsed: 1,
    m_RainWindDirEnabled: false,
    m_RainWindDirProtEnd: 360,
    m_RainWindDirProtStart: 0,
    m_RainWindDirSecurityLockLocal: false,
    m_RainWindDirThreshold: 3,
    m_RainWindSensorUsed: 0,
    m_ShadowAzimHigh: 360,
    m_ShadowAzimLow: 0,
    m_ShadowElevHigh: 90,
    m_ShadowElevLow: 0,
    m_SnowEnabled: false,
    m_SolarHeatingAngle: 0,
    m_SolarHeatingEnabled: false,
    m_SolarHeatingInsideTempSensUsed: 0,
    m_SolarHeatingOffAngle: 0,
    m_SolarHeatingOffDelayTime: 15,
    m_SolarHeatingOffMode: 1,
    m_SolarHeatingOffPosition: 0,
    m_SolarHeatingOnDelayTime: 3,
    m_SolarHeatingPosition: 0,
    m_SolarHeatingSunSensUsed: 0,
    m_SolarHeatingSunThresholdOff: 15,
    m_SolarHeatingSunThresholdOn: 35,
    m_SolarHeatingTemperatureOffThreshold: 25,
    m_SolarHeatingTemperatureOnThreshold: 20,
    m_SunEnabled: false,
    m_SunFixedAngle: 45,
    m_SunFixedPosition: 100,
    m_SunOffAngle: 0,
    m_SunOffDelay: 15,
    m_SunOffPosAngUsed: 1,
    m_SunOffPosition: 0,
    m_SunOffThreshold: 15,
    m_SunOnDelay: 3,
    m_SunOnMode: 0,
    m_SunOnThreshold: 35,
    m_SunOpenAfterOffDelay: false,
    m_SunSeasonEnd: 12,
    m_SunSeasonStart: 1,
    m_SunSensorUsed: 0,
    m_SuntrackingMinStep: 10,
    m_SuntrackingScreenLength: 0,
    m_SuntrackingSlatRatio: 0.8999999761581421,
    m_SuntrackingSunDepth: 0,
    m_SuntrackingUpdateTime: 5,
    m_SuntrackingUsed: false,
    m_TimerEnabled: false,
    m_TimerEnergyEnabled: false,
    m_TimerLockEnabled: false,
    m_VerticalEndprod: false,
    m_WindDirEnabled: false,
    m_WindDirOffDelay: 15,
    m_WindDirOnDelay: 3,
    m_WindDirProtEnd: 360,
    m_WindDirProtStart: 0,
    m_WindDirThreshold: 12,
    m_WindEnabled: true,
    m_WindOffDelay: 15,
    m_WindOnDelay: 3,
    m_WindOnPosAngUsed: 1,
    m_WindSensorUsed: 1,
    m_WindThreshold: 15,
    m_WindThresholdLow: 7,
    m_ZoneName: "Zone 1",
    m_angleHighLimit: 90,
    m_angleLowLimit: 0,
    m_invertPositioning: false
});

// The 17 fixed sensor slots' factory names, in slot order (8 sun, 2 wind, wind
// direction, rain, outside temperature, 4 inside temperatures). Taken from an
// untouched export - a slot with no custom name of ours keeps the TB default
// rather than getting our own generated "OSB1-1 Sun Sensor" text truncated to 12.
const TB_ALIAS_SENSOR_DEFAULTS = Object.freeze([
    'Sun 1', 'Sun 2', 'Sun 3', 'Sun 4', 'Sun 5', 'Sun 6', 'Sun 7', 'Sun 8',
    'Wind 1', 'Wind 2', 'Wind Direction', 'Rain', 'Out Temp.',
    'In Temp. 1', 'In Temp. 2', 'In Temp. 3', 'In Temp. 4'
]);

// 41 keys here; "zones" is added by the builder, making 42.
// Installation-specific fields (location, zone count, sensor masks, aliases)
// are neutral placeholders - the exporter always computes them.
const TB_ROOT_DEFAULT = Object.freeze({
    AliasSensors: TB_ALIAS_SENSOR_DEFAULTS.slice(),
    m_AutoUnitsUsed: true,
    m_BuCoName: "BuCo International",
    m_ClockTime: 30,
    m_ClockUsed: false,
    m_DcfEna: 0,
    m_EmailAddress: "yourEmail@domain.com",
    m_EmailAddressEnabled: false,
    m_ExSensorUsed1: false,
    m_ExSensorUsed2: false,
    // These three are the same constant in every sample - a base64-wrapped
    // 64-char hex string that looks like a SHA-256 of an empty password slot.
    // Nothing observable derives from the installation, so they are copied
    // verbatim. m_WindDirMulti is base64("somfy"), the factory default marker.
    m_HumidityRAD: "YjgzNTAyMzE0ODNkOTUxZGU5MzU5ZDBkZTU0NWVmNmI5NTY0ZDIwMzBmZTY4NzkyMGU1ODNjMDQ5OGZmOGMzZQ==",
    m_In1Ena: 0,
    m_In2Ena: 0,
    m_Latitude: 0,
    m_LengthUnitUsed: 0,
    m_Longitude: 0,
    m_NoPollingUsed: false,
    m_NumberOfZones: 1,
    m_OutsideSensBoxUsed: 0,
    m_PwdControlTimeIdleReset: 5,
    m_PwdControlUsed: false,
    m_PwdRemoteAccessUsed: false,
    m_PwdSecurityUsed: false,
    m_PwdSettingsUsed: false,
    m_ResetToMainPageMinutes: 15,
    m_RestSensorEna: 0,
    m_ScreenSaverMode: 0,
    m_ScreenSaverTime: 60,
    m_ScreenSaverUsed: false,
    m_SpeedUnitUsed: 0,
    m_SunControlMulti: "YjgzNTAyMzE0ODNkOTUxZGU5MzU5ZDBkZTU0NWVmNmI5NTY0ZDIwMzBmZTY4NzkyMGU1ODNjMDQ5OGZmOGMzZQ==",
    m_SunSensEna: 0,
    m_TempUnitUsed: 0,
    m_WindAlarm48Used: false,
    m_WindControlDiv: "YjgzNTAyMzE0ODNkOTUxZGU5MzU5ZDBkZTU0NWVmNmI5NTY0ZDIwMzBmZTY4NzkyMGU1ODNjMDQ5OGZmOGMzZQ==",
    m_WindDirMulti: "c29tZnk=",
    m_WindDirSensType: 32,
    m_WindSensType1: 32,
    m_WindSensType2: 32,
    m_configVersion: 2,
    // Which zones the panel lets the user control. User-settable on the panel
    // itself and NOT simply (1 << zoneCount) - 1 (a 7-zone sample carries 255),
    // so the "all zones controllable" default is what we always write.
    m_controledZonesUsed: 255
});

/** One schedule day: TB_SLOTS_PER_DAY fresh copies of the default slot. */
function tbEmptyDay() {
    const day = [];
    for (let i = 0; i < TB_SLOTS_PER_DAY; i++) day.push(Object.assign({}, TB_TIMER_SLOT_DEFAULT));
    return day;
}

/**
 * A complete factory-default zone body: 181 scalars plus the 21 schedule
 * arrays. `index` is the 0-based array position, which TB also stores in
 * m_Index and reflects in the default name.
 */
function tbZoneDefault(index) {
    const zone = Object.assign({}, TB_ZONE_SCALAR_DEFAULT);
    zone.m_Index = index;
    zone.m_ZoneName = 'Zone ' + (index + 1);
    for (const family of TB_SCHEDULE_FAMILIES) {
        for (let day = 0; day < 7; day++) zone[family + day] = tbEmptyDay();
    }
    return zone;
}

/** A complete factory-default document: 41 root keys plus 8 default zones. */
function tbRootDefault() {
    const root = Object.assign({}, TB_ROOT_DEFAULT);
    root.AliasSensors = TB_ALIAS_SENSOR_DEFAULTS.slice();
    root.zones = [];
    for (let i = 0; i < TB_ZONE_COUNT; i++) root.zones.push(tbZoneDefault(i));
    return root;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Reads a dotted path ("functions.wind.delayOnSec"), returning def when absent. */
function tbGet(obj, path, def) {
    let cur = obj;
    for (const part of path.split('.')) {
        if (cur === null || cur === undefined || typeof cur !== 'object') return def;
        cur = cur[part];
    }
    return (cur === undefined || cur === null) ? def : cur;
}

/** Writes a dotted path, creating intermediate objects as needed. */
function tbSet(obj, path, value) {
    const parts = path.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
}

function tbClamp(n, lo, hi) {
    n = Number(n);
    if (!isFinite(n)) return lo;
    return Math.min(hi, Math.max(lo, Math.round(n)));
}

/** "HH:MM" -> "HH:MM:SS" (Touch BuCo always stores seconds). */
function tbTimeToTb(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '00:00'));
    if (!m) return '00:00:00';
    return String(Math.min(23, parseInt(m[1], 10))).padStart(2, '0') + ':' + m[2] + ':00';
}

/** "HH:MM:SS" -> "HH:MM". */
function tbTimeFromTb(hhmmss) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmmss || '00:00:00'));
    if (!m) return '00:00';
    return String(Math.min(23, parseInt(m[1], 10))).padStart(2, '0') + ':' + m[2];
}

// Touch BuCo stores wind speed in m/s internally no matter which unit the panel
// displays; we always store km/h. Verified three times against known inputs
// (40 km/h -> 11, 61 km/h -> 17, 25 mph -> 11). Temperatures (always °C) and
// lengths (always mm) need no conversion at all - only wind does.
function tbWindToTb(kmh) { return tbClamp(Number(kmh) / 3.6, 0, 255); }
function tbWindFromTb(ms) { return tbClamp(Number(ms) * 3.6, 0, 255); }

const TB_DIACRITICS = {
    'á': 'a', 'ä': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'å': 'a', 'ą': 'a',
    'č': 'c', 'ć': 'c', 'ç': 'c', 'ď': 'd', 'đ': 'd',
    'é': 'e', 'ě': 'e', 'ë': 'e', 'è': 'e', 'ê': 'e', 'ę': 'e',
    'í': 'i', 'ï': 'i', 'ì': 'i', 'î': 'i',
    'ľ': 'l', 'ĺ': 'l', 'ł': 'l', 'ň': 'n', 'ń': 'n', 'ñ': 'n',
    'ó': 'o', 'ö': 'o', 'ò': 'o', 'ô': 'o', 'õ': 'o', 'ø': 'o',
    'ř': 'r', 'ŕ': 'r', 'š': 's', 'ś': 's', 'ß': 'ss',
    'ť': 't', 'ú': 'u', 'ů': 'u', 'ü': 'u', 'ù': 'u', 'û': 'u',
    'ý': 'y', 'ÿ': 'y', 'ž': 'z', 'ź': 'z', 'ż': 'z'
};

/**
 * Touch BuCo names are 12 characters of plain English text. Every real export
 * confirms it: Czech installations wrote "Vychod", "Dest", "Vitr" - never the
 * accented spellings. So transliterate rather than strip, or "Východ" would
 * become "Vchod".
 *
 * This runs ONLY at export time; our own UI keeps its own limits unchanged.
 */
function tbSanitizeName(name, maxLen) {
    const limit = maxLen || TB_ZONE_NAME_MAX;
    let out = '';
    for (const ch of String(name === null || name === undefined ? '' : name)) {
        const lower = ch.toLowerCase();
        const mapped = TB_DIACRITICS[lower];
        if (mapped) {
            out += (ch === lower) ? mapped : mapped.toUpperCase();
        } else if (ch.charCodeAt(0) >= 0x20 && ch.charCodeAt(0) <= 0x7e) {
            out += ch;
        } else {
            out += '_';
        }
    }
    // Trim again after cutting - slicing mid-word routinely leaves a trailing
    // space ("Living Room South" -> "Living Room ").
    return out.replace(/\s+/g, ' ').trim().slice(0, limit).trim();
}

/**
 * Touch BuCo reads its configuration files from the "config" folder of a USB
 * flash drive and accepts only plain names there: letters and digits, no
 * punctuation, no extension, about 12 characters (user finding 2026-12-22).
 * Diacritics are transliterated like zone names ("Východ" -> "Vychod").
 */
const TB_FILE_NAME_MAX = 12;

function tbSanitizeFileName(name) {
    return tbSanitizeName(name, 64).replace(/[^A-Za-z0-9]+/g, '').slice(0, TB_FILE_NAME_MAX);
}

/** YYMMDD plus the backup name's letters and digits, cut to 12 characters. */
function tbDefaultFileName(backupName, date) {
    const d = date || new Date();
    const stamp = String(d.getFullYear()).slice(2) +
        String(d.getMonth() + 1).padStart(2, '0') +
        String(d.getDate()).padStart(2, '0');
    return tbSanitizeFileName(stamp + tbSanitizeFileName(backupName || 'BuCo'));
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

// Groups are rendered as headings by load-save.js, in this order.
const TB_REPORT_GROUPS = Object.freeze(['zones', 'sensors', 'schedules', 'unsupported', 'device']);

function tbReport(report, group, level, code, vars) {
    report.push({ group: group, level: level, code: code, vars: vars || {} });
}

// ---------------------------------------------------------------------------
// End product catalog
//
// Touch BuCo uses ONE flat list 0..19 (inside products first, then outside)
// whose order does NOT match our END_PRODUCTS arrays, so this explicit table is
// required. Every row was read off a real export in which that exact product
// was selected (dist/TB config/260918_1..3).
//
// m_InsideEndprod / m_VerticalEndprod / m_AngleUsed / m_PositionUsed and the
// angle limits are PRODUCT-DERIVED in Touch BuCo - they come from this table,
// never from a zone field of ours. m_ElectricEndprod is the exception: it is
// our motorType, confirmed by pairs of zones carrying the same product with
// Standard and Electronic motors.
//
// keyMode is m_MoCoKeyMode, which likewise tracked the product exactly in all
// 8 samples and was never edited by hand; see the note in tbExportZone().
// ---------------------------------------------------------------------------

const TB_PRODUCTS = Object.freeze([
    // Inside
    { loc: 'Inside', name: 'Venetian blind 90°/0°', icon: 'bi-view-stacked', ep: 0, vert: false, angle: true, pos: true, lo: 0, hi: 90, keyMode: 1 },
    { loc: 'Inside', name: 'Venetian blind 90°/-90°', icon: 'bi-justify', ep: 1, vert: false, angle: true, pos: true, lo: -90, hi: 90, keyMode: 1 },
    { loc: 'Inside', name: 'Venetian blind DCE 90°/-90°', icon: 'bi-grid-3x2', ep: 2, vert: false, angle: true, pos: true, lo: -90, hi: 90, keyMode: 1 },
    { loc: 'Inside', name: 'Interior Roller blind', icon: 'bi-arrow-bar-down', ep: 3, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 2 },
    { loc: 'Inside', name: 'Interior Plisseé', icon: 'bi-bar-chart-steps', ep: 4, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 2 },
    { loc: 'Inside', name: 'Interior Vertical Venetian blind 90°/-90°', icon: 'bi-distribute-horizontal', ep: 5, vert: false, angle: true, pos: true, lo: -90, hi: 90, keyMode: 1 },
    { loc: 'Inside', name: 'Interior Curtain', icon: 'bi-columns-gap', ep: 6, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 2 },
    { loc: 'Inside', name: 'Window open inwards', icon: 'bi-box-arrow-in-down-left', ep: 7, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 5 },
    // Outside
    { loc: 'Outside', name: 'Venetian blind 90°/0°', icon: 'bi-view-stacked', ep: 8, vert: false, angle: true, pos: true, lo: 0, hi: 90, keyMode: 0 },
    { loc: 'Outside', name: 'Venetian blind 90°/-90°', icon: 'bi-justify', ep: 9, vert: false, angle: true, pos: true, lo: -90, hi: 90, keyMode: 0 },
    { loc: 'Outside', name: 'Venetian blind 3EL 90°/0°', icon: 'bi-layout-three-columns', ep: 10, vert: false, angle: true, pos: true, lo: 0, hi: 90, keyMode: 3 },
    { loc: 'Outside', name: 'Louver (tilt only)', icon: 'bi-arrow-left-right', ep: 11, vert: false, angle: true, pos: false, lo: 0, hi: 90, keyMode: 2 },
    { loc: 'Outside', name: 'Screen', icon: 'bi-square', ep: 12, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 2 },
    { loc: 'Outside', name: 'Drop arm awning', icon: 'bi-umbrella', ep: 13, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 2 },
    { loc: 'Outside', name: 'Roller Shutter', icon: 'bi-layers-fill', ep: 14, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 2 },
    { loc: 'Outside', name: 'Markisolette', icon: 'bi-box-seam', ep: 15, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 2 },
    { loc: 'Outside', name: 'Fold arm awning', icon: 'bi-umbrella-fill', ep: 16, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 2 },
    { loc: 'Outside', name: 'Vertical fixed Louvers (tilt only)', icon: 'bi-distribute-vertical', ep: 17, vert: true, angle: true, pos: false, lo: -90, hi: 90, keyMode: 2 },
    { loc: 'Outside', name: 'Zip Screen', icon: 'bi-square-fill', ep: 18, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 2 },
    { loc: 'Outside', name: 'Window open outwards', icon: 'bi-box-arrow-up-right', ep: 19, vert: false, angle: false, pos: true, lo: 0, hi: 90, keyMode: 5 }
]);

// Our products with no Touch BuCo row of their own, exported as the nearest
// real one. The end-positions-only venetians (app.js) are plain venetians to
// Touch BuCo - which cannot forbid Stop or intermediate positions, so the
// export reports the substitution (productNoEquivalent).
const TB_PRODUCT_ALIASES = Object.freeze({
    'Venetian blind 90°/0° (end positions only)': 'Venetian blind 90°/0°',
    'Venetian blind 90°/-90° (end positions only)': 'Venetian blind 90°/-90°'
});

function tbProductByName(location, name) {
    return TB_PRODUCTS.find(p => p.loc === location && p.name === name) || null;
}

function tbProductByEndprod(ep, inside) {
    return TB_PRODUCTS.find(p => p.ep === ep && (p.loc === 'Inside') === !!inside) ||
        TB_PRODUCTS.find(p => p.ep === ep) || null;
}

// The safe fallback for a product with no Touch BuCo equivalent: position-only.
// Telling a product it can tilt when it cannot is the harmful direction.
const TB_PRODUCT_FALLBACK = TB_PRODUCTS.find(p => p.ep === 12);

// ---------------------------------------------------------------------------
// Sensor slots
//
// Touch BuCo has 17 fixed sensor slots which line up exactly with our RS485
// SensorBus keys - the same Somfy hardware. Per-zone "*SensUsed" fields are
// bitmasks within a FAMILY (bit 0 = that family's first slot), not over all 17.
//
// ADIO/DIO pins, the virtual weather_* keys and the OSB extension (OSB2-*,
// which Touch BuCo does not support at all) have no equivalent and are dropped
// with a report entry.
// ---------------------------------------------------------------------------

const TB_SENSOR_FAMILIES = Object.freeze({
    sun: ['OSB1-SUN1', 'OSB1-SUN2', 'OSB1-SUN3', 'OSB1-SUN4', 'OSB1-SUN5', 'OSB1-SUN6', 'OSB1-SUN7', 'OSB1-SUN8'],
    wind: ['OSB1-WIND1', 'OSB1-WIND2'],
    windDir: ['OSB1-WINDDIR'],
    rain: ['OSB1-RAIN'],
    tempOut: ['OSB1-TEMP_OUT'],
    tempIn: ['ISB1-TEMP_IN1', 'ISB1-TEMP_IN2', 'ISB2-TEMP_IN1', 'ISB2-TEMP_IN2']
});

// AliasSensors slot order, as one flat list of 17 keys.
const TB_ALIAS_SLOT_KEYS = Object.freeze(
    TB_SENSOR_FAMILIES.sun
        .concat(TB_SENSOR_FAMILIES.wind, TB_SENSOR_FAMILIES.windDir,
            TB_SENSOR_FAMILIES.rain, TB_SENSOR_FAMILIES.tempOut, TB_SENSOR_FAMILIES.tempIn));

/**
 * Turns a list of our sensor keys into one Touch BuCo family bitmask.
 * Keys outside the family are reported and skipped.
 */
function tbSensorMaskToTb(keys, family, ctx, zoneLabel, fnLabel) {
    const slots = TB_SENSOR_FAMILIES[family] || [];
    let mask = 0;
    for (const key of (Array.isArray(keys) ? keys : (keys ? [keys] : []))) {
        const idx = slots.indexOf(key);
        if (idx >= 0) {
            mask |= (1 << idx);
        } else if (key) {
            tbReport(ctx.report, 'sensors', 'warn', 'sensorNoEquivalent',
                { zone: zoneLabel, fn: fnLabel, key: key });
        }
    }
    return mask;
}

/** Inverse: a family bitmask back into our key list. */
function tbSensorMaskFromTb(mask, family) {
    const slots = TB_SENSOR_FAMILIES[family] || [];
    const keys = [];
    for (let i = 0; i < slots.length; i++) {
        if ((Number(mask) >> i) & 1) keys.push(slots[i]);
    }
    return keys;
}

/** Single-choice variant (Cooling/Block Heat style pin fields). */
function tbSensorSingleToTb(key, family, ctx, zoneLabel, fnLabel) {
    return tbSensorMaskToTb(key ? [key] : [], family, ctx, zoneLabel, fnLabel);
}

function tbSensorSingleFromTb(mask, family) {
    const keys = tbSensorMaskFromTb(mask, family);
    return keys.length ? keys[0] : null;
}

// Outside weather station (m_OutsideSensBoxUsed). 2 and 4 are user-confirmed;
// 1 and 3 follow from the sun-channel counts in the samples matching our own
// fixed channel sets exactly (Compact 3, M8 4, M13 8 + wind direction - see
// applyFixedOutsideChannelSet() in src/sensorbus_manager.cpp).
const TB_OUTSIDE_STATIONS = Object.freeze({ none: 0, compact: 1, osb: 2, m8: 3, m13: 4 });

function tbOutsideStationToTb(product) {
    const key = String(product || 'none');
    return Object.prototype.hasOwnProperty.call(TB_OUTSIDE_STATIONS, key)
        ? TB_OUTSIDE_STATIONS[key] : 0;
}

function tbOutsideStationFromTb(value) {
    for (const key of Object.keys(TB_OUTSIDE_STATIONS)) {
        if (TB_OUTSIDE_STATIONS[key] === Number(value)) return key === 'none' ? null : key;
    }
    return null;
}

// ---------------------------------------------------------------------------
// Schedules
//
// Day 0 is MONDAY (confirmed: programs the installer put on Monday landed in
// m_timerDays0, Tuesday in ...1, Sunday in ...6), which is exactly our own
// mon..sun order. Slot N of the panel is array index N-1.
// ---------------------------------------------------------------------------

const TB_DAY_KEYS = Object.freeze(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const TB_TIME_MODES = Object.freeze({ time: 0, dusk: 1, dawn: 2 });
const TB_TIMER_MODES = Object.freeze({ notUsed: 0, onTime: 1, offTime: 2, singleEvent: 3 });
const TB_LOCK_MODES = Object.freeze({ notUsed: 0, onTime: 1, offTime: 2 });
const TB_ENERGY_MODES = Object.freeze({ notUsed: 0, standard: 1, automatic: 2, manualPriority: 3, comfort: 4 });

// Lock Timer "On time" action, all three confirmed from a Touch BuCo Demo export
// (2026-12-13, dist/settings/261213-lock): Lock Only 0, Up Priority 1, Down
// Priority 2. Unused and Off Time slots carry 1. An unknown action exports as
// Lock Only, the one that moves nothing.
const TB_LOCK_ACTIONS = Object.freeze({ lockOnly: 0, upPriority: 1, downPriority: 2 });
const TB_LOCK_ACTION_FALLBACK = 0;

function tbEnumKey(table, value, fallback) {
    for (const key of Object.keys(table)) {
        if (table[key] === Number(value)) return key;
    }
    return fallback;
}

/**
 * An unconfigured slot's angle is not 0 - Touch BuCo seeds it from the zone
 * product's own lower angle limit (verified: every empty slot of a 90°/-90°
 * zone carries -90, every empty slot of a 90°/0° zone carries 0).
 */
function tbEmptySlot(defaultAngle) {
    const slot = Object.assign({}, TB_TIMER_SLOT_DEFAULT);
    slot.m_timerAngle = defaultAngle || 0;
    return slot;
}

/** Our slot -> a Touch BuCo slot object, for any of the three families. */
function tbSlotToTb(slot, kind, ctx, zoneLabel, defaultAngle) {
    const out = tbEmptySlot(defaultAngle);
    const mode = String(tbGet(slot, 'mode', 'notUsed'));

    const table = kind === 'energy' ? TB_ENERGY_MODES : (kind === 'lock' ? TB_LOCK_MODES : TB_TIMER_MODES);
    if (!Object.prototype.hasOwnProperty.call(table, mode) || mode === 'notUsed') {
        if (mode !== 'notUsed') {
            tbReport(ctx.report, 'schedules', 'warn', 'slotModeNoEquivalent',
                { zone: zoneLabel, mode: mode });
        }
        return out;
    }
    out.m_timerUsedMode = table[mode];

    const timeMode = String(tbGet(slot, 'timeMode', 'time'));
    out.m_timerSunMode = Object.prototype.hasOwnProperty.call(TB_TIME_MODES, timeMode)
        ? TB_TIME_MODES[timeMode] : 0;
    out.m_timerUsedTime = tbTimeToTb(tbGet(slot, 'time', '00:00'));

    out.m_timerDiffUsed = !!tbGet(slot, 'diffTimeUsed', false);
    out.m_timerDiffTime = tbClamp(tbGet(slot, 'diffTimeMinutes', 30), -180, 180);
    out.m_timerLimitUsed = !!tbGet(slot, 'lockTimeUsed', false);
    out.m_timerLimitTime = tbTimeToTb(tbGet(slot, 'lockTimeValue', '00:00'));

    if (kind === 'lock') {
        if (mode === 'onTime') {
            const action = String(tbGet(slot, 'action', 'lockOnly'));
            if (Object.prototype.hasOwnProperty.call(TB_LOCK_ACTIONS, action)) {
                out.m_timerOnPosAngleUsed = TB_LOCK_ACTIONS[action];
            } else {
                out.m_timerOnPosAngleUsed = TB_LOCK_ACTION_FALLBACK;
            }
        } else {
            out.m_timerPosAngUsed = !!tbGet(slot, 'positionAngleUsed', false);
            if (out.m_timerPosAngUsed) {
                out.m_timerPosition = tbClamp(tbGet(slot, 'position', 0), 0, 100);
                out.m_timerAngle = tbClamp(tbGet(slot, 'angle', 0), -90, 90);
            }
        }
    } else if (kind === 'timer') {
        // Touch BuCo's Timer knows a position/angle only, so Up, Down, Standard
        // Position and My Position 1/2 go out as the position they lead to (tbTimerTargets()).
        const action = String(tbGet(slot, 'action', 'position'));
        const target = (ctx.timerTargets && ctx.timerTargets[action]) || slot;
        if (target !== slot) {
            tbReport(ctx.report, 'schedules', 'info', 'timerCommandAsPosition', { zone: zoneLabel });
        }
        out.m_timerPosAngUsed = true;
        out.m_timerPosition = tbClamp(tbGet(target, 'position', 0), 0, 100);
        out.m_timerAngle = tbClamp(tbGet(target, 'angle', 0), -90, 90);
    }
    return out;
}

/** The position each Timer command without one of its own leads to, for this zone. */
function tbTimerTargets(ourZone, product) {
    return {
        up: { position: 0, angle: 0 },
        down: { position: 100, angle: product.angle ? product.hi : 0 },
        standardPosition: { position: tbGet(ourZone, 'standardPositionPosition', 0), angle: tbGet(ourZone, 'standardPositionAngle', 0) },
        myPosition: { position: tbGet(ourZone, 'intermediatePosition1', 0), angle: tbGet(ourZone, 'intermediateAngle1', 0) },
        myPosition2: { position: tbGet(ourZone, 'intermediatePosition2', 0), angle: tbGet(ourZone, 'intermediateAngle2', 0) }
    };
}

/** A Touch BuCo slot object -> our slot, for any of the three families. */
function tbSlotFromTb(tbSlot, kind) {
    const table = kind === 'energy' ? TB_ENERGY_MODES : (kind === 'lock' ? TB_LOCK_MODES : TB_TIMER_MODES);
    const slot = {
        mode: tbEnumKey(table, tbGet(tbSlot, 'm_timerUsedMode', 0), 'notUsed'),
        timeMode: tbEnumKey(TB_TIME_MODES, tbGet(tbSlot, 'm_timerSunMode', 0), 'time'),
        time: tbTimeFromTb(tbGet(tbSlot, 'm_timerUsedTime', '00:00:00')),
        diffTimeUsed: !!tbGet(tbSlot, 'm_timerDiffUsed', false),
        diffTimeMinutes: tbClamp(tbGet(tbSlot, 'm_timerDiffTime', 0), -180, 180),
        lockTimeUsed: !!tbGet(tbSlot, 'm_timerLimitUsed', false),
        lockTimeValue: tbTimeFromTb(tbGet(tbSlot, 'm_timerLimitTime', '00:00:00'))
    };
    if (kind === 'lock') {
        slot.action = tbEnumKey(TB_LOCK_ACTIONS, tbGet(tbSlot, 'm_timerOnPosAngleUsed', 1), 'lockOnly');
        slot.positionAngleUsed = !!tbGet(tbSlot, 'm_timerPosAngUsed', false);
        slot.position = tbClamp(tbGet(tbSlot, 'm_timerPosition', 0), 0, 100);
        slot.angle = tbClamp(tbGet(tbSlot, 'm_timerAngle', 0), -90, 90);
    } else if (kind === 'timer') {
        slot.position = tbClamp(tbGet(tbSlot, 'm_timerPosition', 0), 0, 100);
        slot.angle = tbClamp(tbGet(tbSlot, 'm_timerAngle', 0), -90, 90);
    }
    return slot;
}

/** A full 7-day schedule for one zone, from one of our schedule files. */
function tbScheduleToTb(zone, scheduleFile, zoneId, kind, family, ctx, zoneLabel, defaultAngle) {
    const days = tbGet(scheduleFile, 'zones.' + zoneId + '.days', null);
    for (let d = 0; d < 7; d++) {
        const ourDay = days ? days[TB_DAY_KEYS[d]] : null;
        const out = [];
        for (let s = 0; s < TB_SLOTS_PER_DAY; s++) {
            const slot = (Array.isArray(ourDay) && ourDay[s]) ? ourDay[s] : null;
            out.push(slot ? tbSlotToTb(slot, kind, ctx, zoneLabel, defaultAngle) : tbEmptySlot(defaultAngle));
        }
        zone[family + d] = out;
    }
}

function tbScheduleFromTb(tbZone, kind, family) {
    const days = {};
    for (let d = 0; d < 7; d++) {
        const tbDay = tbGet(tbZone, family + d, []);
        const out = [];
        for (let s = 0; s < TB_SLOTS_PER_DAY; s++) {
            out.push(tbSlotFromTb(Array.isArray(tbDay) ? tbDay[s] : null, kind));
        }
        days[TB_DAY_KEYS[d]] = out;
    }
    return { days: days };
}

// Reset to Auto is the one schedule Touch BuCo models differently: 6 flat
// per-zone times with no weekday dimension at all. Export uses Monday as the
// template and reports when any other day differs; import fills all 7 days.
function tbResetToAutoToTb(zone, resetFile, zoneId, ctx, zoneLabel) {
    const days = tbGet(resetFile, 'zones.' + zoneId + '.days', null);
    if (!days) return;
    const monday = Array.isArray(days.mon) ? days.mon : [];

    for (let s = 0; s < TB_SLOTS_PER_DAY; s++) {
        const slot = monday[s] || {};
        const used = String(tbGet(slot, 'mode', 'notUsed')) === 'resetEvent';
        zone['m_ComfortResetUseTime' + (s + 1)] = used;
        zone['m_ComfortResetUpdatePosAng' + (s + 1)] = used && !!tbGet(slot, 'updatePositionAngle', false);
        if (used) zone['m_ComfortResetTime' + (s + 1)] = tbTimeToTb(tbGet(slot, 'time', '00:00'));
        if (used && String(tbGet(slot, 'timeMode', 'time')) !== 'time') {
            tbReport(ctx.report, 'schedules', 'warn', 'resetToAutoDuskDawn', { zone: zoneLabel });
        }
    }

    for (let d = 1; d < 7; d++) {
        const other = days[TB_DAY_KEYS[d]];
        if (!Array.isArray(other)) continue;
        for (let s = 0; s < TB_SLOTS_PER_DAY; s++) {
            const a = monday[s] || {};
            const b = other[s] || {};
            if (tbGet(a, 'mode', 'notUsed') !== tbGet(b, 'mode', 'notUsed') ||
                tbGet(a, 'time', '00:00') !== tbGet(b, 'time', '00:00')) {
                tbReport(ctx.report, 'schedules', 'warn', 'resetToAutoDaysDiffer', { zone: zoneLabel });
                return;
            }
        }
    }
}

function tbResetToAutoFromTb(tbZone) {
    const template = [];
    for (let s = 0; s < TB_SLOTS_PER_DAY; s++) {
        const used = !!tbGet(tbZone, 'm_ComfortResetUseTime' + (s + 1), false);
        template.push({
            mode: used ? 'resetEvent' : 'notUsed',
            timeMode: 'time',
            time: tbTimeFromTb(tbGet(tbZone, 'm_ComfortResetTime' + (s + 1), '00:00:00')),
            updatePositionAngle: !!tbGet(tbZone, 'm_ComfortResetUpdatePosAng' + (s + 1), false),
            diffTimeUsed: false,
            diffTimeMinutes: 0,
            lockTimeUsed: false,
            lockTimeValue: '00:00'
        });
    }
    const days = {};
    for (const key of TB_DAY_KEYS) days[key] = template.map(s => Object.assign({}, s));
    return { days: days };
}

// ---------------------------------------------------------------------------
// Zone field mapping
//
// One row per Touch BuCo key, each owning BOTH directions - two hand-written
// converters would drift. Asymmetries live in a named `codec` rather than in
// the row, so each is testable on its own:
//
//   (none)  plain value, optionally clamped to [min, max]
//   state   bool <-> functions.<key>.state !== 'unused'
//   wind    m/s <-> km/h
//   mask    our sensor-key array <-> a family bitmask
//   single  our single sensor key <-> a family bitmask
//
// The ~149 zone keys with no row here are supplied by TB_ZONE_SCALAR_DEFAULT,
// which is why they never need enumerating. Keys handled by dedicated code
// (product, schedules, Reset to Auto, sun tracking) are listed in
// TB_ZONE_GROUPED_KEYS so the drift guard can account for every key exactly once.
// ---------------------------------------------------------------------------

const TB_ZONE_FIELDS = Object.freeze([
    // --- Alarm ---
    { tb: 'm_AlarmEnabled', our: 'functions.alarm.state', codec: 'state' },
    { tb: 'm_AlarmOffPosition', our: 'functions.alarm.deactivatePosition', min: 0, max: 100 },
    { tb: 'm_AlarmOffAngle', our: 'functions.alarm.deactivateAngle', min: -90, max: 90 },

    // --- Wind --- `state` is the authority: the firmware watcher gates on it
    // alone and never reads windEnabled, which is only the UI's own checkbox
    // mirror (security-wind.js writes both together). Import sets both.
    { tb: 'm_WindEnabled', our: 'functions.wind.state', codec: 'state' },
    { tb: 'm_WindThreshold', our: 'functions.wind.windThresholdKmh', codec: 'wind' },
    { tb: 'm_WindOnDelay', our: 'functions.wind.delayOnSec', min: 0, max: 255 },
    { tb: 'm_WindOffDelay', our: 'functions.wind.delayOffMin', min: 0, max: 3000 },
    { tb: 'm_WindSensorUsed', our: 'functions.wind.windInputPins', codec: 'mask', family: 'wind', fn: 'wind' },

    // --- Rain / Snow (the Rain half of our snowFrostIceRain) ---
    { tb: 'm_RainEnabled', our: 'functions.snowFrostIceRain.rainEnabled' },
    { tb: 'm_SnowEnabled', our: 'functions.snowFrostIceRain.snowEnabled' },
    { tb: 'm_RainOnDelay', our: 'functions.snowFrostIceRain.delayOnSec', min: 0, max: 255 },
    { tb: 'm_RainOffDelay', our: 'functions.snowFrostIceRain.delayOffMin', min: 0, max: 3000 },

    // --- Frost / Ice (the other half of the same function) ---
    { tb: 'm_FrostIceEnabled', our: 'functions.snowFrostIceRain.frostIceEnabled' },
    { tb: 'm_FrostOrIceUsed', our: 'functions.snowFrostIceRain.frostEnabled' },
    { tb: 'm_FrostIceThreshold', our: 'functions.snowFrostIceRain.frostIceThresholdC', min: -50, max: 50 },
    { tb: 'm_FrostIceOnDelay', our: 'functions.snowFrostIceRain.frostIceDelayOnSec', min: 0, max: 255 },
    { tb: 'm_FrostIceOffDelay', our: 'functions.snowFrostIceRain.frostIceDelayOffMin', min: 0, max: 3000 },
    { tb: 'm_IceHistoryTime', our: 'functions.snowFrostIceRain.rainHistoryHours', min: 0, max: 255 },

    // --- Sun Protection ---
    { tb: 'm_SunEnabled', our: 'functions.sunProtection.state', codec: 'state' },
    { tb: 'm_SunOnThreshold', our: 'functions.sunProtection.thresholdOnKlux', min: 0, max: 255 },
    { tb: 'm_SunOffThreshold', our: 'functions.sunProtection.thresholdOffKlux', min: 0, max: 255 },
    { tb: 'm_SunOnDelay', our: 'functions.sunProtection.delayOnMin', min: 0, max: 255 },
    { tb: 'm_SunOffDelay', our: 'functions.sunProtection.delayOffMin', min: 0, max: 3000 },
    { tb: 'm_SunSeasonStart', our: 'functions.sunProtection.seasonFromMonth', min: 1, max: 12 },
    { tb: 'm_SunSeasonEnd', our: 'functions.sunProtection.seasonToMonth', min: 1, max: 12 },
    { tb: 'm_SunOpenAfterOffDelay', our: 'functions.sunProtection.preOpenSlatsEnabled' },
    { tb: 'm_SunFixedPosition', our: 'functions.sunProtection.activatePosition', min: 0, max: 100 },
    { tb: 'm_SunFixedAngle', our: 'functions.sunProtection.activateAngle', min: -90, max: 90 },
    { tb: 'm_SunOffPosition', our: 'functions.sunProtection.deactivatePosition', min: 0, max: 100 },
    { tb: 'm_SunOffAngle', our: 'functions.sunProtection.deactivateAngle', min: -90, max: 90 },
    // Azimuth may wrap through 360/0 (from > to) in BOTH formats - never sort these.
    { tb: 'm_ShadowAzimLow', our: 'functions.sunProtection.azimuthFromDeg', min: 0, max: 360 },
    { tb: 'm_ShadowAzimHigh', our: 'functions.sunProtection.azimuthToDeg', min: 0, max: 360 },
    { tb: 'm_ShadowElevLow', our: 'functions.sunProtection.elevationFromDeg', min: 0, max: 90 },
    { tb: 'm_ShadowElevHigh', our: 'functions.sunProtection.elevationToDeg', min: 0, max: 90 },
    { tb: 'm_SunSensorUsed', our: 'functions.sunProtection.sunInputPins', codec: 'mask', family: 'sun', fn: 'sunProtection' },

    // --- Sun tracking (m_SuntrackingMinStep is product-dependent, see below) ---
    { tb: 'm_SuntrackingUpdateTime', our: 'functions.sunProtection.sunTracking.updateTimeMinutes', min: 1, max: 255 },
    { tb: 'm_SuntrackingSlatRatio', our: 'functions.sunProtection.sunTracking.slatRatio' },
    { tb: 'm_SuntrackingScreenLength', our: 'functions.sunProtection.sunTracking.screenLengthMm', min: 0, max: 20000 },
    { tb: 'm_SuntrackingSunDepth', our: 'functions.sunProtection.sunTracking.sunDepthMm', min: 0, max: 20000 },
    { tb: 'm_FacadeDirection', our: 'functions.sunProtection.sunTracking.orientationDeg', min: 0, max: 360 },

    // --- Block Heat ---
    { tb: 'm_BlockHeatEnabled', our: 'functions.blockHeat.state', codec: 'state' },
    { tb: 'm_BlockHeatSunOnThreshold', our: 'functions.blockHeat.thresholdOnKlux', min: 0, max: 255 },
    { tb: 'm_BlockHeatSunOffThreshold', our: 'functions.blockHeat.thresholdOffKlux', min: 0, max: 255 },
    { tb: 'm_BlockHeatTemperatureOnThreshold', our: 'functions.blockHeat.tempThresholdOnC', min: -50, max: 100 },
    { tb: 'm_BlockHeatTemperatureOffThreshold', our: 'functions.blockHeat.tempThresholdOffC', min: -50, max: 100 },
    { tb: 'm_BlockHeatOnDelayTime', our: 'functions.blockHeat.delayOnMin', min: 0, max: 255 },
    { tb: 'm_BlockHeatOffDelayTime', our: 'functions.blockHeat.delayOffMin', min: 0, max: 3000 },
    { tb: 'm_BlockHeatPosition', our: 'functions.blockHeat.activatePosition', min: 0, max: 100 },
    { tb: 'm_BlockHeatAngle', our: 'functions.blockHeat.activateAngle', min: -90, max: 90 },
    { tb: 'm_BlockHeatOffPosition', our: 'functions.blockHeat.deactivatePosition', min: 0, max: 100 },
    { tb: 'm_BlockHeatOffAngle', our: 'functions.blockHeat.deactivateAngle', min: -90, max: 90 },
    { tb: 'm_BlockHeatSunSensUsed', our: 'functions.blockHeat.sunInputPins', codec: 'mask', family: 'sun', fn: 'blockHeat' },

    // --- Cooling ---
    { tb: 'm_CoolingEnabled', our: 'functions.cooling.state', codec: 'state' },
    { tb: 'm_CoolingOutOnTempThreshold', our: 'functions.cooling.outsideOnC', min: -50, max: 100 },
    { tb: 'm_CoolingOutOffTempThreshold', our: 'functions.cooling.outsideOffC', min: -50, max: 100 },
    { tb: 'm_CoolingInOnTempThreshold', our: 'functions.cooling.insideOnC', min: -50, max: 100 },
    { tb: 'm_CoolingInOffTempThreshold', our: 'functions.cooling.insideOffC', min: -50, max: 100 },
    { tb: 'm_CoolingOnDelta', our: 'functions.cooling.deltaOnC', min: 0, max: 100 },
    { tb: 'm_CoolingOffDelta', our: 'functions.cooling.deltaOffC', min: 0, max: 100 },
    { tb: 'm_CoolingOnDelayTime', our: 'functions.cooling.delayOnMin', min: 0, max: 255 },
    { tb: 'm_CoolingOffDelayTime', our: 'functions.cooling.delayOffMin', min: 0, max: 3000 },
    { tb: 'm_CoolingPosition', our: 'functions.cooling.activatePosition', min: 0, max: 100 },
    { tb: 'm_CoolingAngle', our: 'functions.cooling.activateAngle', min: -90, max: 90 },
    { tb: 'm_CoolingOffPosition', our: 'functions.cooling.deactivatePosition', min: 0, max: 100 },
    { tb: 'm_CoolingOffAngle', our: 'functions.cooling.deactivateAngle', min: -90, max: 90 },
    { tb: 'm_CoolingInsideTempSensUsed', our: 'functions.cooling.insideSensorPin', codec: 'single', family: 'tempIn', fn: 'cooling' },

    // --- Maintain Heat ---
    { tb: 'm_MaintainHeatEnabled', our: 'functions.maintainHeat.state', codec: 'state' },
    { tb: 'm_MaintainHeatSunThresholdOn', our: 'functions.maintainHeat.thresholdOnKlux', min: 0, max: 255 },
    { tb: 'm_MaintainHeatSunThresholdOff', our: 'functions.maintainHeat.thresholdOffKlux', min: 0, max: 255 },
    { tb: 'm_MaintainHeatTemperatureOnOffThreshold', our: 'functions.maintainHeat.insideThresholdC', min: -50, max: 100 },
    { tb: 'm_MaintainHeatTemperatureOnOffDelta', our: 'functions.maintainHeat.deltaThresholdC', min: 0, max: 100 },
    { tb: 'm_MaintainHeatOnDelayTime', our: 'functions.maintainHeat.delayOnMin', min: 0, max: 255 },
    { tb: 'm_MaintainHeatOffDelayTime', our: 'functions.maintainHeat.delayOffMin', min: 0, max: 255 },
    { tb: 'm_MaintainHeatPosition', our: 'functions.maintainHeat.activatePosition', min: 0, max: 100 },
    { tb: 'm_MaintainHeatAngle', our: 'functions.maintainHeat.activateAngle', min: -90, max: 90 },
    { tb: 'm_MaintainHeatOffPosition', our: 'functions.maintainHeat.deactivatePosition', min: 0, max: 100 },
    { tb: 'm_MaintainHeatOffAngle', our: 'functions.maintainHeat.deactivateAngle', min: -90, max: 90 },
    { tb: 'm_MaintainHeatSunSensUsed', our: 'functions.maintainHeat.sunInputPins', codec: 'mask', family: 'sun', fn: 'maintainHeat' },
    { tb: 'm_MaintainHeatInsideTempSensUsed', our: 'functions.maintainHeat.insideInputPins', codec: 'mask', family: 'tempIn', fn: 'maintainHeat' },

    // --- Solar Heating ---
    { tb: 'm_SolarHeatingEnabled', our: 'functions.solarHeating.state', codec: 'state' },
    { tb: 'm_SolarHeatingSunThresholdOn', our: 'functions.solarHeating.thresholdOnKlux', min: 0, max: 255 },
    { tb: 'm_SolarHeatingSunThresholdOff', our: 'functions.solarHeating.thresholdOffKlux', min: 0, max: 255 },
    { tb: 'm_SolarHeatingTemperatureOnThreshold', our: 'functions.solarHeating.insideThresholdOnC', min: -50, max: 100 },
    { tb: 'm_SolarHeatingTemperatureOffThreshold', our: 'functions.solarHeating.insideThresholdOffC', min: -50, max: 100 },
    { tb: 'm_SolarHeatingOnDelayTime', our: 'functions.solarHeating.delayOnMin', min: 0, max: 255 },
    { tb: 'm_SolarHeatingOffDelayTime', our: 'functions.solarHeating.delayOffMin', min: 0, max: 255 },
    { tb: 'm_SolarHeatingPosition', our: 'functions.solarHeating.activatePosition', min: 0, max: 100 },
    { tb: 'm_SolarHeatingAngle', our: 'functions.solarHeating.activateAngle', min: -90, max: 90 },
    { tb: 'm_SolarHeatingOffPosition', our: 'functions.solarHeating.deactivatePosition', min: 0, max: 100 },
    { tb: 'm_SolarHeatingOffAngle', our: 'functions.solarHeating.deactivateAngle', min: -90, max: 90 },
    { tb: 'm_SolarHeatingSunSensUsed', our: 'functions.solarHeating.sunInputPins', codec: 'mask', family: 'sun', fn: 'solarHeating' },
    { tb: 'm_SolarHeatingInsideTempSensUsed', our: 'functions.solarHeating.insideInputPins', codec: 'mask', family: 'tempIn', fn: 'solarHeating' },

    // --- Motor / Run-Tilt Times ---
    { tb: 'm_MoCoRuntimeUp', our: 'runTimeUp', min: 0, max: 3000 },
    { tb: 'm_MoCoRuntimeDown', our: 'runTimeDown', min: 0, max: 3000 },
    { tb: 'm_MoCoTiltingTime1', our: 'tiltTime1' },
    { tb: 'm_MoCoTiltingTime2', our: 'tiltTime2' },
    { tb: 'm_MoCoBacklash', our: 'backslash' },
    { tb: 'm_MoCoElectricAddTime', our: 'startDelayTime' },
    { tb: 'm_MoCoIp1Pos', our: 'intermediatePosition1', min: 0, max: 100 },
    { tb: 'm_MoCoIp1Steps', our: 'intermediateAngle1', min: -90, max: 90 },
    { tb: 'm_MoCoIp2Pos', our: 'intermediatePosition2', min: 0, max: 100 },
    { tb: 'm_MoCoIp2Steps', our: 'intermediateAngle2', min: -90, max: 90 },

    // --- Standard Position ---
    { tb: 'm_DefaultPosition', our: 'standardPositionPosition', min: 0, max: 100 },
    { tb: 'm_DefaultAngle', our: 'standardPositionAngle', min: -90, max: 90 },

    // --- Schedule / Heartbeat enable flags (data lives elsewhere; see the
    //     "enable is independent of data" rule at the top of this file) ---
    { tb: 'm_TimerEnabled', our: 'functions.timer.state', codec: 'state' },
    { tb: 'm_TimerLockEnabled', our: 'functions.lockTimer.state', codec: 'state' },
    { tb: 'm_TimerEnergyEnabled', our: 'functions.energyTimer.state', codec: 'state' },
    { tb: 'm_HeartbeatMode', our: 'functions.heartbeat.state', codec: 'state' }
]);

// m_SunOnMode value for the Sun ON action "sun tracking" (see tbExportZone()).
const TB_SUN_ON_MODE_TRACKING = 2;

// Keys written by dedicated code rather than by a TB_ZONE_FIELDS row.
const TB_ZONE_GROUPED_KEYS = Object.freeze([
    'm_ZoneName', 'm_Index',
    'm_EndprodUsed', 'm_InsideEndprod', 'm_VerticalEndprod', 'm_ElectricEndprod',
    'm_AngleUsed', 'm_PositionUsed', 'm_angleLowLimit', 'm_angleHighLimit', 'm_MoCoKeyMode',
    'm_SuntrackingUsed', 'm_SuntrackingMinStep', 'm_SunOnMode',
    // Block Heat's single temperature sensor lands in one of two TB fields
    // depending on which category the installer picked.
    'm_BlockHeatTemperatureSensorUsed', 'm_BlockHeatInsideTempSensUsed'
].concat(
    // Reset to Auto's 18 flat fields.
    [1, 2, 3, 4, 5, 6].reduce((acc, n) => acc.concat(
        ['m_ComfortResetTime' + n, 'm_ComfortResetUseTime' + n, 'm_ComfortResetUpdatePosAng' + n]), []),
    // The three weekly schedules.
    TB_SCHEDULE_FAMILIES.reduce((acc, f) => acc.concat([0, 1, 2, 3, 4, 5, 6].map(d => f + d)), [])
));

function tbApplyFieldToTb(row, ourZone, tbZone, ctx, zoneLabel) {
    if (row.codec === 'state') {
        tbZone[row.tb] = String(tbGet(ourZone, row.our, 'unused')) !== 'unused';
        return;
    }
    if (row.codec === 'wind') {
        tbZone[row.tb] = tbWindToTb(tbGet(ourZone, row.our, 54));
        return;
    }
    if (row.codec === 'mask') {
        tbZone[row.tb] = tbSensorMaskToTb(tbGet(ourZone, row.our, []), row.family, ctx, zoneLabel, row.fn);
        return;
    }
    if (row.codec === 'single') {
        tbZone[row.tb] = tbSensorSingleToTb(tbGet(ourZone, row.our, null), row.family, ctx, zoneLabel, row.fn);
        return;
    }
    const value = tbGet(ourZone, row.our, undefined);
    if (value === undefined) return;             // keep the factory default
    if (typeof value === 'boolean') { tbZone[row.tb] = value; return; }
    const num = Number(value);
    if (!isFinite(num)) return;
    tbZone[row.tb] = (row.min === undefined) ? num : tbClamp(num, row.min, row.max);
}

function tbApplyFieldFromTb(row, tbZone, ourZone) {
    const raw = tbGet(tbZone, row.tb, undefined);
    if (raw === undefined) return;
    if (row.codec === 'state') {
        tbSet(ourZone, row.our, raw ? 'inactive' : 'unused');
        return;
    }
    if (row.codec === 'wind') { tbSet(ourZone, row.our, tbWindFromTb(raw)); return; }
    if (row.codec === 'mask') { tbSet(ourZone, row.our, tbSensorMaskFromTb(raw, row.family)); return; }
    if (row.codec === 'single') { tbSet(ourZone, row.our, tbSensorSingleFromTb(raw, row.family)); return; }
    tbSet(ourZone, row.our, raw);
}

// ---------------------------------------------------------------------------
// Export: our backup slot -> a Touch BuCo document
// ---------------------------------------------------------------------------

function tbExportZone(ourZone, index, files, ctx) {
    const tbZone = tbZoneDefault(index);
    const rawName = tbGet(ourZone, 'zoneName', 'Zone ' + (index + 1));
    const name = tbSanitizeName(rawName, TB_ZONE_NAME_MAX) || ('Zone ' + (index + 1));
    if (name !== String(rawName)) {
        tbReport(ctx.report, 'zones', 'info', 'nameAdjusted', { from: rawName, to: name });
    }
    tbZone.m_ZoneName = ctx.uniqueName(name);
    tbZone.m_Index = index;

    // Product: everything about the end product except the motor type is
    // derived from this one table, exactly as Touch BuCo does it.
    const location = String(tbGet(ourZone, 'productLocation', 'Outside'));
    const productName = String(tbGet(ourZone, 'productName', ''));
    let product = tbProductByName(location, productName);
    if (!product && TB_PRODUCT_ALIASES[productName]) {
        product = tbProductByName(location, TB_PRODUCT_ALIASES[productName]);
        if (product) {
            tbReport(ctx.report, 'zones', 'warn', 'productNoEquivalent',
                { zone: tbZone.m_ZoneName, product: productName, fallback: product.name });
        }
    }
    if (!product) {
        product = TB_PRODUCT_FALLBACK;
        tbReport(ctx.report, 'zones', 'warn', 'productNoEquivalent',
            { zone: tbZone.m_ZoneName, product: productName || location, fallback: product.name });
    }
    tbZone.m_EndprodUsed = product.ep;
    tbZone.m_InsideEndprod = product.loc === 'Inside';
    tbZone.m_VerticalEndprod = product.vert;
    tbZone.m_AngleUsed = product.angle;
    tbZone.m_PositionUsed = product.pos;
    tbZone.m_angleLowLimit = product.lo;
    tbZone.m_angleHighLimit = product.hi;
    tbZone.m_MoCoKeyMode = product.keyMode;
    tbZone.m_ElectricEndprod = String(tbGet(ourZone, 'motorType', 'Standard')) === 'Electronic';

    // Our per-zone Switch Config choice (Run/Tilt Times) tracked the product in
    // every sample of Touch BuCo's own m_MoCoKeyMode, so a value of ours that
    // disagrees with the product default cannot be carried across.
    const switchConfig = tbGet(ourZone, 'switchConfigValue', null);
    if (switchConfig) {
        tbReport(ctx.report, 'zones', 'info', 'switchConfigNotTransferred',
            { zone: tbZone.m_ZoneName, value: switchConfig });
    }

    for (const row of TB_ZONE_FIELDS) tbApplyFieldToTb(row, ourZone, tbZone, ctx, tbZone.m_ZoneName);

    // Sun Delay On/Off may be set in seconds (sun.js); Touch BuCo only knows
    // minutes. The minute fields already hold the value rounded up (sun.js
    // keeps them in step), so only a value that is not a whole minute needs
    // reporting.
    for (const which of ['On', 'Off']) {
        if (String(tbGet(ourZone, 'functions.sunProtection.delay' + which + 'Unit', 'min')) !== 'sec') continue;
        const sec = Number(tbGet(ourZone, 'functions.sunProtection.delay' + which + 'Sec', 0)) || 0;
        if (sec % 60 !== 0) {
            tbReport(ctx.report, 'zones', 'info', 'sunDelaySecondsRounded',
                { zone: tbZone.m_ZoneName, seconds: sec, minutes: Math.ceil(sec / 60) });
        }
    }

    // Block Heat keeps ONE temperature pin plus a UI-only category saying which
    // list it was picked from; Touch BuCo has a separate field per category.
    const bhCategory = String(tbGet(ourZone, 'functions.blockHeat.tempSensorCategory', 'outside'));
    const bhPin = tbGet(ourZone, 'functions.blockHeat.tempSensorPin', null);
    tbZone.m_BlockHeatTemperatureSensorUsed = (bhCategory === 'inside')
        ? 0 : tbSensorSingleToTb(bhPin, 'tempOut', ctx, tbZone.m_ZoneName, 'blockHeat');
    tbZone.m_BlockHeatInsideTempSensUsed = (bhCategory === 'inside')
        ? tbSensorSingleToTb(bhPin, 'tempIn', ctx, tbZone.m_ZoneName, 'blockHeat') : 0;

    // Sun tracking: Touch BuCo has ONE minimum-step field, while we keep a
    // degree step for tilting products and a percent step for the rest.
    // m_SunOnMode is what selects the Sun ON action: 0 = fixed position, 2 = sun
    // tracking (confirmed 2026-12-04: switching every zone to sun tracking in the
    // Demo changed only this field, 0 -> 2; with 0 the Demo sent the fixed
    // position although m_SuntrackingUsed was true). Our My Position / My
    // Position 2 have no known value and stay fixed position (0).
    const tracking = String(tbGet(ourZone, 'functions.sunProtection.activateAction', '')) === 'sunTracking';
    tbZone.m_SunOnMode = tracking ? TB_SUN_ON_MODE_TRACKING : 0;
    tbZone.m_SuntrackingUsed = tracking;
    tbZone.m_SuntrackingMinStep = tbClamp(product.angle
        ? tbGet(ourZone, 'functions.sunProtection.sunTracking.minimumStepDeg', 10)
        : tbGet(ourZone, 'functions.sunProtection.sunTracking.minimumStepPercent', 10), 0, 100);

    const zoneId = tbGet(ourZone, 'zoneId', 0);
    const emptyAngle = product.lo;
    ctx.timerTargets = tbTimerTargets(ourZone, product);
    tbScheduleToTb(tbZone, files['timer.json'], zoneId, 'timer', 'm_timerDays', ctx, tbZone.m_ZoneName, emptyAngle);
    tbScheduleToTb(tbZone, files['lock-timer.json'], zoneId, 'lock', 'm_timerLockDays', ctx, tbZone.m_ZoneName, emptyAngle);
    tbScheduleToTb(tbZone, files['energy-timer.json'], zoneId, 'energy', 'm_timerEnergyDays', ctx, tbZone.m_ZoneName, emptyAngle);
    tbResetToAutoToTb(tbZone, files['reset-to-auto.json'], zoneId, ctx, tbZone.m_ZoneName);

    return tbZone;
}

/**
 * Builds a Touch BuCo configuration file from one backup slot's files.
 *
 * `slotFiles` is the {meta, files} shape lsReadSlotFiles() returns. Returns
 * {text, filename, report} - the caller shows the report, then downloads.
 */
function tbBuildTouchBucoFile(slotFiles) {
    const files = (slotFiles && slotFiles.files) || {};
    const meta = (slotFiles && slotFiles.meta) || {};
    const report = [];
    const usedNames = Object.create(null);
    const ctx = {
        report: report,
        // Truncation can collide ("Kancelar 2.NP vychod" and "... zapad" both
        // become "Kancelar 2.N"), and two identical names on the panel are
        // indistinguishable - so disambiguate and say so.
        uniqueName: function (name) {
            if (!usedNames[name]) { usedNames[name] = 1; return name; }
            let n = usedNames[name] + 1;
            let candidate;
            do {
                const suffix = '~' + n;
                candidate = name.slice(0, TB_ZONE_NAME_MAX - suffix.length) + suffix;
                n++;
            } while (usedNames[candidate]);
            usedNames[name] = n - 1;
            usedNames[candidate] = 1;
            tbReport(report, 'zones', 'warn', 'nameDuplicate', { name: name, renamed: candidate });
            return candidate;
        }
    };

    const container = files['zones.json'];
    if (!container) {
        tbReport(report, 'device', 'warn', 'containerMissing', {});
    }
    for (const needed of ['timer.json', 'lock-timer.json', 'energy-timer.json', 'reset-to-auto.json']) {
        if (!files[needed]) tbReport(report, 'schedules', 'info', 'scheduleFileMissing', { file: needed });
    }

    // Zones in display order, capped at Touch BuCo's 8, and only those the
    // installation actually uses (zoneCount can be lower than the array length).
    const index = (tbGet(container, 'zoneIndex', []) || []).slice()
        .sort((a, b) => (a.order || 0) - (b.order || 0));
    const zoneCount = Math.max(0, Math.min(index.length, Number(tbGet(container, 'zoneCount', index.length)) || 0));
    const active = index.slice(0, zoneCount);

    const exported = [];
    for (const entry of active) {
        const zone = files['zones/' + entry.zoneId + '.json'];
        if (!zone) {
            tbReport(report, 'zones', 'warn', 'zoneFileMissing', { zoneId: entry.zoneId });
            continue;
        }
        exported.push(zone);
    }
    if (exported.length > TB_ZONE_COUNT) {
        const dropped = exported.slice(TB_ZONE_COUNT)
            .map(z => tbSanitizeName(tbGet(z, 'zoneName', ''), TB_ZONE_NAME_MAX)).join(', ');
        tbReport(report, 'zones', 'warn', 'zoneLimitExceeded',
            { total: exported.length, max: TB_ZONE_COUNT, dropped: dropped });
    }

    const doc = tbRootDefault();
    const kept = exported.slice(0, TB_ZONE_COUNT);
    for (let i = 0; i < kept.length; i++) doc.zones[i] = tbExportZone(kept[i], i, files, ctx);
    doc.m_NumberOfZones = Math.max(1, kept.length);

    // Location and units come from the container.
    doc.m_Latitude = Math.fround(Number(tbGet(container, 'location.latitude', 0)) || 0);
    doc.m_Longitude = Math.fround(Number(tbGet(container, 'location.longitude', 0)) || 0);
    doc.m_AutoUnitsUsed = !!tbGet(container, 'localeSettings.autoUnits', true);
    doc.m_SpeedUnitUsed = ({ ms: 0, kmh: 1, mph: 2 })[String(tbGet(container, 'localeSettings.windSpeedUnit', 'ms'))] || 0;
    doc.m_TempUnitUsed = String(tbGet(container, 'localeSettings.temperatureUnit', 'c')) === 'f' ? 1 : 0;
    doc.m_LengthUnitUsed = String(tbGet(container, 'localeSettings.lengthUnit', 'mm')) === 'inch' ? 1 : 0;

    // Sensors: the RS485 SensorBus is the only source with a Touch BuCo
    // counterpart, and the OSB extension is not supported there at all.
    const rs485 = files['rs485.json'];
    if (rs485) {
        doc.m_OutsideSensBoxUsed = tbOutsideStationToTb(tbGet(rs485, 'outsideProduct', null));
        const osb = tbGet(rs485, 'osbSensors', {}) || {};
        let sunMask = 0;
        for (let i = 0; i < 8; i++) if (osb['sun' + (i + 1)]) sunMask |= (1 << i);
        doc.m_SunSensEna = sunMask;
        let rest = 0;
        if (osb.wind1) rest |= 1;
        if (osb.wind2) rest |= 2;
        if (osb.windDir) rest |= 4;
        if (osb.rain) rest |= 8;
        if (osb.tempOut) rest |= 16;
        doc.m_RestSensorEna = rest;
        if (tbGet(rs485, 'osbExtension', false)) {
            tbReport(report, 'sensors', 'warn', 'osbExtensionUnsupported', {});
        }

        const names = tbGet(rs485, 'names', {}) || {};
        doc.AliasSensors = TB_ALIAS_SLOT_KEYS.map((key, slot) => {
            // An absent entry means "no custom name" and keeps Touch BuCo's own
            // default; an entry that IS present is used as-is, empty string
            // included - Touch BuCo allows a blank sensor name.
            if (!Object.prototype.hasOwnProperty.call(names, key)) return TB_ALIAS_SENSOR_DEFAULTS[slot];
            const custom = String(names[key]);
            const clean = tbSanitizeName(custom, TB_ZONE_NAME_MAX);
            if (clean !== custom) {
                tbReport(report, 'sensors', 'info', 'sensorNameAdjusted', { from: custom, to: clean });
            }
            return clean;
        });
    } else {
        tbReport(report, 'sensors', 'info', 'rs485FileMissing', {});
    }

    const areas = tbGet(container, 'areas', []) || [];
    if (areas.length > 0) {
        tbReport(report, 'unsupported', 'info', 'areasDropped', { count: areas.length });
    }
    // Our Wind Direction sub-trigger (functions.wind.windDir*) is not mapped to
    // Touch BuCo's m_WindDir* fields yet - their semantics are unverified.
    const windDirZones = kept.filter(z => tbGet(z, 'functions.wind.windDirEnabled', false))
        .map(z => tbSanitizeName(tbGet(z, 'zoneName', ''), TB_ZONE_NAME_MAX));
    if (windDirZones.length > 0) {
        tbReport(report, 'unsupported', 'info', 'windDirectionNotExported', { zones: windDirZones.join(', ') });
    }
    if (files['hardware.json']) {
        const configured = (tbGet(files['hardware.json'], 'io', []) || [])
            .filter(p => p && p.type && p.type !== 'unused').length;
        if (configured > 0) {
            tbReport(report, 'unsupported', 'info', 'hardwarePinsDropped', { count: configured });
        }
    }

    return {
        text: tbStringify(doc),
        // The caller may replace it with a name the user typed (load-save.js).
        filename: tbDefaultFileName(meta.name, new Date()),
        report: report
    };
}

// ---------------------------------------------------------------------------
// Import: a Touch BuCo document -> our backup file set
// ---------------------------------------------------------------------------

/** Cheap content-based recognition; the file has no extension to go by. */
function tbLooksLikeTouchBuco(doc) {
    return !!doc && typeof doc === 'object' &&
        typeof doc.m_configVersion === 'number' &&
        Array.isArray(doc.zones) && doc.zones.length === TB_ZONE_COUNT;
}

function tbImportZone(tbZone, order, zoneId, report) {
    const zone = {
        order: order,
        zoneId: zoneId,
        zoneName: String(tbGet(tbZone, 'm_ZoneName', 'Zone ' + order)),
        motorType: tbGet(tbZone, 'm_ElectricEndprod', false) ? 'Electronic' : 'Standard',
        functions: {}
    };

    const product = tbProductByEndprod(tbGet(tbZone, 'm_EndprodUsed', 8), tbGet(tbZone, 'm_InsideEndprod', false));
    if (product) {
        zone.productLocation = product.loc;
        zone.productName = product.name;
        zone.productIcon = product.icon;
        zone.angleEndLimitMin = product.lo;
        zone.angleEndLimitMax = product.hi;
    } else {
        zone.productLocation = 'Outside';
        zone.productName = TB_PRODUCT_FALLBACK.name;
        zone.productIcon = TB_PRODUCT_FALLBACK.icon;
        tbReport(report, 'zones', 'warn', 'productUnknownOnImport',
            { zone: zone.zoneName, value: tbGet(tbZone, 'm_EndprodUsed', 8) });
    }

    for (const row of TB_ZONE_FIELDS) tbApplyFieldFromTb(row, tbZone, zone);

    // Keep the UI's own mirror of the wind enable in step with `state`.
    tbSet(zone, 'functions.wind.windEnabled', !!tbGet(tbZone, 'm_WindEnabled', false));
    // Rain/Snow and Frost/Ice share one priority slot; its state is derived.
    const sfir = zone.functions.snowFrostIceRain || {};
    sfir.iceEnabled = !sfir.frostEnabled;
    zone.functions.snowFrostIceRain = sfir;
    sfir.state = (sfir.rainEnabled || sfir.snowEnabled || sfir.frostIceEnabled) ? 'inactive' : 'unused';

    // Block Heat's temperature sensor: whichever of the two fields is set wins,
    // and that also tells us which category the picker should show.
    const bhInside = Number(tbGet(tbZone, 'm_BlockHeatInsideTempSensUsed', 0));
    if (bhInside) {
        tbSet(zone, 'functions.blockHeat.tempSensorCategory', 'inside');
        tbSet(zone, 'functions.blockHeat.tempSensorPin', tbSensorSingleFromTb(bhInside, 'tempIn'));
    } else {
        tbSet(zone, 'functions.blockHeat.tempSensorCategory', 'outside');
        tbSet(zone, 'functions.blockHeat.tempSensorPin',
            tbSensorSingleFromTb(tbGet(tbZone, 'm_BlockHeatTemperatureSensorUsed', 0), 'tempOut'));
    }

    // Sun tracking: one Touch BuCo step value feeds whichever of our two the
    // product actually uses.
    const step = tbClamp(tbGet(tbZone, 'm_SuntrackingMinStep', 10), 0, 100);
    tbSet(zone, 'functions.sunProtection.sunTracking.' +
        ((product && product.angle) ? 'minimumStepDeg' : 'minimumStepPercent'), step);
    // Both actions are always written, or app.js would take a Sun ON at 0 % /
    // 0 degrees for one nobody has set and replace it with its own default.
    tbSet(zone, 'functions.sunProtection.activateAction',
        Number(tbGet(tbZone, 'm_SunOnMode', 0)) === TB_SUN_ON_MODE_TRACKING ? 'sunTracking' : 'position');
    tbSet(zone, 'functions.sunProtection.deactivateAction', 'noAction');

    return zone;
}

/**
 * Parses a Touch BuCo file into the file set our backup import expects.
 * Returns {files, name, report}; throws an Error with a `code` property the
 * caller turns into a translated message.
 */
function tbParseTouchBucoFile(text) {
    let doc;
    try {
        doc = JSON.parse(text);
    } catch (err) {
        const e = new Error('not JSON'); e.code = 'notJson'; throw e;
    }
    if (doc && doc.format === 'buco-backup') {
        const e = new Error('buco backup'); e.code = 'isBucoBackup'; throw e;
    }
    if (!tbLooksLikeTouchBuco(doc)) {
        const e = new Error('not a Touch BuCo file'); e.code = 'notTouchBuco'; throw e;
    }
    if (Number(doc.m_configVersion) > 2) {
        const e = new Error('newer version'); e.code = 'newerVersion'; throw e;
    }

    const report = [];
    const zoneCount = Math.max(1, Math.min(TB_ZONE_COUNT, Number(doc.m_NumberOfZones) || 1));
    const files = {};
    const zoneIndex = [];
    const timer = { zones: {} };
    const lockTimer = { zones: {} };
    const energyTimer = { zones: {} };
    const resetToAuto = { zones: {} };

    for (let i = 0; i < zoneCount; i++) {
        const order = i + 1;
        // Touch BuCo has at most 8 zones, so this never reaches 40 (0x28, the
        // Error zone - see zoneIdForOrder() in app.js); kept local because this
        // module is pure and must not depend on app.js.
        const zoneId = order + 31;
        const zone = tbImportZone(doc.zones[i], order, zoneId, report);
        files['zones/' + zoneId + '.json'] = zone;
        zoneIndex.push({ zoneId: zoneId, order: order });

        timer.zones[zoneId] = tbScheduleFromTb(doc.zones[i], 'timer', 'm_timerDays');
        lockTimer.zones[zoneId] = tbScheduleFromTb(doc.zones[i], 'lock', 'm_timerLockDays');
        energyTimer.zones[zoneId] = tbScheduleFromTb(doc.zones[i], 'energy', 'm_timerEnergyDays');
        resetToAuto.zones[zoneId] = tbResetToAutoFromTb(doc.zones[i]);
    }

    files['zones.json'] = {
        welcomeSeen: true,
        zoneCount: zoneCount,
        zoneIndex: zoneIndex,
        // Touch BuCo has no Areas at all - seed the standard "All Zones" entry
        // the same way a fresh device does.
        areas: [{ order: 1, zoneIds: [0], name: 'All Zones', visibleInControl: true }],
        zoneProperties: [],
        nextZonePropertyId: 1,
        location: {
            latitude: Number(doc.m_Latitude) || 0,
            longitude: Number(doc.m_Longitude) || 0
        },
        localeSettings: {
            autoUnits: !!doc.m_AutoUnitsUsed,
            windSpeedUnit: ['ms', 'kmh', 'mph'][Number(doc.m_SpeedUnitUsed) || 0] || 'ms',
            temperatureUnit: Number(doc.m_TempUnitUsed) === 1 ? 'f' : 'c',
            lengthUnit: Number(doc.m_LengthUnitUsed) === 1 ? 'inch' : 'mm'
        }
    };
    files['timer.json'] = timer;
    files['lock-timer.json'] = lockTimer;
    files['energy-timer.json'] = energyTimer;
    files['reset-to-auto.json'] = resetToAuto;

    // RS485 SensorBus, rebuilt from the station type and the two enable masks.
    const station = tbOutsideStationFromTb(doc.m_OutsideSensBoxUsed);
    const sunEna = Number(doc.m_SunSensEna) || 0;
    const rest = Number(doc.m_RestSensorEna) || 0;
    const osbSensors = {};
    for (let i = 0; i < 8; i++) osbSensors['sun' + (i + 1)] = !!((sunEna >> i) & 1);
    osbSensors.wind1 = !!(rest & 1);
    osbSensors.wind2 = !!(rest & 2);
    osbSensors.windDir = !!(rest & 4);
    osbSensors.rain = !!(rest & 8);
    osbSensors.tempOut = !!(rest & 16);

    const names = {};
    const aliases = Array.isArray(doc.AliasSensors) ? doc.AliasSensors : [];
    for (let slot = 0; slot < TB_ALIAS_SLOT_KEYS.length; slot++) {
        const alias = aliases[slot];
        // Anything other than Touch BuCo's own default is a name the installer
        // chose - including a deliberately blank one.
        if (typeof alias === 'string' && alias !== TB_ALIAS_SENSOR_DEFAULTS[slot]) {
            names[TB_ALIAS_SLOT_KEYS[slot]] = alias;
        }
    }
    files['rs485.json'] = {
        master: true,
        outsideProduct: station,
        osbExtension: false,
        osbSensors: osbSensors,
        osbExtSensors: {},
        insideBox1: false,
        insideBox2: false,
        isb1Temp: { temp1: false, temp2: false },
        isb2Temp: { temp1: false, temp2: false },
        names: names
    };

    tbReport(report, 'zones', 'info', 'zonesImported', { count: zoneCount });
    if (Number(doc.m_WindDirSensType) !== 32 || aliases[10]) {
        // Wind direction exists on both sides now (our Wind Direction
        // sub-trigger), but Touch BuCo's m_WindDir* fields are not mapped yet.
        tbReport(report, 'unsupported', 'info', 'windDirectionDropped', {});
    }
    for (let i = 0; i < zoneCount; i++) {
        if (tbGet(doc.zones[i], 'm_MoCoInputLink', 0)) {
            tbReport(report, 'unsupported', 'info', 'switchConfigNotStored',
                { zone: tbGet(doc.zones[i], 'm_ZoneName', ''), value: tbGet(doc.zones[i], 'm_MoCoInputLink', 0) });
        }
    }

    return { files: files, name: tbSanitizeName(doc.m_BuCoName || 'Touch BuCo', 20), report: report };
}

// Node (scripts/check_touch_buco.mjs) - a no-op in the browser.
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        tbFormatNumber, tbStringify, tbZoneDefault, tbRootDefault, tbEmptyDay,
        tbGet, tbSet, tbClamp, tbTimeToTb, tbTimeFromTb, tbWindToTb, tbWindFromTb,
        tbSanitizeName, tbSanitizeFileName, tbDefaultFileName, TB_FILE_NAME_MAX, tbReport,
        tbProductByName, tbProductByEndprod,
        tbSensorMaskToTb, tbSensorMaskFromTb, tbSensorSingleToTb, tbSensorSingleFromTb,
        tbOutsideStationToTb, tbOutsideStationFromTb,
        tbSlotToTb, tbSlotFromTb, tbScheduleToTb, tbScheduleFromTb,
        tbResetToAutoToTb, tbResetToAutoFromTb, tbEnumKey,
        tbBuildTouchBucoFile, tbParseTouchBucoFile, tbLooksLikeTouchBuco,
        TB_ZONE_FIELDS, TB_ZONE_GROUPED_KEYS,
        TB_TIMER_SLOT_DEFAULT, TB_ZONE_SCALAR_DEFAULT, TB_ROOT_DEFAULT,
        TB_ALIAS_SENSOR_DEFAULTS, TB_ALIAS_SLOT_KEYS, TB_SCHEDULE_FAMILIES,
        TB_PRODUCTS, TB_PRODUCT_ALIASES, TB_PRODUCT_FALLBACK, TB_SENSOR_FAMILIES, TB_OUTSIDE_STATIONS,
        TB_DAY_KEYS, TB_TIME_MODES, TB_TIMER_MODES, TB_LOCK_MODES, TB_ENERGY_MODES,
        TB_LOCK_ACTIONS, TB_REPORT_GROUPS,
        TB_ZONE_KEY_COUNT, TB_ROOT_KEY_COUNT, TB_ZONE_COUNT,
        TB_SLOTS_PER_DAY, TB_ZONE_NAME_MAX
    };
}
