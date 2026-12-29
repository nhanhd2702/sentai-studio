# Sentai Studio Phase 4 (Windows Daily-Driver Packaging, E2E & Docs) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Package Sentai Studio for effortless daily use on Windows 10/11 with a zero-CMD-window native System Tray app (`Sentai Studio.vbs` + `scripts/sentai-tray.ps1`), 1-click Desktop/Startup shortcuts, clean server lifecycle (`GET /api/health`, PID lockfile, CLI flags, rotating logs), an end-to-end process integration test suite (`npm run test:e2e`), and complete Vietnamese user documentation.

**Architecture:** Add a pure Node.js lifecycle module (`server/lifecycle.mjs`) + fast `GET /api/health` route in `server/http/server.mjs` and CLI arg parsing (`--port`, `--host`, `--data-dir`, `--dev`) in `server/index.mjs`; build a native zero-dependency Windows PowerShell 5.1 WinForms `NotifyIcon` tray controller (`scripts/sentai-tray.ps1`) launched silently via `Sentai Studio.vbs` (reusing `app/favicon.ico`, single-instance Mutex, LAN toggle, auto-start toggle, rotating `data/sentai.log`); verify the entire shipped stack end-to-end in `tests/e2e/sentai-e2e.test.mjs`; and update `README.md` + `docs/USER_GUIDE.md`.

**Tech Stack:** Node.js `v22+` (`node:test`), Windows PowerShell 5.1 + `.NET` `System.Windows.Forms.NotifyIcon` (built into Windows 10/11 — zero Electron/native installs), Windows Script Host (`wscript.exe` `.vbs`), Next.js `16.4.3`.

**Spec:** `docs/superpowers/specs/2026-12-28-sentai-studio-design.md` (§2, §3, §6)

## Global Constraints

- Zero forbidden brand references: `Claude`, `Codex`, and `macOS` must have `0` occurrences across `app/`, `src/`, `server/`, `scripts/`, `README.md`, `docs/USER_GUIDE.md`, `start-sentai.bat`, and `Sentai Studio.vbs`.
- 100% local & free: zero paid APIs, zero external binaries or heavy wrappers (no Electron, no third-party tray npm dependencies).
- Portable paths: all launchers (`Sentai Studio.vbs`, `start-sentai.bat`, `scripts/sentai-tray.ps1`, `scripts/install-shortcuts.ps1`) must resolve the repo root dynamically relative to their own location — zero hardcoded `D:\...` paths.
- Fixed Anchor Map: NEVER modify 3D coordinates or scene code in Phase 4.
- Windows PowerShell 5.1 compatibility: all `.ps1` scripts must parse with 0 errors under Windows PowerShell 5.1 AND be saved with **UTF-8 BOM** (`EF BB BF`) so Vietnamese menu labels render cleanly without mojibake. `npm test`, `npm run test:e2e`, `npx tsc --noEmit`, and `npm run build` must pass cleanly.

## Review Focus

1. **Orphan `node.exe` after tray Exit or Restart:** Exiting or restarting from the tray menu must cleanly terminate the managed `node.exe` process (verifying process identity before killing), release the Mutex, dispose the `NotifyIcon` (no ghost tray icon lingering until hover), and clean up `data/sentai.pid`. (Pinned in Tasks 1 & 2.)
2. **Stale `data/sentai.pid` after crash or reboot:** If Windows shuts down unexpectedly, `data/sentai.pid` may reference a dead or recycled PID. Lifecycle/tray startup must verify PID liveness AND `/api/health` reachability instead of failing to start on a stale PID file. (Pinned in Tasks 1 & 2.)
3. **Duplicate tray/server on double-click:** Launching `Sentai Studio.vbs` while already running must be caught by a per-port named `System.Threading.Mutex`, open `http://localhost:<port>` in the default browser, and exit cleanly without starting a second server. (Pinned in Task 2.)
4. **PowerShell 5.1 UTF-8 BOM mojibake:** PowerShell 5.1 reads UTF-8 files without BOM as Windows-1252, corrupting Vietnamese strings in WinForms menus. Task 2 tests must explicitly verify the UTF-8 BOM header (`0xEF 0xBB 0xBF`) and PowerShell AST parse (`0` errors) on every `.ps1` file. (Pinned in Task 2.)
5. **E2E test isolation & port collision:** `tests/e2e/sentai-e2e.test.mjs` must NEVER touch port `4320` or the real `data/` directory; it must pick an ephemeral free port, use a fresh temp `SENTAI_DATA_DIR`, and terminate the child process + delete temp files inside `after()` even when assertions fail. (Pinned in Task 3.)

