import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  KEYS,
  pbFields,
  unwrap,
  tokenOf,
  statusOf,
  pickedModel,
  quotaRows,
  defaultStateDbPath,
  readAntigravityQuota,
} from '../../server/accounts/quota.mjs';

function varint(n) {
  const bytes = [];
  do { let b = n & 0x7f; n = Math.floor(n / 128); if (n) b |= 0x80; bytes.push(b); } while (n > 0);
  return Buffer.from(bytes);
}
const tag = (f, w) => varint(f * 8 + w);
const fLen = (f, b) => Buffer.concat([tag(f, 2), varint(b.length), b]);
const fVar = (f, n) => Buffer.concat([tag(f, 0), varint(n)]);
const fStr = (f, s) => fLen(f, Buffer.from(s, 'utf8'));
const fFloat = (f, v) => { const b = Buffer.alloc(4); b.writeFloatLE(v, 0); return Buffer.concat([tag(f, 5), b]); };
const wrap = (key, inner) => Buffer.concat([fLen(1, Buffer.concat([fStr(1, key), fLen(2, fStr(1, inner.toString('base64')))]))]).toString('base64');

describe('accounts/quota (native node:sqlite)', () => {
  test('pbFields, unwrap, tokenOf, statusOf, and pickedModel decode Antigravity protobuf records', () => {
    const raw = Buffer.concat([fVar(1, 7), fStr(2, 'hello')]);
    const fields = pbFields(raw);
    assert.equal(fields.length, 2);
    assert.equal(fields[0].f, 1);
    assert.equal(fields[0].v, 7);
    assert.equal(fields[1].f, 2);
    assert.equal(fields[1].v.toString('utf8'), 'hello');

    assert.throws(() => pbFields(Buffer.from([0xff])), /truncated|wire type/);

    const tokenInner = Buffer.concat([
      fStr(1, 'access-tok'),
      fStr(3, 'refresh-tok'),
      fLen(4, fVar(1, 1_750_000_000)),
    ]);
    const wrappedToken = wrap('oauthTokenInfoSentinelKey', tokenInner);
    assert.equal(unwrap(wrappedToken).has('oauthTokenInfoSentinelKey'), true);
    assert.deepEqual(tokenOf(wrappedToken), {
      access: 'access-tok',
      refresh: 'refresh-tok',
      expires: 1_750_000_000_000,
    });
    assert.equal(tokenOf('not-valid'), null);

    const modelEntry = Buffer.concat([
      fStr(1, 'Gemini 2.5 Pro (High)'),
      fLen(2, fVar(1, 42)),
      fLen(15, Buffer.concat([fFloat(1, 0.5), fLen(2, fVar(1, 2_000_000_000))])),
    ]);
    const statusInner = Buffer.concat([
      fStr(3, 'Commander'),
      fStr(7, 'commander@sentai.local'),
      fLen(33, fLen(1, modelEntry)),
      fLen(36, Buffer.concat([fStr(1, 'pro'), fStr(2, 'Google AI Pro')])),
    ]);
    const status = statusOf(wrap('userStatusSentinelKey', statusInner));
    assert.equal(status.name, 'Commander');
    assert.equal(status.email, 'commander@sentai.local');
    assert.equal(status.tier, 'pro');
    assert.equal(status.tierName, 'Google AI Pro');
    assert.equal(status.models.length, 1);
    assert.equal(status.models[0].id, 42);
    assert.equal(status.models[0].left, 0.5);
    assert.equal(statusOf(''), null);

    const prefsWrapped = wrap('last_selected_agent_model_sentinel_key', fVar(1, 42));
    assert.equal(pickedModel(prefsWrapped), 42);
    assert.equal(pickedModel(''), 0);
  });

  test('quotaRows groups model families, puts picked model first, and resets expired quotas', () => {
    const now = 1_000_000;
    const rows = quotaRows([
      { id: 1, name: 'Gemini 2.5 Flash (Low)', left: 0.8, resetsAt: now + 60_000 },
      { id: 2, name: 'Gemini 2.5 Pro (High)', left: 0.25, resetsAt: now + 60_000 },
      { id: 3, name: 'Gemini 2.5 Pro (Medium)', left: 0.4, resetsAt: now + 60_000 },
      { id: 4, name: 'Gemini 2.5 Ultra (High)', left: 0.0, resetsAt: now - 1_000 },
      { id: 5, name: 'No Quota Model', left: null, resetsAt: 0 },
    ], 2, now);
    assert.equal(rows.length, 3);
    assert.equal(rows[0].label, 'Gemini 2.5 Pro');
    assert.equal(rows[0].picked, true);
    assert.equal(rows[0].pct, 75);
    assert.equal(rows[1].label, 'Gemini 2.5 Flash');
    assert.equal(rows[1].pct, 20);
    assert.equal(rows[2].label, 'Gemini 2.5 Ultra');
    assert.equal(rows[2].left, 1);
    assert.equal(rows[2].pct, 0);
  });

  test('defaultStateDbPath respects ANTIGRAVITY_STATE_DB and APPDATA', () => {
    assert.equal(
      defaultStateDbPath({ ANTIGRAVITY_STATE_DB: 'C:\\custom\\state.vscdb' }, 'C:\\Users\\Test'),
      'C:\\custom\\state.vscdb'
    );
    assert.equal(
      defaultStateDbPath({ APPDATA: 'D:\\Roaming' }, 'C:\\Users\\Test'),
      path.join('D:\\Roaming', 'Antigravity', 'User', 'globalStorage', 'state.vscdb')
    );
    assert.equal(
      defaultStateDbPath({}, 'C:\\Users\\Test'),
      path.join('C:\\Users\\Test', 'AppData', 'Roaming', 'Antigravity', 'User', 'globalStorage', 'state.vscdb')
    );
  });

  test('Review Focus #2: missing or corrupt state.vscdb degrades safely without throwing', async () => {
    const fixedNow = () => 1_700_000_000_123;
    const missing = await readAntigravityQuota({
      dbPath: path.join(os.tmpdir(), 'does-not-exist-state.vscdb'),
      now: fixedNow,
    });
    assert.equal(missing.available, false);
    assert.equal(typeof missing.error, 'string');
    assert.ok(missing.error.length > 0);
    assert.equal(missing.account, null);
    assert.equal(missing.picked, 0);
    assert.deepEqual(missing.rows, []);
    assert.equal(missing.updatedAt, 1_700_000_000_123);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-corrupt-db-'));
    try {
      const badDb = path.join(dir, 'state.vscdb');
      fs.writeFileSync(badDb, 'not a sqlite database');
      const corrupt = await readAntigravityQuota({ dbPath: badDb, now: fixedNow });
      assert.equal(corrupt.available, false);
      assert.equal(typeof corrupt.error, 'string');
      assert.ok(corrupt.error.length > 0);
      assert.equal(corrupt.account, null);
      assert.equal(corrupt.picked, 0);
      assert.deepEqual(corrupt.rows, []);
      assert.equal(corrupt.updatedAt, 1_700_000_000_123);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('reads real ItemTable rows from state.vscdb in read-only mode', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-quota-db-'));
    try {
      const dbPath = path.join(dir, 'state.vscdb');
      const db = new DatabaseSync(dbPath);
      db.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT)');
      const modelEntry = Buffer.concat([
        fStr(1, 'Gemini 2.5 Pro (High)'),
        fLen(2, fVar(1, 42)),
        fLen(15, Buffer.concat([fFloat(1, 0.6), fLen(2, fVar(1, 2_000_000_000))])),
      ]);
      const statusInner = Buffer.concat([
        fStr(3, 'Commander'),
        fStr(7, 'commander@sentai.local'),
        fLen(33, fLen(1, modelEntry)),
        fLen(36, Buffer.concat([fStr(1, 'pro'), fStr(2, 'Google AI Pro')])),
      ]);
      const prefsInner = fVar(1, 42);
      const stmt = db.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)');
      stmt.run(KEYS.status, wrap('userStatusSentinelKey', statusInner));
      stmt.run(KEYS.prefs, wrap('last_selected_agent_model_sentinel_key', prefsInner));
      db.close();

      const res = await readAntigravityQuota({ dbPath, now: () => 1_700_000_000_000 });
      assert.equal(res.available, true);
      assert.deepEqual(res.account, {
        name: 'Commander',
        email: 'commander@sentai.local',
        tier: 'pro',
        tierName: 'Google AI Pro',
      });
      assert.equal(res.picked, 42);
      assert.equal(res.rows.length, 1);
      assert.equal(res.rows[0].pct, 40);
      assert.equal(res.updatedAt, 1_700_000_000_000);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('returns account: null when userStatus row is absent in valid ItemTable', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-empty-db-'));
    try {
      const dbPath = path.join(dir, 'state.vscdb');
      const db = new DatabaseSync(dbPath);
      db.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT)');
      db.close();

      const res = await readAntigravityQuota({ dbPath, now: () => 1_700_000_000_500 });
      assert.equal(res.available, true);
      assert.equal(res.account, null);
      assert.equal(res.picked, 0);
      assert.deepEqual(res.rows, []);
      assert.equal(res.updatedAt, 1_700_000_000_500);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
