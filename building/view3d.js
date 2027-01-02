/** Building model - the 3D view: white shell with edges, windows on top, north arrow. */
import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';

export function createView(onPick, onHouse) {
    const el = document.createElement('div');
    el.className = 'bld-canvas';
    const gl = new THREE.WebGLRenderer({ antialias: true });
    el.appendChild(gl.domElement);
    const cam = new THREE.PerspectiveCamera(40, 1, 0.5, 5000);
    cam.up.set(0, 0, 1);
    const ctl = new OrbitControls(cam, gl.domElement);
    // The wheel zooms to the place under the pointer; the right button or two fingers move the drawing.
    ctl.zoomToCursor = true;
    let scene = null, colours = null, mesh = null, solid = null, arrow = null, home = null, waiting = false, around = null, loose = null, sun = null, reach = 1, mid = null, frames = null;
    const draw = () => { if (scene && !waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; gl.render(scene, cam); }); } };
    ctl.addEventListener('change', draw);
    const fit = () => {
        const w = el.clientWidth, h = el.clientHeight;
        if (!w || !h) return; // the tab is hidden
        gl.setPixelRatio(devicePixelRatio);
        gl.setSize(w, h);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
        draw();
    };
    new ResizeObserver(fit).observe(el);

    function setModel(shell, wins) {
        if (scene) scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0xeef1f5);
        const pos = new THREE.BufferAttribute(shell.points, 3);
        const faces = new THREE.BufferGeometry(), lines = new THREE.BufferGeometry(), panes = new THREE.BufferGeometry();
        faces.setAttribute('position', pos); faces.setIndex(new THREE.BufferAttribute(shell.tris, 1));
        lines.setAttribute('position', pos); lines.setIndex(new THREE.BufferAttribute(shell.edges, 1));
        solid = new THREE.Mesh(faces, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
        scene.add(solid, new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x9aa3af })));
        const p = [], rim = [];
        for (const w of wins) {
            // Drawn on the face of the wall, not deep in the reveal.
            const q = (a, b) => [0, 1, 2].map((k) => w.c[k] + w.u[k] * a * w.width / 2 + w.w[k] * b * w.height / 2 + w.out[k] * (w.reveal + 0.04));
            const [a, b, c, d] = [q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)];
            p.push(...a, ...b, ...c, ...a, ...c, ...d);
            const s = [a, b, c, d].map((v) => v.map((x, k) => x + w.out[k] * 0.02));
            s.forEach((v, i) => rim.push(...v, ...s[(i + 1) % 4]));
        }
        colours = new Float32Array(p.length);
        panes.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(p), 3));
        panes.setAttribute('color', new THREE.BufferAttribute(colours, 3));
        mesh = new THREE.Mesh(panes, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        scene.add(mesh);
        // White rims, only in printed pictures: neighbouring windows can be counted.
        const edge = new THREE.BufferGeometry();
        edge.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(rim), 3));
        frames = new THREE.LineSegments(edge, new THREE.LineBasicMaterial({ color: 0xffffff }));
        frames.visible = false;
        scene.add(frames);
        panes.computeBoundingBox();
        const b = panes.boundingBox, m = b.getCenter(new THREE.Vector3()), size = Math.max(8, b.getSize(new THREE.Vector3()).length());
        arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(m.x, m.y, b.max.z + size * 0.06), size * 0.15, 0x2563eb, size * 0.04, size * 0.025);
        // Always visible, also through the roof.
        for (const o of [arrow.line, arrow.cone]) { o.material.depthTest = false; o.renderOrder = 1; }
        scene.add(arrow);
        cam.near = size / 500; cam.far = size * 30;
        around = new THREE.Group();
        loose = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
        loose.visible = false;
        sun = new THREE.Mesh(new THREE.SphereGeometry(size * 0.025), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
        sun.visible = false;
        scene.add(around, loose, sun);
        reach = size * 0.75; mid = m;
        home = () => { ctl.target.copy(m); cam.position.set(m.x + size * 0.7, m.y - size * 1.25, m.z + size * 0.75); cam.updateProjectionMatrix(); ctl.update(); draw(); };
        home();
        fit();
    }

    let down = null;
    gl.domElement.addEventListener('pointerdown', (e) => { down = e.button ? null : [e.clientX, e.clientY]; });
    gl.domElement.addEventListener('pointerup', (e) => {
        if (!mesh || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
        const r = gl.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam);
        const h = ray.intersectObjects([mesh, solid])[0];
        if (h && h.object === mesh) { onPick(Math.floor(h.faceIndex / 2)); return; }
        // The buildings around are see-through: a window behind them comes first.
        const a = h ? null : ray.intersectObjects(around.children.filter((o) => o.isMesh))[0];
        if (a) onHouse(a.object.userData.id);
    });

    /** Camera of a picture for printing: a frame (facades.js) without perspective, or { from: direction } with the whole building. */
    function camera(f, w, h) {
        const b = mesh.geometry.boundingBox, v = (a) => new THREE.Vector3(...a);
        if (f.from) {
            const c = new THREE.PerspectiveCamera(30, w / h, 1, 2), d = v(f.from).normalize(), m = b.getCenter(new THREE.Vector3());
            c.up.set(0, 0, 1); c.position.copy(m).add(d); c.lookAt(m); c.updateMatrixWorld();
            // As near as all corners allow.
            const inv = c.matrixWorld.clone().invert(), ty = Math.tan(15 * Math.PI / 180), tx = ty * w / h;
            let far = 0, r = 0;
            for (let i = 0; i < 8; i++) { const q = new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z); r = Math.max(r, q.distanceTo(m)); q.applyMatrix4(inv); far = Math.max(far, Math.abs(q.x) / tx + q.z + 1, Math.abs(q.y) / ty + q.z + 1); }
            far *= 1.1;
            c.position.copy(m).addScaledVector(d, far);
            c.near = Math.max(far / 200, far - r * 3); c.far = far + r * 6;
            c.updateProjectionMatrix(); c.updateMatrixWorld();
            return c;
        }
        // Nothing of the building may stand behind the camera unless it is to be cut off.
        solid.geometry.computeBoundingSphere();
        const s = solid.geometry.boundingSphere, t = v(f.toward), R0 = (s ? s.radius : 0) + b.getSize(new THREE.Vector3()).length(), mid0 = s ? s.center.dot(t) : 0, at = f.clip === null ? mid0 + R0 + 5 : f.clip;
        const c = new THREE.OrthographicCamera(f.x0, f.x1, f.y1, f.y0, 0, at - mid0 + R0 + 5);
        c.up.copy(v(f.up)); c.position.copy(t).multiplyScalar(at); c.lookAt(new THREE.Vector3().copy(t).multiplyScalar(at - 1)); c.updateMatrixWorld();
        return c;
    }
    /** Runs job() with the building alone in the scene and puts everything back. */
    function alone(withArrow, job) {
        const hide = [around, loose, sun, ...(withArrow ? [] : [arrow])], was = hide.map((o) => o.visible), old = colours.slice(), bg = scene.background;
        hide.forEach((o) => { o.visible = false; });
        try { return job(); } finally {
            hide.forEach((o, i) => { o.visible = was[i]; });
            frames.visible = false;
            scene.background = bg;
            colours.set(old); mesh.geometry.attributes.color.needsUpdate = true;
            gl.setRenderTarget(null);
            fit();
            gl.render(scene, cam);
        }
    }
    const tint = (colour) => { for (let i = 0; i < colours.length / 18; i++) { const c = colour(i); for (let k = 0; k < 6; k++) colours.set(c, (i * 6 + k) * 3); } mesh.geometry.attributes.color.needsUpdate = true; };

    return {
        el, setModel, home: () => home && home(),
        /** colour(i) -> [r, g, b] of window i */
        paint(colour) { tint(colour); draw(); },
        /** Picture for printing as a data URL. colour(i) -> [r, g, b] as on the screen (sRGB) */
        capture(f, w, h, colour) {
            return alone(!!f.from, () => {
                scene.background = new THREE.Color(0xffffff);
                frames.visible = !f.from;
                tint((i) => { const c = new THREE.Color().setRGB(...colour(i), THREE.SRGBColorSpace); return [c.r, c.g, c.b]; });
                gl.setPixelRatio(1);
                gl.setSize(w, h, false);
                gl.render(scene, camera(f, w, h));
                const c = document.createElement('canvas');
                c.width = w; c.height = h;
                c.getContext('2d').drawImage(gl.domElement, 0, 0);
                return c.toDataURL('image/png');
            });
        },
        /** Visible pixels of every window in a frame. */
        seen(f, w, h) {
            return alone(false, () => {
                const n = new Uint32Array(colours.length / 18), px = new Uint8Array(w * h * 4), target = new THREE.WebGLRenderTarget(w, h), lines = scene.children.find((o) => o.isLineSegments);
                scene.background = new THREE.Color(0, 0, 0);
                // The number of the window instead of its colour; walls are white = no window.
                tint((i) => [((i + 1) >> 16) / 255, (((i + 1) >> 8) & 255) / 255, ((i + 1) & 255) / 255]);
                lines.visible = false;
                try {
                    gl.setRenderTarget(target);
                    gl.render(scene, camera(f, w, h));
                    gl.readRenderTargetPixels(target, 0, 0, w, h, px);
                } finally { lines.visible = true; gl.setRenderTarget(null); target.dispose(); }
                for (let i = 0; i < px.length; i += 4) { const k = (px[i] << 16) + (px[i + 1] << 8) + px[i + 2]; if (k && k <= n.length) n[k - 1]++; }
                return n;
            });
        },
        setNorth(north) { const a = north * Math.PI / 180; arrow.setDirection(new THREE.Vector3(-Math.sin(a), Math.cos(a), 0)); draw(); },
        /** Buildings around: [{ id, ring: [[x, y]], ground, height, use, chosen }] */
        setAround(list) {
            around.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
            around.clear();
            for (const b of list) {
                const g = new THREE.ExtrudeGeometry(new THREE.Shape(b.ring.map(([x, y]) => new THREE.Vector2(x, y))), { depth: b.height, bevelEnabled: false });
                g.translate(0, 0, b.ground);
                around.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: b.chosen ? 0x60a5fa : 0xcbd5e1, transparent: true, opacity: b.use ? 0.5 : 0.15, side: THREE.DoubleSide, depthWrite: false })), new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), new THREE.LineBasicMaterial({ color: b.chosen ? 0x2563eb : 0x94a3b8 })));
            }
            around.children.forEach((o, i) => { o.userData.id = list[i >> 1].id; });
            draw();
        },
        /** Objects standing on the ground, violet while they cast shadow. */
        setLoose(tris, on) { if (tris && loose.geometry.attributes.position?.array !== tris) loose.geometry.setAttribute('position', new THREE.BufferAttribute(tris, 3)); loose.visible = !!on; draw(); },
        /** Direction to the sun in the model, or null. */
        setSun(v) { sun.visible = !!v; if (v) sun.position.set(mid.x + v[0] * reach, mid.y + v[1] * reach, mid.z + v[2] * reach); draw(); },
        zoom(f) { cam.position.sub(ctl.target).multiplyScalar(1 / f).add(ctl.target); ctl.update(); draw(); },
    };
}