---

### Task 1: Server Lifecycle Module, CLI Flags & `GET /api/health`

**Files:**
- Create: `server/lifecycle.mjs`
- Modify: `server/http/server.mjs`
- Modify: `server/index.mjs`
- Test: `tests/unit/lifecycle.test.mjs`

**Interfaces:**
- Consumes: `server/config/data-dir.mjs` (`resolveDataDir`), `server/http/server.mjs` (`createSentaiServer`)
- Produces:
  - `server/lifecycle.mjs`:
    - `parseCliArgs(argv, env): { isDev: boolean, host: string, port: number, dataDir: string | null }` (supports `--dev`, `--port <N>` / `--port=<N>`, `--host <H>` / `--host=<H>`, `--data-dir <D>` / `--data-dir=<D>`, falling back to `SENTAI_HOST`, `SENTAI_PORT`, `SENTAI_DATA_DIR`, `NODE_ENV`)
    - `pidFilePath(dataDir): string` (`<dataDir>/sentai.pid`)
    - `writePidRecord(dataDir, record): string` (atomic JSON write with Windows `EPERM`/`EACCES` fallback)
    - `readPidRecord(dataDir): { pid: number, port: number, host: string, startedAt: number } | null`
    - `removePidRecord(dataDir, expectedPid): boolean` (removes only when stored PID matches `expectedPid` or `expectedPid` omitted)
    - `isProcessAlive(pid): boolean` (safe `process.kill(pid, 0)` check)
    - `rotateLogIfNeeded(logPath, { maxBytes = 2 * 1024 * 1024 } = {}): boolean` (rotates `logPath` -> `${logPath}.1` when size >= `maxBytes`)
  - `server/http/server.mjs`:
    - `GET /api/health` -> `200 { ok: true, service: 'sentai-studio', version: '0.1.0', pid: process.pid, port, host, uptimeSec, sessions: sessions.size, theme: getTheme() }` (fast path, respects `isAllowedHost` and remote PIN gate; zero SQLite/CIM overhead).

- [ ] **Step 1: Write failing unit tests in `tests/unit/lifecycle.test.mjs`**

Test cases:
1. `parseCliArgs` handles `--port 4325`, `--port=4330`, `--host 0.0.0.0`, `--data-dir C:\tmp\d`, `--dev`, falls back to `SENTAI_PORT`/`SENTAI_HOST`/`SENTAI_DATA_DIR`, and safely falls back to `4320`/`127.0.0.1` on invalid port values (`NaN`, `0`, `99999`).
2. `writePidRecord` / `readPidRecord` / `removePidRecord`: writes valid JSON, reads it back, ignores corrupt/missing PID files (`null`), refuses to delete when `expectedPid` does not match the stored PID, and deletes cleanly when `expectedPid` matches.
3. `isProcessAlive(process.pid)` returns `true`; `isProcessAlive(0)`, `isProcessAlive(-1)`, and `isProcessAlive(999999999)` return `false`.
4. `rotateLogIfNeeded(logPath, { maxBytes: 128 })` leaves small logs untouched and rotates oversized logs to `${logPath}.1`.
5. HTTP test with `createSentaiServer`: `GET /api/health` over loopback returns `200` with `{ ok: true, service: 'sentai-studio', pid: process.pid, theme: 'office', sessions: 0 }` and numeric `uptimeSec >= 0`; returns `403 forbidden_host` on spoofed `Host: evil.example`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/lifecycle.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `server/lifecycle.mjs`).

- [ ] **Step 3: Implement `server/lifecycle.mjs`, add `GET /api/health` in `server/http/server.mjs`, and wire `server/index.mjs`**

