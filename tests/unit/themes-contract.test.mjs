import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createPrefs } from '../../server/config/prefs.mjs';
import { createSentaiServer } from '../../server/http/server.mjs';
import {
  THEME_IDS,
  AMBIENT_SOUNDS,
  THEME_STORAGE_KEY,
  LEGACY_SCENE_STORAGE_KEY,
  normalizeThemeId,
  migrateLegacyScene,
  readStoredTheme,
  validateThemeContract,
  createThemeRegistry,
} from '../../src/studio/themes/contract.js';

function makeValidTheme(overrides = {}) {
  return {
    id: 'office',
    label: { vi: 'Văn phòng Sentai HQ', en: 'Sentai HQ Office' },
    palette: {
      skyDay: '#BFD8F2',
      skyNight: '#0F1626',
      fogColor: '#C9DDF2',
      floorColor: '#E8E3D9',
      wallColor: '#F4F0E8',
      accentGlow: '#00ACC1',
    },
    lighting: {
      sunColor: '#FFF3DF',
      ambientIntensity: 0.72,
      nightLamps: true,
    },
    buildBackdrop() {},
    applyInteriorTheme() {},
    updateAmbient() {},
    ambientSound: 'office',
    ...overrides,
  };
}

function makeMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, val) {
      store.set(key, String(val));
    },
  };
}

function httpReq({ port, method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers: {
          ...(payload !== null ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // Non-JSON response.
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

describe('ThemeContract & registry', () => {
  test('THEME_IDS, AMBIENT_SOUNDS, and storage key constants match spec', () => {
    assert.deepEqual(THEME_IDS, ['office', 'garden', 'mountain', 'city']);
    assert.deepEqual(AMBIENT_SOUNDS, ['office', 'stream', 'wind', 'rain']);
    assert.equal(THEME_STORAGE_KEY, 'sentai-theme');
    assert.equal(LEGACY_SCENE_STORAGE_KEY, 'office-scene');
  });

  test('normalizeThemeId normalizes valid IDs, maps legacy country/beach, and falls back to office', () => {
    assert.equal(normalizeThemeId('office'), 'office');
    assert.equal(normalizeThemeId('garden'), 'garden');
    assert.equal(normalizeThemeId('mountain'), 'mountain');
    assert.equal(normalizeThemeId('city'), 'city');

    assert.equal(normalizeThemeId('country'), 'garden');
    assert.equal(normalizeThemeId('beach'), 'mountain');

    assert.equal(normalizeThemeId('  GARDEN '), 'garden');
    assert.equal(normalizeThemeId('  Country\t'), 'garden');
    assert.equal(normalizeThemeId('  BEACH '), 'mountain');
    assert.equal(normalizeThemeId('  CiTy '), 'city');

    assert.equal(normalizeThemeId(null), 'office');
    assert.equal(normalizeThemeId(undefined), 'office');
    assert.equal(normalizeThemeId(''), 'office');
    assert.equal(normalizeThemeId('   '), 'office');
    assert.equal(normalizeThemeId('unknown'), 'office');
    assert.equal(normalizeThemeId(42), 'office');
  });

  test('readStoredTheme prefers sentai-theme, migrates legacy office-scene, and handles errors', () => {
    assert.equal(
      readStoredTheme(makeMemoryStorage({ 'sentai-theme': 'city', 'office-scene': 'country' })),
      'city'
    );
    assert.equal(readStoredTheme(makeMemoryStorage({ 'sentai-theme': 'mountain' })), 'mountain');

    assert.equal(migrateLegacyScene('city'), 'office');
    assert.equal(migrateLegacyScene('country'), 'garden');
    assert.equal(migrateLegacyScene('beach'), 'mountain');

    assert.equal(readStoredTheme(makeMemoryStorage({ 'office-scene': 'city' })), 'office');
    assert.equal(readStoredTheme(makeMemoryStorage({ 'office-scene': 'country' })), 'garden');
    assert.equal(readStoredTheme(makeMemoryStorage({ 'office-scene': 'beach' })), 'mountain');

    assert.equal(readStoredTheme(makeMemoryStorage()), 'office');
    assert.equal(readStoredTheme(null), 'office');
    assert.equal(
      readStoredTheme({
        getItem() {
          throw new Error('storage blocked');
        },
      }),
      'office'
    );
  });

  test('readStoredTheme() returns office safely when globalThis.localStorage getter throws SecurityError', () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        const err = new Error('Access is denied for this document.');
        err.name = 'SecurityError';
        throw err;
      },
    });
    try {
      assert.equal(readStoredTheme(), 'office');
    } finally {
      if (desc) Object.defineProperty(globalThis, 'localStorage', desc);
      else delete globalThis.localStorage;
    }
  });

  test('validateThemeContract accepts a complete contract and throws TypeError on invalid fields', () => {
    const valid = makeValidTheme();
    assert.equal(validateThemeContract(valid), valid);

    const invalidCases = [
      null,
      'office',
      makeValidTheme({ id: 'mars' }),
      makeValidTheme({ id: '' }),
      makeValidTheme({ label: { vi: '', en: 'Office' } }),
      makeValidTheme({ label: { vi: 'Van phong', en: '' } }),
      makeValidTheme({ label: null }),
      makeValidTheme({ palette: { ...valid.palette, accentGlow: '' } }),
      makeValidTheme({ palette: { ...valid.palette, skyDay: null } }),
      makeValidTheme({ lighting: { ...valid.lighting, sunColor: '' } }),
      makeValidTheme({ lighting: { ...valid.lighting, ambientIntensity: -1 } }),
      makeValidTheme({ lighting: { ...valid.lighting, nightLamps: 'yes' } }),
      makeValidTheme({ buildBackdrop: null }),
      makeValidTheme({ applyInteriorTheme: 'noop' }),
      makeValidTheme({ updateAmbient: undefined }),
      makeValidTheme({ ambientSound: 'thunder' }),
    ];

    for (const candidate of invalidCases) {
      assert.throws(() => validateThemeContract(candidate), TypeError);
    }
  });

  test('createThemeRegistry rejects duplicates/invalid contracts and resolves unknown IDs to office', () => {
    const office = makeValidTheme({ id: 'office', ambientSound: 'office' });
    const garden = makeValidTheme({ id: 'garden', ambientSound: 'stream' });
    const mountain = makeValidTheme({ id: 'mountain', ambientSound: 'wind' });
    const city = makeValidTheme({ id: 'city', ambientSound: 'rain' });

    const registry = createThemeRegistry([office, garden, mountain, city]);
    assert.deepEqual(registry.ids(), ['office', 'garden', 'mountain', 'city']);
    assert.equal(registry.list().length, 4);
    assert.equal(registry.has('garden'), true);
    assert.equal(registry.has('mars'), false);
    assert.equal(registry.get('city'), city);
    assert.equal(registry.get('mars'), null);
    assert.equal(registry.resolve('garden'), garden);
    assert.equal(registry.resolve('country'), garden);
    assert.equal(registry.resolve('beach'), mountain);
    assert.equal(registry.resolve('mars'), office);
    assert.equal(registry.resolve(null), office);

    assert.throws(() => createThemeRegistry([office, makeValidTheme({ id: 'office' })]), TypeError);
    assert.throws(() => createThemeRegistry([makeValidTheme({ id: 'invalid' })]), TypeError);
  });
});

