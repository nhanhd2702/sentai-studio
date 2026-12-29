// Zen Garden world theme: mossy meadow, meandering koi stream, arched footbridge,
// raked gravel court, bamboo clusters, sakura & maple trees, stone Toro lanterns,
// drifting sakura petals (day) and glowing fireflies (night).
import * as THREE from 'three';
import { applyInteriorPalette } from '../../world/theme-refs.js';
import { makeDotTex, resolveCanvasTex } from '../shared.js';

function buildGardenBackdrop(G, _reachBox, ctx) {
  const {
    state, GY, mergedTo, vmat, cR, cPick,
    sdToXZ, nearOffice, tallOk, ribbon, curvePts, geoAt, waterTex, nightBits, poolsAt,
    canvasTex, mat, dotTex,
  } = ctx;
  if (state) state.envSeed = 3101;
  const makeTex = resolveCanvasTex(canvasTex);
  const particleTex = dotTex || makeDotTex(canvasTex);

  // Mossy zen meadow ground plane
  const groundMat = mat ? mat('#7E9C62', { roughness: 0.96 }) : new THREE.MeshStandardMaterial({ color: '#7E9C62', roughness: 0.96 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(340, 340), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GY;
  ground.receiveShadow = true;
  G.add(ground);

  const solid = [];
  const greens = [];
  const blossoms = [];
  const stones = [];
  const lanternLit = [];
  const lanternSpots = [];

  // Raked zen gravel court behind the left flank (clear of the office footprint)
  const gravelTex = makeTex(256, 256, (g, w, h) => {
    g.fillStyle = '#E4DFD3';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(138,128,112,0.34)';
    g.lineWidth = 3;
    for (let y = 8; y < h; y += 16) {
      g.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const wy = y + Math.sin(x * 0.08) * 3.5;
        if (x === 0) g.moveTo(x, wy);
        else g.lineTo(x, wy);
      }
      g.stroke();
    }
  });
  gravelTex.wrapS = gravelTex.wrapT = THREE.RepeatWrapping;
  gravelTex.repeat.set(3, 2);
  const [gcx, gcz] = sdToXZ(-34, -14);
  if (!nearOffice(gcx, gcz, 3)) {
    const gravel = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 12).rotateX(-Math.PI / 2).rotateY(Math.PI / 4),
      new THREE.MeshStandardMaterial({ map: gravelTex, roughness: 0.95 })
    );
    gravel.position.set(gcx, GY + 0.03, gcz);
    gravel.receiveShadow = true;
    G.add(gravel);
    // Zen garden moss boulders inside the gravel court
    for (const [ox, oz, r] of [[-2.6, -1.2, 1.05], [2.4, 1.4, 0.85], [0.4, -2.0, 0.65]]) {
      stones.push(geoAt(new THREE.DodecahedronGeometry(r, 1).scale(1.25, 0.72, 1.0), gcx + ox, GY + r * 0.35, gcz + oz, '#787D7B', cR(0, 3)));
      stones.push(geoAt(new THREE.SphereGeometry(r * 0.55, 8, 6).scale(1.2, 0.35, 1.0), gcx + ox, GY + r * 0.68, gcz + oz, '#6B8B54'));
    }
  }

  // Meandering koi stream curving behind the office
  const streamD = (s) => -29 + 5 * Math.sin(s / 18) + 2 * Math.cos(s / 8);
  const streamPts = [];
  for (let s = -170; s <= 170; s += 3) streamPts.push(sdToXZ(s, streamD(s)));
  greens.push(ribbon(streamPts, 10.6, GY + 0.015, '#607F4B'));
  const wTex = waterTex('#4B96B5', '#D2ECF5');
  wTex.repeat.set(1, 0.45);
  const waterMat = new THREE.MeshStandardMaterial({ map: wTex, color: '#FFFFFF', roughness: 0.14, metalness: 0.12 });
  const water = new THREE.Mesh(ribbon(streamPts, 7.2, GY + 0.03), waterMat);
  water.receiveShadow = true;
  G.add(water);

  // Koi fish silhouettes gliding along the stream
  const koiCurve = new THREE.CatmullRomCurve3(
    streamPts.slice(36, 76).map(([x, z]) => new THREE.Vector3(x, GY + 0.055, z))
  );
  const koiList = [];
  const koiColors = ['#EA5B35', '#F8F4EC', '#F29F3D', '#DF4B32', '#F7C97E'];
  for (let i = 0; i < 8; i++) {
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 8, 6).scale(0.6, 0.35, 2.2),
      new THREE.MeshStandardMaterial({ color: koiColors[i % koiColors.length], roughness: 0.45 })
    );
    G.add(body);
    koiList.push({
      mesh: body,
      offset: (i / 8) * 0.9,
      speed: 0.018 + (i % 3) * 0.005,
      lane: ((i % 3) - 1) * 1.1,
    });
  }

  // Arched vermilion / cedar Japanese footbridge across the koi stream
  const sB = -10;
  const dB = streamD(sB);
  const [bx, bz] = sdToXZ(sB, dB);
  const bridgeYaw = Math.PI / 4;
  const cosB = Math.cos(bridgeYaw);
  const sinB = Math.sin(bridgeYaw);
  const bridgePart = (w, h, d, lx, ly, lz, color) => {
    const wx = bx + lx * cosB + lz * sinB;
    const wz = bz - lx * sinB + lz * cosB;
    solid.push(geoAt(new THREE.BoxGeometry(w, h, d), wx, GY + ly, wz, color, bridgeYaw));
  };
  for (let i = -5; i <= 5; i++) {
    const t = i / 5;
    const archY = 0.25 + (1 - t * t) * 1.15;
    bridgePart(2.8, 0.14, 0.95, 0, archY, i * 0.95, i % 2 ? '#8B6244' : '#7D563B');
    if (Math.abs(i) % 2 === 1 || Math.abs(i) === 5) {
      for (const sx of [-1.25, 1.25]) {
        bridgePart(0.16, 0.92, 0.16, sx, archY + 0.5, i * 0.95, '#C0392B');
        bridgePart(0.24, 0.12, 0.24, sx, archY + 0.98, i * 0.95, '#D94E3C');
      }
    }
    for (const sx of [-1.25, 1.25]) {
      bridgePart(0.12, 0.1, 1.05, sx, archY + 0.85, i * 0.95, '#B83227');
    }
  }

  // Stepping stone path from the office perimeter toward the footbridge
  const stepPts = curvePts([
    sdToXZ(-6, -15),
    sdToXZ(-8, -19),
    sdToXZ(-9.5, -23),
  ], 1.7);
  for (const [sx, sz] of stepPts) {
    if (!nearOffice(sx, sz, 2.2)) {
      stones.push(geoAt(new THREE.CylinderGeometry(0.55, 0.62, 0.08, 7), sx, GY + 0.04, sz, '#989993', cR(0, 3)));
    }
  }

  // Bamboo clusters (guarded by tallOk & nearOffice)
  const addBambooCluster = (cx, cz) => {
    for (let k = 0; k < 6; k++) {
      const ox = cR(-1.1, 1.1);
      const oz = cR(-1.1, 1.1);
      const h = cR(5.5, 8.8);
      if (!tallOk(cx + ox, cz + oz, h) || nearOffice(cx + ox, cz + oz, 4)) continue;
      const stalkCol = cPick(['#5A8B45', '#689A4F', '#4E7C3C']);
      greens.push(geoAt(new THREE.CylinderGeometry(0.09, 0.11, h, 6), cx + ox, GY + h / 2, cz + oz, stalkCol));
      for (let t = 0; t < 3; t++) {
        greens.push(geoAt(new THREE.IcosahedronGeometry(0.65, 0).scale(1.4, 0.45, 0.9), cx + ox + cR(-0.35, 0.35), GY + h - t * 1.1, cz + oz + cR(-0.35, 0.35), '#6FA453', cR(0, 3)));
      }
    }
  };
  for (const [s, d] of [[-52, -38], [-38, -46], [28, -42], [44, -36], [-48, -6], [46, -10], [-22, -52], [12, -54], [60, -28], [-62, -24]]) {
    const [x, z] = sdToXZ(s, d);
    addBambooCluster(x, z);
  }

  // Cherry blossom (sakura) & Japanese maple trees
  const addOrnamentalTree = (x, z, scale, isMaple) => {
    const h = 4.2 * scale;
    if (!tallOk(x, z, h) || nearOffice(x, z, 4)) return;
    solid.push(geoAt(new THREE.CylinderGeometry(0.14 * scale, 0.22 * scale, 2.0 * scale, 6), x, GY + 1.0 * scale, z, '#5A4132'));
    const palette = isMaple
      ? ['#B84434', '#CE5B3E', '#9A332A']
      : ['#F4B5C8', '#EC9DB5', '#F9D0DC'];
    const target = isMaple ? greens : blossoms;
    target.push(geoAt(new THREE.IcosahedronGeometry(1.35 * scale, 1).scale(1.2, 0.72, 1.15), x, GY + 2.6 * scale, z, cPick(palette)));
    target.push(geoAt(new THREE.IcosahedronGeometry(0.95 * scale, 1).scale(1.15, 0.65, 1.05), x + 0.85 * scale, GY + 3.0 * scale, z - 0.3 * scale, cPick(palette)));
    target.push(geoAt(new THREE.IcosahedronGeometry(0.85 * scale, 1).scale(1.1, 0.65, 1.05), x - 0.7 * scale, GY + 2.45 * scale, z + 0.55 * scale, cPick(palette)));
  };
  for (let i = 0; i < 34; i++) {
    const s = cR(-90, 90);
    const d = cR(-75, 45);
    const [x, z] = sdToXZ(s, d);
    if (Math.abs(d - streamD(s)) < 6.8) continue;
    addOrnamentalTree(x, z, cR(0.85, 1.25), i % 3 === 0);
  }

  // Stone Toro lanterns glowing warm amber at night
  const addToroLantern = (x, z) => {
    if (nearOffice(x, z, 4)) return;
    stones.push(geoAt(new THREE.CylinderGeometry(0.32, 0.42, 0.24, 6), x, GY + 0.12, z, '#8F918C'));
    stones.push(geoAt(new THREE.CylinderGeometry(0.14, 0.18, 0.82, 6), x, GY + 0.64, z, '#9A9C97'));
    stones.push(geoAt(new THREE.BoxGeometry(0.46, 0.12, 0.46), x, GY + 1.1, z, '#8A8C87'));
    lanternLit.push(geoAt(new THREE.BoxGeometry(0.28, 0.3, 0.28), x, GY + 1.31, z, '#FFFFFF'));
    stones.push(geoAt(new THREE.ConeGeometry(0.56, 0.34, 4).rotateY(Math.PI / 4), x, GY + 1.62, z, '#7E817B'));
    lanternSpots.push([x, z]);
  };
  for (const [s, d] of [
    [-14, -22], [-6, -22], [-15, -36], [-5, -36],
    [-30, -20], [18, -22], [32, -20], [-24, 18], [26, 20],
  ]) {
    const [x, z] = sdToXZ(s, d);
    addToroLantern(x, z);
  }

  // Drifting sakura petals (day) & golden fireflies (night)
  const PETALS = 180;
  const pPos = new Float32Array(PETALS * 3);
  const pSeed = [];
  for (let i = 0; i < PETALS; i++) {
    let x = cR(-58, 50);
    let z = cR(-58, 42);
    if (typeof nearOffice === 'function') {
      for (let tries = 0; tries < 20; tries++) {
        if (!nearOffice(x, z, 0.5)) break;
        x = cR(-58, 50);
        z = cR(-58, 42);
      }
    }
    const y = GY + cR(0.8, 13);
    pPos.set([x, y, z], i * 3);
    pSeed.push({ x, z, ph: cR(0, Math.PI * 2), sp: cR(0.65, 1.35) });
  }
  const petals = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pPos, 3)),
    new THREE.PointsMaterial({ map: particleTex, color: '#F7C1D4', size: 6.5, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false })
  );
  petals.frustumCulled = false;
  G.add(petals);

  const FF = 160;
  const ffBase = new Float32Array(FF * 3);
  const ffPos = new Float32Array(FF * 3);
  const ffCol = new Float32Array(FF * 3);
  const ffPh = [];
  for (let i = 0; i < FF; i++) {
    let x = 0;
    let z = 0;
    for (let tries = 0; tries < 12; tries++) {
      x = cR(-60, 48);
      z = cR(-60, 40);
      if (!nearOffice(x, z, 2)) break;
    }
    ffBase.set([x, GY + cR(0.5, 2.8), z], i * 3);
    ffPos.set([x, GY + cR(0.5, 2.8), z], i * 3);
    ffPh.push(cR(0, 10));
  }
  const fireflies = new THREE.Points(
    new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(ffPos, 3))
      .setAttribute('color', new THREE.BufferAttribute(ffCol, 3)),
    new THREE.PointsMaterial({ map: particleTex, size: 5.5, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  fireflies.frustumCulled = false;
  fireflies.visible = false;
  G.add(fireflies);

  // Merge static backdrop geometry per material to keep draw calls minimal
  mergedTo(G, solid, vmat({ roughness: 0.8 }));
  mergedTo(G, greens, vmat({ roughness: 0.88 }));
  mergedTo(G, blossoms, vmat({ roughness: 0.78 }), false);
  mergedTo(G, stones, vmat({ roughness: 0.92 }));
  const litOn = nightBits(G, lanternLit, '#FFBD59');
  const pools = poolsAt(G, lanternSpots, 5.2);
  if (pools) pools.visible = false;

  const _garden = {
    wTex,
    koiCurve,
    koiList,
    petals,
    pPos,
    pSeed,
    fireflies,
    ffBase,
    ffPos,
    ffCol,
    ffPh,
    GY,
    nearOffice,
    tmpPt: new THREE.Vector3(),
    tmpNext: new THREE.Vector3(),
  };

  return {
    _garden,
    night(on) {
      groundMat.color.set(on ? '#354C3C' : '#7E9C62');
      waterMat.color.set(on ? '#5C7C96' : '#FFFFFF');
      petals.visible = !on;
      fireflies.visible = on;
      if (pools) pools.visible = on;
      if (litOn) litOn(on);
    },
  };
}

export const GARDEN_THEME = {
  id: 'garden',
  label: { vi: 'Khu vườn Zen', en: 'Zen Garden' },
  palette: {
    skyDay: '#D8ECDC',
    skyNight: '#122026',
    fogColor: '#D6E7D5',
    floorColor: '#F7EEDB',
    wallColor: '#F3ECDD',
    accentGlow: '#F4A5BA',
  },
  lighting: {
    sunColor: '#FFF6E3',
    ambientIntensity: 0.78,
    nightLamps: true,
  },
  buildBackdrop(group, reachBox, ctx) {
    if (!ctx?.mergedTo || !ctx?.sdToXZ || !ctx?.waterTex) {
      return { night() {} };
    }
    return buildGardenBackdrop(group, reachBox, ctx);
  },
  applyInteriorTheme(refs) {
    applyInteriorPalette(refs, GARDEN_THEME.palette, {
      floorTint: '#F7EEDB',
      terraceTint: '#596658',
    });
  },
  updateAmbient(dt, t, ctx) {
    const g = ctx?.live?._garden;
    if (!g) return;
    g.wTex.offset.y -= dt * 0.045;
    for (const k of g.koiList) {
      const u = (t * k.speed + k.offset) % 1;
      const uNext = Math.min(1, u + 0.015);
      g.koiCurve.getPointAt(u, g.tmpPt);
      g.koiCurve.getPointAt(uNext, g.tmpNext);
      k.mesh.position.set(g.tmpPt.x + k.lane * 0.45, g.tmpPt.y, g.tmpPt.z - k.lane * 0.45);
      k.mesh.lookAt(g.tmpNext.x + k.lane * 0.45, g.tmpNext.y, g.tmpNext.z - k.lane * 0.45);
    }
    if (ctx?.night) {
      const ffCount = g.ffPh.length;
      for (let i = 0; i < ffCount; i++) {
        const ph = g.ffPh[i];
        const b = Math.max(0, Math.sin(t * 1.65 + ph * 2.7)) ** 3;
        g.ffPos[i * 3] = g.ffBase[i * 3] + Math.sin(t * 0.35 + ph) * 0.85;
        g.ffPos[i * 3 + 1] = g.ffBase[i * 3 + 1] + Math.sin(t * 0.55 + ph * 1.8) * 0.45;
        g.ffPos[i * 3 + 2] = g.ffBase[i * 3 + 2] + Math.cos(t * 0.28 + ph) * 0.85;
        g.ffCol[i * 3] = 1.65 * b;
        g.ffCol[i * 3 + 1] = 2.25 * b;
        g.ffCol[i * 3 + 2] = 0.55 * b;
      }
      g.fireflies.geometry.attributes.position.needsUpdate = true;
      g.fireflies.geometry.attributes.color.needsUpdate = true;
    } else {
      const pCount = g.pSeed.length;
      for (let i = 0; i < pCount; i++) {
        const p = g.pSeed[i];
        let y = g.pPos[i * 3 + 1] - dt * p.sp * 0.7;
        if (y < g.GY + 0.1) y = g.GY + 12.5;
        let x = p.x + Math.sin(t * 0.5 + p.ph) * 2.2;
        let z = p.z + Math.cos(t * 0.42 + p.ph) * 1.8;
        if (typeof g.nearOffice === 'function' && g.nearOffice(x, z, 0.5)) {
          x = p.x;
          z = p.z;
        }
        g.pPos[i * 3] = x;
        g.pPos[i * 3 + 1] = y;
        g.pPos[i * 3 + 2] = z;
      }
      g.petals.geometry.attributes.position.needsUpdate = true;
    }
  },
  ambientSound: 'stream',
};

export default GARDEN_THEME;