- Implement `server/lifecycle.mjs` as clean ESM with atomic JSON write (`EPERM`/`EACCES` fallback on Windows).
- In `server/http/server.mjs`: track `startedAt = Date.now()` and serve `GET /api/health` directly (returning `ok`, `service`, `version`, `pid`, `port`, `host`, `uptimeSec`, `sessions`, `theme`).
- In `server/index.mjs`:
  - Use `parseCliArgs(process.argv, process.env)` to configure `isDev`, `host`, `port`, and `dataDir` (passing CLI `--data-dir` through `resolveDataDir(rootDir, ...)`).
  - After `await sentai.listen(port, host)`, call `writePidRecord(dataDir, { pid: process.pid, port, host, startedAt: Date.now() })`.
  - Wrap `listen()` error handling so `EADDRINUSE` prints a clear Vietnamese/English actionable message and exits non-zero cleanly without leaving a PID file.
  - Remove PID record (`removePidRecord(dataDir, process.pid)`) inside `shutdown()` and a synchronous `process.on('exit', ...)` hook.

- [ ] **Step 4: Run test suite to verify pass**

Run: `node --test tests/unit/lifecycle.test.mjs tests/unit/http-auth.test.mjs tests/unit/themes-contract.test.mjs`
Expected: PASS (0 failures).

- [ ] **Step 5: Commit**

```bash
git add server/lifecycle.mjs server/http/server.mjs server/index.mjs tests/unit/lifecycle.test.mjs
git commit -m "feat(server): add lifecycle PID manager, CLI flags, and /api/health endpoint"
```

---

### Task 2: Native Windows System Tray App & 1-Click Silent Launchers

**Files:**
- Create: `scripts/sentai-tray.ps1` (UTF-8 with BOM!)
- Create: `scripts/install-shortcuts.ps1` (UTF-8 with BOM!)
- Create: `Sentai Studio.vbs`
- Modify: `start-sentai.bat`
- Modify: `package.json`
- Test: `tests/unit/windows-packaging.test.mjs`

**Interfaces:**
- Consumes: `server/index.mjs` (`--port`, `--host`, `SENTAI_DATA_DIR`), `GET /api/health`, `data/sentai.pid`, `app/favicon.ico`
- Produces:
  - `Sentai Studio.vbs`: 1-click zero-CMD-window launcher invoking `scripts/sentai-tray.ps1` hidden via `WScript.Shell.Run(..., 0, False)`.
  - `scripts/sentai-tray.ps1`: PowerShell 5.1 WinForms `NotifyIcon` tray controller supporting `-Port`, `-Host`, `-NoOpen`, `-Stop`, `-Status`.
  - `scripts/install-shortcuts.ps1`: creates/removes Desktop shortcut (`Sentai Studio.lnk`) and optional Windows Startup shortcut (`-Desktop`, `-Startup`, `-Remove`).
  - `start-sentai.bat`: console/debug launcher polling `/api/health` with hint about `Sentai Studio.vbs`.
  - `package.json` scripts: `"tray"`, `"stop"`, `"shortcuts"`, `"test:e2e"`.

- [ ] **Step 1: Write failing packaging verification tests in `tests/unit/windows-packaging.test.mjs`**