describe('Server theme persistence & SSE broadcast', () => {
  test('snapshot defaults to office, POST /api/prefs persists & broadcasts valid themes, and rejects invalid themes', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-theme-http-'));
    const prefs = createPrefs(dir);
    const srv = createSentaiServer({
      dataDir: dir,
      port: 0,
      host: '127.0.0.1',
      prefs,
      keepAliveMs: 30_000,
    });

    try {
      const { port } = await srv.listen(0, '127.0.0.1');

      const snapRes = await httpReq({ port, path: '/api/live?since=-1' });
      assert.equal(snapRes.status, 200);
      assert.equal(snapRes.json.msgs[0].k, 'snap');
      assert.equal(snapRes.json.msgs[0].theme, 'office');
      const seq0 = snapRes.json.seq;

      const setGarden = await httpReq({
        port,
        method: 'POST',
        path: '/api/prefs',
        body: { theme: 'garden' },
      });
      assert.equal(setGarden.status, 200);
      assert.equal(setGarden.json.ok, true);
      assert.equal(setGarden.json.prefs.theme, 'garden');
      assert.equal(prefs.get('theme'), 'garden');

      const afterGardenSnap = await httpReq({ port, path: '/api/live?since=-1' });
      assert.equal(afterGardenSnap.json.msgs[0].theme, 'garden');

      const liveDelta = await httpReq({ port, path: `/api/live?since=${seq0}` });
      assert.equal(liveDelta.status, 200);
      assert.ok(liveDelta.json.msgs.some((m) => m.k === 'theme' && m.theme === 'garden'));
      const seq1 = liveDelta.json.seq;

      // Re-posting the same theme should not emit a redundant SSE theme message.
      const setGardenAgain = await httpReq({
        port,
        method: 'POST',
        path: '/api/prefs',
        body: { theme: 'garden' },
      });
      assert.equal(setGardenAgain.status, 200);
      const afterRepeat = await httpReq({ port, path: `/api/live?since=${seq1}` });
      assert.equal(afterRepeat.json.msgs.some((m) => m.k === 'theme'), false);

      // Invalid theme rejects with 400 and does not mutate stored theme or other keys.
      const invalidRes = await httpReq({
        port,
        method: 'POST',
        path: '/api/prefs',
        body: { lang: 'en', theme: 'mars' },
      });
      assert.equal(invalidRes.status, 400);
      assert.deepEqual(invalidRes.json, { ok: false, error: 'invalid_theme' });
      assert.equal(prefs.get('theme'), 'garden');
      assert.equal(prefs.lang(), 'vi');

      // Remote POST /api/prefs remains blocked.
      const remoteRes = await httpReq({
        port,
        method: 'POST',
        path: '/api/prefs',
        headers: { 'x-forwarded-for': '203.0.113.20' },
        body: { theme: 'city' },
      });
      assert.equal(remoteRes.status, 403);
      assert.equal(prefs.get('theme'), 'garden');
    } finally {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
