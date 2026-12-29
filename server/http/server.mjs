import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { classifySquad, classifyTool } from '../squads/classifier.mjs';
import { EDIT_TOOLS } from '../safety/undo.mjs';
import { dangerKey } from '../safety/danger.mjs';
import { isLoopback, isTunnelAllowedPost } from './auth.mjs';
import { computeMegazord, projectName } from '../secretary/megazord.mjs';
import { defaultLanInfo, handleTaskAndLanRoutes } from './tasks-routes.mjs';
import { THEME_IDS } from '../../src/studio/themes/contract.js';

const VALID_THEMES = new Set(THEME_IDS);

const MAX_BODY_BYTES = 1024 * 1024;
const RING_LIMIT = 200;
const FEED_LIMIT = 150;
const CHAT_LIMIT = 200;
const COOKIE_TTL_SEC = 24 * 60 * 60;
const EMPTY_QUOTA = { available: false, account: null, picked: 0, rows: [], updatedAt: 0 };
const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const PIN_REQUIRED_HTML = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sentai Studio — PIN Required</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e5edf7;font-family:system-ui,sans-serif}main{width:min(92vw,360px);padding:24px;border-radius:14px;background:#131d31;border:1px solid #263653}h1{margin:0 0 8px;font-size:1.2rem;color:#00acc1}p{margin:0;font-size:.92rem;color:#9eb1cc}</style></head><body><main><h1>Sentai Studio</h1><p>Set a PIN on localhost before remote access.</p></main></body></html>`;
const LOGIN_HTML = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sentai Studio — PIN Login</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e5edf7;font-family:system-ui,sans-serif}form{width:min(92vw,340px);padding:24px;border-radius:14px;background:#131d31;border:1px solid #263653;display:grid;gap:12px}h1{margin:0;font-size:1.2rem;color:#00acc1}p{margin:0;font-size:.88rem;color:#9eb1cc}input,button{padding:11px 12px;border-radius:10px;border:1px solid #304569;font-size:1rem}input{background:#0b1220;color:#fff;letter-spacing:.18em;text-align:center}button{background:#1e88e5;color:#fff;border:0;font-weight:600;cursor:pointer}#err{min-height:1.1em;color:#ef5350;font-size:.85rem}</style></head><body><form id="f"><h1>Sentai Studio</h1><p>Enter PIN (6-10 digits) to continue.</p><input id="p" type="password" inputmode="numeric" pattern="[0-9]{6,10}" maxlength="10" autocomplete="one-time-code" required><button type="submit">Unlock</button><div id="err"></div></form><script>f.onsubmit=async e=>{e.preventDefault();err.textContent='';const r=await fetch('/api/pin/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({pin:p.value})});if(r.ok){location.href='/';return;}const d=await r.json().catch(()=>({}));err.textContent=r.status===429?'Too many attempts. Try again later.':(d.error||'Invalid PIN');};</script></body></html>`;

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) { req.destroy(); return reject(Object.assign(new Error('Payload too large'), { status: 413 })); }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return reject(Object.assign(new Error('JSON object required'), { status: 400 }));
        resolve(parsed);
      } catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

const isSocketLoopback = (req) => LOOPBACK_ADDRS.has(String(req?.socket?.remoteAddress || '').trim());

function parseHostname(h) {
  const raw = String(h || '').trim().toLowerCase();
  if (!raw || /\s/.test(raw)) return '';
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    if (end <= 1) return '';
    const rest = raw.slice(end + 1);
    return !rest || /^:\d+$/.test(rest) ? raw.slice(1, end) : '';
  }
  const idx = raw.indexOf(':');
  if (idx === -1) return raw;
  return raw.indexOf(':', idx + 1) === -1 && /^\d+$/.test(raw.slice(idx + 1)) ? raw.slice(0, idx) : '';
}

function isLocalOrPrivateIp(hostname) {
  const ip = hostname.startsWith('::ffff:') ? hostname.slice(7) : hostname;
  if (!net.isIP(ip)) return false;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) return true;
  } else if (/^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe80:/i.test(ip)) return true;
  return Object.values(os.networkInterfaces()).flat().some((info) => info && info.address.toLowerCase() === hostname);
}

