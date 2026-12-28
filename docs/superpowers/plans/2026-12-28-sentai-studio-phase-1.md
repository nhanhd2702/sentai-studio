# Sentai Studio Phase 1 (Sentai Core) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the clean standalone `sentai-studio` repository at `D:\AI\Repos_Tools\sentai-studio` with a modular Antigravity-native backend (0% Claude/Codex/macOS code), native `node:sqlite` Antigravity quota reader, 5-Ranger + Squad classification, up to 9 concurrent live desks, and a rebranded 3D Three.js frontend running on port `4320`.

**Architecture:** All server logic lives in small single-responsibility ES modules under `server/` (`config`, `squads`, `brain`, `accounts`, `safety`, `vault`, `system`, `http`) wired together by a thin `server/index.mjs`. The 3D frontend under `src/` and `public/` is ported from `D:\AI\Repos_Tools\AI project\02_Tools_Automation\antigravity_office` with its Three.js chibi engine intact, stripped of Claude/Codex/macOS copy and clutter features, and re-wired to Sentai Studio APIs, Ranger colors, Squad filters, and the Antigravity Quota Pill.

**Tech Stack:** Node.js `>=20.9` (Node 22+ native `node:sqlite` for `state.vscdb`), ES Modules (`type: "module"`), `node:test` + `node:assert/strict`, Next.js `16.4.3`, React `19.2.4`, Three.js `0.160.0`, Windows PowerShell CIM telemetry.

**Spec:** [2026-12-28-sentai-studio-design.md](../specs/2026-12-28-sentai-studio-design.md)

## Global Constraints

- Target repository path: `D:\AI\Repos_Tools\sentai-studio` (independent repo, `git init`).
- Platform: Windows 10/11, Node.js `>=20.9` (Node 22+ for native `node:sqlite` read-only quota reader).
- Zero external paid API calls (Phase 1 cost = 0 VNĐ / 0 USD).
- Default server bind: `127.0.0.1:4320` (override via `SENTAI_HOST` and `SENTAI_PORT`).
- Local data directory: `<root>/data` (override via `SENTAI_DATA_DIR`).
- Zero remaining references to `Claude`, `Codex`, or `macOS` in UI copy, server routes, or error messages.
- Remove clutter features: `Weekly recap`, `Trophies`, auto-chatter lunch/tea/birthday polls, and fake `API price` estimate.
- Keep up to `9` concurrent desks (`DESKS = 9`), never drop any active Antigravity session.
- Mobile LAN/Tunnel access requires a strong 6–10 digit PIN (reject repetitive/sequential PINs, lock IP after 5 failed attempts) and restricts admin endpoints to loopback.

## Review Focus

1. **Partial or corrupted JSONL tail line during live writes:** Antigravity appends to `transcript.jsonl` concurrently; `brain/watcher.mjs` must frame strictly to the last `\n`, skip malformed JSON lines without throwing, and reset byte offset to `0` if the file shrinks/truncates. *(Pinned in Task 3)*
2. **Missing, unreadable, or locked `state.vscdb` (or older Node without `node:sqlite`):** `accounts/quota.mjs` must return `{ available: false, error, account: null, picked: 0, rows: [] }` cleanly without crashing the server or blocking startup. *(Pinned in Task 4)*
3. **Missing or invalid `data/squads.json`:** `squads/classifier.mjs` must fall back cleanly to `data/squads.default.json` (and built-in defaults if absent) so classification never throws and every session receives a valid squad (`dev` | `content` | `support`). *(Pinned in Task 2)*
4. **Post-turn externally modified file during Rollback:** `safety/undo.mjs` must classify files whose `mtimeMs > turn.end + 5000` as `'changedAfter'` and refuse to overwrite user edits made after the agent's turn ended. *(Pinned in Task 5)*
5. **Weak PIN and brute-force attempts over LAN/Tunnel:** `http/auth.mjs` must reject weak PINs (`111111`, `123456`, `654321`, `<6` digits, non-digits), lock out an IP after `5` failed attempts, and block admin POST routes from non-loopback requests. *(Pinned in Task 6)*

---

### Task 1: Project Scaffold, Config & Data Dir

**Files:**
- Create: `D:\AI\Repos_Tools\sentai-studio\package.json`
- Create: `D:\AI\Repos_Tools\sentai-studio\next.config.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\server\config\data-dir.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\server\config\prefs.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\tests\unit\config.test.mjs`

**Interfaces:**
- Consumes: Node built-ins (`node:fs`, `node:path`)
- Produces:
  - `resolveDataDir(rootDir: string, env?: NodeJS.ProcessEnv): string`
  - `createPrefs(dataDir: string, defaults?: Record<string, unknown>): { get(key: string, fallback?: unknown): unknown, set(key: string, value: unknown): void, all(): Record<string, unknown>, lang(): 'vi' | 'en' }`

- [ ] **Step 1: Initialize repository and write the failing test**

Run `git init` in `D:\AI\Repos_Tools\sentai-studio` and create `tests/unit/config.test.mjs`:

