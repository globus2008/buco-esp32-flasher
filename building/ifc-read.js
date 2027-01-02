/**
 * Building model - reads an IFC file with web-ifc and keeps only what window
 * detection and shading need. Runs in a browser worker (no DOM).
 *
 * readIfc(api, WebIFC, bytes, log, progress) -> { meta, elements, positions, index }
 *   meta      schema, unit scale, storeys, site placement chain, geographic position
 *   elements  [{ id, type, name, storey, parent, fills, material, space, parts: [[firstIndex, count, r, g, b, a]] }]
 *   positions Float32Array, metres, Z up, site axes, relative to meta.shift
 *   index     Uint32Array, triangles
 */
const TYPES = ['IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCSLAB', 'IFCROOF', 'IFCWINDOW', 'IFCDOOR', 'IFCCURTAINWALL',
    'IFCPLATE', 'IFCMEMBER', 'IFCOPENINGELEMENT', 'IFCCOLUMN', 'IFCBEAM', 'IFCCOVERING', 'IFCBUILDINGELEMENTPROXY',
    // Only to tell what is behind a window (rooms.js):
    'IFCSPACE', 'IFCSTAIR', 'IFCSTAIRFLIGHT', 'IFCFLOWTERMINAL', 'IFCSANITARYTERMINAL'];
const v = (x) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
const all = (ids) => Array.from({ length: ids.size() }, (_, i) => ids.get(i));

/**
 * Removes every IfcRelVoidsElement from the file (blanked in place) and
 * returns [host, opening] pairs. Cutting openings out of walls and slabs is by
 * far the slowest part of reading a building; the ray test looks the openings
 * up instead (shade.js).
 */
