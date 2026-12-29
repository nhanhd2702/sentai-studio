import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const PIN_RE = /^\d{6,10}$/;

const COOKIE_NAME = 'sentai_auth';
const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const TUNNEL_ALLOWED_POSTS = new Set([
  '/api/pin',
  '/api/pin/verify',
  '/api/undo',
  '/api/loop/reset',
  '/api/chat',
]);
const ASC_SEQ = '01234567890123456789';
const DESC_SEQ = '98765432109876543210';
const SCRYPT_OPTS = { N: 1024, r: 8, p: 1 };

/**
 * Return true when a candidate PIN is missing, malformed, repetitive, sequential, or low-entropy.
 */
export function isWeakPin(pin) {
  if (typeof pin !== 'string' || !PIN_RE.test(pin)) return true;
  if (/^(\d)\1+$/.test(pin)) return true;
  if (ASC_SEQ.includes(pin) || DESC_SEQ.includes(pin)) return true;
  if (new Set(pin).size <= 2) return true;
  return false;
}

/**
 * Generate a cryptographically random 6-digit strong PIN.
 */
export function generatePin() {
  for (;;) {
    const candidate = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    if (!isWeakPin(candidate)) return candidate;
  }
}

function getHeader(req, name) {
  const headers = req?.headers;
  if (!headers) return '';
  const direct = headers[name];
  if (typeof direct === 'string') return direct.trim();
  if (Array.isArray(direct) && direct.length > 0) return String(direct[0]).trim();
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && v != null) {
      return Array.isArray(v) ? String(v[0] ?? '').trim() : String(v).trim();
    }
  }
  return '';
}

/**
 * Return true only for direct loopback requests without tunnel or forwarding headers.
 */
export function isLoopback(req) {
  if (!req || req.viaTunnel) return false;
  if (getHeader(req, 'cf-connecting-ip')) return false;
  if (getHeader(req, 'x-forwarded-for')) return false;
  if (getHeader(req, 'forwarded')) return false;
  if (getHeader(req, 'x-real-ip')) return false;
  const addr = String(req.socket?.remoteAddress || '').trim();
  return LOOPBACK_ADDRS.has(addr);
}

/**
 * Return true when a POST pathname is allowed over remote LAN or tunnel access.
 */
export function isTunnelAllowedPost(pathname) {
  const clean = String(pathname || '').split('?')[0].replace(/\/+$/, '') || '/';
  return (
    TUNNEL_ALLOWED_POSTS.has(clean) ||
    clean === '/api/tasks' ||
    /^\/api\/tasks\/[^/]+\/dispatch$/.test(clean)
  );
}

function hashPin(pin, salt) {
  return crypto.scryptSync(String(pin ?? ''), String(salt), 32, SCRYPT_OPTS).toString('hex');
}

function safeEqualBuf(a, b) {
  if (!Buffer.isBuffer(a) || !Buffer.isBuffer(b) || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readAuthFile(authPath) {
  try {
    const raw = JSON.parse(fs.readFileSync(authPath, 'utf8'));
    if (raw && typeof raw === 'object' && typeof raw.secret === 'string' && raw.secret) {
      return {
        pinHash: typeof raw.pinHash === 'string' && raw.pinHash ? raw.pinHash : null,
        salt: typeof raw.salt === 'string' && raw.salt ? raw.salt : null,
        secret: raw.secret,
        updatedAt: Number(raw.updatedAt) || 0,
      };
    }
  } catch {
    // Missing or unreadable auth file starts unconfigured.
  }
  return {
    pinHash: null,
    salt: null,
    secret: crypto.randomBytes(32).toString('hex'),
    updatedAt: 0,
  };
}

function writeAuthFile(authPath, data) {
  fs.mkdirSync(path.dirname(authPath), { recursive: true });
  const tmpPath = `${authPath}.tmp`;
  const payload = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.renameSync(tmpPath, authPath);
  } catch (err) {
    if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
      fs.copyFileSync(tmpPath, authPath);
      fs.unlinkSync(tmpPath);
    } else {
      throw err;
    }
  }
  try {
    fs.chmodSync(authPath, 0o600);
  } catch {
    // Best-effort permission hardening across filesystems.
  }
}

