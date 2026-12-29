import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const serverScript = path.join(rootDir, 'server', 'index.mjs');
const trayScript = path.join(rootDir, 'scripts', 'sentai-tray.ps1');
const buildIdPath = path.join(rootDir, '.next', 'BUILD_ID');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function rawHttpRequest({ port, method = 'GET', reqPath = '/', headers = {}, body = null, timeoutMs = 20_000 }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode ?? 0, headers: res.headers, text });
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`HTTP timeout for ${method} ${reqPath}`));
    });
    if (body !== null) {
      req.write(body);
    }
    req.end();
  });
}

async function apiJson(port, reqPath, { method = 'GET', headers = {}, body } = {}) {
  const reqHeaders = { ...headers };
  let payload = null;
  if (body !== undefined) {
    reqHeaders['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await rawHttpRequest({ port, method, reqPath, headers: reqHeaders, body: payload });
  let json = null;
  try {
    json = JSON.parse(res.text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text: res.text, json };
}

function waitForChildExit(child, timeoutMs = 10_000) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child?.exitCode ?? null, signal: child?.signalCode ?? null });
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out after ${timeoutMs}ms waiting for server pid ${child.pid} to exit`));
    }, timeoutMs);
    const onExit = (code, signal) => {
      cleanup();
      resolve({ code, signal });
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.off('exit', onExit);
    };
    child.once('exit', onExit);
  });
}

async function terminateServer(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  try {
    child.kill('SIGTERM');
  } catch {
    // Ignore if already exited.
  }
  try {
    await waitForChildExit(child, 3000);
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      // Ignore if already exited.
    }
    await waitForChildExit(child, 3000).catch(() => {});
  }
}

describe('Sentai Studio E2E', { concurrency: false }, () => {
  let port = 0;
  let dataDir = '';
  let child = null;
  let stdoutLogs = '';
  let stderrLogs = '';

  before(async () => {
    assert.ok(
      fs.existsSync(buildIdPath),
      'Missing .next/BUILD_ID — run "npm run build" before executing npm run test:e2e'
    );

    port = await getFreePort();
    assert.ok(port > 0 && port !== 4320, `Expected ephemeral port, got ${port}`);

    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-e2e-'));
    const childEnv = {
      ...process.env,
      NODE_ENV: 'production',
      SENTAI_DATA_DIR: dataDir,
    };
    delete childEnv.ANTIGRAVITY_LS_ADDRESS;
    delete childEnv.ANTIGRAVITY_CSRF_TOKEN;

    child = spawn(
      process.execPath,
      [serverScript, '--port', String(port), '--host', '127.0.0.1', '--data-dir', dataDir],
      {
        cwd: rootDir,
        env: childEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      }
    );

    child.stdout?.on('data', (chunk) => {
      stdoutLogs += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      stderrLogs += chunk.toString('utf8');
    });
  });

  after(async () => {
    await terminateServer(child);
    if (dataDir && fs.existsSync(dataDir)) {
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  test('1. Boot, /api/health & PID lockfile', async () => {
    const deadline = Date.now() + 30_000;
    let healthRes = null;
    while (Date.now() < deadline) {
      if (child.exitCode !== null || child.signalCode !== null) {
        assert.fail(
          `Server exited prematurely (code=${child.exitCode}, signal=${child.signalCode})\nstdout:\n${stdoutLogs}\nstderr:\n${stderrLogs}`
        );
      }
      try {
        const res = await apiJson(port, '/api/health');
        if (res.status === 200 && res.json?.ok === true) {
          healthRes = res;
          break;
        }
      } catch {
        // Server still booting.
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    assert.ok(
      healthRes,
      `Timed out waiting for /api/health on 127.0.0.1:${port}\nstdout:\n${stdoutLogs}\nstderr:\n${stderrLogs}`
    );
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.json.ok, true);
    assert.equal(healthRes.json.service, 'sentai-studio');
    assert.equal(healthRes.json.pid, child.pid);
    assert.equal(healthRes.json.port, port);
    assert.equal(healthRes.json.theme, 'office');

    const pidPath = path.join(dataDir, 'sentai.pid');
    assert.equal(fs.existsSync(pidPath), true, 'Expected sentai.pid in isolated dataDir');
    const pidRecord = JSON.parse(fs.readFileSync(pidPath, 'utf8'));
    assert.equal(pidRecord.pid, child.pid);
    assert.equal(pidRecord.port, port);
  });

  test('2. SSR Home & Core APIs', async () => {
    const home = await rawHttpRequest({ port, method: 'GET', reqPath: '/' });
    assert.equal(home.status, 200);
    assert.match(String(home.headers['content-type'] || ''), /text\/html/i);
    assert.match(home.text, /Sentai Studio/);
    assert.doesNotMatch(home.text, /Claude|Codex|macOS/i);

    const quota = await apiJson(port, '/api/quota');
    assert.equal(quota.status, 200);
    assert.equal(typeof quota.json, 'object');
    assert.notEqual(quota.json, null);

    const system = await apiJson(port, '/api/system');
    assert.equal(system.status, 200);
    assert.equal(typeof system.json, 'object');
    assert.equal(typeof system.json?.mem, 'object');
    assert.equal(typeof system.json?.cpu, 'object');

    const vault = await apiJson(port, '/api/vault');
    assert.equal(vault.status, 200);
    assert.equal(Array.isArray(vault.json?.items), true);

    const lan = await apiJson(port, '/api/lan');
    assert.equal(lan.status, 200);
    assert.equal(lan.json?.ok, true);
    assert.equal(lan.json?.port, port);
  });

  test('3. Alpha Secretary Mini-Kanban & Chat E2E', async () => {
    const createRes = await apiJson(port, '/api/tasks', {
      method: 'POST',
      body: {
        title: 'E2E Task',
        prompt: 'Kiểm tra luồng E2E cho Sentai Studio',
        workspace: 'sentai-studio',
      },
    });
    assert.ok(
      createRes.status === 201 || createRes.status === 200,
      `Expected 201/200 from POST /api/tasks, got ${createRes.status}: ${createRes.text}`
    );
    assert.equal(createRes.json?.ok, true);
    const createdTask = createRes.json?.task;
    assert.ok(createdTask?.id, 'Created task must include an id');

    const listRes = await apiJson(port, '/api/tasks');
    assert.equal(listRes.status, 200);
    assert.equal(Array.isArray(listRes.json?.tasks), true);
    assert.ok(
      listRes.json.tasks.some((t) => t.id === createdTask.id),
      'GET /api/tasks must include the created task'
    );

    const patchRes = await apiJson(port, `/api/tasks/${encodeURIComponent(createdTask.id)}`, {
      method: 'PATCH',
      body: { status: 'done' },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json?.ok, true);
    assert.equal(patchRes.json?.task?.status, 'done');

    const chatText = 'Alpha E2E check-in message';
    const chatRes = await apiJson(port, '/api/chat', {
      method: 'POST',
      body: { sender: 'Alpha', role: 'user', text: chatText },
    });
    assert.equal(chatRes.status, 200);
    assert.equal(chatRes.json?.ok, true);
    assert.equal(chatRes.json?.message?.text, chatText);

    const liveRes = await apiJson(port, '/api/live?since=-1');
    assert.equal(liveRes.status, 200);
    assert.equal(Array.isArray(liveRes.json?.msgs), true);
    const snap = liveRes.json.msgs.find((m) => m.k === 'snap');
    assert.ok(snap, 'GET /api/live?since=-1 must return a snapshot frame');
    assert.ok(
      snap.tasks.some((t) => t.id === createdTask.id && t.status === 'done'),
      'Snapshot tasks must reflect updated task status done'
    );
    assert.ok(
      snap.chat.some((m) => m.text === chatText),
      'Snapshot chat must reflect posted chat message'
    );
  });

  test('4. World Theme Persistence & Validation E2E', async () => {
    const okPrefs = await apiJson(port, '/api/prefs', {
      method: 'POST',
      body: { theme: 'garden' },
    });
    assert.equal(okPrefs.status, 200);
    assert.equal(okPrefs.json?.ok, true);
    assert.equal(okPrefs.json?.prefs?.theme, 'garden');

    const badPrefs = await apiJson(port, '/api/prefs', {
      method: 'POST',
      body: { theme: 'mars' },
    });
    assert.equal(badPrefs.status, 400);
    assert.equal(badPrefs.json?.ok, false);
    assert.equal(badPrefs.json?.error, 'invalid_theme');

    const liveRes = await apiJson(port, '/api/live?since=-1');
    assert.equal(liveRes.status, 200);
    const snap = liveRes.json?.msgs?.find((m) => m.k === 'snap');
    assert.ok(snap, 'Expected snapshot in /api/live?since=-1');
    assert.equal(snap.theme, 'garden');

    const prefsPath = path.join(dataDir, 'prefs.json');
    assert.equal(fs.existsSync(prefsPath), true, 'Expected prefs.json in isolated dataDir');
    const diskPrefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    assert.equal(diskPrefs.theme, 'garden');
  });

  test('5. Security Gates (Host header, PIN, Remote LAN block)', async () => {
    const spoofed = await rawHttpRequest({
      port,
      method: 'GET',
      reqPath: '/api/health',
      headers: { Host: 'evil.example' },
    });
    assert.equal(spoofed.status, 403);
    const spoofedJson = JSON.parse(spoofed.text);
    assert.equal(spoofedJson.error, 'forbidden_host');

    const pinRes = await apiJson(port, '/api/pin', {
      method: 'POST',
      body: { pin: '839204' },
    });
    assert.equal(pinRes.status, 200);
    assert.deepEqual(pinRes.json, { ok: true, hasPin: true });

    const remoteLan = await apiJson(port, '/api/lan', {
      method: 'GET',
      headers: { 'x-forwarded-for': '203.0.113.5' },
    });
    assert.equal(remoteLan.status, 403);
    assert.deepEqual(remoteLan.json, { ok: false, error: 'loopback_only' });
  });

  test('6. Clean Shutdown & PID Removal', async () => {
    const pidPath = path.join(dataDir, 'sentai.pid');
    assert.equal(fs.existsSync(pidPath), true, 'sentai.pid must exist before shutdown');

    if (process.platform === 'win32') {
      const stopRes = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', trayScript, '-Stop', '-Port', String(port)],
        {
          encoding: 'utf8',
          env: { ...process.env, SENTAI_DATA_DIR: dataDir },
          windowsHide: true,
          timeout: 15_000,
        }
      );
      assert.equal(stopRes.status, 0, `sentai-tray.ps1 -Stop failed:\n${stopRes.stderr || stopRes.stdout}`);
    } else {
      child.kill('SIGTERM');
    }

    await waitForChildExit(child, 10_000);
    assert.equal(fs.existsSync(pidPath), false, 'sentai.pid must be removed after clean shutdown');

    await assert.rejects(
      () => apiJson(port, '/api/health'),
      (err) => err?.code === 'ECONNREFUSED' || err?.code === 'ECONNRESET',
      'Server must stop accepting connections after shutdown'
    );
  });
});
