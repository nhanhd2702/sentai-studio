// Penthouse Skyline world theme: high-altitude abyss cloud deck, distant glass/steel
// skyscrapers with glowing night window grids, pulsing rooftop beacons, subtle glass
// lounge trim, and gentle diagonal rain streaks.
import * as THREE from 'three';
import { applyInteriorPalette } from '../../world/theme-refs.js';
import { buildSoftMistTex, makeDotTex } from '../shared.js';

const DEFAULT_TERRACE_BOUNDS = Object.freeze({ x0: -8.9, x1: 15.7, z0: -8.5, z1: 11.7 });

function resolvePenthouseBounds(box) {
  if (
    box &&
    Number.isFinite(box.x0) && Number.isFinite(box.x1) &&
    Number.isFinite(box.z0) && Number.isFinite(box.z1) &&
    box.x1 > box.x0 && box.z1 > box.z0
  ) {
    return box;
  }
  return null;
}

function buildCityPenthouseBackdrop(G, reachBox, ctx) {
  const {
    state, GY, mergedTo, vmat, boxAt, cR, cPick,
    nearOffice, tallOk, nightBits,
    canvasTex, dotTex,
  } = ctx;
  if (state) state.envSeed = 5303;
  const particleTex = dotTex || makeDotTex(canvasTex);

  // Deep slate abyss far below the terrace so the office feels perched on a penthouse roof
  const abyssMat = new THREE.MeshBasicMaterial({ color: '#4A5C70' });
  const abyss = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), abyssMat);
  abyss.rotation.x = -Math.PI / 2;
  abyss.position.y = GY - 22;
  G.add(abyss);

  // Soft translucent cloud layer floating between the penthouse and the street abyss below
  const cloudTex = buildSoftMistTex('rgba(218,228,242,0.34)', canvasTex);
  cloudTex.wrapS = cloudTex.wrapT = THREE.RepeatWrapping;
  cloudTex.repeat.set(6, 6);
  const cloudMat = new THREE.MeshBasicMaterial({
    map: cloudTex,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const cloudDeck = new THREE.Mesh(new THREE.PlaneGeometry(340, 340), cloudMat);
  cloudDeck.rotation.x = -Math.PI / 2;
  cloudDeck.position.y = GY - 8.5;
  G.add(cloudDeck);

  // Surrounding distant glass/steel high-rise towers
  const towers = [];
  const crowns = [];
  const warmWins = [];
  const cyanWins = [];
  const beaconRedPos = [];
  const beaconCyanPos = [];

  for (let gx = -120; gx <= 108; gx += 18) {
    for (let gz = -120; gz <= 96; gz += 18) {
      const x = gx + cR(-3.2, 3.2);
      const z = gz + cR(-3.2, 3.2);
      if (nearOffice(x, z, 10)) continue;
      const d = x + z;
      const s = x - z;
      const maxH = d < -26 ? cR(18, 42) : Math.abs(s) > 30 ? cR(12, 30) : cR(8, 16);
      if (!tallOk(x, z, maxH)) continue;

      const w = cR(7.5, 13.0);
      const dep = cR(7.5, 13.0);
      const baseY = GY - 22;
      const topY = GY - 4 + maxH;
      const totalH = Math.max(8, topY - baseY);
      const bodyCol = cPick(['#2B3B52', '#384C68', '#233044', '#445873']);
      towers.push(boxAt(w, totalH, dep, x, baseY + totalH / 2, z, bodyCol));

      // Stepped architectural crown + steel rim
      crowns.push(boxAt(w * 0.72, 2.2, dep * 0.72, x, topY + 1.1, z, '#566A86'));
      crowns.push(boxAt(w + 0.35, 0.35, dep + 0.35, x, topY, z, '#6E829E'));

      // Glowing horizontal window strips on the camera-facing sides (+x and +z)
      for (let wy = baseY + 6; wy < topY - 1.5; wy += 3.0) {
        const useCyan = cR(0, 1) > 0.72;
        const target = useCyan ? cyanWins : warmWins;
        if (cR(0, 1) < 0.62) {
          target.push(boxAt(w * 0.76, 0.65, 0.14, x, wy, z + dep / 2 + 0.05, '#FFFFFF'));
        }
        if (cR(0, 1) < 0.62) {
          target.push(boxAt(0.14, 0.65, dep * 0.76, x + w / 2 + 0.05, wy, z, '#FFFFFF'));
        }
      }

      // Rooftop aviation beacons on taller towers
      if (maxH > 22) {
        crowns.push(boxAt(0.28, 3.4, 0.28, x, topY + 3.8, z, '#8093AC'));
        if (beaconRedPos.length / 3 <= beaconCyanPos.length / 3) {
          beaconRedPos.push(x, topY + 5.6, z);
        } else {
          beaconCyanPos.push(x, topY + 5.6, z);
        }
      }
    }
  }

  // Penthouse parapet/accent trim hugging all 4 terrace perimeter edges
  const bounds = resolvePenthouseBounds(ctx?.terraceBox)
    || resolvePenthouseBounds(reachBox)
    || DEFAULT_TERRACE_BOUNDS;
  const spanX = bounds.x1 - bounds.x0;
  const spanZ = bounds.z1 - bounds.z0;
  const cx = (bounds.x0 + bounds.x1) / 2;
  const cz = (bounds.z0 + bounds.z1) / 2;
  const trimT = 0.52;
  const trimH = 0.42;
  const trimY = -0.42; // spans [-0.63, -0.21], hugging terrace slab [-0.57, -0.27] with a 6 cm lip
  const halfT = trimT / 2;
  const trim = [];
  const trimSpecs = [
    [cx, trimY, bounds.z0 - halfT, spanX + trimT * 2, trimH, trimT, spanX + trimT, 0.08], // rear (-z)
    [cx, trimY, bounds.z1 + halfT, spanX + trimT * 2, trimH, trimT, spanX + trimT, 0.08], // front (+z)
    [bounds.x0 - halfT, trimY, cz, trimT, trimH, spanZ, 0.08, spanZ + trimT],             // left (-x)
    [bounds.x1 + halfT, trimY, cz, trimT, trimH, spanZ, 0.08, spanZ + trimT],             // right (+x)
  ];
  for (const [tx, ty, tz, tw, th, td, gw, gd] of trimSpecs) {
    trim.push(boxAt(tw, th, td, tx, ty, tz, '#334155'));
    cyanWins.push(boxAt(gw, 0.06, gd, tx, ty + trimH / 2 + 0.03, tz, '#FFFFFF'));
  }

  mergedTo(G, towers, vmat({ roughness: 0.36, metalness: 0.45 }));
  mergedTo(G, crowns, vmat({ roughness: 0.42, metalness: 0.55 }));
  const trimMesh = mergedTo(G, trim, vmat({ roughness: 0.5, metalness: 0.4 }));
  if (trimMesh) trimMesh.userData.role = 'penthouse-trim';

  const warmLit = nightBits(G, warmWins, '#FFD07A');
  const cyanLit = nightBits(G, cyanWins, '#4FD1FF');

  const redBeacons = beaconRedPos.length
    ? new THREE.Points(
        new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(beaconRedPos, 3)),
        new THREE.PointsMaterial({ map: particleTex, color: '#FF4D4D', size: 7.5, sizeAttenuation: false, transparent: true, depthWrite: false })
      )
    : null;
  if (redBeacons) G.add(redBeacons);

  const cyanBeacons = beaconCyanPos.length
    ? new THREE.Points(
        new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(beaconCyanPos, 3)),
        new THREE.PointsMaterial({ map: particleTex, color: '#38BDF8', size: 6.5, sizeAttenuation: false, transparent: true, depthWrite: false })
      )
    : null;
  if (cyanBeacons) G.add(cyanBeacons);

  // Diagonal rain streaks rendered in a single LineSegments draw call
  const sampleOutdoorXZ = () => {
    let x = cR(-36, 40);
    let z = cR(-36, 36);
    if (typeof nearOffice === 'function') {
      for (let tries = 0; tries < 20; tries++) {
        if (!nearOffice(x, z, 0.5)) break;
        x = cR(-36, 40);
        z = cR(-36, 36);
      }
    }
    return [x, z];
  };
  const DROPS = 320;
  const rOrigin = new Float32Array(DROPS * 3);
  const rBase = new Float32Array(DROPS * 3);
  const rPos = new Float32Array(DROPS * 6);
  for (let i = 0; i < DROPS; i++) {
    const [rx, rz] = sampleOutdoorXZ();
    const ry = GY + cR(0, 28);
    rOrigin.set([rx, ry, rz], i * 3);
    rBase.set([rx, ry, rz], i * 3);
    rPos.set([rx, ry, rz, rx - 0.16, ry - 1.15, rz + 0.08], i * 6);
  }
  const rainMat = new THREE.LineBasicMaterial({ color: '#9FD4FF', transparent: true, opacity: 0.28, depthWrite: false });
  const rain = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(rPos, 3)),
    rainMat
  );
  rain.frustumCulled = false;
  G.add(rain);

  const _city = { cloudTex, redBeacons, cyanBeacons, rain, rOrigin, rBase, rPos, GY };

  return {
    _city,
    night(on) {
      abyssMat.color.set(on ? '#0B1220' : '#4A5C70');
      cloudMat.opacity = on ? 0.18 : 0.45;
      rainMat.opacity = on ? 0.42 : 0.26;
      if (warmLit) warmLit(on);
      if (cyanLit) cyanLit(on);
    },
  };
}

