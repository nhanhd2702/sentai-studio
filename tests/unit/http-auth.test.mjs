import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createPrefs } from '../../server/config/prefs.mjs';
import { loadSquadConfig } from '../../server/squads/classifier.mjs';
import { createLoopGuard } from '../../server/safety/loops.mjs';
import { createTaskStore } from '../../server/secretary/tasks.mjs';
import { computeMegazord } from '../../server/secretary/megazord.mjs';
import {
  PIN_RE,
  isWeakPin,
  generatePin,
  isLoopback,
  isTunnelAllowedPost,
  createPinGuard,
} from '../../server/http/auth.mjs';
import { createSentaiServer, clientIp, isAllowedHost } from '../../server/http/server.mjs';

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
            // Non-JSON response (e.g. HTML login page).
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

function readFirstSseEvent(port) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, method: 'GET', path: '/stream' },
      (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buf += chunk;
          const idx = buf.indexOf('\n\n');
          if (idx !== -1) {
            const frame = buf.slice(0, idx);
            req.destroy();
            resolve({ status: res.statusCode, contentType: res.headers['content-type'], frame });
          }
        });
        res.on('error', () => {});
      }
    );
    req.on('error', reject);
    req.end();
  });
}

describe('http auth & PIN guard', () => {
  test('Review Focus #5: rejects weak PINs and locks IP after 5 failed attempts', () => {
    assert.ok(PIN_RE instanceof RegExp);
    assert.equal(isWeakPin('111111'), true);
    assert.equal(isWeakPin('123456'), true);
    assert.equal(isWeakPin('654321'), true);
    assert.equal(isWeakPin('12345'), true);
    assert.equal(isWeakPin('abc123'), true);
    assert.equal(isWeakPin('121212'), true);
    assert.equal(isWeakPin('112211'), true);
    assert.equal(isWeakPin('839201'), false);
    assert.equal(isWeakPin('948172'), false);

    const generated = generatePin();
    assert.match(generated, /^\d{6}$/);
    assert.equal(isWeakPin(generated), false);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-pin-'));
    let clock = 1_000_000;
    try {
      const guard = createPinGuard({ dataDir: dir, maxAttempts: 5, lockoutMs: 60_000, now: () => clock });
      assert.equal(guard.hasPin(), false);
      assert.throws(() => guard.setPin('123456'));
      guard.setPin('839201');
      assert.equal(guard.hasPin(), true);
      assert.equal(fs.existsSync(path.join(dir, 'auth.json')), true);

      for (let i = 0; i < 4; i++) assert.equal(guard.verify('1.2.3.4', '000000').ok, false);
      assert.equal(guard.isLocked('1.2.3.4'), false);
      assert.equal(guard.verify('1.2.3.4', '000000').locked, true);
      assert.equal(guard.verify('1.2.3.4', '839201').locked, true);
      clock += 61_000;
      assert.equal(guard.verify('1.2.3.4', '839201').ok, true);

      const cookie = guard.signCookie('839201', clock + 60_000, 'pin');
      assert.equal(guard.verifyCookie(`sentai_auth=${cookie}`, clock), true);
      assert.equal(guard.verifyCookie(`sentai_auth=${cookie}`, clock + 61_000), false);
      const badCookie = guard.signCookie('999111', clock + 60_000, 'pin');
      assert.equal(guard.verifyCookie(`sentai_auth=${badCookie}`, clock), false);

      guard.setPin('948172');
      assert.equal(guard.verifyCookie(`sentai_auth=${cookie}`, clock), false);

      // Non-PIN_RE strings still increment failure count & trigger lockout without invoking scrypt.
      for (let i = 0; i < 4; i++) {
        const res = guard.verify('5.6.7.8', 'not-a-pin');
        assert.equal(res.ok, false);
        assert.equal(res.locked, false);
        assert.equal(res.attemptsLeft, 4 - i);
      }
      assert.equal(guard.verify('5.6.7.8', 'x'.repeat(1000)).locked, true);
      assert.equal(guard.isLocked('5.6.7.8'), true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('tunnel allow-list blocks high-risk admin endpoints', () => {
    assert.equal(isTunnelAllowedPost('/api/pin'), true);
    assert.equal(isTunnelAllowedPost('/api/pin/verify'), true);
    assert.equal(isTunnelAllowedPost('/api/undo'), true);
    assert.equal(isTunnelAllowedPost('/api/loop/reset'), true);
    assert.equal(isTunnelAllowedPost('/api/chat'), true);
    assert.equal(isTunnelAllowedPost('/api/tasks'), true);
    assert.equal(isTunnelAllowedPost('/api/tasks/'), true);
    assert.equal(isTunnelAllowedPost('/api/tasks/t-123/dispatch'), true);
    assert.equal(isTunnelAllowedPost('/api/tasks/t-123/dispatch/'), true);
    assert.equal(isTunnelAllowedPost('/api/tasks/a/b/dispatch'), false);
    assert.equal(isTunnelAllowedPost('/api/lan'), false);
    assert.equal(isTunnelAllowedPost('/api/lan/'), false);
    assert.equal(isTunnelAllowedPost('/api/prefs'), false);
    assert.equal(isTunnelAllowedPost('/api/system/kill'), false);
    assert.equal(isTunnelAllowedPost('/api/system'), false);
  });

  test('isLoopback rejects tunnel and proxy-forwarded requests', () => {
    assert.equal(isLoopback({ socket: { remoteAddress: '127.0.0.1' }, headers: {} }), true);
    assert.equal(isLoopback({ socket: { remoteAddress: '::1' }, headers: {} }), true);
    assert.equal(isLoopback({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: {} }), true);
    assert.equal(isLoopback({ socket: { remoteAddress: '127.0.0.1' }, headers: {}, viaTunnel: true }), false);
    assert.equal(isLoopback({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '203.0.113.1' } }), false);
    assert.equal(isLoopback({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '203.0.113.2' } }), false);
    assert.equal(isLoopback({ socket: { remoteAddress: '127.0.0.1' }, headers: { forwarded: 'for=203.0.113.3' } }), false);
    assert.equal(isLoopback({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-real-ip': '203.0.113.4' } }), false);
    assert.equal(isLoopback({ socket: { remoteAddress: '192.168.1.50' }, headers: {} }), false);
  });
});

describe('Sentai HTTP/SSE server integration', () => {
  test('serves REST/SSE routes, enforces host/origin checks, injects lang header, and gates remote access', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-http-'));
    const prefs = createPrefs(dir);
    const pinGuard = createPinGuard({ dataDir: dir, maxAttempts: 5, lockoutMs: 60_000 });
    const loopGuard = createLoopGuard({ threshold: 2 });
    const squadConfig = loadSquadConfig(dir);

    const undoCalls = [];
    const undo = {
      list: (sid) => (sid === 's1' ? [{ id: 't1', fileCount: 1 }] : []),
      plan: async (sid) => {
        undoCalls.push(['plan', sid]);
        return { sid, turnId: 't1', files: [{ file: 'a.txt', action: 'restore' }] };
      },
      apply: async (sid) => {
        undoCalls.push(['apply', sid]);
        return { sid, turnId: 't1', restored: ['a.txt'], deleted: [], skipped: [] };
      },
    };

    const vault = {
      list: async () => [{ sid: 'v1', title: 'Sentai HQ' }],
      search: async (q) => (q === 'sentai' ? [{ sid: 'v1', title: 'Sentai HQ' }] : []),
      get: async (sid) => (sid === 'v1' ? { sid: 'v1', turns: [{ role: 'user', text: 'Hi' }] } : null),
    };

    const telemetry = {
      snapshot: async () => ({
        ts: 1_700_000_000_000,
        processes: [{ pid: 42, comm: 'node.exe', args: 'server/index.mjs', mem: 1024, cpu: 12 }],
        memory: { total: 1000, used: 400, compressed: 0, swapTotal: 500, swapUsed: 50, pressure: 'normal' },
        disk: { total: 5000, free: 3000, used: 2000 },
        listeners: { 42: [4320] },
      }),
    };

    const seenHeaders = [];
    const nextHandler = (req, res) => {
      seenHeaders.push({
        url: req.url,
        sentaiLang: req.headers['x-sentai-lang'],
        officeLang: req.headers['x-office-lang'],
      });
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
    };

    const srv = createSentaiServer({
      rootDir: dir,
      dataDir: dir,
      port: 0,
      host: '127.0.0.1',
      squadConfig,
      quotaReader: async () => ({
        available: true,
        account: { name: 'Commander', tierName: 'Google AI Pro' },
        picked: 1,
        rows: [{ key: 'Gemini 2.5 Pro', label: 'Gemini 2.5 Pro', left: 0.75, pct: 25 }],
        updatedAt: 1_700_000_000_000,
      }),
      undo,
      loopGuard,
      vault,
      telemetry,
      pinGuard,
      prefs,
      nextHandler,
      keepAliveMs: 30_000,
    });

    try {
      const { port } = await srv.listen(0, '127.0.0.1');

      // Seed a session via brain event helpers and trip loop guard
      await srv.handleBrainEvent({
        event: 'prompt',
        sid: 's1',
        cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
        prompt: 'Build Sentai server',
      });
      await srv.handleBrainEvent({
        event: 'tool_start',
        sid: 's1',
        cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
        toolName: 'run_command',
        toolInput: { CommandLine: 'git reset --hard' },
        usage: { model: 'gemini', in: 100, cacheRead: 20, out: 50 },
      });
      await srv.handleBrainEvent({
        event: 'tool_error',
        sid: 's1',
        toolName: 'run_command',
        toolInput: { CommandLine: 'git reset --hard' },
        error: 'failed',
      });
      await srv.handleBrainEvent({
        event: 'tool_error',
        sid: 's1',
        toolName: 'run_command',
        toolInput: { CommandLine: 'git reset --hard' },
        error: 'failed',
      });

      // Remote pre-PIN access fails closed (403) across admin, undo, and sensitive GET routes
      const prePinRemotePrefs = await httpReq({
        port,
        method: 'POST',
        path: '/api/prefs',
        headers: { 'x-forwarded-for': '203.0.113.5' },
        body: { lang: 'en' },
      });
      assert.equal(prePinRemotePrefs.status, 403);
      const prePinRemoteUndo = await httpReq({
        port,
        method: 'POST',
        path: '/api/undo',
        headers: { 'x-forwarded-for': '203.0.113.5' },
        body: { id: 's1', action: 'plan' },
      });
      assert.equal(prePinRemoteUndo.status, 403);
      assert.equal(prePinRemoteUndo.json.error, 'pin_required');
      const prePinRemoteVault = await httpReq({
        port,
        path: '/api/vault',
        headers: { 'x-forwarded-for': '203.0.113.5' },
      });
      assert.equal(prePinRemoteVault.status, 403);
      assert.equal(prePinRemoteVault.json.error, 'pin_required');

      // Pre-PIN remote GET / returns 403 HTML notice
      const prePinRemoteHome = await httpReq({
        port,
        path: '/',
        headers: { 'x-forwarded-for': '203.0.113.5' },
      });
      assert.equal(prePinRemoteHome.status, 403);
      assert.match(prePinRemoteHome.headers['content-type'], /text\/html/);

      // DNS rebinding Host check, malformed Host check (403 not 500), non-object JSON POST (400), & cross-origin POST check
      const badHost = await httpReq({ port, path: '/api/quota', headers: { host: 'evil.example' } });
      assert.equal(badHost.status, 403);
      const malformedHost = await httpReq({ port, path: '/api/quota', headers: { host: '[bad' } });
      assert.equal(malformedHost.status, 403);
      const nonObjectPost = await httpReq({ port, method: 'POST', path: '/api/prefs', body: ['invalid'] });
      assert.equal(nonObjectPost.status, 400);
      const crossOrigin = await httpReq({
        port,
        method: 'POST',
        path: '/api/prefs',
        headers: { origin: 'http://evil.example' },
        body: { lang: 'en' },
      });
      assert.equal(crossOrigin.status, 403);

      // GET /api/quota
      const quotaRes = await httpReq({ port, path: '/api/quota' });
      assert.equal(quotaRes.status, 200);
      assert.equal(quotaRes.json.available, true);
      assert.equal(quotaRes.json.rows[0].pct, 25);

      // GET /api/live?since=-1 and restart fallback when since > seq
      const liveRes = await httpReq({ port, path: '/api/live?since=-1' });
      assert.equal(liveRes.status, 200);
      assert.equal(liveRes.json.msgs[0].k, 'snap');
      assert.equal(liveRes.json.msgs[0].sessions.length, 1);
      const futureSeqRes = await httpReq({ port, path: '/api/live?since=99' });
      assert.equal(futureSeqRes.status, 200);
      assert.equal(futureSeqRes.json.msgs[0].k, 'snap');
      const sess = liveRes.json.msgs[0].sessions[0];
      assert.equal(sess.squad.id, 'dev');
      assert.equal(sess.ranger, 'green');
      assert.equal(sess.danger, 'git_reset_hard');
      assert.equal(sess.canUndo, true);
      assert.ok(sess.stuck && sess.stuck.tripped === true);
      assert.equal(sess.usage.in, 100);
      assert.equal('cost' in sess.usage, false);

      // GET /api/system and alias /api/sys (zero forbidden provider key)
      for (const sysPath of ['/api/system', '/api/sys']) {
        const sysRes = await httpReq({ port, path: sysPath });
        assert.equal(sysRes.status, 200);
        assert.equal(sysRes.json.diskTight, false);
        assert.equal(sysRes.json.sessions, 1);
        assert.equal(sysRes.json.devServers[0].ports[0], 4320);
        assert.equal(Object.keys(sysRes.json).some((k) => /claude|codex|macos/i.test(k)), false);
      }

      // GET /api/vault & /api/vault/:sid
      const vaultList = await httpReq({ port, path: '/api/vault?q=sentai' });
      assert.equal(vaultList.status, 200);
      assert.equal(vaultList.json.items.length, 1);
      const vaultOne = await httpReq({ port, path: '/api/vault/v1' });
      assert.equal(vaultOne.status, 200);
      const vaultMissing = await httpReq({ port, path: '/api/vault/missing' });
      assert.equal(vaultMissing.status, 404);
      const vaultInvalidSid = await httpReq({ port, path: '/api/vault/%E0%A4%A' });
      assert.equal(vaultInvalidSid.status, 400);
      assert.deepEqual(vaultInvalidSid.json, { ok: false, error: 'invalid_sid' });

      // GET/POST /api/chat
      const chatPost = await httpReq({ port, method: 'POST', path: '/api/chat', body: { text: 'Alpha ready', sender: 'Commander' } });
      assert.equal(chatPost.status, 200);
      const chatGet = await httpReq({ port, path: '/api/chat' });
      assert.equal(chatGet.status, 200);
      assert.equal(chatGet.json.messages.length, 1);

      // POST /api/prefs + lang header injection into nextHandler
      const prefsRes = await httpReq({ port, method: 'POST', path: '/api/prefs', body: { lang: 'en' } });
      assert.equal(prefsRes.status, 200);
      assert.equal(prefs.lang(), 'en');
      const nextRes = await httpReq({ port, path: '/hello' });
      assert.equal(nextRes.status, 200);
      assert.equal(seenHeaders[0].sentaiLang, 'en');
      assert.equal(seenHeaders[0].officeLang, 'en');

      // POST /api/undo & POST /api/loop/reset
      const undoPlan = await httpReq({ port, method: 'POST', path: '/api/undo', body: { id: 's1', action: 'plan' } });
      assert.equal(undoPlan.status, 200);
      const undoApply = await httpReq({ port, method: 'POST', path: '/api/undo', body: { id: 's1', action: 'apply' } });
      assert.equal(undoApply.status, 200);
      assert.deepEqual(undoCalls, [['plan', 's1'], ['apply', 's1']]);
      const loopReset = await httpReq({ port, method: 'POST', path: '/api/loop/reset', body: { id: 's1' } });
      assert.equal(loopReset.status, 200);
      assert.equal(loopGuard.isTripped('s1'), false);

      // GET /stream emits initial SSE snapshot
      const sse = await readFirstSseEvent(port);
      assert.equal(sse.status, 200);
      assert.match(sse.contentType, /text\/event-stream/);
      assert.ok(sse.frame.startsWith('data: '));
      const snap = JSON.parse(sse.frame.slice('data: '.length));
      assert.equal(snap.k, 'snap');
      assert.equal(snap.lang, 'en');
      assert.equal(snap.sessions[0].stuck, null);

      // Weak PIN rejected with 400; strong PIN set via loopback POST /api/pin
      const weakPinRes = await httpReq({ port, method: 'POST', path: '/api/pin', body: { pin: '123456' } });
      assert.equal(weakPinRes.status, 400);
      const setPinRes = await httpReq({ port, method: 'POST', path: '/api/pin', body: { pin: '839201' } });
      assert.equal(setPinRes.status, 200);

      // Remote login page, 401 gate, 403 prefs, 5-strike 429 lockout, and 200 with valid cookie
      const remoteHome = await httpReq({ port, path: '/', headers: { 'x-forwarded-for': '203.0.113.5' } });
      assert.equal(remoteHome.status, 200);
      assert.match(remoteHome.headers['content-type'], /text\/html/);
      assert.match(remoteHome.text, /Sentai Studio/);

      const remoteQuotaUnauth = await httpReq({ port, path: '/api/quota', headers: { 'x-forwarded-for': '203.0.113.5' } });
      assert.equal(remoteQuotaUnauth.status, 401);

      const trailingSlashBadPin = await httpReq({
        port,
        method: 'POST',
        path: '/api/pin/verify/',
        headers: { 'x-forwarded-for': '203.0.113.12' },
        body: { pin: '000000' },
      });
      assert.equal(trailingSlashBadPin.status, 401);
      assert.equal(trailingSlashBadPin.json.error, 'invalid_pin');

      const trailingSlashGoodPin = await httpReq({
        port,
        method: 'POST',
        path: '/api/pin/verify/',
        headers: { 'x-forwarded-for': '203.0.113.12' },
        body: { pin: '839201' },
      });
      assert.equal(trailingSlashGoodPin.status, 200);
      assert.equal(trailingSlashGoodPin.json.ok, true);

      for (let i = 0; i < 4; i++) {
        const bad = await httpReq({
          port,
          method: 'POST',
          path: '/api/pin/verify',
          headers: { 'x-forwarded-for': '203.0.113.5' },
          body: { pin: '000000' },
        });
        assert.equal(bad.status, 401);
      }
      const lockedRes = await httpReq({
        port,
        method: 'POST',
        path: '/api/pin/verify',
        headers: { 'x-forwarded-for': '203.0.113.5' },
        body: { pin: '000000' },
      });
      assert.equal(lockedRes.status, 429);

      const goodLogin = await httpReq({
        port,
        method: 'POST',
        path: '/api/pin/verify',
        headers: { 'x-forwarded-for': '203.0.113.9' },
        body: { pin: '839201' },
      });
      assert.equal(goodLogin.status, 200);
      const setCookie = String(goodLogin.headers['set-cookie']?.[0] || '');
      assert.match(setCookie, /sentai_auth=/);
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /SameSite=Strict/i);
      assert.match(setCookie, /Path=\//i);
      const cookiePair = setCookie.split(';')[0];

      const remoteQuotaAuthed = await httpReq({
        port,
        path: '/api/quota',
        headers: { 'x-forwarded-for': '203.0.113.9', cookie: cookiePair },
      });
      assert.equal(remoteQuotaAuthed.status, 200);

      const remotePrefsAuthed = await httpReq({
        port,
        method: 'POST',
        path: '/api/prefs',
        headers: { 'x-forwarded-for': '203.0.113.9', cookie: cookiePair },
        body: { lang: 'vi' },
      });
      assert.equal(remotePrefsAuthed.status, 403);
    } finally {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('clientIp and isAllowedHost prevent header spoofing and allow LAN IPs on wildcard bind', () => {
    // Only trust forwarding headers when socket remoteAddress is loopback
    assert.equal(
      clientIp({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '203.0.113.7' } }),
      '203.0.113.7'
    );
    assert.equal(
      clientIp({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: { 'x-forwarded-for': '198.51.100.4, 10.0.0.1' } }),
      '198.51.100.4'
    );
    assert.equal(
      clientIp({ socket: { remoteAddress: '192.168.1.99' }, headers: { 'cf-connecting-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' } }),
      '192.168.1.99'
    );

    // Wildcard bind (0.0.0.0 / ::) allows private/link-local IP literals, rejects domain names & invalid ULA
    assert.equal(isAllowedHost({ socket: { remoteAddress: '192.168.1.99' }, headers: { host: '192.168.1.50:4320' } }, '0.0.0.0'), true);
    assert.equal(isAllowedHost({ socket: { remoteAddress: '192.168.1.99' }, headers: { host: 'evil.example.com' } }, '0.0.0.0'), false);
    assert.equal(isAllowedHost({ socket: { remoteAddress: '192.168.1.99' }, headers: { host: '[bad' } }, '0.0.0.0'), false);
    assert.equal(isAllowedHost({ socket: { remoteAddress: '192.168.1.99' }, headers: { host: '192.168.1.50:4320' } }, '127.0.0.1'), false);
    assert.equal(isAllowedHost({ socket: { remoteAddress: '192.168.1.99' }, headers: { host: '192.168.1.50:4320' } }, '::'), true);
    assert.equal(isAllowedHost({ socket: { remoteAddress: 'fd00::2' }, headers: { host: '[fd00::1]:4320' } }, '::'), true);
    assert.equal(isAllowedHost({ socket: { remoteAddress: '::1' }, headers: { host: '[::1]:4320' } }, '::'), true);
    assert.equal(isAllowedHost({ socket: { remoteAddress: '192.168.1.99' }, headers: { host: 'evil.example.com' } }, '::'), false);
    assert.equal(isAllowedHost({ socket: { remoteAddress: '192.168.1.99' }, headers: { host: '[fc::1]:4320' } }, '::'), false);

    // Spoofed or blank CF-Connecting-IP must NOT unlock *.trycloudflare.com
    assert.equal(
      isAllowedHost({ socket: { remoteAddress: '203.0.113.10' }, headers: { host: 'demo.trycloudflare.com', 'cf-connecting-ip': '203.0.113.11' } }, '127.0.0.1'),
      false
    );
    assert.equal(
      isAllowedHost({ socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'demo.trycloudflare.com', 'cf-connecting-ip': '   ' } }, '127.0.0.1'),
      false
    );
    assert.equal(
      isAllowedHost({ socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'demo.trycloudflare.com', 'cf-connecting-ip': '203.0.113.11' } }, '127.0.0.1'),
      true
    );
    assert.equal(
      isAllowedHost({ socket: { remoteAddress: '203.0.113.10' }, viaTunnel: true, headers: { host: 'demo.trycloudflare.com' } }, '127.0.0.1'),
      true
    );
  });

  test('computeMegazord activates only when >= threshold active sessions share a project', () => {
    assert.deepEqual(computeMegazord([]), { active: false, projects: [] });
    assert.deepEqual(
      computeMegazord([
        { sid: 's1', project: 'alpha', status: 'running', ranger: 'red' },
        { sid: 's2', project: 'alpha', status: 'work', ranger: 'blue' },
      ]),
      { active: false, projects: [] }
    );
    assert.deepEqual(
      computeMegazord([
        { sid: 's1', project: 'alpha', status: 'running', ranger: 'red' },
        { sid: 's2', project: 'alpha', status: 'running', ranger: 'blue' },
        { sid: 's3', project: 'alpha', status: 'idle', ranger: 'green' },
      ]),
      { active: false, projects: [] }
    );

    const mapSessions = new Map([
      ['s1', { sid: 's1', project: 'alpha', status: 'running', ranger: 'red' }],
      ['s2', { sid: 's2', cwd: 'D:\\repos\\alpha\\', status: 'work', ranger: 'red' }],
      ['s3', { sid: 's3', project: 'alpha', status: 'running', ranger: 'green' }],
      ['s4', { sid: 's4', project: 'alpha', status: 'running', ranger: 'pink', evicted: true }],
      ['s5', { sid: 's5', project: 'beta', status: 'running', ranger: 'blue' }],
      ['s6', { sid: 's6', project: 'beta', status: 'work', ranger: 'yellow' }],
      ['s7', { sid: 's7', project: 'beta', status: 'running', ranger: 'green' }],
      ['s8', { sid: 's8', project: 'beta', status: 'running', ranger: 'pink' }],
    ]);

    const res = computeMegazord(mapSessions);
    assert.equal(res.active, true);
    assert.deepEqual(res.projects, [
      { project: 'beta', count: 4, rangers: ['blue', 'yellow', 'green', 'pink'] },
      { project: 'alpha', count: 3, rangers: ['red', 'green'] },
    ]);

    const customThreshold = computeMegazord([
      { sid: 's1', cwd: 'D:\\repos\\solo', status: 'running', ranger: 'blue' },
      { sid: 's2', cwd: 'D:\\repos\\solo', status: 'work', ranger: 'yellow' },
    ], 2);
    assert.deepEqual(customThreshold, {
      active: true,
      projects: [{ project: 'solo', count: 2, rangers: ['blue', 'yellow'] }],
    });
  });

  test('tasks CRUD, dispatch, Megazord broadcasts, LAN endpoint, and remote PIN security', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-tasks-http-'));
    const pinGuard = createPinGuard({ dataDir: dir, maxAttempts: 5, lockoutMs: 60_000 });
    const squadConfig = loadSquadConfig(dir);
    const taskStore = createTaskStore({ dataDir: dir, squadConfig });

    const dispatchCalls = [];
    let throwNextDispatch = false;
    const dispatcher = {
      dispatch: async (task) => {
        dispatchCalls.push(task.id);
        if (throwNextDispatch) {
          throwNextDispatch = false;
          throw new Error('dispatcher exploded');
        }
        if (dispatchCalls.length === 1) {
          return {
            ok: true,
            tier: 'local_api',
            status: 'active',
            conversationId: 'conv-1',
            handoffPrompt: 'Workspace: D:\\AI\\Repos_Tools\\sentai-studio',
          };
        }
        return {
          ok: true,
          tier: 'handoff',
          status: 'queued',
          handoffPrompt: 'retry handoff',
        };
      },
    };

    const srv = createSentaiServer({
      dataDir: dir,
      port: 0,
      host: '127.0.0.1',
      squadConfig,
      pinGuard,
      taskStore,
      dispatcher,
      keepAliveMs: 30_000,
    });

    try {
      const { port } = await srv.listen(0, '127.0.0.1');

      // Initial snapshot & GET /api/tasks include tasks and megazord
      const initialTasks = await httpReq({ port, path: '/api/tasks' });
      assert.equal(initialTasks.status, 200);
      assert.deepEqual(initialTasks.json, { ok: true, tasks: [] });

      const initLive = await httpReq({ port, path: '/api/live?since=-1' });
      assert.equal(initLive.status, 200);
      const initSeq = initLive.json.seq;
      assert.deepEqual(initLive.json.msgs[0].tasks, []);
      assert.deepEqual(initLive.json.msgs[0].megazord, { active: false, projects: [] });

      // Empty prompt rejected with 400
      const emptyPrompt = await httpReq({ port, method: 'POST', path: '/api/tasks', body: { prompt: '   ' } });
      assert.equal(emptyPrompt.status, 400);

      // POST /api/tasks creates & dispatches task and broadcasts `tasks`
      const created = await httpReq({
        port,
        method: 'POST',
        path: '/api/tasks',
        body: {
          title: 'Ship Phase 2',
          prompt: 'Build Alpha task routes',
          workspace: 'D:\\AI\\Repos_Tools\\sentai-studio',
          ranger: 'blue',
          source: 'web',
        },
      });
      assert.equal(created.status, 201);
      assert.equal(created.json.ok, true);
      const taskId = created.json.task.id;
      assert.equal(created.json.task.dispatchTier, 'local_api');
      assert.equal(created.json.task.status, 'active');
      assert.equal(created.json.task.sid, 'conv-1');
      assert.deepEqual(dispatchCalls, [taskId]);

      const afterCreateLive = await httpReq({ port, path: `/api/live?since=${initSeq}` });
      assert.equal(afterCreateLive.status, 200);
      assert.ok(afterCreateLive.json.msgs.some((m) => m.k === 'tasks' && m.tasks.length === 1 && m.tasks[0].id === taskId));

      // PATCH /api/tasks/:id validates status, updates task, broadcasts `tasks`
      const badStatus = await httpReq({
        port,
        method: 'PATCH',
        path: `/api/tasks/${encodeURIComponent(taskId)}`,
        body: { status: 'bogus' },
      });
      assert.equal(badStatus.status, 400);

      const patched = await httpReq({
        port,
        method: 'PATCH',
        path: `/api/tasks/${encodeURIComponent(taskId)}`,
        body: { status: 'attention', title: 'Ship Phase 2 Urgent', ranger: 'red' },
      });
      assert.equal(patched.status, 200);
      assert.equal(patched.json.task.status, 'attention');
      assert.equal(patched.json.task.title, 'Ship Phase 2 Urgent');
      assert.equal(patched.json.task.ranger, 'red');

      const missingPatch = await httpReq({ port, method: 'PATCH', path: '/api/tasks/missing-id', body: { status: 'done' } });
      assert.equal(missingPatch.status, 404);

      // POST /api/tasks/:id/dispatch re-dispatches and broadcasts `tasks`
      const redispatch = await httpReq({
        port,
        method: 'POST',
        path: `/api/tasks/${encodeURIComponent(taskId)}/dispatch`,
      });
      assert.equal(redispatch.status, 200);
      assert.equal(redispatch.json.task.dispatchTier, 'handoff');
      assert.equal(redispatch.json.task.status, 'queued');
      assert.equal(dispatchCalls.length, 2);

      // syncFromSession via handleBrainEvent updates bound task and broadcasts `tasks`
      const beforeSyncSeq = (await httpReq({ port, path: `/api/live?since=${initSeq}` })).json.seq;
      await srv.handleBrainEvent({
        event: 'prompt',
        sid: 'conv-1',
        cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
        prompt: 'Continue Alpha task',
      });
      await srv.handleBrainEvent({
        event: 'stop',
        sid: 'conv-1',
        cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
      });
      const afterSyncLive = await httpReq({ port, path: `/api/live?since=${beforeSyncSeq}` });
      assert.ok(afterSyncLive.json.msgs.some((m) => m.k === 'tasks' && m.tasks[0]?.status === 'done'));

      // Megazord broadcasts on transition to >= 3 running sessions and back below 3
      const beforeMegaSeq = afterSyncLive.json.seq;
      srv.publishSession({ sid: 'm1', cwd: 'D:\\AI\\Repos_Tools\\sentai-studio', status: 'running', ranger: 'red' });
      srv.publishSession({ sid: 'm2', cwd: 'D:\\AI\\Repos_Tools\\sentai-studio', status: 'running', ranger: 'blue' });
      let megaLive = await httpReq({ port, path: `/api/live?since=${beforeMegaSeq}` });
      assert.equal(megaLive.json.msgs.some((m) => m.k === 'megazord'), false);

      srv.publishSession({ sid: 'm3', cwd: 'D:\\AI\\Repos_Tools\\sentai-studio', status: 'work', ranger: 'green' });
      megaLive = await httpReq({ port, path: `/api/live?since=${beforeMegaSeq}` });
      const megaOn = megaLive.json.msgs.find((m) => m.k === 'megazord');
      assert.ok(megaOn);
      assert.equal(megaOn.megazord.active, true);
      assert.equal(megaOn.megazord.projects[0].project, 'sentai-studio');
      assert.equal(megaOn.megazord.projects[0].count, 3);

      const beforeMegaOffSeq = megaLive.json.seq;
      srv.publishSession({ sid: 'm3', evicted: true });
      const megaOffLive = await httpReq({ port, path: `/api/live?since=${beforeMegaOffSeq}` });
      const megaOff = megaOffLive.json.msgs.find((m) => m.k === 'megazord');
      assert.ok(megaOff);
      assert.equal(megaOff.megazord.active, false);
      assert.deepEqual(megaOff.megazord.projects, []);

      // Loopback GET/POST /api/lan returns 200 with LAN shape
      for (const method of ['GET', 'POST']) {
        const lanRes = await httpReq({ port, method, path: '/api/lan' });
        assert.equal(lanRes.status, 200);
        assert.equal(lanRes.json.ok, true);
        assert.equal(lanRes.json.port, port);
        assert.equal(lanRes.json.host, '127.0.0.1');
        assert.equal(lanRes.json.hasPin, false);
        assert.ok(Array.isArray(lanRes.json.urls));
      }

      // Security: remote pre-PIN fails with 403
      const remoteHdr = { 'x-forwarded-for': '203.0.113.40' };
      assert.equal((await httpReq({ port, method: 'POST', path: '/api/tasks', headers: remoteHdr, body: { prompt: 'x' } })).status, 403);
      assert.equal((await httpReq({ port, method: 'PATCH', path: `/api/tasks/${taskId}`, headers: remoteHdr, body: { status: 'done' } })).status, 403);
      assert.equal((await httpReq({ port, method: 'POST', path: `/api/tasks/${taskId}/dispatch`, headers: remoteHdr })).status, 403);
      assert.equal((await httpReq({ port, method: 'DELETE', path: `/api/tasks/${taskId}`, headers: remoteHdr })).status, 403);
      assert.equal((await httpReq({ port, method: 'GET', path: '/api/lan', headers: remoteHdr })).status, 403);
      assert.equal((await httpReq({ port, method: 'POST', path: '/api/lan', headers: remoteHdr })).status, 403);

      // Configure strong PIN on loopback
      assert.equal((await httpReq({ port, method: 'POST', path: '/api/pin', body: { pin: '839201' } })).status, 200);

      // Security: remote without cookie fails with 401 on tasks, 403 loopback_only on lan
      assert.equal((await httpReq({ port, method: 'POST', path: '/api/tasks', headers: remoteHdr, body: { prompt: 'x' } })).status, 401);
      assert.equal((await httpReq({ port, method: 'PATCH', path: `/api/tasks/${taskId}`, headers: remoteHdr, body: { status: 'done' } })).status, 401);
      assert.equal((await httpReq({ port, method: 'POST', path: `/api/tasks/${taskId}/dispatch`, headers: remoteHdr })).status, 401);
      assert.equal((await httpReq({ port, method: 'DELETE', path: `/api/tasks/${taskId}`, headers: remoteHdr })).status, 401);
      assert.equal((await httpReq({ port, method: 'GET', path: '/api/lan', headers: remoteHdr })).status, 403);
      assert.equal((await httpReq({ port, method: 'POST', path: '/api/lan', headers: remoteHdr })).status, 403);

      // Cross-origin CSRF rejection (403) on POST/PATCH/DELETE /api/tasks*
      const evilOrigin = { origin: 'http://evil.example' };
      assert.equal((await httpReq({ port, method: 'POST', path: '/api/tasks', headers: evilOrigin, body: { prompt: 'csrf' } })).status, 403);
      assert.equal((await httpReq({ port, method: 'PATCH', path: `/api/tasks/${taskId}`, headers: evilOrigin, body: { status: 'done' } })).status, 403);
      assert.equal((await httpReq({ port, method: 'DELETE', path: `/api/tasks/${taskId}`, headers: evilOrigin })).status, 403);

      // Malformed task ID returns 400 invalid_task_id on PATCH/DELETE/dispatch routes
      for (const reqSpec of [
        { method: 'PATCH', path: '/api/tasks/%E0%A4%A', body: { status: 'done' } },
        { method: 'DELETE', path: '/api/tasks/%E0%A4%A' },
        { method: 'POST', path: '/api/tasks/%E0%A4%A/dispatch' },
      ]) {
        const badId = await httpReq({ port, ...reqSpec });
        assert.equal(badId.status, 400);
        assert.deepEqual(badId.json, { ok: false, error: 'invalid_task_id' });
      }

      // Throwing dispatcher falls back safely to 201 queued handoff
      throwNextDispatch = true;
      const handoffTaskRes = await httpReq({
        port,
        method: 'POST',
        path: '/api/tasks',
        body: {
          title: 'Handoff task',
          prompt: 'Handoff regression check prompt for existing session',
          workspace: 'D:\\AI\\Repos_Tools\\sentai-studio',
        },
      });
      assert.equal(handoffTaskRes.status, 201);
      assert.equal(handoffTaskRes.json.task.dispatchTier, 'handoff');
      assert.equal(handoffTaskRes.json.task.status, 'queued');
      assert.equal(handoffTaskRes.json.task.dispatchError, 'dispatcher exploded');
      const handoffTaskId = handoffTaskRes.json.task.id;

      // Existing workspace session with a different title binds via forwarded lastPrompt & tracks lastError lifecycle
      srv.publishSession({ sid: 'hs-1', cwd: 'D:\\AI\\Repos_Tools\\sentai-studio', title: 'Earlier chat', status: 'idle' });
      await srv.handleBrainEvent({
        event: 'prompt',
        sid: 'hs-1',
        cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
        prompt: 'Handoff regression check prompt for existing session',
      });
      assert.equal(taskStore.get(handoffTaskId).sid, 'hs-1');
      assert.equal(taskStore.get(handoffTaskId).status, 'active');

      await srv.handleBrainEvent({
        event: 'tool_error',
        sid: 'hs-1',
        cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
        toolName: 'run_command',
        toolInput: { CommandLine: 'npm test' },
        error: 'boom error',
      });
      assert.equal(taskStore.get(handoffTaskId).status, 'attention');
      assert.equal(taskStore.get(handoffTaskId).dispatchError, 'boom error');

      await srv.handleBrainEvent({
        event: 'tool_end',
        sid: 'hs-1',
        cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
        toolName: 'run_command',
        toolInput: { CommandLine: 'npm test' },
      });
      assert.equal(taskStore.get(handoffTaskId).status, 'active');
      assert.equal(taskStore.get(handoffTaskId).dispatchError, null);

      await srv.handleBrainEvent({
        event: 'stop',
        sid: 'hs-1',
        cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
      });
      assert.equal(taskStore.get(handoffTaskId).status, 'done');
      assert.equal(taskStore.get(handoffTaskId).dispatchError, null);

      // Authenticate remote via PIN cookie
      const login = await httpReq({
        port,
        method: 'POST',
        path: '/api/pin/verify',
        headers: remoteHdr,
        body: { pin: '839201' },
      });
      assert.equal(login.status, 200);
      const cookiePair = String(login.headers['set-cookie']?.[0] || '').split(';')[0];
      const authHdr = { ...remoteHdr, cookie: cookiePair };

      // Authenticated remote task CRUD succeeds; /api/lan stays 403 loopback-only
      const remoteCreate = await httpReq({
        port,
        method: 'POST',
        path: '/api/tasks',
        headers: authHdr,
        body: { prompt: 'Remote task from phone', ranger: 'pink' },
      });
      assert.equal(remoteCreate.status, 201);
      const remoteTaskId = remoteCreate.json.task.id;

      const remotePatch = await httpReq({
        port,
        method: 'PATCH',
        path: `/api/tasks/${encodeURIComponent(remoteTaskId)}`,
        headers: authHdr,
        body: { status: 'done' },
      });
      assert.equal(remotePatch.status, 200);

      const remoteDispatch = await httpReq({
        port,
        method: 'POST',
        path: `/api/tasks/${encodeURIComponent(remoteTaskId)}/dispatch`,
        headers: authHdr,
      });
      assert.equal(remoteDispatch.status, 200);

      const remoteDelete = await httpReq({
        port,
        method: 'DELETE',
        path: `/api/tasks/${encodeURIComponent(remoteTaskId)}`,
        headers: authHdr,
      });
      assert.equal(remoteDelete.status, 200);
      assert.equal(remoteDelete.json.id, remoteTaskId);

      assert.equal((await httpReq({ port, method: 'GET', path: '/api/lan', headers: authHdr })).status, 403);
      assert.equal((await httpReq({ port, method: 'POST', path: '/api/lan', headers: authHdr })).status, 403);

      // Loopback DELETE /api/tasks/:id + 404 on repeat
      const delRes = await httpReq({ port, method: 'DELETE', path: `/api/tasks/${encodeURIComponent(taskId)}` });
      assert.equal(delRes.status, 200);
      assert.deepEqual(delRes.json, { ok: true, id: taskId });
      const delAgain = await httpReq({ port, method: 'DELETE', path: `/api/tasks/${encodeURIComponent(taskId)}` });
      assert.equal(delAgain.status, 404);
    } finally {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