```js
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveDataDir } from '../../server/config/data-dir.mjs';
import { createPrefs } from '../../server/config/prefs.mjs';

describe('config: data-dir and prefs', () => {
  test('resolveDataDir prefers SENTAI_DATA_DIR over default <root>/data', () => {
    const root = path.join('D:', 'AI', 'Repos_Tools', 'sentai-studio');
    assert.equal(resolveDataDir(root, {}), path.join(root, 'data'));
    const custom = path.join(os.tmpdir(), 'sentai-custom-data');
    assert.equal(resolveDataDir(root, { SENTAI_DATA_DIR: custom }), path.resolve(custom));
  });

  test('createPrefs persists values to prefs.json and defaults lang to vi', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-prefs-'));
    try {
      const p1 = createPrefs(dir);
      assert.equal(p1.lang(), 'vi');
      p1.set('theme', 'office');
      p1.set('lang', 'en');
      const p2 = createPrefs(dir);
      assert.equal(p2.get('theme'), 'office');
      assert.equal(p2.lang(), 'en');
      assert.equal(p2.get('missing', 'fallback'), 'fallback');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/config.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `server/config/data-dir.mjs`).

- [ ] **Step 3: Create `package.json`, `next.config.mjs`, `server/config/data-dir.mjs`, and `server/config/prefs.mjs`**

- `package.json`: `"name": "sentai-studio"`, `"version": "0.1.0"`, `"type": "module"`, `"engines": { "node": ">=20.9" }`, dependencies `next: "16.4.3"`, `react: "19.2.4"`, `react-dom: "19.2.4"`, `three: "0.160.0"`, scripts `dev`, `build`, `start` (`NODE_ENV=production node server/index.mjs`), `test` (`node --test`).
- `next.config.mjs`: `devIndicators: false`, `poweredByHeader: false`, optional `distDir` via `SENTAI_DIST_DIR`.
- `resolveDataDir(rootDir, env = process.env)`: returns `path.resolve(env.SENTAI_DATA_DIR)` when set, else `path.join(path.resolve(rootDir), 'data')`.
- `createPrefs(dataDir, defaults = {})`: ensures `dataDir` exists, reads `prefs.json` safely (falling back to `{ lang: 'vi', theme: 'office', ...defaults }`), writes atomically (`prefs.json.tmp` → rename) on `set()`, and returns `{ get, set, all, lang }` where `lang()` restricts output to `'vi' | 'en'`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/unit/config.test.mjs`
Expected: PASS (2/2 tests pass, 0 fail).

- [ ] **Step 5: Commit**

```bash
git add package.json next.config.mjs server/config/data-dir.mjs server/config/prefs.mjs tests/unit/config.test.mjs
git commit -m "feat(core): scaffold Sentai Studio config and prefs modules"
```

---

### Task 2: Squad & 5-Ranger Classifier

**Files:**
- Create: `D:\AI\Repos_Tools\sentai-studio\data\squads.default.json`
- Create: `D:\AI\Repos_Tools\sentai-studio\server\squads\classifier.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\tests\unit\squads-classifier.test.mjs`

**Interfaces:**
- Consumes: Node built-ins (`node:fs`, `node:path`)
- Produces:
  - `RANGERS`: `{ alpha, red, blue, yellow, green, pink }` with exact spec hex colors (`#00ACC1`, `#E53935`, `#1E88E5`, `#FDD835`, `#43A047`, `#EC407A`)
  - `loadSquadConfig(dataDir: string, defaultPath?: string): SquadRule[]`
  - `classifySquad(cwd: string, rules: SquadRule[]): { id: 'dev' | 'content' | 'support', label: string, color: string }`
  - `classifyTool(toolName: string, toolInput?: Record<string, unknown>): { ranger: 'red' | 'blue' | 'yellow' | 'green' | 'pink', type: 'plan' | 'edit' | 'read' | 'cmd' | 'review', zone: string, label: string, file?: string }`
  - `classifySubagent(typeName?: string, role?: string): 'red' | 'blue' | 'yellow' | 'green' | 'pink'`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/squads-classifier.test.mjs`:

```js
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RANGERS, loadSquadConfig, classifySquad, classifyTool, classifySubagent } from '../../server/squads/classifier.mjs';

