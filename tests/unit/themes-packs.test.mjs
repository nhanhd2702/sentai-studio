import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  THEME_REFS,
  registerWallMat,
  registerFloorMat,
  registerTerraceMat,
  registerAccentMat,
  allThemeMats,
  applyInteriorPalette,
} from '../../src/studio/world/theme-refs.js';
import {
  ALL_THEMES,
  THEME_REGISTRY,
  OFFICE_THEME,
  GARDEN_THEME,
  MOUNTAIN_THEME,
  CITY_THEME,
} from '../../src/studio/themes/index.js';
import { validateThemeContract } from '../../src/studio/themes/contract.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

function makeFakeMat(initial = '#000000', withEmissive = false) {
  const mat = {
    colorHex: initial,
    color: {
      set(hex) {
        mat.colorHex = hex;
      },
    },
  };
  if (withEmissive) {
    mat.emissiveHex = '#000000';
    mat.emissive = {
      set(hex) {
        mat.emissiveHex = hex;
      },
    };
  }
  return mat;
}

describe('Interior theme refs (src/studio/world/theme-refs.js)', () => {
  test('registers shell materials, deduplicates, exposes allThemeMats, and applies palettes safely', () => {
    THEME_REFS.wallMats.clear();
    THEME_REFS.floorMats.clear();
    THEME_REFS.terraceMats.clear();
    THEME_REFS.accentMats.clear();

    const wall = makeFakeMat('#111111');
    const floor = makeFakeMat('#222222');
    const terrace = makeFakeMat('#333333');
    const accentEmissive = makeFakeMat('#444444', true);
    const accentColorOnly = makeFakeMat('#555555', false);

    assert.equal(registerWallMat(wall), wall);
    registerWallMat(wall); // duplicate ignored
    assert.equal(registerFloorMat(floor), floor);
    assert.equal(registerTerraceMat(terrace), terrace);
    assert.equal(registerAccentMat(accentEmissive), accentEmissive);
    assert.equal(registerAccentMat(accentColorOnly), accentColorOnly);

    const list = allThemeMats();
    assert.equal(list.length, 5);
    assert.ok(list.includes(wall));
    assert.ok(list.includes(floor));
    assert.ok(list.includes(terrace));
    assert.ok(list.includes(accentEmissive));
    assert.ok(list.includes(accentColorOnly));

    applyInteriorPalette(
      THEME_REFS,
      {
        wallColor: '#F3ECDD',
        floorColor: '#F7EEDB',
        accentGlow: '#F4A5BA',
      },
      { terraceTint: '#596658' }
    );

    assert.equal(wall.colorHex, '#F3ECDD');
    assert.equal(floor.colorHex, '#F7EEDB');
    assert.equal(terrace.colorHex, '#596658');
    assert.equal(accentEmissive.emissiveHex, '#F4A5BA');
    assert.equal(accentColorOnly.colorHex, '#F4A5BA');

    // Explicit floorTint overrides palette.floorColor
    applyInteriorPalette(
      THEME_REFS,
      {
        wallColor: '#DCE3EE',
        floorColor: '#CCCCCC',
        accentGlow: '#38BDF8',
      },
      { floorTint: '#DFE6F2', terraceTint: '#333B4A' }
    );
    assert.equal(floor.colorHex, '#DFE6F2');
    assert.equal(terrace.colorHex, '#333B4A');

    // Empty/missing refs or palette never throw
    assert.doesNotThrow(() => {
      applyInteriorPalette(null, { wallColor: '#FFFFFF' });
      applyInteriorPalette({}, { wallColor: '#FFFFFF', floorColor: '#FFFFFF', accentGlow: '#FFFFFF' });
      applyInteriorPalette(THEME_REFS, null);
      registerWallMat(null);
      registerFloorMat(undefined);
    });

    THEME_REFS.wallMats.clear();
    THEME_REFS.floorMats.clear();
    THEME_REFS.terraceMats.clear();
    THEME_REFS.accentMats.clear();
  });
});

