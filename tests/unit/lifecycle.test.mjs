import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  parseCliArgs,
  pidFilePath,
  writePidRecord,
  readPidRecord,
  removePidRecord,
  isProcessAlive,
  rotateLogIfNeeded,
} from '../../server/lifecycle.mjs';
import { createSentaiServer } from '../../server/http/server.mjs';
import { createPinGuard } from '../../server/http/auth.mjs';
import { createPrefs } from '../../server/config/prefs.mjs';

function httpReq({ port, method = 'GET', path: reqPath = '/', headers = {} }) {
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
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // Ignore non-JSON bodies.
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

describe('server lifecycle & /api/health', () => {
  test('parseCliArgs parses CLI flags, env fallbacks, and invalid values safely', () => {
    assert.deepEqual(parseCliArgs(['node', 'server/index.mjs'], {}), {
      isDev: false,
      host: '127.0.0.1',
      port: 4320,
      dataDir: null,
    });

    assert.deepEqual(
      parseCliArgs(
        ['node', 'server/index.mjs', '--dev', '--port', '4325', '--host', '0.0.0.0', '--data-dir', 'C:\\tmp\\d'],
        {}
      ),
      {
        isDev: true,
        host: '0.0.0.0',
        port: 4325,
        dataDir: 'C:\\tmp\\d',
      }
    );

    assert.deepEqual(
      parseCliArgs(
        ['--port=4330', '--host=192.168.1.50', '--data-dir=D:\\data\\sentai'],
        {}
      ),
      {
        isDev: false,
        host: '192.168.1.50',
        port: 4330,
        dataDir: 'D:\\data\\sentai',
      }
    );

    assert.deepEqual(
      parseCliArgs([], {
        NODE_ENV: 'development',
        SENTAI_HOST: '0.0.0.0',
        SENTAI_PORT: '4399',
        SENTAI_DATA_DIR: 'C:\\sentai-data',
      }),
      {
        isDev: true,
        host: '0.0.0.0',
        port: 4399,
        dataDir: 'C:\\sentai-data',
      }
    );

    for (const badPort of ['NaN', '0', '99999', '-1', 'abc', '4320.5']) {
      const res = parseCliArgs(['--port', badPort, '--host', ''], { SENTAI_HOST: '  ' });
      assert.equal(res.port, 4320, `expected fallback 4320 for ${badPort}`);
      assert.equal(res.host, '127.0.0.1');
    }

    const badEnv = parseCliArgs([], { SENTAI_PORT: '99999', SENTAI_HOST: '' });
    assert.equal(badEnv.port, 4320);
    assert.equal(badEnv.host, '127.0.0.1');
  });

  test('writePidRecord, readPidRecord, and removePidRecord enforce PID ownership', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-pid-'));
    try {
      const expectedPath = path.join(path.resolve(dir), 'sentai.pid');
      assert.equal(pidFilePath(dir), expectedPath);
      assert.equal(readPidRecord(dir), null);

      const record = { pid: 12345, port: 4320, host: '127.0.0.1', startedAt: 1700000000000 };
      const writtenPath = writePidRecord(dir, record);
      assert.equal(writtenPath, expectedPath);
      assert.deepEqual(readPidRecord(dir), record);

      assert.equal(removePidRecord(dir, 99999), false);
      assert.equal(fs.existsSync(expectedPath), true);

      assert.equal(removePidRecord(dir, 12345), true);
      assert.equal(fs.existsSync(expectedPath), false);
      assert.equal(removePidRecord(dir, 12345), false);

      writePidRecord(dir, record);
      assert.equal(removePidRecord(dir), true);
      assert.equal(fs.existsSync(expectedPath), false);

      fs.writeFileSync(expectedPath, '{corrupt json', 'utf8');
      assert.equal(readPidRecord(dir), null);
      assert.equal(removePidRecord(dir, 12345), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('isProcessAlive checks positive PIDs safely', () => {
    assert.equal(isProcessAlive(process.pid), true);
    assert.equal(isProcessAlive(0), false);
    assert.equal(isProcessAlive(-1), false);
    assert.equal(isProcessAlive(999999999), false);
  });

  test('rotateLogIfNeeded leaves small logs intact and rotates oversized logs', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-log-'));
    try {
      const logPath = path.join(dir, 'server.log');
      const backupPath = `${logPath}.1`;

      assert.equal(rotateLogIfNeeded(logPath, { maxBytes: 128 }), false);

      fs.writeFileSync(logPath, 'small log\n', 'utf8');
      assert.equal(rotateLogIfNeeded(logPath, { maxBytes: 128 }), false);
      assert.equal(fs.existsSync(logPath), true);
      assert.equal(fs.existsSync(backupPath), false);

      const bigContent = 'x'.repeat(256);
      fs.writeFileSync(logPath, bigContent, 'utf8');
      assert.equal(rotateLogIfNeeded(logPath, { maxBytes: 128 }), true);
      assert.equal(fs.existsSync(logPath), false);
      assert.equal(fs.readFileSync(backupPath, 'utf8'), bigContent);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('GET /api/health returns fast loopback status and enforces host and remote PIN gates', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-health-'));
    const prefs = createPrefs(dir);
    const pinGuard = createPinGuard({ dataDir: dir });
    const sentai = createSentaiServer({
      dataDir: dir,
      host: '127.0.0.1',
      port: 0,
      prefs,
      pinGuard,
    });

    const bound = await sentai.listen(0, '127.0.0.1');
    try {
      const okRes = await httpReq({ port: bound.port, path: '/api/health' });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.json?.ok, true);
      assert.equal(okRes.json?.service, 'sentai-studio');
      assert.equal(okRes.json?.version, '0.1.0');
      assert.equal(okRes.json?.pid, process.pid);
      assert.equal(okRes.json?.port, bound.port);
      assert.equal(okRes.json?.host, '127.0.0.1');
      assert.equal(okRes.json?.theme, 'office');
      assert.equal(okRes.json?.sessions, 0);
      assert.equal(typeof okRes.json?.uptimeSec, 'number');
      assert.ok(okRes.json.uptimeSec >= 0);

      const badHost = await httpReq({
        port: bound.port,
        path: '/api/health',
        headers: { host: 'evil.example' },
      });
      assert.equal(badHost.status, 403);
      assert.equal(badHost.json?.error, 'forbidden_host');

      const unauthRemote = await httpReq({
        port: bound.port,
        path: '/api/health',
        headers: { 'x-forwarded-for': '203.0.113.5' },
      });
      assert.equal(unauthRemote.status, 403);
      assert.equal(unauthRemote.json?.error, 'pin_required');

      pinGuard.setPin('839201');
      const unauthWithPin = await httpReq({
        port: bound.port,
        path: '/api/health',
        headers: { 'x-forwarded-for': '203.0.113.5' },
      });
      assert.equal(unauthWithPin.status, 401);
      assert.equal(unauthWithPin.json?.error, 'auth_required');
    } finally {
      await sentai.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
