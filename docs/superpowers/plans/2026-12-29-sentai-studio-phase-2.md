# Sentai Studio Phase 2 (Alpha Secretary & Mini-Kanban) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Phase 2 of Sentai Studio: Agent Secretary Alpha (`server/secretary/tasks.mjs` + `server/secretary/dispatcher.mjs` 3-tier zero-cost dispatcher), 4-column Mini-Kanban (`data/tasks.json`), Megazord Active detection (`>= 3` concurrent Rangers on a project), LAN QR/PIN sync (`GET/POST /api/lan`), and the Alpha Inbox + Kanban + Megazord UI.

**Architecture:** All Phase 2 backend logic lives in focused ES modules under `server/secretary/` (`tasks.mjs`, `dispatcher.mjs`, `megazord.mjs`), wired into `server/http/server.mjs` and `server/index.mjs` via REST & SSE (`{ k: 'tasks' | 'megazord' }`). The Next.js + Three.js frontend adds a tabbed Right Sidebar (`Hoạt động Live` | `Bảng việc Alpha`), Alpha Chat command dispatch, Megazord Active badge, and functional LAN QR/PIN pairing in `PhoneModal`.

**Tech Stack:** Node.js `>=20.9` ESM, `node:test` + `node:assert/strict`, Next.js `16.4.3`, React `19.2.4`, Three.js `0.160.0`.

**Spec:** [2026-12-28-sentai-studio-design.md](../specs/2026-12-28-sentai-studio-design.md)

## Global Constraints

- Repository: `D:\AI\Repos_Tools\sentai-studio` (Windows 10/11, PowerShell 5.1, Node.js `>=20.9`).
- Zero external paid API calls (Phase 2 cost = 0 VNĐ / 0 USD; local keyword rules + local Antigravity bridge/CLI/handoff only).
- Zero remaining references to `Claude`, `Codex`, or `macOS` in UI copy, server routes, comments, or error messages.
- Local data persistence in `<dataDir>/tasks.json` and `<dataDir>/bridge.json` (atomic writes with Windows `EPERM`/`EACCES` fallback).
- Remote/mobile access over LAN (`SENTAI_HOST=0.0.0.0` or `POST /api/tasks` from non-loopback) remains gated behind `pinGuard` (`sentai_auth` cookie + `isTunnelAllowedPost`).

## Review Focus

1. **Corrupt or missing `data/tasks.json` & `data/bridge.json`:** `tasks.mjs` and `dispatcher.mjs` must degrade cleanly without crashing startup or losing in-flight tasks. *(Pinned in Tasks 1 & 2)*
2. **Tier 1 / Tier 2 dispatch failure or timeout:** When `ANTIGRAVITY_LS_ADDRESS` is unreachable or `agy` CLI exits non-zero, `dispatcher.mjs` must fall through cleanly to Tier 3 (`handoff`) with a ready-to-copy prompt rather than throwing or leaving the task stuck. *(Pinned in Task 2)*
3. **Unauthenticated remote task injection:** `POST /api/tasks`, `PATCH /api/tasks/:id`, `POST /api/tasks/:id/dispatch`, and `DELETE /api/tasks/:id` must be blocked (`401`/`403`) on non-loopback requests unless a PIN is configured and a valid `sentai_auth` cookie is present; `GET/POST /api/lan` must be loopback-only (`403` from remote). *(Pinned in Task 3)*
4. **Brain-watcher task state auto-transition:** When a user pastes a `handoff` prompt into Antigravity IDE, `brain/watcher.mjs` prompt/stop/error events must transition the matching task cleanly (`queued -> active -> attention | done`) without overwriting unrelated tasks. *(Pinned in Tasks 1 & 3)*
5. **Dual-language UI & live/demo parity:** Both `vi` and `en` dictionaries must cover all new Kanban, Alpha, Megazord, and LAN QR strings, and `demo.js` / `live.js` must handle `{ k: 'tasks' }` and `{ k: 'megazord' }` cleanly. *(Pinned in Task 4)*

---

### Task 1: Alpha Secretary Role Classifier & Mini-Kanban Task Store

**Files:**
- Create: `D:\AI\Repos_Tools\sentai-studio\server\secretary\tasks.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\tests\unit\secretary-tasks.test.mjs`

