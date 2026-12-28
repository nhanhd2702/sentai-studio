import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const KEYS = {
  token: 'antigravityUnifiedStateSync.oauthToken',
  status: 'antigravityUnifiedStateSync.userStatus',
  prefs: 'antigravityUnifiedStateSync.modelPreferences',
};

function readVarint(buf, offset) {
  let value = 0;
  let shift = 0;
  let byte;
  do {
    byte = buf[offset++];
    value += (byte & 0x7f) * 2 ** shift;
    shift += 7;
  } while (byte >= 0x80 && offset < buf.length);
  return [value, offset];
}

/**
 * Decode raw protobuf bytes into ordered `{ f, v }` entries without a schema.
 * Throws when wire types are invalid or fields are truncated.
 */
export function pbFields(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length) {
    let key;
    [key, i] = readVarint(buf, i);
    const field = Math.floor(key / 8);
    const wire = key & 7;
    if (wire === 0) {
      let num;
      [num, i] = readVarint(buf, i);
      out.push({ f: field, v: num });
    } else if (wire === 1 || wire === 5) {
      const size = wire === 1 ? 8 : 4;
      out.push({ f: field, v: buf.subarray(i, i + size) });
      i += size;
    } else if (wire === 2) {
      let len;
      [len, i] = readVarint(buf, i);
      out.push({ f: field, v: buf.subarray(i, i + len) });
      i += len;
    } else {
      throw new Error('wire type');
    }
    if (i > buf.length || !field) throw new Error('truncated');
  }
  return out;
}

const one = (fields, fieldNum) => fields.find((x) => x.f === fieldNum)?.v;
const text = (v) => (Buffer.isBuffer(v) ? v.toString('utf8') : '');
const b64 = (s) => Buffer.from(String(s || ''), 'base64');

/**
 * Unwrap Antigravity's base64-encoded sentinel envelope into a `Map<string, Buffer>`.
 */
export function unwrap(value) {
  const map = new Map();
  try {
    for (const entry of pbFields(b64(value))) {
      if (entry.f !== 1) continue;
      const fields = pbFields(entry.v);
      const inner = pbFields(one(fields, 2) || Buffer.alloc(0));
      map.set(text(one(fields, 1)), b64(text(one(inner, 1))));
    }
  } catch {
    // Malformed or empty envelope returns an empty map
  }
  return map;
}

/**
 * Decode the OAuth sign-in record `{ access, refresh, expires }`, or `null` if absent/invalid.
 */
export function tokenOf(value) {
  const raw = unwrap(value).get('oauthTokenInfoSentinelKey');
  if (!raw?.length) return null;
  try {
    const fields = pbFields(raw);
    const exp = one(fields, 4);
    return {
      access: text(one(fields, 1)),
      refresh: text(one(fields, 3)),
      expires: Buffer.isBuffer(exp) ? (one(pbFields(exp), 1) || 0) * 1000 : 0,
    };
  } catch {
    return null;
  }
}

/**
 * Decode the user status record `{ name, email, tier, tierName, models }`, or `null` if absent/invalid.
 */
export function statusOf(value) {
  const raw = unwrap(value).get('userStatusSentinelKey');
  if (!raw?.length) return null;
  try {
    const fields = pbFields(raw);
    const plan = one(fields, 36);
    const planFields = Buffer.isBuffer(plan) ? pbFields(plan) : [];
    const list = one(fields, 33);
    const models = [];

    for (const entry of Buffer.isBuffer(list) ? pbFields(list).filter((y) => y.f === 1) : []) {
      const mFields = pbFields(entry.v);
      const id = one(mFields, 2);
      const q = one(mFields, 15);
      const quota = Buffer.isBuffer(q) ? pbFields(q) : null;
      const reset = quota && one(quota, 2);
      models.push({
        id: Buffer.isBuffer(id) ? one(pbFields(id), 1) || 0 : 0,
        name: text(one(mFields, 1)),
        left: quota ? (Buffer.isBuffer(one(quota, 1)) ? one(quota, 1).readFloatLE(0) : 0) : null,
        resetsAt: Buffer.isBuffer(reset) ? (one(pbFields(reset), 1) || 0) * 1000 : 0,
      });
    }

    return {
      name: text(one(fields, 3)),
      email: text(one(fields, 7)),
      tier: text(one(planFields, 1)),
      tierName: text(one(planFields, 2)),
      models,
    };
  } catch {
    return null;
  }
}