export const CITY_THEME = {
  id: 'city',
  label: { vi: 'Thành phố Penthouse', en: 'Penthouse Skyline' },
  palette: {
    skyDay: '#B8CBE0',
    skyNight: '#090E1A',
    fogColor: '#B8C6D8',
    floorColor: '#DFE6F2',
    wallColor: '#DCE3EE',
    accentGlow: '#38BDF8',
  },
  lighting: {
    sunColor: '#EBF3FF',
    ambientIntensity: 0.68,
    nightLamps: true,
  },
  buildBackdrop(group, reachBox, ctx) {
    if (!ctx?.mergedTo || !ctx?.boxAt) {
      return { night() {} };
    }
    return buildCityPenthouseBackdrop(group, reachBox, ctx);
  },
  applyInteriorTheme(refs) {
    applyInteriorPalette(refs, CITY_THEME.palette, {
      floorTint: '#DFE6F2',
      terraceTint: '#333B4A',
      accentTint: '#38BDF8',
    });
  },
  updateAmbient(dt, t, ctx) {
    const c = ctx?.live?._city;
    if (!c) return;
    c.cloudTex.offset.x += dt * 0.008;
    c.cloudTex.offset.y += dt * 0.004;
    if (c.redBeacons) c.redBeacons.material.opacity = (t % 1.8) < 0.35 ? 1 : 0.2;
    if (c.cyanBeacons) c.cyanBeacons.material.opacity = ((t + 0.9) % 2.4) < 0.5 ? 0.95 : 0.28;

    const count = c.rBase.length / 3;
    const fall = dt * 22;
    const driftX = dt * 3.1;
    const driftZ = dt * 1.4;
    for (let i = 0; i < count; i++) {
      const b = i * 3;
      let rx = c.rBase[b] - driftX;
      let ry = c.rBase[b + 1] - fall;
      let rz = c.rBase[b + 2] + driftZ;
      let wrapped = false;
      while (ry < c.GY - 1) {
        ry += 29;
        wrapped = true;
      }
      if (wrapped) {
        rx = c.rOrigin[b];
        rz = c.rOrigin[b + 2];
      }
      c.rBase[b] = rx;
      c.rBase[b + 1] = ry;
      c.rBase[b + 2] = rz;
      const p = i * 6;
      c.rPos[p] = rx;
      c.rPos[p + 1] = ry;
      c.rPos[p + 2] = rz;
      c.rPos[p + 3] = rx - 0.16;
      c.rPos[p + 4] = ry - 1.15;
      c.rPos[p + 5] = rz + 0.08;
    }
    c.rain.geometry.attributes.position.needsUpdate = true;
  },
  ambientSound: 'rain',
};

export default CITY_THEME;