**Interfaces:**
- Consumes: `server/squads/classifier.mjs` (`classifySquad`)
- Produces:
  - `TASK_STATUSES`: `['queued', 'active', 'attention', 'done']`
  - `classifyTaskRole(prompt: string): 'red' | 'blue' | 'yellow' | 'green' | 'pink'`
  - `createTaskStore({ dataDir, squadConfig = [], now = Date.now })`: `{ list(), get(id), create({ title, prompt, workspace, ranger, source }), update(id, patch), move(id, status), remove(id), syncFromSession(sessionEvent), attachDispatch(id, result) }`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/secretary-tasks.test.mjs` covering:
- `classifyTaskRole` mapping Vietnamese & English keywords (`kế hoạch`/`spec`/`plan` -> `'red'`; `research`/`tìm hiểu`/`đọc` -> `'yellow'`; `build`/`ffmpeg`/`render`/`chạy lệnh` -> `'green'`; `test`/`review`/`kiểm tra`/`sửa lỗi` -> `'pink'`; default code/script -> `'blue'`).
- `createTaskStore` atomic persistence to `<dataDir>/tasks.json`, safe fallback when `tasks.json` is corrupt/missing, status transitions (`queued -> active -> attention -> done`), and rejection of invalid statuses.
- `syncFromSession` matching an active session by `sid` (or matching workspace + prompt snippet for `handoff` tasks) and transitioning `queued -> active -> done` (or `attention` on `error`/`stuck`/`danger`).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/secretary-tasks.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `server/secretary/tasks.mjs`).

- [ ] **Step 3: Implement `server/secretary/tasks.mjs`**

Implement `TASK_STATUSES`, `classifyTaskRole`, atomic `tasks.json` read/write (with `EPERM`/`EACCES` copy+unlink fallback), and `createTaskStore`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/unit/secretary-tasks.test.mjs`
Expected: PASS (all tests pass, 0 fail).

- [ ] **Step 5: Commit**

```bash
git add server/secretary/tasks.mjs tests/unit/secretary-tasks.test.mjs
git commit -m "feat(secretary): add Alpha role classifier and Mini-Kanban task store"
```

---

### Task 2: 3-Tier Free Antigravity Dispatcher

**Files:**
- Create: `D:\AI\Repos_Tools\sentai-studio\server\secretary\dispatcher.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\tests\unit\secretary-dispatcher.test.mjs`

**Interfaces:**
- Consumes: `data/bridge.json` (optional), `process.env.ANTIGRAVITY_LS_ADDRESS`, `process.env.ANTIGRAVITY_CSRF_TOKEN`
- Produces:
  - `buildHandoffPrompt({ prompt, workspace, ranger, squad }): string`
  - `loadBridgeConfig(dataDir, env): { address: string, csrfToken: string } | null`
  - `createDispatcher({ dataDir, env = process.env, fetchFn = fetch, runCli = defaultRunCli })`: `{ dispatch(task): Promise<{ ok: boolean, tier: 'local_api' | 'cli' | 'handoff', status: 'active' | 'queued', conversationId?: string, handoffPrompt: string, error?: string }> }`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/secretary-dispatcher.test.mjs` covering:
- Tier 1 (`local_api`): when `address` + `csrfToken` exist (from `env` or `<dataDir>/bridge.json`) and `fetchFn` returns `200` JSON with `conversationId`, returns `{ ok: true, tier: 'local_api', status: 'active', conversationId }`.
- Tier 2 (`cli`): when Tier 1 is absent or fails (network error / non-200) and `runCli` (`agy`) succeeds, returns `{ ok: true, tier: 'cli', status: 'active' }`.
- Tier 3 (`handoff`): when both Tier 1 and Tier 2 are unavailable or fail, returns `{ ok: true, tier: 'handoff', status: 'queued', handoffPrompt }` containing workspace, Ranger role, and prompt — never throws.
- Corrupt `bridge.json` degrades safely without throwing.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/secretary-dispatcher.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Implement `server/secretary/dispatcher.mjs`**

Implement `loadBridgeConfig`, `buildHandoffPrompt`, and `createDispatcher` with strict timeouts (`5000ms` for Tier 1 `fetchFn`, `10000ms` for Tier 2 `agy` CLI) and clean fallthrough to Tier 3.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/unit/secretary-dispatcher.test.mjs`
Expected: PASS (all tests pass, 0 fail).

- [ ] **Step 5: Commit**

```bash
git add server/secretary/dispatcher.mjs tests/unit/secretary-dispatcher.test.mjs
git commit -m "feat(secretary): add 3-tier zero-cost Antigravity dispatcher"
```

---

### Task 3: Megazord Tracker, Tasks/LAN HTTP Routes & Server Wiring

**Files:**
- Create: `D:\AI\Repos_Tools\sentai-studio\server\secretary\megazord.mjs`
- Modify: `D:\AI\Repos_Tools\sentai-studio\server\http\auth.mjs`
- Modify: `D:\AI\Repos_Tools\sentai-studio\server\http\server.mjs`
- Modify: `D:\AI\Repos_Tools\sentai-studio\server\index.mjs`
- Modify: `D:\AI\Repos_Tools\sentai-studio\tests\unit\http-auth.test.mjs`

**Interfaces:**
- Consumes: `tasks.mjs`, `dispatcher.mjs`
- Produces:
  - `computeMegazord(sessions, threshold = 3): { active: boolean, projects: Array<{ project: string, count: number, rangers: string[] }> }`
  - Routes: `GET /api/tasks`, `POST /api/tasks`, `PATCH /api/tasks/:id`, `POST /api/tasks/:id/dispatch`, `DELETE /api/tasks/:id`, `GET /api/lan`, `POST /api/lan`
  - SSE frames: `{ k: 'tasks', tasks }`, `{ k: 'megazord', megazord }`, plus `tasks` & `megazord` in `buildSnap`
  - `isTunnelAllowedPost`: allow `/api/tasks` (and `/api/tasks/*`) when authenticated via PIN cookie; keep `/api/lan` loopback-only.