function parseCookieValue(cookieHeader, name) {
  if (typeof cookieHeader !== 'string' || !cookieHeader) return '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return part.slice(idx + 1).trim();
    }
  }
  return '';
}

function signPayload(secret, expStr, kind, pinHash) {
  return crypto
    .createHmac('sha256', secret)
    .update(`${expStr}.${kind}.${pinHash}`)
    .digest();
}

/**
 * Create a persisted PIN guard with per-IP brute-force lockout and HMAC-signed cookies.
 */
export function createPinGuard({
  dataDir,
  maxAttempts = 5,
  lockoutMs = 15 * 60 * 1000,
  now = Date.now,
} = {}) {
  const resolvedDir = path.resolve(dataDir);
  const authPath = path.join(resolvedDir, 'auth.json');
  const limit = Math.max(1, Number(maxAttempts) || 5);
  const lockDuration = Math.max(1000, Number(lockoutMs) || 15 * 60 * 1000);
  const failures = new Map();
  let state = readAuthFile(authPath);

  function ipKey(ip) {
    return String(ip || 'unknown').trim() || 'unknown';
  }

  function hasPin() {
    return Boolean(state.pinHash && state.salt && state.secret);
  }

  function isLocked(ip) {
    const key = ipKey(ip);
    const entry = failures.get(key);
    if (!entry || !entry.lockedUntil) return false;
    const t = Number(now());
    if (entry.lockedUntil > t) return true;
    failures.delete(key);
    return false;
  }

  function setPin(newPin) {
    if (isWeakPin(newPin)) {
      const err = new Error('Weak PIN rejected');
      err.code = 'WEAK_PIN';
      throw err;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const pinHash = hashPin(newPin, salt);
    const secret = crypto.randomBytes(32).toString('hex');
    state = { pinHash, salt, secret, updatedAt: Number(now()) };
    writeAuthFile(authPath, state);
  }

  function verify(ip, pin) {
    const key = ipKey(ip);
    const t = Number(now());
    const entry = failures.get(key);
    if (entry && entry.lockedUntil > 0) {
      if (entry.lockedUntil > t) {
        return { ok: false, locked: true, retryAfterMs: entry.lockedUntil - t };
      }
      failures.delete(key);
    }

    if (!hasPin()) {
      return { ok: false, locked: false, attemptsLeft: limit };
    }

    const ok =
      typeof pin === 'string' &&
      PIN_RE.test(pin) &&
      safeEqualBuf(Buffer.from(hashPin(pin, state.salt), 'hex'), Buffer.from(state.pinHash, 'hex'));

    if (ok) {
      failures.delete(key);
      return { ok: true, locked: false };
    }

    const nextCount = (failures.get(key)?.count || 0) + 1;
    if (nextCount >= limit) {
      failures.set(key, { count: nextCount, lockedUntil: t + lockDuration });
      return { ok: false, locked: true, retryAfterMs: lockDuration };
    }

    failures.set(key, { count: nextCount, lockedUntil: 0 });
    return { ok: false, locked: false, attemptsLeft: limit - nextCount };
  }

  function signCookie(pin, expMs, kind = 'pin') {
    if (!hasPin()) {
      throw new Error('PIN not configured');
    }
    const exp = Math.floor(Number(expMs));
    const kindSafe = /^[a-z0-9_-]+$/i.test(String(kind)) ? String(kind) : 'pin';
    const expStr = String(exp);
    const pinHash = hashPin(pin, state.salt);
    const sigHex = signPayload(state.secret, expStr, kindSafe, pinHash).toString('hex');
    return `${expStr}.${kindSafe}.${sigHex}`;
  }

  function verifyCookie(cookieHeader, nowMs = now()) {
    if (!hasPin()) return false;
    const token = parseCookieValue(cookieHeader, COOKIE_NAME);
    if (!token) return false;
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const [expStr, kind, sigHex] = parts;
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || exp <= Number(nowMs)) return false;
    if (!/^[a-z0-9_-]+$/i.test(kind)) return false;
    if (!/^[0-9a-f]+$/i.test(sigHex) || sigHex.length % 2 !== 0) return false;
    const expected = signPayload(state.secret, expStr, kind, state.pinHash);
    const provided = Buffer.from(sigHex, 'hex');
    return safeEqualBuf(provided, expected);
  }

  return { hasPin, setPin, isLocked, verify, signCookie, verifyCookie };
}
