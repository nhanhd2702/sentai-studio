import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');

const UTF8_BOM = [0xef, 0xbb, 0xbf];
const DRIVE_PATH_RE = /[A-Za-z]:\\/;
const FORBIDDEN_BRAND_RE = /\b(Claude|Codex|macOS)\b/i;

const trayScriptPath = path.join(rootDir, 'scripts', 'sentai-tray.ps1');
const shortcutsScriptPath = path.join(rootDir, 'scripts', 'install-shortcuts.ps1');
const vbsPath = path.join(rootDir, 'Sentai Studio.vbs');
const batPath = path.join(rootDir, 'start-sentai.bat');
const packageJsonPath = path.join(rootDir, 'package.json');

function readUtf8(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function assertHasUtf8Bom(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.length >= 3, `${path.basename(filePath)} must contain at least 3 bytes`);
  assert.deepEqual(
    [buf[0], buf[1], buf[2]],
    UTF8_BOM,
    `${path.basename(filePath)} must start with UTF-8 BOM (EF BB BF) for PowerShell 5.1`
  );
}

function assertZeroPowerShellParseErrors(filePath) {
  const scriptLiteral = filePath.replace(/'/g, "''");
  const psCommand = [
    '$tokens = $null',
    '$errors = $null',
    `[void][System.Management.Automation.Language.Parser]::ParseFile('${scriptLiteral}', [ref]$tokens, [ref]$errors)`,
    'if ($errors -and $errors.Count -gt 0) {',
    '  $errors | ForEach-Object { [Console]::Error.WriteLine($_.ToString()) }',
    '  exit 1',
    '}',
  ].join('; ');
  const res = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCommand], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15_000,
  });
  assert.equal(
    res.status,
    0,
    `PowerShell 5.1 parser failed for ${path.basename(filePath)}:\n${res.stderr || res.stdout}`
  );
}

test('PowerShell packaging scripts have UTF-8 BOM, zero hardcoded paths, zero forbidden brands, and parse cleanly', () => {
  for (const scriptPath of [trayScriptPath, shortcutsScriptPath]) {
    assert.ok(fs.existsSync(scriptPath), `Expected ${path.relative(rootDir, scriptPath)} to exist`);
    assertHasUtf8Bom(scriptPath);
    const content = readUtf8(scriptPath);
    assert.doesNotMatch(
      content,
      DRIVE_PATH_RE,
      `${path.basename(scriptPath)} must not contain hardcoded drive paths`
    );
    assert.doesNotMatch(
      content,
      FORBIDDEN_BRAND_RE,
      `${path.basename(scriptPath)} must not contain forbidden brand references`
    );
    assertZeroPowerShellParseErrors(scriptPath);
  }

  const trayContent = readUtf8(trayScriptPath);
  assert.match(trayContent, /\$BindHost\b/, 'sentai-tray.ps1 must use $BindHost to avoid colliding with $Host');
  assert.doesNotMatch(trayContent, /\[string\]\$Host\b/i, 'sentai-tray.ps1 must not declare a -Host parameter');
  assert.doesNotMatch(trayContent, /ProcessStartInfo/i, 'sentai-tray.ps1 must avoid ProcessStartInfo pipe deadlocks');
  assert.match(trayContent, /Start-Process\b/, 'sentai-tray.ps1 must launch node via Start-Process');

  const waitFnMatch = trayContent.match(/function\s+Wait-SentaiHealth\s*\{([\s\S]*?)\n\}/);
  assert.ok(waitFnMatch, 'sentai-tray.ps1 must define Wait-SentaiHealth');
  const waitFnBody = waitFnMatch[1];
  const hasExitedIdx = waitFnBody.indexOf('$script:managedProc.HasExited');
  const testHealthIdx = waitFnBody.indexOf('Test-SentaiHealth');
  assert.ok(hasExitedIdx !== -1, 'Wait-SentaiHealth must check $script:managedProc.HasExited');
  assert.ok(testHealthIdx !== -1 && hasExitedIdx < testHealthIdx, 'Wait-SentaiHealth must check HasExited before Test-SentaiHealth');
  assert.match(
    waitFnBody,
    /\$health\.pid[\s\S]*?-eq[\s\S]*?\$script:managedProc\.Id/,
    'Wait-SentaiHealth must verify $health.pid matches $script:managedProc.Id'
  );
});