- [ ] **Step 1: Write failing tests**

Add unit + HTTP integration tests in `tests/unit/http-auth.test.mjs` for:
- `computeMegazord`: returns `active: true` when `>= 3` running sessions share a project, `false` otherwise.
- `GET /api/tasks`, `POST /api/tasks` (creates & dispatches task, broadcasts `tasks`), `PATCH /api/tasks/:id`, `DELETE /api/tasks/:id`.
- Security: unauthenticated remote `POST /api/tasks` fails with `401`/`403`; authenticated remote `POST /api/tasks` succeeds; remote `GET/POST /api/lan` fails with `403`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/http-auth.test.mjs`
Expected: FAIL on missing `megazord.mjs` and `404` on `/api/tasks`.

- [ ] **Step 3: Implement `megazord.mjs` and wire `auth.mjs`, `server.mjs`, `index.mjs`**

Keep `server/http/server.mjs` modular (delegate task/LAN helpers cleanly if needed). Wire `taskStore.syncFromSession` inside `handleBrainEvent` and `publishSession`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/unit/http-auth.test.mjs` and `npm test`
Expected: PASS (all unit tests pass, 0 fail).

- [ ] **Step 5: Commit**

```bash
git add server/secretary/megazord.mjs server/http/auth.mjs server/http/server.mjs server/index.mjs tests/unit/http-auth.test.mjs
git commit -m "feat(http): wire Alpha tasks, Megazord mode, and LAN QR endpoints"
```

---

### Task 4: Alpha Inbox, Mini-Kanban UI, Megazord HUD & Mobile LAN QR

**Files:**
- Modify: `D:\AI\Repos_Tools\sentai-studio\src\components\office\ActivityPanel.tsx`
- Modify: `D:\AI\Repos_Tools\sentai-studio\src\components\office\TopBar.tsx`
- Create: `D:\AI\Repos_Tools\sentai-studio\src\studio\ui\kanban.js`
- Modify: `D:\AI\Repos_Tools\sentai-studio\src\studio\main.js`
- Modify: `D:\AI\Repos_Tools\sentai-studio\src\studio\demo\demo.js`
- Modify: `D:\AI\Repos_Tools\sentai-studio\src\studio\ui\group-chat.js`
- Modify: `D:\AI\Repos_Tools\sentai-studio\src\studio\ui\topbar.js`
- Modify: `D:\AI\Repos_Tools\sentai-studio\src\i18n\locales\vi\ui.js`
- Modify: `D:\AI\Repos_Tools\sentai-studio\src\i18n\locales\en\ui.js`
- Modify: `D:\AI\Repos_Tools\sentai-studio\src\styles\activity.css`
- Modify: `D:\AI\Repos_Tools\sentai-studio\src\styles\topbar.css`

**Interfaces:**
- Consumes: `GET/POST/PATCH/DELETE /api/tasks`, `POST /api/tasks/:id/dispatch`, `GET/POST /api/lan`, SSE `{ k: 'tasks' | 'megazord' }`
- Produces:
  - Right Sidebar tabs (`Hoạt động Live` | `Bảng việc Alpha`), 4-column Mini-Kanban (`queued`, `active`, `attention`, `done`), task creation form, and 1-click **Copy & Mở Antigravity** on `handoff` tasks.
  - Alpha Chat command integration (sending `@alpha ...` or clicking "Giao cho Alpha" dispatches via `POST /api/tasks` and logs Alpha's reply).
  - Topbar **Megazord Active** pill (`#megazord-pill`) when `>= 3` Rangers work concurrently on one project.
  - Working LAN QR + PIN display in `PhoneModal` backed by `GET/POST /api/lan`.

- [ ] **Step 1: Update `ActivityPanel.tsx`, `TopBar.tsx`, and CSS**

Add the Right Sidebar tab switcher (`act` | `kanban`) + `#kanban-pane`, and `#megazord-pill` in `TopBar.tsx`.

- [ ] **Step 2: Implement `src/studio/ui/kanban.js` and wire `main.js`, `demo.js`, `group-chat.js`, `topbar.js`, and i18n**

Wire SSE `tasks` & `megazord` in `demo.js` (`applyMsg`), `renderKanban()` with 4 columns + quick dispatch + 1-click handoff copy, Alpha Chat task handoff in `group-chat.js`, and `GET/POST /api/lan` in `topbar.js`.

- [ ] **Step 3: Run full verification suite**

Run:
```powershell
npm test
npx tsc --noEmit
npm run build
```
Plus brand scrub (`Select-String` for `Claude|Codex|macOS` -> **0 matches**) and live smoke check on `http://127.0.0.1:4320/api/tasks` & `/api/lan`.

- [ ] **Step 4: Commit**

```bash
git add src/ app/
git commit -m "feat(ui): add Alpha Mini-Kanban, Megazord pill, and LAN QR sync"
```