Test cases:
1. `scripts/sentai-tray.ps1` and `scripts/install-shortcuts.ps1` exist, start with UTF-8 BOM (`[0xEF, 0xBB, 0xBF]`), contain zero hardcoded drive paths (`/[A-Za-z]:\\/`), contain zero forbidden brand strings (`Claude|Codex|macOS`), and parse with **0 syntax errors** using PowerShell 5.1 `[System.Management.Automation.Language.Parser]::ParseFile`.
2. `Sentai Studio.vbs` exists, resolves paths dynamically via `Scripting.FileSystemObject`, launches `sentai-tray.ps1` hidden (`-WindowStyle Hidden`, `Run ..., 0, False`), and contains zero hardcoded paths or forbidden brand names.
3. `start-sentai.bat` polls `/api/health` (not `/api/quota`), mentions `Sentai Studio.vbs`, and contains zero hardcoded paths or forbidden brand names.
4. Running `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/sentai-tray.ps1 -Status -Port 4599` with an isolated temp `SENTAI_DATA_DIR` exits `0` and prints valid JSON `{ running: false, port: 4599, ... }` cleanly without launching UI or hanging.
5. `package.json` exposes `tray`, `stop`, `shortcuts`, and `test:e2e` scripts.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/windows-packaging.test.mjs`
Expected: FAIL (missing `scripts/sentai-tray.ps1`, `Sentai Studio.vbs`, etc.).

- [ ] **Step 3: Implement `scripts/sentai-tray.ps1`, `scripts/install-shortcuts.ps1`, `Sentai Studio.vbs`, update `start-sentai.bat` and `package.json`**

- **`scripts/sentai-tray.ps1` (saved with UTF-8 BOM!):**
  - Parameters: `[int]$Port = 4320`, `[string]$BindHost = "127.0.0.1"`, `[switch]$NoOpen`, `[switch]$Stop`, `[switch]$Status`.
  - Resolve `$RootDir = Split-Path -Parent $PSScriptRoot`, `$DataDir = if ($env:SENTAI_DATA_DIR) { $env:SENTAI_DATA_DIR } else { Join-Path $RootDir "data" }`, `$PidFile = Join-Path $DataDir "sentai.pid"`, `$LogFile = Join-Path $DataDir "sentai.log"`.
  - Helper `Test-SentaiHealth($p)`: `Invoke-RestMethod` / `Invoke-WebRequest` against `http://127.0.0.1:$p/api/health` with 1.5s timeout; returns parsed JSON or `$null`.
  - Helper `Stop-SentaiProcess($pidFile, $managedProc)`: stops `$managedProc` if running; else reads `sentai.pid`, verifies process exists AND `ProcessName -eq 'node'` before `Stop-Process -Id $id -Force`, then removes stale `sentai.pid`.
  - `-Status` mode: checks `Test-SentaiHealth` + `sentai.pid` liveness and prints single JSON line `{ running, pid, port, url }` and exits `0`.
  - `-Stop` mode: calls `Stop-SentaiProcess` and exits `0`.
  - Normal Tray mode:
    - Acquire named `System.Threading.Mutex($true, "Local\SentaiStudioTray_$Port", [ref]$createdNew)`. If `!$createdNew`, open `http://localhost:$Port` (unless `-NoOpen`) and exit `0`.
    - Rotate `$LogFile` to `$LogFile.1` if size >= 2 MB.
    - Check `node` >= 20.9 (if missing, show `MessageBox` error and exit `1`).
    - If `.next\BUILD_ID` missing, run `npm run build` (with 1 automatic retry if Next 16.4.3 security nudge triggers) before starting server.
    - Launch `node server/index.mjs --port $Port --host $BindHost` via `System.Diagnostics.ProcessStartInfo` (`CreateNoWindow = $true`, `UseShellExecute = $false`, redirecting stdout/stderr asynchronously to `$LogFile` via `BeginOutputReadLine`/`BeginErrorReadLine` or wrapper log append, with `NODE_ENV=production`).
    - Poll `Test-SentaiHealth` up to 30s; once healthy, show balloon tip ("Sentai Studio đã sẵn sàng tại http://localhost:$Port") and open browser (unless `-NoOpen`).
    - Build `System.Windows.Forms.NotifyIcon` loading `app/favicon.ico` (fallback `System.Drawing.SystemIcons::Application`) + `ContextMenuStrip` with Vietnamese items:
      - `Mở Sentai Studio (localhost:$Port)` (bold, also `DoubleClick` handler)
      - `Chế độ LAN / Điện thoại` (checkable toggle: switches `$BindHost` between `127.0.0.1` and `0.0.0.0`, restarts managed server cleanly, shows balloon tip reminding to set PIN on localhost)
      - `Khởi động lại Server`
      - `Xem nhật ký (sentai.log)` (opens `$LogFile` in Notepad)
      - `Tự khởi động cùng Windows` (checkable toggle creating/removing `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Sentai Studio.lnk` targeting `wscript.exe` + `Sentai Studio.vbs --no-open`!)
      - Separator + `Thoát Sentai Studio` (stops managed server, sets `$tray.Visible = $false`, `$tray.Dispose()`, releases mutex, `[System.Windows.Forms.Application]::Exit()`).
    - Run `[System.Windows.Forms.Application]::Run()` inside `try { ... } finally { ... }` so tray icon & server process ALWAYS clean up!
- **`Sentai Studio.vbs`:**
  - Uses `CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)` and passes optional `--no-open` argument through as `-NoOpen` to `scripts\sentai-tray.ps1` with `WshShell.Run cmd, 0, False`.
- **`scripts/install-shortcuts.ps1` (saved with UTF-8 BOM!):**
  - Uses `WScript.Shell` COM object to create/remove `Sentai Studio.lnk` on Desktop (`[Environment]::GetFolderPath('Desktop')`) and/or Windows Startup (`[Environment]::GetFolderPath('Startup')`), pointing to `wscript.exe` with arguments `"<RootDir>\Sentai Studio.vbs"` (plus `--no-open` for Startup) and `IconLocation = "<RootDir>\app\favicon.ico"`.
