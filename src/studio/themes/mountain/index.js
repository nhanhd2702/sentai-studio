// Mountain Cabin world theme: alpine meadow, rocky valley floor, layered snow-capped
// ridges, merged pine/spruce forest, rustic timber fence, hearth-gold porch lanterns,
// and drifting alpine mist layers.
import * as THREE from 'three';
import { applyInteriorPalette } from '../../world/theme-refs.js';
import { buildSoftMistTex } from '../shared.js';

function buildMountainBackdrop(G, _reachBox, ctx) {
  const {
    state, GY, mergedTo, vmat, cR, cPick,
    sdToXZ, nearOffice, tallOk, geoAt, nightBits, poolsAt,
    canvasTex, mat,
  } = ctx;
  if (state) state.envSeed = 4202;

  // Alpine meadow ground plane
  const groundMat = mat ? mat('#6E8C54', { roughness: 0.96 }) : new THREE.MeshStandardMaterial({ color: '#6E8C54', roughness: 0.96 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(360, 360), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GY;
  ground.receiveShadow = true;
  G.add(ground);

  const peaks = [];
  const snow = [];
  const pines = [];
  const wood = [];
  const boulders = [];
  const lanternLit = [];
  const lanternSpots = [];

  // Layered snow-capped mountain ridges behind and flanking the office
  const ridgeSpecs = [
    [-78, -68, 28, 34], [-42, -74, 34, 42], [-4, -78, 32, 39], [36, -72, 30, 44], [74, -64, 28, 35],
    [-64, -46, 20, 22], [-22, -52, 22, 25], [18, -54, 24, 28], [58, -44, 22, 23],
    [-72, -14, 18, 18], [72, -12, 18, 19],
  ];
  for (const [s, d, r, h] of ridgeSpecs) {
    const [x, z] = sdToXZ(s, d);
    if (!tallOk(x, z, h)) continue;
    const rockCol = cPick(['#5A697A', '#6B7888', '#4C5968']);
    peaks.push(geoAt(new THREE.ConeGeometry(r, h, 7), x, GY + h * 0.45, z, rockCol, cR(0, Math.PI)));
    const capH = h * 0.36;
    const capR = r * 0.37;
    snow.push(geoAt(new THREE.ConeGeometry(capR, capH, 7), x, GY + h * 0.95 - capH * 0.5, z, '#EEF4FA', cR(0, Math.PI)));
  }

  // Merged low-poly pine & spruce forest ringing the valley
  const addPine = (x, z, scale) => {
    const h = 4.6 * scale;
    if (!tallOk(x, z, h) || nearOffice(x, z, 4)) return;
    wood.push(geoAt(new THREE.CylinderGeometry(0.14 * scale, 0.22 * scale, 1.4 * scale, 5), x, GY + 0.7 * scale, z, '#5A3E2A'));
    const cols = ['#2D5440', '#37644B', '#254736'];
    pines.push(geoAt(new THREE.ConeGeometry(1.45 * scale, 2.2 * scale, 6), x, GY + 2.0 * scale, z, cPick(cols)));
    pines.push(geoAt(new THREE.ConeGeometry(1.12 * scale, 1.9 * scale, 6), x, GY + 3.15 * scale, z, cPick(cols)));
    pines.push(geoAt(new THREE.ConeGeometry(0.76 * scale, 1.45 * scale, 6), x, GY + 4.1 * scale, z, cPick(cols)));
  };
  for (let i = 0; i < 110; i++) {
    const s = cR(-110, 110);
    const d = cR(-72, 46);
    const [x, z] = sdToXZ(s, d);
    addPine(x, z, cR(0.8, 1.4));
  }

  // Alpine granite boulders scattered across the rocky valley floor
  for (let i = 0; i < 36; i++) {
    const s = cR(-76, 76);
    const d = cR(-44, 38);
    const [x, z] = sdToXZ(s, d);
    if (nearOffice(x, z, 3.8)) continue;
    const r = cR(0.55, 1.45);
    boulders.push(geoAt(new THREE.DodecahedronGeometry(r, 0).scale(1.25, 0.7, 1.0), x, GY + r * 0.28, z, cPick(['#7D848B', '#656C74', '#8A9096']), cR(0, 3)));
  }

  // Rustic timber fence runs framing the clearing edges
  const addFence = (s0, d0, count, stepS, stepD) => {
    const yaw = Math.atan2(-(stepD - stepS), stepD + stepS);
    for (let i = 0; i < count; i++) {
      const [x, z] = sdToXZ(s0 + i * stepS, d0 + i * stepD);
      if (nearOffice(x, z, 3.5) || !tallOk(x, z, 1.5)) continue;
      wood.push(geoAt(new THREE.BoxGeometry(0.16, 1.05, 0.16), x, GY + 0.52, z, '#6F4E35'));
      if (i < count - 1) {
        const [nx, nz] = sdToXZ(s0 + (i + 0.5) * stepS, d0 + (i + 0.5) * stepD);
        const span = Math.hypot(stepS, stepD) * 0.72;
        wood.push(geoAt(new THREE.BoxGeometry(span, 0.11, 0.08), nx, GY + 0.8, nz, '#846042', yaw));
        wood.push(geoAt(new THREE.BoxGeometry(span, 0.11, 0.08), nx, GY + 0.42, nz, '#78563A', yaw));
      }
    }
  };
  addFence(-34, -22, 6, 3.2, 0);
  addFence(16, -22, 6, 3.2, 0);
  addFence(-30, 26, 4, 3.2, 0);

  // Cabin timber porch lanterns glowing warm hearth gold at night
  const addPorchLantern = (x, z) => {
    if (nearOffice(x, z, 4)) return;
    wood.push(geoAt(new THREE.BoxGeometry(0.16, 2.0, 0.16), x, GY + 1.0, z, '#5B3F2B'));
    wood.push(geoAt(new THREE.BoxGeometry(0.5, 0.1, 0.12), x + 0.18, GY + 1.9, z, '#6C4B33'));
    lanternLit.push(geoAt(new THREE.BoxGeometry(0.24, 0.28, 0.24), x + 0.34, GY + 1.72, z, '#FFFFFF'));
    wood.push(geoAt(new THREE.ConeGeometry(0.28, 0.16, 4).rotateY(Math.PI / 4), x + 0.34, GY + 1.92, z, '#3B2F28'));
    lanternSpots.push([x + 0.34, z]);
  };
  for (const [s, d] of [[-26, -20], [-14, -24], [8, -24], [24, -20], [-28, 12], [28, 14]]) {
    const [x, z] = sdToXZ(s, d);
    addPorchLantern(x, z);
  }

  // Merge static geometry per material
  const peakMesh = mergedTo(G, peaks, vmat({ roughness: 0.92 }));
  const snowMesh = mergedTo(G, snow, vmat({ roughness: 0.85 }));
  mergedTo(G, pines, vmat({ roughness: 0.9 }));
  mergedTo(G, wood, vmat({ roughness: 0.88 }));
  mergedTo(G, boulders, vmat({ roughness: 0.94 }));
  const litOn = nightBits(G, lanternLit, '#FFC061');
  const pools = poolsAt(G, lanternSpots, 5.4);
  if (pools) pools.visible = false;

  // Drifting translucent alpine cloud/mist layers between the ridges
  const mistTex = buildSoftMistTex('rgba(244,248,255,0.42)', canvasTex);
  const mistLayers = [];
  for (let i = 0; i < 6; i++) {
    const mMat = new THREE.MeshBasicMaterial({ map: mistTex, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(46 + (i % 3) * 14, 10 + (i % 2) * 4), mMat);
    const [mx, mz] = sdToXZ(-55 + i * 24, -44 - (i % 3) * 12);
    mesh.position.set(mx, GY + 8 + (i % 3) * 4.5, mz);
    mesh.rotation.y = Math.PI / 4;
    G.add(mesh);
    mistLayers.push({ mesh, baseX: mx, baseZ: mz, sp: 0.9 + (i % 3) * 0.4, ph: i * 1.3 });
  }

  const _mountain = { mistLayers };

  return {
    _mountain,
    night(on) {
      groundMat.color.set(on ? '#2D3D35' : '#6E8C54');
      if (peakMesh) peakMesh.material.color.set(on ? '#647692' : '#FFFFFF');
      if (snowMesh) snowMesh.material.color.set(on ? '#8EA6C6' : '#FFFFFF');
      for (const m of mistLayers) m.mesh.material.opacity = on ? 0.22 : 0.55;
      if (pools) pools.visible = on;
      if (litOn) litOn(on);
    },
  };
}

export const MOUNTAIN_THEME = {
  id: 'mountain',
  label: { vi: 'Đồi núi Cabin', en: 'Mountain Cabin' },
  palette: {
    skyDay: '#C7DFF0',
    skyNight: '#101A2B',
    fogColor: '#CBD8E4',
    floorColor: '#EFE0C8',
    wallColor: '#EFE4D2',
    accentGlow: '#F59E0B',
  },
  lighting: {
    sunColor: '#FFE8C8',
    ambientIntensity: 0.74,
    nightLamps: true,
  },
  buildBackdrop(group, reachBox, ctx) {
    if (!ctx?.mergedTo || !ctx?.sdToXZ) {
      return { night() {} };
    }
    return buildMountainBackdrop(group, reachBox, ctx);
  },
  applyInteriorTheme(refs) {
    applyInteriorPalette(refs, MOUNTAIN_THEME.palette, {
      floorTint: '#EFE0C8',
      terraceTint: '#635345',
    });
  },
  updateAmbient(_dt, t, ctx) {
    const m = ctx?.live?._mountain;
    if (!m) return;
    for (const layer of m.mistLayers) {
      const drift = Math.sin(t * 0.08 * layer.sp + layer.ph) * 14;
      layer.mesh.position.x = layer.baseX + drift * 0.707;
      layer.mesh.position.z = layer.baseZ - drift * 0.707;
    }
  },
  ambientSound: 'wind',
};

export default MOUNTAIN_THEME;