describe('squads & 5-ranger classifier', () => {
  test('RANGERS exposes exact hex colors from spec', () => {
    assert.equal(RANGERS.alpha.color, '#00ACC1');
    assert.equal(RANGERS.red.color, '#E53935');
    assert.equal(RANGERS.blue.color, '#1E88E5');
    assert.equal(RANGERS.yellow.color, '#FDD835');
    assert.equal(RANGERS.green.color, '#43A047');
    assert.equal(RANGERS.pink.color, '#EC407A');
  });

  test('loadSquadConfig falls back safely when data/squads.json is missing or corrupt', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-squads-'));
    try {
      const rulesMissing = loadSquadConfig(dir);
      assert.ok(Array.isArray(rulesMissing) && rulesMissing.length >= 2);
      assert.equal(classifySquad('D:\\AI\\Repos_Tools\\sentai-studio', rulesMissing).id, 'dev');
      assert.equal(classifySquad('D:\\AI\\Repos_Tools\\video_studio_template', rulesMissing).id, 'content');
      assert.equal(classifySquad('D:\\Temp\\cleanup_disk', rulesMissing).id, 'support');

      fs.writeFileSync(path.join(dir, 'squads.json'), '{not-valid-json', 'utf8');
      const rulesCorrupt = loadSquadConfig(dir);
      assert.equal(classifySquad('D:\\AI\\Repos_Tools\\Content-Manager', rulesCorrupt).id, 'content');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('classifyTool maps Antigravity tools to the right Ranger and 3D zone', () => {
    assert.equal(classifyTool('exit_plan_mode').ranger, 'red');
    assert.equal(classifyTool('update_steps').ranger, 'red');
    assert.equal(classifyTool('edit_file', { Path: 'src/app.js' }).ranger, 'blue');
    assert.equal(classifyTool('write_file', { Path: 'src/a.js' }).file, 'src/a.js');
    assert.equal(classifyTool('read_file', { Path: 'README.md' }).ranger, 'yellow');
    assert.equal(classifyTool('search_web', { query: 'threejs' }).zone, 'ResearchZone');
    assert.equal(classifyTool('run_command', { CommandLine: 'npm run build' }).ranger, 'green');
    assert.equal(classifyTool('run_command', { CommandLine: 'npm test' }).ranger, 'pink');
  });

  test('classifySubagent assigns role colors', () => {
    assert.equal(classifySubagent('research', 'Codebase Researcher'), 'yellow');
    assert.equal(classifySubagent('research', 'Phase 1 Code Reviewer'), 'pink');
    assert.equal(classifySubagent('self', 'Lead Architect'), 'red');
    assert.equal(classifySubagent('self', 'Backend Developer'), 'blue');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/squads-classifier.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Create `data/squads.default.json` and implement `server/squads/classifier.mjs`**

- `data/squads.default.json`: define `dev` (matching `antigravity`, `sentai`, `ai project`, `app`, `api`, `server`, `web`), `content` (matching `content`, `video`, `remotion`, `capcut`, `thansohoc`, `moneyprinter`, `studio`), and `support` fallback; ensure `sentai-studio` matches `dev` before `content`'s `studio` keyword.
- `loadSquadConfig`: reads `<dataDir>/squads.json`, falling back to `defaultPath` (`data/squads.default.json`) and built-in rules on missing or invalid JSON.
- `classifyTool`: recognizes Antigravity tools (`read_file`, `view_file`, `search_web`, `edit_file`, `write_file`, `write_to_file`, `replace_file_content`, `multi_replace_file_content`, `run_command`, `exit_plan_mode`, `enter_plan_mode`, `update_steps`) and elevates test commands (`/\b(npm|pnpm|yarn)\s+test\b|\bnode\s+--test\b|\bpytest\b/i`) to Pink (`review`).

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/unit/squads-classifier.test.mjs`
Expected: PASS (4/4 tests pass, 0 fail).

- [ ] **Step 5: Commit**

```bash
git add data/squads.default.json server/squads/classifier.mjs tests/unit/squads-classifier.test.mjs
git commit -m "feat(squads): add Dev/Content/Support and 5-Ranger classifier"
```

---

### Task 3: Antigravity Brain Watcher (9 Desks & Safe Tail Framing)

**Files:**
- Create: `D:\AI\Repos_Tools\sentai-studio\server\brain\watcher.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\tests\unit\brain-watcher.test.mjs`

**Interfaces:**
- Consumes: Node built-ins (`node:fs`, `node:fs/promises`, `node:path`, `node:os`)
- Produces:
  - `extractCleanPrompt(raw: string): string`
  - `extractWorkspaceDir(promptText: string, toolArgs?: Record<string, unknown>): string | null`
  - `createBrainWatcher({ brainDir, maxSessions = 9, activeWindowMs = 48 * 3600 * 1000, onEvent, onSession, onError = () => {} }): { brainDir: string, scan(): Promise<number>, getSessions(): Map<string, SessionRecord>, stop(): void }`
  - `onEvent` receives `{ event: 'prompt' | 'tool_start' | 'tool_end' | 'tool_error' | 'stop', sid: string, cwd: string, prompt?: string, toolName?: string, toolInput?: object, toolResponse?: string, error?: string, usage?: { model?: string, in: number, cacheRead: number, out: number } }`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/brain-watcher.test.mjs` covering full lifecycle AND Review Focus #1 (partial newline, malformed JSON line, truncated file reset, and 9-session cap):

```js
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBrainWatcher, extractCleanPrompt, extractWorkspaceDir } from '../../server/brain/watcher.mjs';

function makeTranscript(brainDir, sid, content) {
  const dir = path.join(brainDir, sid, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'transcript.jsonl');
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

describe('brain watcher', () => {
  test('extractCleanPrompt strips metadata and extracts USER_REQUEST', () => {
    const raw = 'Active Workspaces:\n- D:\\AI\\Repos_Tools\\sentai-studio\n<USER_REQUEST>\nBuild task 1\n</USER_REQUEST>\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>';
    assert.equal(extractCleanPrompt(raw), 'Build task 1');
    assert.equal(extractWorkspaceDir(raw), path.normalize('D:\\AI\\Repos_Tools\\sentai-studio'));
  });

  test('streams prompt -> tool_start -> tool_end -> stop and extracts token usage', async () => {
    const brainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-brain-'));
    const events = [];
    const watcher = createBrainWatcher({
      brainDir,
      onEvent: async (e) => events.push(e),
      onSession: () => {}
    });
    try {
      const file = makeTranscript(brainDir, '11111111-1111-1111-1111-111111111111',
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>Run check</USER_REQUEST>' }) + '\n' +
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-2.5-pro', input_tokens: 1000, cache_read_tokens: 200, output_tokens: 50, tool_calls: [{ name: 'read_file', args: { Path: 'D:\\proj\\a.js' } }] }) + '\n'
      );
      await watcher.scan();
      assert.equal(events.length, 2);
      assert.equal(events[0].event, 'prompt');
      assert.equal(events[1].event, 'tool_start');
      assert.equal(events[1].usage.in, 1000);

      fs.appendFileSync(file,
        JSON.stringify({ step_index: 2, type: 'GENERIC', status: 'DONE', content: 'ok' }) + '\n' +
        JSON.stringify({ step_index: 3, type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [] }) + '\n'
      );
      await watcher.scan();
      assert.equal(events[2].event, 'tool_end');
      assert.equal(events[3].event, 'stop');
    } finally {
      watcher.stop();
      fs.rmSync(brainDir, { recursive: true, force: true });
    }
  });

  test('Review Focus #1: frames to newline, skips malformed JSON, and resets on truncation', async () => {
    const brainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-brain-edge-'));
    const events = [];
    const watcher = createBrainWatcher({ brainDir, onEvent: async (e) => events.push(e), onSession: () => {} });
    try {
      const file = makeTranscript(brainDir, '22222222-2222-2222-2222-222222222222',
        '{corrupted-json\n{"step_index":0,"type":"USER_INPUT","content":"<USER_REQUEST>One</USER_REQUEST>"}\n{"step_index":1,"type":"USER_INP'
      );
      await watcher.scan();
      assert.equal(events.length, 1);
      assert.equal(events[0].prompt, 'One');

      // Complete the trailing partial line
      fs.appendFileSync(file, 'UT","content":"<USER_REQUEST>Two</USER_REQUEST>"}\n');
      await watcher.scan();
      assert.equal(events.length, 2);
      assert.equal(events[1].prompt, 'Two');

      // Truncate file and write a fresh step 0
      fs.writeFileSync(file, '{"step_index":0,"type":"USER_INPUT","content":"<USER_REQUEST>Reset</USER_REQUEST>"}\n');
      await watcher.scan();
      assert.equal(events.length, 3);
      assert.equal(events[2].prompt, 'Reset');
    } finally {
      watcher.stop();
      fs.rmSync(brainDir, { recursive: true, force: true });
    }
  });

  test('caps displayed active sessions at maxSessions=9 sorted newest first', async () => {
    const brainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-brain-cap-'));
    const watcher = createBrainWatcher({ brainDir, maxSessions: 9, onEvent: async () => {}, onSession: () => {} });
    try {
      for (let i = 0; i < 12; i++) {
        const sid = `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`;
        const f = makeTranscript(brainDir, sid, `{"step_index":0,"type":"USER_INPUT","content":"<USER_REQUEST>Task ${i}</USER_REQUEST>"}\n`);
        const t = new Date(Date.now() - (12 - i) * 1000);
        fs.utimesSync(f, t, t);
      }
      await watcher.scan();
      assert.equal(watcher.getSessions().size, 9);
    } finally {
      watcher.stop();
      fs.rmSync(brainDir, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/brain-watcher.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Implement `server/brain/watcher.mjs`**

Read `transcript.jsonl` incrementally using byte offsets framed strictly to `buffer.lastIndexOf(0x0A)`, reset offset and `lastStepSeen` on truncation (`currentSize < offset`), sort candidates newest-first by `st.mtimeMs`, keep top `maxSessions` (default `9`), hydrate initial `cwd` and `title` on boot from the first 16 KB, and emit normalized events via `onEvent` / `onSession`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/unit/brain-watcher.test.mjs`
Expected: PASS (4/4 tests pass, 0 fail).

- [ ] **Step 5: Commit**

```bash
git add server/brain/watcher.mjs tests/unit/brain-watcher.test.mjs
git commit -m "feat(brain): add 9-desk Antigravity brain watcher with safe tail framing"
```

---

### Task 4: Native `node:sqlite` Antigravity Quota Reader

**Files:**
- Create: `D:\AI\Repos_Tools\sentai-studio\server\accounts\quota.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\tests\unit\accounts-quota.test.mjs`

**Interfaces:**
- Consumes: `node:sqlite` (dynamically imported so older Node gracefully degrades), `node:fs`, `node:os`, `node:path`
- Produces:
  - `KEYS`: `{ token, status, prefs }`
  - `pbFields(buf: Buffer)`, `unwrap(value: string)`, `tokenOf(value: string)`, `statusOf(value: string)`, `pickedModel(value: string)`
  - `quotaRows(models, picked?: number, now?: number)`
  - `defaultStateDbPath(env?: NodeJS.ProcessEnv, homedir?: string): string`
  - `readAntigravityQuota({ dbPath?: string, now?: () => number }): Promise<{ available: boolean, error?: string, account: object | null, picked: number, rows: object[], updatedAt: number }>`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/accounts-quota.test.mjs` testing protobuf decoding, quota family grouping, reset handling, AND Review Focus #2 (missing/corrupted `state.vscdb` returning `{ available: false }` cleanly, plus a real SQLite DB fixture using `node:sqlite`):

```js
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { KEYS, quotaRows, readAntigravityQuota } from '../../server/accounts/quota.mjs';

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
  test('quotaRows groups model families and puts picked model first', () => {
    const now = 1_000_000;
    const rows = quotaRows([
      { id: 1, name: 'Gemini 2.5 Flash (Low)', left: 0.8, resetsAt: now + 60_000 },
      { id: 2, name: 'Gemini 2.5 Pro (High)', left: 0.25, resetsAt: now + 60_000 },
      { id: 3, name: 'Gemini 2.5 Pro (Medium)', left: 0.4, resetsAt: now + 60_000 },
    ], 2, now);
    assert.equal(rows[0].label, 'Gemini 2.5 Pro');
    assert.equal(rows[0].picked, true);
    assert.equal(rows[0].pct, 75);
    assert.equal(rows[1].label, 'Gemini 2.5 Flash');
    assert.equal(rows[1].pct, 20);
  });

  test('Review Focus #2: missing or corrupt state.vscdb degrades safely without throwing', async () => {
    const missing = await readAntigravityQuota({ dbPath: path.join(os.tmpdir(), 'does-not-exist-state.vscdb') });
    assert.equal(missing.available, false);
    assert.deepEqual(missing.rows, []);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-corrupt-db-'));
    try {
      const badDb = path.join(dir, 'state.vscdb');
      fs.writeFileSync(badDb, 'not a sqlite database');
      const corrupt = await readAntigravityQuota({ dbPath: badDb });
      assert.equal(corrupt.available, false);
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
        fLen(15, Buffer.concat([fFloat(1, 0.6), fLen(2, fVar(1, 2_000_000_000))]))
      ]);
      const statusInner = Buffer.concat([
        fStr(3, 'Commander'),
        fStr(7, 'commander@sentai.local'),
        fLen(33, fLen(1, modelEntry)),
        fLen(36, Buffer.concat([fStr(1, 'pro'), fStr(2, 'Google AI Pro')]))
      ]);
      const prefsInner = fVar(1, 42);
      const stmt = db.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)');
      stmt.run(KEYS.status, wrap('userStatusSentinelKey', statusInner));
      stmt.run(KEYS.prefs, wrap('last_selected_agent_model_sentinel_key', prefsInner));
      db.close();

      const res = await readAntigravityQuota({ dbPath, now: () => 1_700_000_000_000 });
      assert.equal(res.available, true);
      assert.equal(res.account.tierName, 'Google AI Pro');
      assert.equal(res.picked, 42);
      assert.equal(res.rows.length, 1);
      assert.equal(res.rows[0].pct, 40);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/accounts-quota.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Implement `server/accounts/quota.mjs`**

Port protobuf helpers cleanly (`pbFields`, `unwrap`, `tokenOf`, `statusOf`, `pickedModel`, `quotaRows`) with zero Claude references. Implement `defaultStateDbPath` checking `%APPDATA%\Antigravity\User\globalStorage\state.vscdb` (Windows default). Open the DB via `const { DatabaseSync } = await import('node:sqlite')` with `{ readOnly: true }`, always closing in `finally`, and returning `{ available: false, error, account: null, picked: 0, rows: [], updatedAt }` on any error.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/unit/accounts-quota.test.mjs`
Expected: PASS (3/3 tests pass, 0 fail).

- [ ] **Step 5: Commit**

```bash
git add server/accounts/quota.mjs tests/unit/accounts-quota.test.mjs
git commit -m "feat(accounts): read Antigravity quota natively via node:sqlite"
```

---

### Task 5: Operational Safety, Vault & Windows Telemetry

**Files:**
- Create: `D:\AI\Repos_Tools\sentai-studio\server\safety\undo.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\server\safety\danger.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\server\safety\loops.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\server\vault\archive.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\server\system\telemetry.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\tests\unit\safety-vault-telemetry.test.mjs`

**Interfaces:**
- Consumes: Node built-ins (`node:fs`, `node:fs/promises`, `node:path`, `node:zlib`, `node:readline`, `node:os`, `node:child_process`)
- Produces:
  - `EDIT_TOOLS: Set<string>` and `createUndo({ dir, now, maxBytes, keep })`
  - `DANGER_PATTERNS` and `dangerKey(payload): string | null`
  - `createLoopGuard({ threshold = 3, windowMs = 120_000, now })`
  - `fold(text): string`, `readTranscript(file)`, `createVault({ dir, brainDirs, now })`
  - `parseWindowsReading(json, now)` and `createTelemetry({ runScript }?)`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/safety-vault-telemetry.test.mjs` including Review Focus #4 (`changedAfter` protection on rollback):

```js
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createUndo } from '../../server/safety/undo.mjs';
import { dangerKey } from '../../server/safety/danger.mjs';
import { createLoopGuard } from '../../server/safety/loops.mjs';
import { createVault } from '../../server/vault/archive.mjs';
import { parseWindowsReading } from '../../server/system/telemetry.mjs';

describe('safety, vault & windows telemetry', () => {
  test('Review Focus #4: undo restores turn edits and protects files changed after turn end', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-undo-'));
    const f1 = path.join(tmp, 'a.txt');
    const f2 = path.join(tmp, 'b.txt');
    fs.writeFileSync(f1, 'v1');
    fs.writeFileSync(f2, 'v1');
    let clock = 1_000_000;
    const undo = createUndo({ dir: path.join(tmp, 'undo'), now: () => clock });
    try {
      undo.prompt('sid-1', 'Edit files');
      undo.before('sid-1', f1);
      undo.before('sid-1', f2);
      fs.writeFileSync(f1, 'v2-agent');
      fs.writeFileSync(f2, 'v2-agent');
      fs.utimesSync(f1, (clock / 1000) - 1, (clock / 1000) - 1);
      undo.stop('sid-1');
      // Simulate user editing f2 well after turn ended (clock + 20s)
      fs.utimesSync(f2, (clock / 1000) + 20, (clock / 1000) + 20);

      const p = await undo.plan('sid-1');
      assert.equal(p.files.find((x) => x.file === f1).action, 'restore');
      assert.equal(p.files.find((x) => x.file === f2).action, 'changedAfter');

      await undo.apply('sid-1');
      assert.equal(fs.readFileSync(f1, 'utf8'), 'v1');
      assert.equal(fs.readFileSync(f2, 'utf8'), 'v2-agent');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('dangerKey detects risky Antigravity run_command arguments', () => {
    assert.ok(dangerKey({ tool_name: 'run_command', tool_input: { CommandLine: 'rm -rf /tmp/x' } }));
    assert.ok(dangerKey({ tool_name: 'run_command', tool_input: { CommandLine: 'git push --force origin main' } }));
    assert.equal(dangerKey({ tool_name: 'run_command', tool_input: { CommandLine: 'npm test' } }), null);
  });

  test('loopGuard trips on 3 consecutive identical tool failures', () => {
    const lg = createLoopGuard({ threshold: 3 });
    assert.equal(lg.record('s1', 'run_command', { CommandLine: 'npm test' }, true), false);
    assert.equal(lg.record('s1', 'run_command', { CommandLine: 'npm test' }, true), false);
    assert.equal(lg.record('s1', 'run_command', { CommandLine: 'npm test' }, true), true);
    assert.equal(lg.isTripped('s1'), true);
    lg.reset('s1');
    assert.equal(lg.isTripped('s1'), false);
  });

  test('vault archives Antigravity transcripts and searches Vietnamese without accents', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-vault-'));
    const brain = path.join(tmp, 'brain');
    const sid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const logDir = path.join(brain, sid, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'),
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-28T10:00:00Z', content: 'Active Workspaces:\n- D:\\AI\\Repos_Tools\\sentai-studio\n<USER_REQUEST>\nThiết kế biệt đội siêu nhân\n</USER_REQUEST>' }) + '\n' +
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-28T10:00:05Z', content: 'Đã sẵn sàng.' }) + '\n'
    );
    try {
      const vault = createVault({ dir: path.join(tmp, 'vault'), brainDirs: () => [brain] });
      assert.equal(await vault.scan(), 1);
      const found = await vault.search('biet doi sieu nhan');
      assert.equal(found.length, 1);
      assert.equal(found[0].sid, sid);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('parseWindowsReading parses CIM processes and TCP listeners', () => {
    const r = parseWindowsReading(JSON.stringify({
      p: [{ i: 10, pp: 1, n: 'node.exe', x: 'C:\\node.exe', c: 'node server/index.mjs', w: 52428800, t: 1000000, s: 1700000000, se: 1 }],
      fa: 4096, fu: 512, t: [{ l: 4320, s: 2, o: 10 }]
    }), 1700000060000);
    assert.equal(r.procs.get(10).mem, 52428800);
    assert.equal(r.tcp[0].port, 4320);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/safety-vault-telemetry.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Implement all 5 clean modules under `server/safety/`, `server/vault/`, and `server/system/`**

- `undo.mjs`: Antigravity-only `EDIT_TOOLS`, snapshot before edit, restore/delete on apply while preserving files with `mtimeMs > t.end + 5000` (`changedAfter`).
- `danger.mjs`: 12 high-risk command regexes (`rm -rf`, `git reset --hard`, `git push --force`, `DROP DATABASE`, `curl | bash`, `docker prune`, `sudo`, `prod`, etc.) inspecting `CommandLine`, `command`, `detail`, `tool_input`.
- `loops.mjs`: tracks per-session consecutive identical tool failures within `windowMs`, trips at `threshold = 3`.
- `vault/archive.mjs`: Antigravity-only gzipped conversation archive (`c/<sid>.json.gz` + `index.json`), `fold()` accent-insensitive search, clean `<USER_REQUEST>` extraction.
- `system/telemetry.mjs`: Windows-only PowerShell CIM snapshot parser (`parseWindowsReading`) and `createTelemetry()` computing RAM/CPU/TCP listeners with 2s cache.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/unit/safety-vault-telemetry.test.mjs`
Expected: PASS (5/5 tests pass, 0 fail).

- [ ] **Step 5: Commit**

```bash
git add server/safety server/vault server/system tests/unit/safety-vault-telemetry.test.mjs
git commit -m "feat(safety): add Antigravity undo, danger guard, loop breaker, vault, and telemetry"
```

---

### Task 6: Modular HTTP/SSE Server & PIN Auth (Port 4320)

**Files:**
- Create: `D:\AI\Repos_Tools\sentai-studio\server\http\auth.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\server\http\server.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\server\index.mjs`
- Create: `D:\AI\Repos_Tools\sentai-studio\tests\unit\http-auth.test.mjs`

**Interfaces:**
- Consumes: Tasks 1–5 modules
- Produces:
  - `PIN_RE`, `isWeakPin(pin)`, `generatePin()`, `isLoopback(req)`, `isTunnelAllowedPost(pathname)`
  - `createPinGuard({ dataDir, maxAttempts = 5, lockoutMs = 15 * 60 * 1000, now })`
  - `createSentaiServer({ rootDir, dataDir, port = 4320, host = '127.0.0.1', brainWatcher, squadConfig, quotaReader, undo, loopGuard, vault, telemetry, pinGuard, nextHandler = null })`
  - REST/SSE endpoints: `GET /stream`, `GET /api/live`, `GET /api/quota`, `GET /api/vault`, `GET /api/vault/:sid`, `GET /api/system`, `POST /api/pin`, `POST /api/prefs`, `POST /api/undo`, `POST /api/loop/reset`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/http-auth.test.mjs` including Review Focus #5 (weak PIN rejection, 5-strike brute-force lockout, and non-loopback admin restriction):

```js
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isWeakPin, generatePin, createPinGuard, isTunnelAllowedPost } from '../../server/http/auth.mjs';

describe('http auth & PIN guard', () => {
  test('Review Focus #5: rejects weak PINs and locks IP after 5 failed attempts', () => {
    assert.equal(isWeakPin('111111'), true);
    assert.equal(isWeakPin('123456'), true);
    assert.equal(isWeakPin('654321'), true);
    assert.equal(isWeakPin('12345'), true);
    assert.equal(isWeakPin('abc123'), true);
    assert.equal(isWeakPin('839201'), false);
    assert.match(generatePin(), /^\d{6}$/);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-pin-'));
    let clock = 1_000_000;
    try {
      const guard = createPinGuard({ dataDir: dir, maxAttempts: 5, lockoutMs: 60_000, now: () => clock });
      guard.setPin('839201');
      for (let i = 0; i < 4; i++) assert.equal(guard.verify('1.2.3.4', '000000').ok, false);
      assert.equal(guard.isLocked('1.2.3.4'), false);
      assert.equal(guard.verify('1.2.3.4', '000000').locked, true);
      assert.equal(guard.verify('1.2.3.4', '839201').locked, true);
      clock += 61_000;
      assert.equal(guard.verify('1.2.3.4', '839201').ok, true);

      const cookie = guard.signCookie('839201', clock + 60_000, 'pin');
      assert.equal(guard.verifyCookie(`sentai_auth=${cookie}`, clock), true);
      guard.setPin('948172');
      assert.equal(guard.verifyCookie(`sentai_auth=${cookie}`, clock), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('tunnel allow-list blocks high-risk admin endpoints', () => {
    assert.equal(isTunnelAllowedPost('/api/pin'), true);
    assert.equal(isTunnelAllowedPost('/api/undo'), true);
    assert.equal(isTunnelAllowedPost('/api/prefs'), false);
    assert.equal(isTunnelAllowedPost('/api/system/kill'), false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/http-auth.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Implement `server/http/auth.mjs`, `server/http/server.mjs`, and `server/index.mjs`**

- `auth.mjs`: HMAC-signed cookie bound to active PIN hash (rotating PIN invalidates all remote cookies), `crypto.timingSafeEqual` compare, per-IP failure counter with `lockoutMs`, `isLoopback(req)` honoring `req.viaTunnel`.
- `server.mjs`: clean REST/SSE router (<350 lines), DNS-rebinding host check, same-origin check on POSTs, forwards unhandled routes to `nextHandler`.
- `index.mjs`: wires `resolveDataDir`, `createPrefs`, `loadSquadConfig`, `createBrainWatcher`, `readAntigravityQuota`, `createUndo`, `createLoopGuard`, `createVault`, `createTelemetry`, `createPinGuard`, and Next.js request handler on `SENTAI_PORT || 4320`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/unit/http-auth.test.mjs`
Expected: PASS (2/2 tests pass, 0 fail).

- [ ] **Step 5: Commit**

```bash
git add server/http server/index.mjs tests/unit/http-auth.test.mjs
git commit -m "feat(http): add modular Sentai Studio server with SSE and PIN security"
```

---

### Task 7: Port 3D Frontend Core, Full Rebrand & Launcher

**Files:**
- Copy & adapt from `D:\AI\Repos_Tools\AI project\02_Tools_Automation\antigravity_office`: `src/app/`, `src/components/`, `src/office/` → `src/studio/`, `src/i18n/`, `src/styles/`, `public/`
- Create: `D:\AI\Repos_Tools\sentai-studio\src\studio\themes\office\index.js`
- Create: `D:\AI\Repos_Tools\sentai-studio\start-sentai.bat`
- Modify: `src/i18n/locales/vi/*.js`, `src/i18n/locales/en/*.js`, `src/components/**`, `src/studio/people/workers.js`

**Interfaces:**
- Consumes: `GET /stream`, `GET /api/live`, `GET /api/quota`, `POST /api/prefs`, `POST /api/undo`, `POST /api/loop/reset`, `GET /api/vault`
- Produces: Rebranded Sentai Studio 3D web UI at `http://localhost:4320` with Squad Filter (`Tất cả · Dev · Content · Support`), 5 Ranger colors + Alpha, 9 desks, Topbar **Antigravity Quota Pill**, zero Claude/Codex/macOS strings, and zero removed clutter UI (`Weekly recap`, `Trophies`, auto-chatter polls, fake `API price`).

- [ ] **Step 1: Port 3D engine assets and wrap default office backdrop in `src/studio/themes/office/index.js`**

Copy `public/`, `src/styles/`, `src/app/`, `src/components/`, `src/i18n/`, and the Three.js core (`core/`, `scene/`, `world/`, `people/`, `interact/`, `audio/`, `ui/`, `net/`) into `sentai-studio`, excluding macOS/Codex/Claude-only modules (`menubar/`, `vscode-extension/`, `hooks/`, `trophies.js`, `wrapped.js`). Wrap `world/backdrops/city.js` behind the `ThemeContract` object in `src/studio/themes/office/index.js`.

- [ ] **Step 2: Apply Sentai Studio rebrand, Ranger colors, Squad Filter & Antigravity Quota Pill**

- Update Topbar: brand **Sentai Studio**, replace `Claude plan` with **Antigravity Quota Pill** powered by `/api/quota`, keep **PC RAM/CPU**, **3D/2D**, **Alpha Chat**, **Settings**.
- Update Left sidebar: add **Tất cả · Dev · Content · Support** filter chips; display clear project name + Ranger badge per session (up to 9 desks).
- Update `workers.js`: map active `ranger` (`red`/`blue`/`yellow`/`green`/`pink`) to character shirt/ring color and render **Alpha** (`#00ACC1`) at center hub.
- Remove UI sections for `Weekly recap`, `Trophies`, `API price`, and auto-chatter lunch/tea/birthday polls.
- Scrub all strings in `src/i18n/locales/vi/` and `src/i18n/locales/en/` so `Claude`, `Codex`, `macOS` return zero matches.

- [ ] **Step 3: Create `start-sentai.bat`**

Point directly to `D:\AI\Repos_Tools\sentai-studio`, verify Node.js >=20.9, auto-build `.next` if `.next\BUILD_ID` is absent, set `NODE_ENV=production` and `SENTAI_PORT=4320`, open `http://localhost:4320`, and run `node server/index.mjs`.

- [ ] **Step 4: Run full verification suite**

Run:
```powershell
cd "D:\AI\Repos_Tools\sentai-studio"
npm install
npm test
npm run build
Select-String -Path "src\i18n\**\*.js" -Pattern "Claude|Codex|macOS"
```
Expected: `npm test` exits `0` (all unit tests pass), `npm run build` exits `0`, and `Select-String` returns **no matches**.

- [ ] **Step 5: Commit**

```bash
git add src public start-sentai.bat
git commit -m "feat(ui): port 3D engine and rebrand UI for Sentai Studio"
```