test('Sentai Studio.vbs resolves paths dynamically, launches tray hidden, and avoids hardcoded paths or forbidden brands', () => {
  assert.ok(fs.existsSync(vbsPath), 'Expected Sentai Studio.vbs to exist');
  const content = readUtf8(vbsPath);
  assert.match(content, /Scripting\.FileSystemObject/i, 'VBS must use Scripting.FileSystemObject');
  assert.match(content, /sentai-tray\.ps1/i, 'VBS must launch sentai-tray.ps1');
  assert.match(content, /-WindowStyle\s+Hidden/i, 'VBS must pass -WindowStyle Hidden');
  assert.match(content, /\.Run\s+.+,\s*0\s*,\s*False/i, 'VBS must call Run ..., 0, False');
  assert.doesNotMatch(content, DRIVE_PATH_RE, 'Sentai Studio.vbs must not contain hardcoded drive paths');
  assert.doesNotMatch(content, FORBIDDEN_BRAND_RE, 'Sentai Studio.vbs must not contain forbidden brand references');
});

test('start-sentai.bat polls /api/health, mentions Sentai Studio.vbs, and avoids hardcoded paths or forbidden brands', () => {
  assert.ok(fs.existsSync(batPath), 'Expected start-sentai.bat to exist');
  const content = readUtf8(batPath);
  assert.match(content, /\/api\/health/, 'start-sentai.bat must poll /api/health');
  assert.doesNotMatch(content, /\/api\/quota/, 'start-sentai.bat must not poll /api/quota');
  assert.match(content, /Sentai Studio\.vbs/, 'start-sentai.bat must mention Sentai Studio.vbs');
  assert.doesNotMatch(content, DRIVE_PATH_RE, 'start-sentai.bat must not contain hardcoded drive paths');
  assert.doesNotMatch(content, FORBIDDEN_BRAND_RE, 'start-sentai.bat must not contain forbidden brand references');
});

test('sentai-tray.ps1 -Status and -Stop run headlessly with isolated SENTAI_DATA_DIR', () => {
  assert.ok(fs.existsSync(trayScriptPath), 'Expected scripts/sentai-tray.ps1 to exist');
  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-tray-test-'));
  try {
    const env = { ...process.env, SENTAI_DATA_DIR: tempDataDir };

    const statusRes = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', trayScriptPath, '-Status', '-Port', '4599'],
      { encoding: 'utf8', env, windowsHide: true, timeout: 15_000 }
    );
    assert.equal(statusRes.status, 0, `-Status failed:\n${statusRes.stderr || statusRes.stdout}`);
    const trimmed = statusRes.stdout.trim();
    assert.equal(trimmed.split(/\r?\n/).length, 1, `-Status must print a single JSON line, got: ${trimmed}`);
    const parsed = JSON.parse(trimmed);
    assert.equal(parsed.running, false);
    assert.equal(parsed.port, 4599);
    assert.equal(parsed.pid, null);
    assert.equal(parsed.url, 'http://localhost:4599');

    const stalePidPath = path.join(tempDataDir, 'sentai.pid');
    fs.writeFileSync(
      stalePidPath,
      JSON.stringify({ pid: 999999, port: 4599, host: '127.0.0.1', startedAt: Date.now() }),
      'utf8'
    );
    const stopRes = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', trayScriptPath, '-Stop', '-Port', '4599'],
      { encoding: 'utf8', env, windowsHide: true, timeout: 15_000 }
    );
    assert.equal(stopRes.status, 0, `-Stop failed:\n${stopRes.stderr || stopRes.stdout}`);
    assert.equal(fs.existsSync(stalePidPath), false, '-Stop must remove stale sentai.pid');
  } finally {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
});

test('package.json exposes tray, stop, shortcuts, and test:e2e scripts', () => {
  const pkg = JSON.parse(readUtf8(packageJsonPath));
  assert.ok(pkg.scripts, 'package.json must define scripts');
  assert.equal(pkg.scripts.tray, 'wscript "Sentai Studio.vbs"');
  assert.equal(
    pkg.scripts.stop,
    'powershell -NoProfile -ExecutionPolicy Bypass -File scripts/sentai-tray.ps1 -Stop'
  );
  assert.equal(
    pkg.scripts.shortcuts,
    'powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-shortcuts.ps1 -Desktop'
  );
  assert.equal(pkg.scripts['test:e2e'], 'node --test tests/e2e/*.test.mjs');
});
