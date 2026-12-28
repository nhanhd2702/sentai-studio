import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveDataDir } from '../../server/config/data-dir.mjs';
import { createPrefs } from '../../server/config/prefs.mjs';

describe('config: data-dir and prefs', () => {
  test('resolveDataDir prefers SENTAI_DATA_DIR over default <root>/data', () => {
    const root = path.join('D:', 'AI', 'Repos_Tools', 'sentai-studio');
    assert.equal(resolveDataDir(root, {}), path.join(root, 'data'));
    const custom = path.join(os.tmpdir(), 'sentai-custom-data');
    assert.equal(resolveDataDir(root, { SENTAI_DATA_DIR: custom }), path.resolve(custom));
  });

  test('createPrefs persists values to prefs.json and defaults lang to vi', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-prefs-'));
    try {
      const p1 = createPrefs(dir);
      assert.equal(p1.lang(), 'vi');
      p1.set('theme', 'office');
      p1.set('lang', 'en');
      const p2 = createPrefs(dir);
      assert.equal(p2.get('theme'), 'office');
      assert.equal(p2.lang(), 'en');
      assert.equal(p2.get('missing', 'fallback'), 'fallback');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('createPrefs returns shallow copy from all() and restricts lang() to vi or en', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-prefs-edge-'));
    try {
      const prefs = createPrefs(dir, { custom: 42 });
      const snapshot = prefs.all();
      assert.deepEqual(snapshot, { lang: 'vi', theme: 'office', custom: 42 });
      snapshot.theme = 'mutated';
      assert.equal(prefs.get('theme'), 'office');

      prefs.set('lang', 'fr');
      assert.equal(prefs.lang(), 'vi');
      assert.equal(fs.existsSync(path.join(dir, 'prefs.json.tmp')), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