export function takeVoids(bytes) {
    const key = new TextEncoder().encode('IFCRELVOIDSELEMENT');
    const out = [];
    for (let i = bytes.indexOf(35); i >= 0;) { // '#' starts a line
        let p = i + 1;
        while (bytes[p] !== 61 && bytes[p] !== 10 && p < bytes.length) p++; // '='
        p++;
        while (bytes[p] === 32) p++;
        let k = 0;
        while (k < key.length && bytes[p + k] === key[k]) k++;
        const end = bytes.indexOf(10, p);
        if (k === key.length) {
            const refs = String.fromCharCode(...bytes.subarray(p, end)).match(/#\d+/g).map((x) => +x.slice(1));
            out.push(refs.slice(-2));
            bytes.fill(32, i, end);
        }
        if (end < 0) break;
        i = end + 1;
        while (i < bytes.length && bytes[i] !== 35) { const n = bytes.indexOf(10, i); if (n < 0) return out; i = n + 1; }
        if (i >= bytes.length) break;
    }
    return out;
}

export function readIfc(api, WebIFC, bytes, log = () => {}, progress = () => {}) {
    const t0 = Date.now();
    const voids = takeVoids(bytes);
    log(`${voids.length} openings, ${Date.now() - t0} ms`);
    const m = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: true, CIRCLE_SEGMENTS: 8 });
    if (m < 0) throw new Error('open failed');
    log(`open ${Date.now() - t0} ms, heap ${(api.wasmModule.HEAPU8.length / 1048576) | 0} MB`);
    const line = (id) => api.GetLine(m, id);
    const linesOf = (name) => (WebIFC[name] ? all(api.GetLineIDsWithType(m, WebIFC[name])) : []);

    const elements = [];
    const byId = new Map();
    const typeIds = [];
    for (const type of TYPES) {
        if (!WebIFC[type]) continue;
        const ids = linesOf(type);
        if (ids.length) typeIds.push(WebIFC[type]);
        for (const id of ids) {
            if (byId.has(id)) continue;
            const e = { id, type: type.slice(3), name: v(line(id).Name) || '', parts: [] };
            elements.push(e);
            byId.set(id, e);
        }
    }
    log(`elements ${elements.length}, ${Date.now() - t0} ms`);

    // --- relations ---
    for (const r of linesOf('IFCRELCONTAINEDINSPATIALSTRUCTURE').map(line)) {
        for (const o of r.RelatedElements) { const e = byId.get(v(o)); if (e) e.storey = v(r.RelatingStructure); }
    }
    for (const r of linesOf('IFCRELAGGREGATES').map(line)) {
        for (const o of r.RelatedObjects) { const e = byId.get(v(o)); if (e) e.parent = v(r.RelatingObject); }
    }
    for (const [host, opening] of voids) { const e = byId.get(opening); if (e) e.host = host; }
    for (const r of linesOf('IFCRELFILLSELEMENT').map(line)) {
        const o = byId.get(v(r.RelatingOpeningElement)); const w = byId.get(v(r.RelatedBuildingElement));
        if (o) o.filledBy = v(r.RelatedBuildingElement);
        if (w) w.fills = v(r.RelatingOpeningElement);
    }
    const sanitary = new Set(linesOf('IFCSANITARYTERMINALTYPE'));
    for (const r of linesOf('IFCRELDEFINESBYTYPE').map(line)) if (sanitary.has(v(r.RelatingType))) {
        const n = v(line(v(r.RelatingType)).Name) || '';
        for (const o of r.RelatedObjects) { const e = byId.get(v(o)); if (e) { e.sanitary = true; e.typeName = n; } }
    }
    // --- material names (all layers, joined) ---
    const matName = new Map();
    const nameOf = (id) => {
        if (matName.has(id)) return matName.get(id);
        matName.set(id, '');
        const l = line(id);
        const sub = [].concat(l.Materials || [], l.MaterialLayers || [], l.ForLayerSet || [], l.Material || [],
            l.MaterialConstituents || [], l.ForProfileSet || [], l.MaterialProfiles || []);
        const s = sub.length ? sub.filter(Boolean).map((x) => nameOf(v(x))).join('|') : (v(l.Name) || '');
        matName.set(id, s);
        return s;
    };
    for (const r of linesOf('IFCRELASSOCIATESMATERIAL').map(line)) {
        const objs = (r.RelatedObjects || []).map((o) => byId.get(v(o))).filter(Boolean);
        if (objs.length && r.RelatingMaterial) { const n = nameOf(v(r.RelatingMaterial)); objs.forEach((e) => { e.material = n; }); }
    }
    log(`relations ${Date.now() - t0} ms`);

    // --- site and storeys ---
    const unit = linesOf('IFCSIUNIT').map(line).find((u) => v(u.UnitType) === 'LENGTHUNIT');
    const scale = unit && v(unit.Prefix) === 'MILLI' ? 0.001 : 1;
    const storeys = linesOf('IFCBUILDINGSTOREY').map((id) => { const s = line(id); return { id, name: v(s.Name) || '', z: (v(s.Elevation) || 0) * scale }; });
    const dir = (id) => (id ? line(v(id)).DirectionRatios.map(v) : null);
    const placement = (id) => {
        const p = line(id); const a = line(v(p.RelativePlacement));
        return { origin: line(v(a.Location)).Coordinates.map(v), ref: dir(a.RefDirection) || [1, 0, 0], parent: p.PlacementRelTo ? v(p.PlacementRelTo) : null };
    };
    // The real site is the one that carries a position; Revit also exports
    // site furniture as IfcSite.
    const sites = linesOf('IFCSITE').map(line);
    const site = sites.find((s) => s.RefLatitude) || sites[0] || {};
    const dms = (a) => (a ? [].concat(v(a)).map(v).reduce((s, x, i) => s + x / [1, 60, 3600, 3.6e9][i], 0) : null);
    const north = linesOf('IFCGEOMETRICREPRESENTATIONCONTEXT').map(line).filter((c) => c.TrueNorth).map((c) => dir(c.TrueNorth))[0] || null;
    const meta = {
        schema: api.GetModelSchema(m), scale, storeys, trueNorth: north,
        site: site.ObjectPlacement ? placement(v(site.ObjectPlacement)) : null,
        lat: dms(site.RefLatitude), lon: dms(site.RefLongitude),
        mapConversion: linesOf('IFCMAPCONVERSION').length,
        spaces: linesOf('IFCSPACE').map((id) => { const s = line(id); return { id, name: v(s.Name), use: v(s.LongName) }; }),
    };

    // --- geometry ---
    let pos = new Float32Array(3e6), np = 0, idx = new Uint32Array(3e6), ni = 0;
    const grow = (a, n) => { if (n <= a.length) return a; const b = new a.constructor(Math.max(n, a.length * 2)); b.set(a); return b; };
    let bad = 0;
    const onMesh = (mesh) => {
        const e = byId.get(mesh.expressID);
        if (!e) return;
        const gs = mesh.geometries;
        for (let g = 0; g < gs.size(); g++) {
            const pg = gs.get(g);
            const geo = api.GetGeometry(m, pg.geometryExpressID);
            const vb = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
            const ib = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize());
            const M = pg.flatTransformation;
            const n = vb.length / 6;
            pos = grow(pos, np + n * 3); idx = grow(idx, ni + ib.length);
            const base = np / 3;
            for (let i = 0; i < n; i++) {
                const x = vb[i * 6], y = vb[i * 6 + 1], z = vb[i * 6 + 2];
                // web-ifc is Y up; back to IFC axes (X, -Z, Y)
                const X = M[0] * x + M[4] * y + M[8] * z + M[12], Y = M[1] * x + M[5] * y + M[9] * z + M[13], Z = M[2] * x + M[6] * y + M[10] * z + M[14];
                pos[np++] = X; pos[np++] = -Z; pos[np++] = Y;
                if (!Number.isFinite(X + Y + Z)) bad++;
            }
            const first = ni;
            for (let i = 0; i < ib.length; i++) idx[ni++] = ib[i] + base;
            const c = pg.color;
            e.parts.push([first, ib.length, +c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2), +c.w.toFixed(2)]);
            geo.delete();
        }
    };
    const slow = [];
    let done = 0, told = 0;
    for (const type of typeIds) {
        const t = Date.now(), n0 = ni;
        for (const id of all(api.GetLineIDsWithType(m, type))) {
            const t1 = performance.now();
            api.StreamMeshes(m, [id], onMesh);
            const d = performance.now() - t1;
            if (++done - told > elements.length / 50) { told = done; progress(done / elements.length); }
            if (d > 300) slow.push([d | 0, id, byId.get(id).name]);
        }
        log(`  ${api.GetNameFromTypeCode(type)} ${Date.now() - t} ms, ${(ni - n0) / 3 | 0} triangles`);
    }
    slow.sort((x, y) => y[0] - x[0]).slice(0, 5).forEach((x) => log('  slow: ' + x.join(' ')));
    meta.coordination = Array.from(api.GetCoordinationMatrix(m));
    meta.badVertices = bad;
    meta.heapMB = (api.wasmModule.HEAPU8.length / 1048576) | 0;
    meta.ms = Date.now() - t0;
    log(`geometry ${meta.ms} ms, ${ni / 3 | 0} triangles, heap ${meta.heapMB} MB`);
    api.CloseModel(m);
    return { meta, elements, positions: pos.slice(0, np), index: idx.slice(0, ni) };
}