export function isAllowedHost(req, configuredHost) {
  const hostname = parseHostname(req?.headers?.host);
  if (!hostname) return false;
  const rawCfg = String(configuredHost || '').trim().toLowerCase();
  const cfg = net.isIPv6(rawCfg) ? rawCfg : parseHostname(rawCfg);
  if (['localhost', '127.0.0.1', '::1'].includes(hostname) || (cfg && hostname === cfg)) return true;
  if ((cfg === '0.0.0.0' || cfg === '::') && isLocalOrPrivateIp(hostname)) return true;
  const cf = String(req?.headers?.['cf-connecting-ip'] || '').trim();
  const viaTunnel = Boolean(req?.viaTunnel || (cf && isSocketLoopback(req)));
  return viaTunnel && hostname.endsWith('.trycloudflare.com') && hostname.length > 18;
}

function isSameOrigin(req) {
  const origin = String(req.headers?.origin || '').trim();
  if (!origin) return true;
  try { return new URL(origin).host.toLowerCase() === String(req.headers?.host || '').toLowerCase(); } catch { return false; }
}

export function clientIp(req) {
  if (isSocketLoopback(req)) {
    const cf = String(req.headers?.['cf-connecting-ip'] || '').trim();
    if (cf) return cf;
    const xff = String(req.headers?.['x-forwarded-for'] || '').trim();
    if (xff) return xff.split(',')[0].trim();
  }
  return String(req?.socket?.remoteAddress || '').trim() || 'unknown';
}