/**
 * Decode the last selected agent model id from preferences, or `0` if unknown.
 */
export function pickedModel(value) {
  const raw = unwrap(value).get('last_selected_agent_model_sentinel_key');
  if (!raw?.length) return 0;
  try {
    return pbFields(raw).find((y) => typeof y.v === 'number')?.v || 0;
  } catch {
    return 0;
  }
}

const family = (name) => String(name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();

/**
 * Group model quotas by family, placing the picked model's family first and resetting expired windows.
 */
export function quotaRows(models, picked = 0, now = Date.now()) {
  const families = new Map();
  for (const model of models || []) {
    if (model.left === null || model.left === undefined) continue;
    const key = family(model.name);
    const left = model.resetsAt && model.resetsAt <= now ? 1 : model.left;
    const existing = families.get(key);
    if (!existing || left < existing.left) {
      families.set(key, {
        key,
        label: key,
        left,
        resetsAt: model.resetsAt,
        picked: Boolean(existing?.picked || model.id === picked),
      });
    } else if (model.id === picked) {
      existing.picked = true;
    }
  }
  return [...families.values()]
    .sort((a, b) => Number(b.picked) - Number(a.picked))
    .map((row) => ({ ...row, pct: Math.round((1 - row.left) * 100) }));
}

/**
 * Resolve the default path to Antigravity's `state.vscdb`.
 */
export function defaultStateDbPath(env = process.env, homedir = os.homedir()) {
  return (
    env.ANTIGRAVITY_STATE_DB ||
    path.join(
      env.APPDATA || path.join(homedir, 'AppData', 'Roaming'),
      'Antigravity',
      'User',
      'globalStorage',
      'state.vscdb'
    )
  );
}

/**
 * Read Antigravity account and quota data from `state.vscdb` in read-only mode via `node:sqlite`.
 * Never throws: degrades cleanly to `{ available: false, error, account: null, picked: 0, rows: [], updatedAt }`.
 */
export async function readAntigravityQuota({ dbPath, now = Date.now } = {}) {
  const targetPath = dbPath || defaultStateDbPath();
  let db = null;
  try {
    if (!fs.existsSync(targetPath)) {
      return {
        available: false,
        error: `State DB not found: ${targetPath}`,
        account: null,
        picked: 0,
        rows: [],
        updatedAt: now(),
      };
    }

    const { DatabaseSync } = await import('node:sqlite');
    db = new DatabaseSync(targetPath, { readOnly: true });
    const stmt = db.prepare('SELECT key, value FROM ItemTable WHERE key IN (?, ?)');
    const records = stmt.all(KEYS.status, KEYS.prefs);
    const byKey = new Map(records.map((r) => [r.key, r.value]));

    const status = byKey.has(KEYS.status) ? statusOf(byKey.get(KEYS.status)) : null;
    const picked = byKey.has(KEYS.prefs) ? pickedModel(byKey.get(KEYS.prefs)) : 0;
    const account = status
      ? {
          name: status.name,
          email: status.email,
          tier: status.tier,
          tierName: status.tierName,
        }
      : null;

    const currentNow = now();
    const rows = status ? quotaRows(status.models, picked, currentNow) : [];

    return {
      available: true,
      account,
      picked,
      rows,
      updatedAt: currentNow,
    };
  } catch (err) {
    return {
      available: false,
      error: String(err?.message || err),
      account: null,
      picked: 0,
      rows: [],
      updatedAt: now(),
    };
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore errors while closing a possibly broken handle
    }
  }
}