describe('Four 3D world theme packs (src/studio/themes/index.js)', () => {
  test('all four packs validate against ThemeContract with exact IDs, labels, ambient sounds, and distinct palettes', () => {
    assert.deepEqual(THEME_REGISTRY.ids(), ['office', 'garden', 'mountain', 'city']);
    assert.equal(ALL_THEMES.length, 4);
    assert.equal(THEME_REGISTRY.get('office'), OFFICE_THEME);
    assert.equal(THEME_REGISTRY.get('garden'), GARDEN_THEME);
    assert.equal(THEME_REGISTRY.get('mountain'), MOUNTAIN_THEME);
    assert.equal(THEME_REGISTRY.get('city'), CITY_THEME);

    const expectedSounds = {
      office: 'office',
      garden: 'stream',
      mountain: 'wind',
      city: 'rain',
    };

    for (const theme of ALL_THEMES) {
      assert.equal(validateThemeContract(theme), theme);
      assert.equal(theme.ambientSound, expectedSounds[theme.id]);
      assert.ok(theme.label.vi.trim().length > 0, `${theme.id} missing label.vi`);
      assert.ok(theme.label.en.trim().length > 0, `${theme.id} missing label.en`);
    }

    // Distinct visual identity across all 4 themes
    assert.equal(new Set(ALL_THEMES.map((t) => t.palette.skyDay)).size, 4);
    assert.equal(new Set(ALL_THEMES.map((t) => t.palette.fogColor)).size, 4);
    assert.equal(new Set(ALL_THEMES.map((t) => t.palette.wallColor)).size, 4);
    assert.equal(new Set(ALL_THEMES.map((t) => t.palette.accentGlow)).size, 4);
  });

  test('each theme applies its interior palette and safely handles updateAmbient without a live backdrop', () => {
    for (const theme of ALL_THEMES) {
      const refs = {
        wallMats: new Set([makeFakeMat()]),
        floorMats: new Set([makeFakeMat()]),
        terraceMats: new Set([makeFakeMat()]),
        accentMats: new Set([makeFakeMat('#000000', true)]),
      };
      theme.applyInteriorTheme(refs, { night: false });
      const [wall] = refs.wallMats;
      assert.equal(wall.colorHex, theme.palette.wallColor, `${theme.id} wallColor mismatch`);

      assert.doesNotThrow(() => theme.updateAmbient(0.016, 1.0, { night: false, live: null }));
      assert.doesNotThrow(() => theme.updateAmbient(0.016, 2.0, { night: true, live: {} }));
    }

    // OFFICE_THEME delegates buildBackdrop to ctx.buildCity when provided
    const sentinel = { update() {}, night() {}, street: {} };
    let receivedGroup = null;
    const fakeGroup = {};
    const live = OFFICE_THEME.buildBackdrop(fakeGroup, { x0: -11, x1: 14.5, z0: -9, z1: 13.5 }, {
      buildCity(g) {
        receivedGroup = g;
        return sentinel;
      },
    });
    assert.equal(receivedGroup, fakeGroup);
    assert.equal(live, sentinel);
  });

  test('city penthouse trim adapts position and span to reachBox bounds (cozy vs hq vs default pro)', () => {
    const noopCtx = {
      fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
      fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, closePath() {}, fill() {}, stroke() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
    };
    const fakeCanvasTex = (w, h, draw) => {
      draw(noopCtx, w, h);
      const t = new THREE.Texture();
      t.repeat = new THREE.Vector2(1, 1);
      t.offset = new THREE.Vector2(0, 0);
      return t;
    };
    const makeCtx = () => {
      const state = { envSeed: 1 };
      const cr = () => {
        state.envSeed = (state.envSeed + 0x6D2B79F5) | 0;
        let t = Math.imul(state.envSeed ^ (state.envSeed >>> 15), 1 | state.envSeed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const cR = (a, b) => a + cr() * (b - a);
      const cPick = (a) => a[Math.floor(cr() * a.length)];
      const GY = -0.58;
      const colorize = (g, c) => {
        const col = new THREE.Color(c);
        const a = new Float32Array(g.attributes.position.count * 3);
        for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; }
        g.setAttribute('color', new THREE.BufferAttribute(a, 3));
        return g;
      };
      const boxAt = (w, h, d, x, y, z, c) => colorize(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
      const mergeAll = (list) => mergeGeometries(list.some((g) => !g.index) ? list.map((g) => (g.index ? g.toNonIndexed() : g)) : list);
      const mergedTo = (G, list, m, shadow = true) => {
        if (!list.length) return null;
        const o = new THREE.Mesh(mergeAll(list), m);
        o.castShadow = shadow;
        o.receiveShadow = true;
        G.add(o);
        return o;
      };
      const vmat = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, ...o });
      const nearOffice = (x, z, m = 2.5) => x > -11 - m && x < 14.5 + m && z > -9 - m && z < 13.5 + m;
      const tallOk = (x, z, h = 6) => {
        if (nearOffice(x, z)) return false;
        const d = x + z, s = x - z;
        return d < -20 || (Math.abs(s) > 27 && d < 14) || (d >= 14 && Math.abs(s) > 21 && h < 4) || (d > 26 && h < 2.5);
      };
      const nightBits = (G, list, color) => {
        if (!list.length) return null;
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.06, 0.06, 0.07) });
        const o = new THREE.Mesh(mergeAll(list), m);
        G.add(o);
        return (on) => m.color.copy(on ? new THREE.Color(color) : new THREE.Color(0.08, 0.08, 0.09));
      };
      return { state, GY, mergeAll, mergedTo, vmat, boxAt, cR, cPick, nearOffice, tallOk, nightBits, canvasTex: fakeCanvasTex, dotTex: fakeCanvasTex(32, 32, () => {}) };
    };

    const getTrimBox = (reachBox) => {
      const G = new THREE.Group();
      CITY_THEME.buildBackdrop(G, reachBox, makeCtx());
      const trim = G.children.find((o) => o.userData?.role === 'penthouse-trim');
      assert.ok(trim, 'expected merged penthouse-trim mesh');
      trim.geometry.computeBoundingBox();
      return trim.geometry.boundingBox;
    };

    const cozy = { x0: -8.9, x1: 12.1, z0: -6.7, z1: 10.7 };
    const hq = { x0: -8.9, x1: 15.7, z0: -8.5, z1: 28.7 };
    const proDefault = { x0: -8.9, x1: 15.7, z0: -8.5, z1: 11.7 };
    const trimT = 0.52;

    const cozyBox = getTrimBox(cozy);
    const hqBox = getTrimBox(hq);
    const defaultBox = getTrimBox(null);

    const checkMatches = (bb, b, label) => {
      assert.ok(Math.abs(bb.min.x - (b.x0 - trimT)) < 1e-4, `${label} min.x`);
      assert.ok(Math.abs(bb.max.x - (b.x1 + trimT)) < 1e-4, `${label} max.x`);
      assert.ok(Math.abs(bb.min.z - (b.z0 - trimT)) < 1e-4, `${label} min.z`);
      assert.ok(Math.abs(bb.max.z - (b.z1 + trimT)) < 1e-4, `${label} max.z`);
      assert.ok(bb.min.y <= -0.57 && bb.max.y >= -0.27, `${label} y should hug terrace slab [-0.57, -0.27]`);
    };

    checkMatches(cozyBox, cozy, 'cozy');
    checkMatches(hqBox, hq, 'hq');
    checkMatches(defaultBox, proDefault, 'default pro');
    assert.ok(hqBox.max.z > cozyBox.max.z + 15, 'hq trim must extend further forward than cozy trim');
  });

  test('Penthouse rain streaks and Garden sakura petals never spawn inside nearOffice(x, z, 0.5) and rain wraps cleanly on high dt', () => {
    const noopCtx = {
      fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
      fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, closePath() {}, fill() {}, stroke() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
    };
    const fakeCanvasTex = (w, h, draw) => {
      draw(noopCtx, w, h);
      const t = new THREE.Texture();
      t.repeat = new THREE.Vector2(1, 1);
      t.offset = new THREE.Vector2(0, 0);
      return t;
    };
    const makeOutdoorCtx = () => {
      const state = { envSeed: 7 };
      const cr = () => {
        state.envSeed = (state.envSeed + 0x6D2B79F5) | 0;
        let t = Math.imul(state.envSeed ^ (state.envSeed >>> 15), 1 | state.envSeed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const cR = (a, b) => a + cr() * (b - a);
      const cPick = (a) => a[Math.floor(cr() * a.length)];
      const GY = -0.58;
      const colorize = (g, c) => {
        const col = new THREE.Color(c);
        const a = new Float32Array(g.attributes.position.count * 3);
        for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; }
        g.setAttribute('color', new THREE.BufferAttribute(a, 3));
        return g;
      };
      const boxAt = (w, h, d, x, y, z, c) => colorize(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
      const geoAt = (g, x, y, z, c, ry = 0) => {
        if (ry) g.rotateY(ry);
        return colorize(g.translate(x, y, z), c);
      };
      const mergeAll = (list) => mergeGeometries(list.some((g) => !g.index) ? list.map((g) => (g.index ? g.toNonIndexed() : g)) : list);
      const mergedTo = (G, list, m, shadow = true) => {
        if (!list.length) return null;
        const o = new THREE.Mesh(mergeAll(list), m);
        o.castShadow = shadow;
        o.receiveShadow = true;
        G.add(o);
        return o;
      };
      const vmat = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, ...o });
      const nearOffice = (x, z, m = 2.5) => x > -11 - m && x < 14.5 + m && z > -9 - m && z < 13.5 + m;
      const tallOk = (x, z) => !nearOffice(x, z, 2.5);
      const sdToXZ = (s, d) => [(s + d) / Math.SQRT2, (d - s) / Math.SQRT2];
      const curvePts = (pts) => pts;
      const ribbon = (pts, w, y, col) => {
        const g = new THREE.PlaneGeometry(w, pts.length * 0.5).rotateX(-Math.PI / 2).translate(0, y, 0);
        return col ? colorize(g, col) : g;
      };
      const waterTex = () => fakeCanvasTex(32, 32, () => {});
      const nightBits = () => () => {};
      const poolsAt = () => new THREE.Group();
      return {
        state, GY, mergeAll, mergedTo, vmat, boxAt, geoAt, cR, cPick,
        nearOffice, tallOk, sdToXZ, curvePts, ribbon, waterTex, nightBits, poolsAt,
        canvasTex: fakeCanvasTex, dotTex: fakeCanvasTex(32, 32, () => {}),
      };
    };

    const cityCtx = makeOutdoorCtx();
    const cityLive = CITY_THEME.buildBackdrop(new THREE.Group(), null, cityCtx);
    const { rOrigin, rBase, rPos, GY } = cityLive._city;
    for (let i = 0; i < rOrigin.length / 3; i++) {
      assert.equal(cityCtx.nearOffice(rOrigin[i * 3], rOrigin[i * 3 + 2], 0.5), false, `rain origin ${i} spawned inside office`);
      assert.equal(cityCtx.nearOffice(rPos[i * 6], rPos[i * 6 + 2], 0.5), false, `rain streak ${i} spawned inside office`);
    }
    CITY_THEME.updateAmbient(5.0, 10.0, { live: cityLive, night: false });
    for (let i = 0; i < rBase.length / 3; i++) {
      assert.ok(rBase[i * 3 + 1] >= GY - 1, `rain drop ${i} drifted below GY - 1 after high dt`);
      assert.equal(cityCtx.nearOffice(rBase[i * 3], rBase[i * 3 + 2], 0.5), false, `wrapped rain drop ${i} inside office`);
    }

    const gardenCtx = makeOutdoorCtx();
    const gardenLive = GARDEN_THEME.buildBackdrop(new THREE.Group(), null, gardenCtx);
    const { pPos, pSeed } = gardenLive._garden;
    for (let i = 0; i < pSeed.length; i++) {
      assert.equal(gardenCtx.nearOffice(pSeed[i].x, pSeed[i].z, 0.5), false, `petal seed ${i} spawned inside office`);
      assert.equal(gardenCtx.nearOffice(pPos[i * 3], pPos[i * 3 + 2], 0.5), false, `petal ${i} spawned inside office`);
    }
    GARDEN_THEME.updateAmbient(20.0, 5.0, { live: gardenLive, night: false });
    for (let i = 0; i < pSeed.length; i++) {
      assert.equal(gardenCtx.nearOffice(pPos[i * 3], pPos[i * 3 + 2], 0.5), false, `swayed/wrapped petal ${i} inside office`);
    }
  });
});

describe('Street invariant & optimize exemption guards', () => {
  test('first-person.js, guard.js, and outings.js read THEME?.live?.street instead of THEME === THEMES.city', () => {
    for (const rel of [
      'src/studio/interact/first-person.js',
      'src/studio/people/guard.js',
      'src/studio/people/outings.js',
    ]) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.equal(src.includes('THEME === THEMES.city'), false, `${rel} must not hardcode THEME === THEMES.city`);
      assert.equal(src.includes('THEME?.live?.street'), true, `${rel} should read THEME?.live?.street`);
    }
  });

  test('optimize.js exempts allThemeMats() from static merging', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/studio/core/optimize.js'), 'utf8');
    assert.equal(src.includes('allThemeMats'), true, 'optimize.js should import and spread allThemeMats()');
    assert.equal(src.includes('...allThemeMats()'), true, 'optimize.js denyMat should spread ...allThemeMats()');
  });
});