const makeCookieHeader = (req, token) =>
  `sentai_auth=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_TTL_SEC}${req.headers?.['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;

const normalizeUsage = (raw) => (!raw || typeof raw !== 'object' ? undefined
  : { ...(raw.model ? { model: raw.model } : {}), in: Number(raw.in) || 0, cacheRead: Number(raw.cacheRead) || 0, out: Number(raw.out) || 0 });

function normalizeTelemetry(raw, sessionCount) {
  const mem = raw?.memory ?? { total: 0, used: 0, compressed: 0, swapTotal: 0, swapUsed: 0, pressure: 'normal' };
  const disk = raw?.disk ?? { total: 0, free: 0, used: 0 };
  const processes = Array.isArray(raw?.processes) ? raw.processes : [];
  const listeners = raw?.listeners && typeof raw.listeners === 'object' ? raw.listeners : {};
  const cores = Math.max(1, os.cpus().length || 1);
  const cpuSum = processes.reduce((sum, p) => sum + (Number(p?.cpu) || 0), 0);
  const devServers = processes
    .filter((p) => Array.isArray(listeners[p.pid]) && listeners[p.pid].length > 0)
    .map((p) => ({ pid: p.pid, name: p.comm || '', args: p.args || '', ports: listeners[p.pid], mem: p.mem || 0 }));
  const ts = Number(raw?.ts) || Date.now();
  return {
    at: ts, ts, mem: { ...mem, pct: mem.total > 0 ? Math.round((mem.used / mem.total) * 100) : 0 }, memory: mem,
    cpu: { percent: Math.min(100, Math.round((cpuSum / cores) * 10) / 10), cores, load: 0 },
    disk, tight: mem.pressure === 'critical' || mem.pressure === 'warn', diskTight: false,
    devServers, sessions: sessionCount, apps: [], orphans: [], trend: [], tips: [], cleanups: [], processes, listeners,
  };
}

function loadChat(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  try { const p = JSON.parse(fs.readFileSync(filePath, 'utf8')); return Array.isArray(p) ? p.slice(-CHAT_LIMIT) : []; } catch { return []; }
}

/**
 * Create the modular Sentai Studio HTTP/SSE server with DNS-rebinding, origin, and PIN gates.
 */
export function createSentaiServer({
  dataDir = '', port = 4320, host = '127.0.0.1', squadConfig = [], quotaReader = null,
  undo = null, loopGuard = null, vault = null, telemetry = null, pinGuard = null,
  prefs = null, chatFile = null, nextHandler = null, keepAliveMs = 15_000,
  taskStore = null, dispatcher = null, lanHostProvider = defaultLanInfo,
} = {}) {
  const sessions = new Map();
  const startedAt = Date.now();
  const feed = [];
  const ring = [];
  const sseClients = new Set();
  const resolvedChatFile = chatFile || (dataDir ? path.join(dataDir, 'chat.json') : null);
  const chat = loadChat(resolvedChatFile);
  let seq = 0;
  let cachedQuota = { ...EMPTY_QUOTA };
  let lastMegazordJson = JSON.stringify(computeMegazord(sessions.values()));
  const getLang = () => (prefs?.lang?.() === 'en' ? 'en' : 'vi');
  const getTheme = () => {
    const theme = prefs?.get?.('theme', 'office');
    return typeof theme === 'string' && VALID_THEMES.has(theme) ? theme : 'office';
  };

  function broadcast(msg) {
    seq += 1;
    ring.push({ seq, msg });
    if (ring.length > RING_LIMIT) ring.shift();
    const frame = `data: ${JSON.stringify(msg)}\n\n`;
    for (const res of sseClients) if (!res.writableEnded) res.write(frame);
  }

  function appendFeed(entry) {
    const item = { at: Date.now(), ...entry };
    feed.push(item);
    if (feed.length > FEED_LIMIT) feed.shift();
    broadcast({ k: 'feed', item });
  }

  function emitMegazordIfChanged() {
    const megazord = computeMegazord(sessions.values());
    const serialized = JSON.stringify(megazord);
    if (serialized !== lastMegazordJson) {
      lastMegazordJson = serialized;
      broadcast({ k: 'megazord', megazord });
    }
  }

  const getSessionList = () => Array.from(sessions.values()).sort((a, b) => (b.lastEventAt || 0) - (a.lastEventAt || 0));
  const buildSnap = (req) => {
    const list = getSessionList();
    const stats = { total: list.length, running: list.filter((s) => s.status === 'running').length, stuck: list.filter((s) => Boolean(s.stuck)).length, danger: list.filter((s) => Boolean(s.danger)).length };
    return {
      k: 'snap', lang: getLang(), theme: getTheme(), sessions: list, feed: feed.slice(-100), stats, quota: cachedQuota,
      local: req ? isLoopback(req) : true, todos: [], chat: chat.slice(-100),
      tasks: taskStore ? taskStore.list() : [], megazord: computeMegazord(sessions.values()),
    };
  };

  function publishSession(raw) {
    if (!raw?.sid) return null;
    if (raw.evicted) {
      sessions.delete(raw.sid);
      broadcast({ k: 'sess_evict', sid: raw.sid });
      emitMegazordIfChanged();
      return null;
    }
    const prev = sessions.get(raw.sid) || {};
    const cwd = raw.cwd ?? prev.cwd ?? '';
    const usage = raw.usage !== undefined ? normalizeUsage(raw.usage) : prev.usage;
    const enriched = {
      ...prev, ...raw, cwd, squad: classifySquad(cwd, squadConfig), project: projectName(cwd),
      ranger: raw.ranger ?? prev.ranger ?? 'blue', zone: raw.zone ?? prev.zone ?? 'WorkDesks',
      danger: raw.danger !== undefined ? raw.danger : (prev.danger ?? null),
      stuck: loopGuard?.isTripped?.(raw.sid) ? loopGuard.info(raw.sid) : null,
      canUndo: Boolean(undo?.list?.(raw.sid)?.length), ...(usage ? { usage } : {}),
    };
    sessions.set(raw.sid, enriched);
    broadcast({ k: 'sess', session: enriched });
    if (taskStore?.syncFromSession?.(enriched)) broadcast({ k: 'tasks', tasks: taskStore.list() });
    emitMegazordIfChanged();
    return enriched;
  }

  async function handleBrainEvent(ev) {
    if (!ev?.sid) return;
    const nowMs = Date.now();
    const prev = sessions.get(ev.sid) || { sid: ev.sid, cwd: '', title: '' };
    const cwd = ev.cwd || prev.cwd || '';
    if (ev.event === 'prompt') {
      undo?.prompt?.(ev.sid, ev.prompt || '');
      publishSession({ ...prev, sid: ev.sid, cwd, title: prev.title || String(ev.prompt || '').slice(0, 80), lastPrompt: ev.prompt || '', lastError: null, status: 'running', danger: null, lastEventAt: nowMs });
      appendFeed({ sid: ev.sid, type: 'prompt', label: String(ev.prompt || '').slice(0, 120) });
    } else if (ev.event === 'tool_start') {
      const tool = classifyTool(ev.toolName, ev.toolInput);
      const danger = dangerKey({ toolName: ev.toolName, toolInput: ev.toolInput });
      if (EDIT_TOOLS.has(ev.toolName) && tool.file) undo?.before?.(ev.sid, tool.file);
      publishSession({ ...prev, sid: ev.sid, cwd, status: 'running', ranger: tool.ranger, zone: tool.zone, danger, usage: ev.usage ?? prev.usage, lastEventAt: nowMs });
      appendFeed({ sid: ev.sid, type: tool.type, ranger: tool.ranger, label: tool.label, ...(danger ? { danger } : {}) });
    } else if (ev.event === 'tool_end' || ev.event === 'tool_error') {
      const failed = ev.event === 'tool_error';
      loopGuard?.record?.(ev.sid, ev.toolName, ev.toolInput, failed);
      const errText = failed ? String(ev.error || 'Tool error').slice(0, 120) : null;
      publishSession({ ...prev, sid: ev.sid, cwd, lastError: errText, lastEventAt: nowMs });
      if (failed) appendFeed({ sid: ev.sid, type: 'error', label: errText });
    } else if (ev.event === 'stop') {
      undo?.stop?.(ev.sid);
      publishSession({ ...prev, sid: ev.sid, cwd, status: 'idle', danger: null, lastError: null, usage: ev.usage ?? prev.usage, lastEventAt: nowMs });
    }
  }

  async function refreshQuota() {
    if (!quotaReader) return cachedQuota;
    try {
      cachedQuota = (await quotaReader()) || { ...EMPTY_QUOTA, updatedAt: Date.now() };
      broadcast({ k: 'quota', quota: cachedQuota });
    } catch { cachedQuota = { ...EMPTY_QUOTA, updatedAt: Date.now() }; }
    return cachedQuota;
  }

  const keepAliveTimer = setInterval(() => { for (const res of sseClients) if (!res.writableEnded) res.write(': keepalive\n\n'); }, keepAliveMs);
  keepAliveTimer.unref?.();

  async function handlePost(pathname, req, res, local, ip, body) {
    if (pathname === '/api/chat') {
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
      if (!text) return sendJson(res, 400, { ok: false, error: 'empty_message' });
      const message = { id: `m-${Date.now()}-${chat.length}`, sender: String(body.sender || 'Alpha').slice(0, 40), role: String(body.role || 'user').slice(0, 20), text, at: Date.now() };
      chat.push(message);
      if (chat.length > CHAT_LIMIT) chat.shift();
      if (resolvedChatFile) { fs.mkdirSync(path.dirname(resolvedChatFile), { recursive: true }); fs.writeFileSync(resolvedChatFile, JSON.stringify(chat, null, 2) + '\n', 'utf8'); }
      broadcast({ k: 'chat', message });
      return sendJson(res, 200, { ok: true, message });
    }
    if ((pathname.replace(/\/+$/, '') || '/') === '/api/pin/verify') {
      if (!pinGuard) return sendJson(res, 503, { ok: false, error: 'pin_unavailable' });
      const v = pinGuard.verify(ip, body.pin);
      if (v.locked) return sendJson(res, 429, { ok: false, locked: true, retryAfterMs: v.retryAfterMs });
      if (!v.ok) return sendJson(res, 401, { ok: false, error: 'invalid_pin', attemptsLeft: v.attemptsLeft });
      return sendJson(res, 200, { ok: true }, { 'set-cookie': makeCookieHeader(req, pinGuard.signCookie(body.pin, Date.now() + COOKIE_TTL_SEC * 1000, 'pin')) });
    }
    if (pathname === '/api/pin') {
      if (!pinGuard) return sendJson(res, 503, { ok: false, error: 'pin_unavailable' });
      if (!local) {
        if (!pinGuard.hasPin()) return sendJson(res, 403, { ok: false, error: 'loopback_required' });
        const v = pinGuard.verify(ip, body.current);
        if (v.locked) return sendJson(res, 429, { ok: false, locked: true, retryAfterMs: v.retryAfterMs });
        if (!v.ok) return sendJson(res, 401, { ok: false, error: 'invalid_current_pin', attemptsLeft: v.attemptsLeft });
      }
      try { pinGuard.setPin(body.pin); } catch (err) {
        return sendJson(res, 400, { ok: false, error: err?.code === 'WEAK_PIN' ? 'weak_pin' : 'invalid_pin' });
      }
      const headers = !local ? { 'set-cookie': makeCookieHeader(req, pinGuard.signCookie(body.pin, Date.now() + COOKIE_TTL_SEC * 1000, 'pin')) } : {};
      return sendJson(res, 200, { ok: true, hasPin: true }, headers);
    }
    if (pathname === '/api/prefs') {
      if (!local) return sendJson(res, 403, { ok: false, error: 'loopback_only' });
      const entries = Object.entries(body || {});
      for (const [k, v] of entries) {
        if (k === 'lang' && v !== 'vi' && v !== 'en') return sendJson(res, 400, { ok: false, error: 'invalid_lang' });
        if (k === 'theme' && (typeof v !== 'string' || !VALID_THEMES.has(v))) {
          return sendJson(res, 400, { ok: false, error: 'invalid_theme' });
        }
      }
      const prevLang = getLang();
      const prevTheme = getTheme();
      for (const [k, v] of entries) {
        if (['string', 'number', 'boolean'].includes(typeof v)) prefs?.set(k, v);
      }
      if (getLang() !== prevLang) broadcast({ k: 'lang', lang: getLang() });
      if (getTheme() !== prevTheme) broadcast({ k: 'theme', theme: getTheme() });
      return sendJson(res, 200, { ok: true, prefs: prefs ? prefs.all() : { lang: getLang(), theme: getTheme() } });
    }
    if (pathname === '/api/undo') {
      if (!undo) return sendJson(res, 503, { ok: false, error: 'undo_unavailable' });
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      const action = body.action || 'plan';
      if (!id) return sendJson(res, 400, { ok: false, error: 'missing_id' });
      if (action !== 'plan' && action !== 'apply') return sendJson(res, 400, { ok: false, error: 'invalid_action' });
      return sendJson(res, 200, { ok: true, ...(await undo[action](id)) });
    }
    if (pathname === '/api/loop/reset') {
      if (!loopGuard) return sendJson(res, 503, { ok: false, error: 'loop_guard_unavailable' });
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id) return sendJson(res, 400, { ok: false, error: 'missing_id' });
      loopGuard.reset(id);
      if (sessions.has(id)) publishSession({ ...sessions.get(id), stuck: null });
      return sendJson(res, 200, { ok: true, id });
    }
    return false;
  }

  async function handleRequest(req, res) {
    if (!isAllowedHost(req, host)) return sendJson(res, 403, { error: 'forbidden_host' });
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const { pathname } = url;
    const cleanPath = pathname.replace(/\/+$/, '') || '/';
    const method = req.method || 'GET';
    if ((method === 'POST' || method === 'PATCH' || method === 'DELETE') && !isSameOrigin(req)) return sendJson(res, 403, { error: 'cross_origin_forbidden' });
    const local = isLoopback(req);
    const sendHtml = (status, html) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(html); };
    if (!local && method === 'POST' && !isTunnelAllowedPost(pathname)) return sendJson(res, 403, { error: 'forbidden_remote_action' });
    if (!local && cleanPath === '/api/lan') return sendJson(res, 403, { ok: false, error: 'loopback_only' });
    if (!local && !pinGuard?.hasPin?.()) {
      return method === 'GET' && (pathname === '/' || pathname === '/login')
        ? sendHtml(403, PIN_REQUIRED_HTML)
        : sendJson(res, 403, { ok: false, error: 'pin_required', message: 'Set a PIN on localhost before remote access.' });
    }
    if (!local && !(method === 'POST' && cleanPath === '/api/pin/verify') && !pinGuard.verifyCookie(req.headers.cookie)) {
      return method === 'GET' && (pathname === '/' || pathname === '/login') ? sendHtml(200, LOGIN_HTML) : sendJson(res, 401, { error: 'auth_required' });
    }
    if (method === 'GET' && cleanPath === '/api/health') {
      const addr = server.address();
      const activePort = typeof addr === 'object' && addr?.port ? addr.port : port;
      return sendJson(res, 200, {
        ok: true,
        service: 'sentai-studio',
        version: '0.1.0',
        pid: process.pid,
        port: activePort,
        host,
        uptimeSec: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
        sessions: sessions.size,
        theme: getTheme(),
      });
    }
    if (method === 'GET' && pathname === '/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      res.flushHeaders?.();
      sseClients.add(res);
      res.write(`data: ${JSON.stringify(buildSnap(req))}\n\n`);
      req.on('close', () => sseClients.delete(res));
      return;
    }
    if (method === 'GET' && pathname === '/api/live') {
      const since = Number.parseInt(url.searchParams.get('since') ?? '-1', 10);
      const msgs = Number.isNaN(since) || since < 0 || since > seq || ring.length === 0 || since < ring[0].seq - 1 ? [buildSnap(req)] : ring.filter((i) => i.seq > since).map((i) => i.msg);
      return sendJson(res, 200, { seq, msgs });
    }
    if (method === 'GET' && pathname === '/api/quota') return sendJson(res, 200, await refreshQuota());
    if (method === 'GET' && pathname === '/api/vault') {
      const q = (url.searchParams.get('q') || '').trim();
      return sendJson(res, 200, { items: vault ? (q ? await vault.search(q) : await vault.list()) : [] });
    }
    if (method === 'GET' && pathname.startsWith('/api/vault/')) {
      let sid;
      try { sid = decodeURIComponent(pathname.slice('/api/vault/'.length)); } catch (err) {
        if (err instanceof URIError) return sendJson(res, 400, { ok: false, error: 'invalid_sid' });
        throw err;
      }
      const item = vault ? await vault.get(sid) : null;
      return item ? sendJson(res, 200, item) : sendJson(res, 404, { error: 'not_found' });
    }
    if (method === 'GET' && (pathname === '/api/system' || pathname === '/api/sys')) return sendJson(res, 200, normalizeTelemetry(telemetry ? await telemetry.snapshot() : null, sessions.size));
    if (method === 'GET' && pathname === '/api/chat') return sendJson(res, 200, { messages: chat.slice(-100) });
    if (await handleTaskAndLanRoutes({
      method, cleanPath, req, res, local, taskStore, dispatcher, lanHostProvider,
      getPort: () => { const addr = server.address(); return typeof addr === 'object' && addr?.port ? addr.port : port; },
      host, hasPin: () => Boolean(pinGuard?.hasPin?.()), broadcast, readJsonBody, sendJson,
    })) return;
    if (method === 'POST') {
      let body;
      try { body = await readJsonBody(req); } catch (err) { return sendJson(res, err.status || 400, { ok: false, error: err.message }); }
      if ((await handlePost(pathname, req, res, local, clientIp(req), body)) !== false) return;
    }
    if (nextHandler) { req.headers['x-sentai-lang'] = getLang(); req.headers['x-office-lang'] = getLang(); return nextHandler(req, res); }
    sendJson(res, 404, { error: 'not_found' });
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch(() => (!res.headersSent ? sendJson(res, 500, { error: 'internal_error' }) : res.end()));
  });
  const listen = (p = port, h = host) => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(p, h, () => {
      server.off('error', reject);
      const addr = server.address();
      resolve(typeof addr === 'object' && addr ? { port: addr.port, host: h } : { port: p, host: h });
    });
  });
  const close = () => {
    clearInterval(keepAliveTimer);
    for (const res of sseClients) res.end();
    sseClients.clear();
    return new Promise((resolve) => (!server.listening ? resolve() : server.close(() => resolve())));
  };
  return { server, listen, close, broadcast, publishSession, handleBrainEvent, refreshQuota, getSessions: getSessionList };
}
