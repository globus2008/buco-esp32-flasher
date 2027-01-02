/**
 * Building model - a small OpenStreetMap with the outline of the building on
 * it, to confirm position and north. Tiles are requested only after show().
 *   state = { at: [lat, lon] | null, north }   changed by dragging the outline
 */
const TILE = 256, MAX = 19;
const project = ([lat, lon], z) => { const s = TILE * 2 ** z, r = lat * Math.PI / 180; return [(lon + 180) / 360 * s, (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * s]; };
const unproject = ([x, y], z) => { const s = TILE * 2 ** z; return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / s))) * 180 / Math.PI, x / s * 360 - 180]; };

/** Plan of the shell as a picture: { canvas, size: metres } centred on `centre`. */
function outline(shell, centre) {
    const { points: P, tris: T } = shell;
    let r = 5;
    const use = [], walls = [];
    for (let i = 0; i < T.length; i += 3) {
        const q = [0, 1, 2].map((k) => [P[T[i + k] * 3] - centre[0], P[T[i + k] * 3 + 1] - centre[1]]);
        const area = ((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1])) / 2;
        // The same turn for all, or the top and the bottom of a slab cancel each other.
        if (area < 0) q.reverse();
        if (Math.abs(area) > 0.02) use.push(q); else walls.push(q);
    }
    // A few parts reaching far beyond the building do not set the size.
    const far = use.map((q) => Math.max(...q.map((p) => Math.hypot(p[0], p[1])))).sort((a, b) => a - b);
    r = Math.max(5, far[Math.floor(far.length * 0.97)] || 5) * 1.05;
    const px = 900, c = document.createElement('canvas'), g = c.getContext('2d'), k = px / 2 / r;
    c.width = c.height = px;
    g.fillStyle = g.strokeStyle = '#2563eb';
    g.beginPath();
    for (const q of use) { if (q.some((p) => Math.hypot(p[0], p[1]) > r * 1.2)) continue; q.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](px / 2 + p[0] * k, px / 2 - p[1] * k)); g.closePath(); }
    g.globalAlpha = 0.25;
    g.fill('nonzero');
    g.globalAlpha = 0.9;
    g.lineWidth = 1.5;
    g.beginPath();
    for (const q of walls) q.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](px / 2 + p[0] * k, px / 2 - p[1] * k));
    g.stroke();
    return { canvas: c, size: 2 * r };
}

export function createMap(shell, centre, state, onChange) {
    const el = document.createElement('div');
    el.className = 'bld-map';
    el.innerHTML = '<div class="bld-tiles"></div><div class="bld-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></div>';
    const tiles = el.firstElementChild, { canvas, size } = outline(shell, centre);
    canvas.className = 'bld-foot';
    el.insertBefore(canvas, el.lastElementChild);
    let z = state.at ? (size < 60 ? 19 : 18) : 5, mid = state.at ? [...state.at] : [49, 15], on = false;
    const have = new Map();

    function draw() {
        const w = el.clientWidth, h = el.clientHeight;
        if (!on || !w) return;
        const [cx, cy] = project(mid, z), x0 = cx - w / 2, y0 = cy - h / 2, n = 2 ** z, want = new Set();
        for (let tx = Math.floor(x0 / TILE); tx * TILE < x0 + w; tx++) for (let ty = Math.floor(y0 / TILE); ty * TILE < y0 + h; ty++) {
            if (ty < 0 || ty >= n) continue;
            const k = `${z}/${((tx % n) + n) % n}/${ty}`;
            want.add(k);
            let img = have.get(k);
            if (!img) { img = new Image(TILE, TILE); img.alt = ''; img.draggable = false; img.src = `https://tile.openstreetmap.org/${k}.png`; have.set(k, img); tiles.appendChild(img); }
            img.style.transform = `translate(${Math.round(tx * TILE - x0)}px,${Math.round(ty * TILE - y0)}px)`;
        }
        for (const [k, img] of have) if (!want.has(k)) { img.remove(); have.delete(k); }
        canvas.hidden = !state.at;
        if (state.at) {
            const [bx, by] = project(state.at, z), mpp = 40075017 * Math.cos(state.at[0] * Math.PI / 180) / (TILE * 2 ** z), s = size / mpp;
            canvas.style.width = canvas.style.height = s + 'px';
            canvas.style.transform = `translate(${bx - x0 - s / 2}px,${by - y0 - s / 2}px) rotate(${state.north}deg)`;
        }
    }
    const zoom = (d, x = el.clientWidth / 2, y = el.clientHeight / 2) => {
        const to = Math.min(MAX, Math.max(3, z + d));
        if (to === z) return;
        const c = project(mid, z), off = [x - el.clientWidth / 2, y - el.clientHeight / 2], p = unproject([c[0] + off[0], c[1] + off[1]], z), q = project(p, to);
        z = to;
        mid = unproject([q[0] - off[0], q[1] - off[1]], z);
        draw();
    };
    let last = 0;
    el.addEventListener('wheel', (e) => { e.preventDefault(); if (e.timeStamp - last < 120) return; last = e.timeStamp; const b = el.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1 : -1, e.clientX - b.left, e.clientY - b.top); }, { passive: false });
    let drag = null;
    el.addEventListener('pointerdown', (e) => { if (e.target.closest('a,button')) return; el.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, foot: e.target === canvas }; });
    el.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const d = [e.clientX - drag.x, e.clientY - drag.y];
        drag.x = e.clientX; drag.y = e.clientY;
        if (drag.foot) { const p = project(state.at, z); state.at = unproject([p[0] + d[0], p[1] + d[1]], z); drag.moved = true; } else { const p = project(mid, z); mid = unproject([p[0] - d[0], p[1] - d[1]], z); }
        draw();
    });
    const end = () => { if (drag && drag.moved) onChange(); drag = null; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    new ResizeObserver(draw).observe(el);
    return {
        el, draw, zoom,
        show() { on = true; draw(); },
        place() { state.at = [...mid]; onChange(); draw(); },
        go(at) { state.at = [...at]; mid = [...at]; z = Math.max(z, 17); draw(); },
    };
}
