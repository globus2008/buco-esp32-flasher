/**
 * Building model - where is the building and where is north?
 * Revit and Archicad leave TrueNorth at zero and put the rotation into the
 * placement of the site, so the geometry already lies in site axes. When the
 * site origin is a S-JTSK position (CZ/SK surveying grid), both the position
 * and the grid's deviation from true north follow from it.
 */
const { sin, cos, tan, atan, atan2, asin, sqrt, exp, log, hypot, PI } = Math;
const deg = 180 / PI;

/** S-JTSK (positive Y, X in metres) -> [lat, lon] in degrees (WGS 84, as maps use), good to a few metres. */
export function jtskToGeo(Y, X) {
    const e = 0.081696831215303, n = 0.97992470462083, ku = 12310230.12797036, sUQ = 0.863499969506341, cUQ = 0.504348889819882;
    const sVQ = 0.420215144586493, cVQ = 0.907424504992097, al = 1.000597498371542, k = 1.003419163966575;
    const ro = hypot(X, Y), D = 2 * atan(Y / (ro + X)) / n, S = 2 * atan(exp(log(ku / ro) / n)) - PI / 2;
    const sU = sUQ * sin(S) - cUQ * cos(S) * cos(D), cU = sqrt(1 - sU * sU);
    const sDV = sin(D) * cos(S) / cU, cDV = sqrt(1 - sDV * sDV);
    const lon = 2 * atan((sVQ * cDV - cVQ * sDV) / (1 + cVQ * cDV + sVQ * sDV)) / al;
    const t = exp(2 / al * log((1 + sU) / cU / k));
    let p = (t - 1) / (t + 1);
    for (let i = 0; i < 8; i++) { const q = t * exp(e * log((1 + e * p) / (1 - e * p))); p = (q - 1) / (q + 1); }
    return toWgs(asin(p), lon);
}

/** Bessel ellipsoid -> WGS 84; without it everything lies about 100 m to the side. */
function toWgs(B, L) {
    const H = 250, a = 6377397.15508, e2 = 0.006674372230614, ro = a / sqrt(1 - e2 * sin(B) ** 2), sec = PI / 648000;
    const x = (ro + H) * cos(B) * cos(L), y = (ro + H) * cos(B) * sin(L), z = ((1 - e2) * ro + H) * sin(B);
    const wx = -4.99821 * sec, wy = -1.58676 * sec, wz = -5.2611 * sec, m = 1 + 3.543e-6;
    const X = 570.69 + m * (x + wz * y - wy * z), Y = 85.69 + m * (y - wz * x + wx * z), Z = 462.84 + m * (z + wy * x - wx * y);
    const A = 6378137, E2 = 0.00669437999014, r = hypot(X, Y);
    let lat = atan2(Z, r * (1 - E2));
    for (let i = 0; i < 4; i++) lat = atan2(Z + E2 * A / sqrt(1 - E2 * sin(lat) ** 2) * sin(lat), r);
    return [lat * deg, atan2(Y, X) * deg];
}

/** Azimuth of the grid's +Y axis against true north, degrees. */
export function jtskNorth(Y, X) {
    const [a, b] = jtskToGeo(Y, X), [c, d] = jtskToGeo(Y, X - 200);
    return atan2((d - b) * cos(a / deg), c - a) * deg;
}

const inJtsk = (Y, X) => Y > 159000 && Y < 905000 && X > 935000 && X < 1335000;
// Positions Revit fills in when nobody sets one.
const DEFAULTS = [[42.2, 42.5, -71.3, -70.9], [0, 0, 0, 0], [51.4, 51.6, -0.2, 0.1]];

/** -> { lat, lon, north (azimuth of model +Y), source, sure: { place, north } } */
export function locate(meta) {
    const o = meta.site ? meta.site.origin : [0, 0];
    const tn = meta.trueNorth ? atan2(meta.trueNorth[0], meta.trueNorth[1]) * deg : 0;
    for (const s of [meta.scale, 1]) {
        const x = Math.abs(o[0] * s), y = Math.abs(o[1] * s);
        if (inJtsk(x, y)) { const [lat, lon] = jtskToGeo(x, y); return { lat, lon, north: jtskNorth(x, y), source: 'S-JTSK', sure: { place: true, north: true } }; }
        // X and Y typed the wrong way round: the place is right, the direction of the axes is not known.
        if (inJtsk(y, x)) { const [lat, lon] = jtskToGeo(y, x); return { lat, lon, north: jtskNorth(y, x), source: 'S-JTSK, axes swapped', sure: { place: true, north: false } }; }
    }
    const bad = meta.lat == null || DEFAULTS.some(([a, b, c, d]) => meta.lat >= a && meta.lat <= b && meta.lon >= c && meta.lon <= d);
    return { lat: bad ? null : meta.lat, lon: bad ? null : meta.lon, north: -tn, source: bad ? 'none' : 'IfcSite', sure: { place: false, north: false } };
}

/** NOAA sun position: true azimuth and elevation in degrees; minutes in UTC, day 1-366. */
export function sunAt(lat, lon, day, minUtc) {
    const g = 2 * PI / 365 * (day - 1 + (minUtc / 60 - 12) / 24);
    const eq = 229.18 * (0.000075 + 0.001868 * cos(g) - 0.032077 * sin(g) - 0.014615 * cos(2 * g) - 0.040849 * sin(2 * g));
    const de = 0.006918 - 0.399912 * cos(g) + 0.070257 * sin(g) - 0.006758 * cos(2 * g) + 0.000907 * sin(2 * g) - 0.002697 * cos(3 * g) + 0.00148 * sin(3 * g);
    const h = ((minUtc + eq + 4 * lon) / 4 - 180) / deg, la = lat / deg;
    const el = asin(sin(la) * sin(de) + cos(la) * cos(de) * cos(h));
    const az = atan2(-sin(h) * cos(de), cos(la) * sin(de) - sin(la) * cos(de) * cos(h));
    return [((az * deg) + 360) % 360, el * deg];
}

/** Position of a point of the model (local metres): offset from the site origin, turned to true north. */
export function geoOf(meta, geo, x, y, north = geo.north) {
    if (geo.lat === null) return null;
    const o = meta.site ? meta.site.origin : [0, 0, 0], C = meta.coordination;
    const dx = x - (o[0] * meta.scale + C[12]), dy = y - (o[1] * meta.scale - C[14]), a = north / deg;
    const e = dx * cos(a) + dy * sin(a), n = dy * cos(a) - dx * sin(a);
    return [geo.lat + n / 111200, geo.lon + e / (111320 * cos(geo.lat / deg))];
}
