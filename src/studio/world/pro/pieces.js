// Company floor building pieces: floor finishes, walls, glass, chairs, dining sets.
import * as THREE from 'three';
import { rand, tint } from '../../core/env.js';
import { scene } from '../../scene/renderer.js';
import { canvasTex, cyl, fitText, mat, noOutline, put, rbox, toonMat } from '../../scene/blocks.js';
import { metal, woodDark, woodMid } from '../terrace.js';
import { partitionGlass } from '../furniture/server-racks.js';
import { registerWallMat } from '../theme-refs.js';

/* ---------- the company floor (pro plan) ----------
   Rooms along the two outer walls (tall things only there, so nothing hides the floor from the camera), glass or
   half-height walls everywhere else, a floor finish per room. Furniture that people use is placed by the shared code
   (desks, shelf, racks, coffee corner, sofa…); this adds the rest. Moving parts are kept in PRO_FX. */
export const PRO_FX = { stalls: [], plaques: [] };
// Sentai Studio's own mark, a small HQ block (a 24-unit square; fill it 'evenodd': the windows and the door are holes).
export const OFFICE_MARK = 'M7 2h10a3 3 0 0 1 3 3v17H4V5a3 3 0 0 1 3-3zM7.5 6h3v3h-3zM13.5 6h3v3h-3zM7.5 11h3v3h-3zM13.5 11h3v3h-3zM10.2 17h3.6v5h-3.6z';
const frostM = new THREE.MeshStandardMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.55, roughness: 0.6, depthWrite: false });
// planks (hue, lightness), carpet, tiles and concrete for the room floors, drawn once
export function plankTex(h, l, sat = 40) {
  return canvasTex(1024, 768, (g, w, hh) => {
    const rows = 24, rh = hh / rows;
    for (let r = 0; r < rows; r++) {
      let x = -Math.random() * 200;
      while (x < w) {
        const pw = rand(200, 380), ll = l + rand(-6, 5), grd = g.createLinearGradient(x, 0, x + pw, 0);
        grd.addColorStop(0, `hsl(${h}, ${sat}%, ${ll}%)`); grd.addColorStop(1, `hsl(${h - 2}, ${sat - 2}%, ${ll - 4}%)`);
        g.fillStyle = grd; g.fillRect(x, r * rh, pw, rh); g.fillStyle = 'rgba(60,40,20,.32)'; g.fillRect(x, r * rh, 2, rh); x += pw;
      }
      g.fillStyle = 'rgba(60,40,20,.34)'; g.fillRect(0, r * rh, w, 1.5);
    }
    for (let i = 0; i < 1200; i++) { g.fillStyle = `rgba(90,60,30,${rand(0.03, 0.08)})`; g.fillRect(rand(0, w), rand(0, hh), rand(20, 90), 1); }
  });
}
export function speckTex(base, n = 2600, a = 0.07) {
  return canvasTex(256, 256, (g) => { g.fillStyle = base; g.fillRect(0, 0, 256, 256); for (let i = 0; i < n; i++) { g.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); } });
}
export function gridTex(base, line, n, checker = null, lw = 2) {
  return canvasTex(256, 256, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 256, 256); const s = 256 / n;
    if (checker) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if ((i + j) % 2) { g.fillStyle = checker; g.fillRect(i * s, j * s, s, s); }
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(0,0,0,${rand(0.01, 0.04)})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
    g.fillStyle = line; for (let i = 0; i <= n; i++) { g.fillRect(i * s - lw / 2, 0, lw, 256); g.fillRect(0, i * s - lw / 2, 256, lw); }
  });
}
export function floorZone(x0, x1, z0, z1, tex, tile = 0, o = {}) {
  const w = x1 - x0, d = z1 - z0;
  if (tile) { tex = tex.clone(); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(w / tile, d / tile); tex.needsUpdate = true; }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), noOutline(toonMat({ map: tex, roughness: 0.6, ...o })));
  m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, 0.002, (z0 + z1) / 2); m.receiveShadow = true; scene.add(m); return m;
}
// A wall from a to b along x or z. gaps: [from, to] distances from a that stay open (doorways, with a header).
function wallRun(ax, az, bx, bz, gaps, build) {
  const len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bz - az, bx - ax);
  const g = new THREE.Group(); g.position.set(ax, 0, az); g.rotation.y = -ang; scene.add(g);
  let t = 0; const segs = [];
  for (const [g0, g1] of gaps) { segs.push([t, g0]); t = g1; }
  segs.push([t, len]);
  for (const [t0, t1] of segs) if (t1 - t0 > 0.04) build(g, t0, t1);
  return g;
}
export function glassWall(ax, az, bx, bz, gaps = [], h = 2.5) {
  const g = wallRun(ax, az, bx, bz, gaps, (g, t0, t1) => {
    const w = t1 - t0, cx = (t0 + t1) / 2;
    put(g, new THREE.Mesh(new THREE.BoxGeometry(w, h - 0.1, 0.03), partitionGlass), cx, h / 2, 0);
    put(g, new THREE.Mesh(new THREE.BoxGeometry(w, 0.26, 0.036), frostM), cx, 1.15, 0);
    put(g, rbox(w, 0.08, 0.08, metal, 0.01), cx, 0.04, 0); put(g, rbox(w, 0.06, 0.08, metal, 0.01), cx, h, 0);
    const n = Math.max(1, Math.round(w / 1.25));
    for (let i = 0; i <= n; i++) put(g, rbox(0.05, h, 0.07, metal, 0.01), t0 + (i * w) / n, h / 2, 0);
  });
  for (const [g0, g1] of gaps) put(g, rbox(g1 - g0 + 0.05, 0.12, 0.09, metal, 0.01), (g0 + g1) / 2, h - 0.02, 0);
  return g;
}
let lowWallM;
let cutM;
let skirtM;
let jambM;
export function lowWall(ax, az, bx, bz, gaps = [], h = 1.3, m = lowWallM) {
  const g = wallRun(ax, az, bx, bz, gaps, (g, t0, t1) => {
    const w = t1 - t0, cx = (t0 + t1) / 2;
    put(g, rbox(w, h, 0.14, m, 0.01), cx, h / 2, 0);
    put(g, rbox(w + 0.005, 0.03, 0.145, cutM, 0.004), cx, h + 0.012, 0);
    put(g, rbox(w, 0.1, 0.17, skirtM, 0.01), cx, 0.05, 0);
  });
  for (const [g0, g1] of gaps) {
    for (const t of [g0, g1]) put(g, rbox(0.07, h + 0.02, 0.2, jambM, 0.01), t, (h + 0.02) / 2, 0);
    put(g, rbox(g1 - g0, 0.014, 0.18, skirtM, 0.004), (g0 + g1) / 2, 0.007, 0);
  }
  return g;
}
// a coloured panel painted on an outer wall: the back wall (z = -8) between x0 and x1, or the left wall (x = -8)
export const backPanel = (x0, x1, color, y0 = 0, y1 = 4.1) => put(scene, rbox(x1 - x0, y1 - y0, 0.03, mat(color, { roughness: 0.9 }), 0.005), (x0 + x1) / 2, (y0 + y1) / 2, -7.985);
export const leftPanel = (z0, z1, color, y0 = 0, y1 = 4.1) => put(scene, rbox(0.03, y1 - y0, z1 - z0, mat(color, { roughness: 0.9 }), 0.005), -7.985, (y0 + y1) / 2, (z0 + z1) / 2);
// text plates (room plaques, the logo) drawn on a canvas
export function plateTex(text, sub, o = {}) {
  return canvasTex(512, 160, (g, w, h) => {
    g.fillStyle = o.bg || '#1E232B'; g.fillRect(0, 0, w, h);
    g.fillStyle = o.fg || '#F3EFE8'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 ${o.size || 58}px "Be Vietnam Pro", system-ui, sans-serif`; fitText(g, text, w - 56); g.fillText(text, w / 2, sub ? h * 0.42 : h / 2);
    if (sub) { g.font = `600 26px "Be Vietnam Pro", system-ui, sans-serif`; g.fillStyle = o.sub || '#A9B2C0'; g.fillText(sub, w / 2, h * 0.76); }
  });
}
export function chairUph(x, z, face, color, scale = 1) {   // an upholstered chair, back toward -z before turning
  const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = face; c.scale.setScalar(scale); scene.add(c);
  const m = mat(color, { roughness: 0.95 });
  put(c, rbox(0.56, 0.16, 0.54, m, 0.06), 0, 0.42, 0);
  const back = rbox(0.56, 0.52, 0.12, m, 0.06); back.position.set(0, 0.72, -0.24); back.rotation.x = -0.12; c.add(back);
  for (const sx of [-1, 1]) put(c, rbox(0.08, 0.22, 0.5, m, 0.04), sx * 0.29, 0.56, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(c, cyl(0.022, 0.018, 0.36, woodDark, 6), sx * 0.22, 0.18, sz * 0.2);
  return c;
}
export function armchair(x, z, face, color) {   // a deep reading chair
  const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = face; scene.add(c);
  const m = mat(color, { roughness: 0.9 });
  put(c, rbox(0.86, 0.3, 0.78, m, 0.1), 0, 0.3, 0);
  put(c, rbox(0.76, 0.12, 0.62, mat(tint(color, 0.2), { roughness: 0.9 }), 0.05), 0, 0.5, 0.06);
  put(c, rbox(0.86, 0.66, 0.2, m, 0.1), 0, 0.72, -0.3);
  for (const sx of [-1, 1]) put(c, rbox(0.16, 0.46, 0.78, m, 0.08), sx * 0.36, 0.5, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(c, cyl(0.03, 0.025, 0.14, woodDark, 6), sx * 0.34, 0.07, sz * 0.3);
  return c;
}
export function diningSet(x, z) {   // a table for four, chairs on the long sides
  put(scene, rbox(1.3, 0.05, 0.8, mat('#F3EFE8', { roughness: 0.4 }), 0.02), x, 0.745, z);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(scene, cyl(0.025, 0.025, 0.72, woodMid, 8), x + sx * 0.56, 0.36, z + sz * 0.32);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const c = new THREE.Group(); c.position.set(x + sx * 0.33, 0, z + sz * 0.62); c.rotation.y = sz > 0 ? Math.PI : 0; scene.add(c);
    const m = mat(['#F2B33D', '#3F7CC4', '#E8742A', '#6A8042'][(sx + 1) + (sz + 1) / 2], { roughness: 0.6 });
    put(c, rbox(0.42, 0.06, 0.4, m, 0.03), 0, 0.45, 0);
    const b = rbox(0.42, 0.34, 0.05, m, 0.03); b.position.set(0, 0.66, -0.2); b.rotation.x = -0.1; c.add(b);
    for (const lx of [-1, 1]) for (const lz of [-1, 1]) put(c, cyl(0.016, 0.014, 0.44, woodMid, 6), lx * 0.17, 0.22, lz * 0.16);
  }
  put(scene, cyl(0.12, 0.09, 0.07, '#FFFFFF', 16), x + 0.25, 0.8, z);   // fruit bowl
  for (const [dx, c] of [[0.2, '#E63946'], [0.28, '#FFD166'], [0.24, '#7BC043']]) put(scene, new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), mat(c)), x + dx, 0.85, z + (dx - 0.24) * 1.5);
  put(scene, cyl(0.05, 0.04, 0.12, '#BFE3F2'), x - 0.35, 0.83, z + 0.1);
}

export function setup() {
  // Interior walls are real walls, 14 cm thick, shown cut away at 1.3 m like an architect's model so the camera sees
  // into every room: a dark cap where the cut is, skirting on both faces, and at each doorway jambs and a threshold.
  lowWallM = registerWallMat(mat('#ECE6DC', { roughness: 0.9 })); cutM = mat('#3B4049', { roughness: 0.7 }); skirtM = mat('#8D7F70', { roughness: 0.7 }); jambM = mat('#6E6052', { roughness: 0.6 });
}