- **`start-sentai.bat`:**
  - Switch readiness poll URL from `/api/quota` to `/api/health`, keep Node >= 20.9 check and `.next\BUILD_ID` auto-build, and add a 1-line tip mentioning `Sentai Studio.vbs` for background System Tray mode.
- **`package.json`:**
  - Add `"tray": "wscript \"Sentai Studio.vbs\""`, `"stop": "powershell -NoProfile -ExecutionPolicy Bypass -File scripts/sentai-tray.ps1 -Stop"`, `"shortcuts": "powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-shortcuts.ps1 -Desktop"`, `"test:e2e": "node --test tests/e2e/*.test.mjs"`.

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/unit/windows-packaging.test.mjs`
Expected: PASS (0 failures).

- [ ] **Step 5: Commit**

```bash
git add scripts/sentai-tray.ps1 scripts/install-shortcuts.ps1 "Sentai Studio.vbs" start-sentai.bat package.json tests/unit/windows-packaging.test.mjs
git commit -m "feat(windows): add zero-CMD System Tray launcher, shortcuts, and packaging checks"
```

---

### Task 3: End-to-End Integration Test Suite (`tests/e2e/sentai-e2e.test.mjs`)

**Files:**
- Create: `tests/e2e/sentai-e2e.test.mjs`

**Interfaces:**
- Consumes: `server/index.mjs`, `.next` production build, `GET /api/health`, `GET /`, `GET /api/quota`, `GET /api/system`, `GET /api/vault`, `GET /api/lan`, `GET /api/live`, `POST /api/tasks`, `PATCH /api/tasks/:id`, `POST /api/chat`, `POST /api/prefs`, `POST /api/pin`, `data/sentai.pid`, `data/prefs.json`
- Produces: runnable real-process E2E suite invoked via `npm run test:e2e`.

- [ ] **Step 1: Write `tests/e2e/sentai-e2e.test.mjs`**

Full real-process E2E suite (requires existing `.next/BUILD_ID`; skips/fails with clear hint if build missing):
1. Allocate an ephemeral free port on `127.0.0.1` (`net.createServer().listen(0)`), create isolated temp `dataDir` via `fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-e2e-'))`, spawn `node server/index.mjs --port <port> --host 127.0.0.1 --data-dir <dataDir>` with `NODE_ENV=production`.
2. Register `after()` teardown that ALWAYS terminates the child process (`SIGTERM` + fallback `kill`), waits for exit, and removes `dataDir` cleanly.
3. **Test 1 — Boot, `/api/health` & PID lockfile:** Poll `GET /api/health` until `200`, assert `{ ok: true, service: 'sentai-studio', pid: child.pid, port, theme: 'office' }`, verify `<dataDir>/sentai.pid` exists with matching `pid` and `port`.
4. **Test 2 — SSR Home & Core APIs:** `GET /` returns `200` HTML containing `Sentai Studio` and zero occurrences of `/Claude|Codex|macOS/i`; `GET /api/quota`, `GET /api/system`, `GET /api/vault`, `GET /api/lan` all return `200` valid JSON.
5. **Test 3 — Alpha Secretary Mini-Kanban & Chat E2E:** `POST /api/tasks` creates a task (`201`/`200`), `GET /api/tasks` includes it, `PATCH /api/tasks/:id` moves it to `done`, `POST /api/chat` stores a message, and `GET /api/live?since=-1` snapshot reflects both.
6. **Test 4 — World Theme Persistence & Validation E2E:** `POST /api/prefs { theme: 'garden' }` -> `200`, `POST /api/prefs { theme: 'mars' }` -> `400 invalid_theme`, `GET /api/live?since=-1` snapshot has `theme: 'garden'`, and `<dataDir>/prefs.json` on disk has `"theme": "garden"`.
7. **Test 5 — Security Gates (Host header, PIN, Remote LAN block):** Spoofed `Host: evil.example` -> `403 forbidden_host`; `POST /api/pin` with strong PIN (`839204`) -> `200 { ok: true, hasPin: true }`; simulated remote `x-forwarded-for: 203.0.113.5` on `GET /api/lan` -> `403 loopback_only`.
8. **Test 6 — Clean Shutdown & PID Removal:** Terminate server cleanly (or test graceful stop via `sentai-tray.ps1 -Stop` against this isolated `dataDir`/`port`), verify child exits and `sentai.pid` is removed.

- [ ] **Step 2: Run `npm run test:e2e` and verify all 6 E2E tests pass**

Run: `npm run test:e2e`
Expected: PASS (`6/6` passing, `0` failures, temp dir & child process cleaned up).

- [ ] **Step 3: Commit**

```bash
git add tests/e2e/sentai-e2e.test.mjs
git commit -m "test(e2e): add full-stack real-process Sentai Studio E2E suite"
```

---

### Task 4: Vietnamese User Documentation & Final Full-Stack Verification

**Files:**
- Modify: `README.md`
- Create: `docs/USER_GUIDE.md`

**Interfaces:**
- Consumes: all Phase 1–4 features, scripts, endpoints, and shortcuts.
- Produces: complete up-to-date `README.md` and `docs/USER_GUIDE.md` in Vietnamese with zero forbidden brand strings.

- [ ] **Step 1: Update `README.md` and write `docs/USER_GUIDE.md`**

- `README.md`:
  - Update project overview to reflect **all 4 completed phases**: Sentai Core (9 bàn, 3 Squads, 5 Rangers, Quota Antigravity `node:sqlite`), Alpha Secretary + Mini-Kanban + Megazord Mode, 4 3D World Themes (`office`, `garden`, `mountain`, `city`) + Web Audio Ambient Soundscapes, and Windows Daily-Driver System Tray (`Sentai Studio.vbs`).
  - Document exact launch modes (`Sentai Studio.vbs` chạy nền không CMD đen, `npm run shortcuts` tạo lối tắt Desktop, `start-sentai.bat` debug console, `npm run stop`).
  - Document updated directory structure (`server/`, `src/studio/themes/`, `src/studio/audio/`, `scripts/`, `tests/unit/`, `tests/e2e/`).
  - Document verification commands (`npm test`, `npm run test:e2e`, `npm run build`).
  - Link to [docs/USER_GUIDE.md](docs/USER_GUIDE.md) and design spec.
- `docs/USER_GUIDE.md`:
  - Practical Vietnamese operations & user manual:
    1. Khởi chạy 1-click hằng ngày trên Windows (`Sentai Studio.vbs`, menu System Tray, tự khởi động cùng Windows, phím tắt).
    2. Làm việc với Alpha Thư ký & Mini-Kanban (`/task`, `@alpha`, 3 tầng điều phối miễn phí, Megazord Mode).
    3. Chuyển đổi 4 Không gian 3D & Âm thanh nền Ambient + chế độ 2D Lite tiết kiệm RAM.
    4. Kết nối điện thoại qua mạng LAN (bật LAN từ Tray, thiết lập mã PIN 6–10 số trên localhost, quét QR).
    5. Lớp bảo vệ an toàn (Rollback 1-click, Danger Guard, Loop Breaker, Vault lưu lịch sử).
    6. Tùy chỉnh `data/squads.json`, biến môi trường (`SENTAI_PORT`, `SENTAI_HOST`, `SENTAI_DATA_DIR`) & xử lý sự cố (`data/sentai.log`, đổi cổng).

- [ ] **Step 2: Run full end-to-end verification suite**

Run sequentially and verify every check passes:
1. Unit tests: `npm test` (Expected: all suites pass, 0 failures).
2. TypeScript check: `npx tsc --noEmit` (Expected: exit 0).
3. Production build: `npm run build` (Expected: exit 0; retry once if Next.js `16.4.3` emits transient `SecurityFatalError` nudge; restore `tsconfig.json` & delete `tsconfig.tsbuildinfo`).
4. Full-stack E2E suite: `npm run test:e2e` (Expected: 6/6 pass, 0 failures).
5. Brand scrub: `Get-ChildItem -Path app,src,server,scripts,README.md,docs\USER_GUIDE.md,start-sentai.bat,"Sentai Studio.vbs" -Recurse -File | Select-String -Pattern 'Claude|Codex|macOS'` (Expected: 0 matches).

- [ ] **Step 3: Commit**

```bash
git add README.md docs/USER_GUIDE.md
git commit -m "docs: update README and add Vietnamese daily-use guide for Sentai Studio"
```
