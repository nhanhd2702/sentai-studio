# Sentai Studio Phase 3 (3D World Theme Engine) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the modular 3D World Theme Engine behind `ThemeContract` (`office`, `garden`, `mountain`, `city`), procedural Web Audio Ambient Soundscapes (`office`, `stream`, `wind`, `rain`), interior material/lighting hot-swap, and a 1-click Topbar Theme Switcher synced with Settings and server prefs/SSE.

**Architecture:** Formalize `ThemeContract` validation and a pure registry in `src/studio/themes/contract.js` and `src/studio/themes/index.js`, pair it with a zero-dependency Web Audio procedural soundscape engine (`src/studio/audio/ambient.js`), expose a small mutable interior material registry (`src/studio/world/theme-refs.js`) exempted from `optimizeStatic()` so walls/floors/terrace re-tint without touching the 3D Anchor Map (`DESK_SPOTS`, `STATIONS`, `NODES`, `inside()`), and wire `world/backdrops/index.js`, `room-update.js`, `core/loop.js`, Topbar, Settings, and `server/http/server.mjs` (`/api/prefs` + SSE `theme`).

**Tech Stack:** Node.js `v22+` (`node:test`), Next.js `16.4.3`, React `19.2.4`, Three.js `0.160.0` (merged BufferGeometry), Web Audio API (procedural synthesis, zero external audio assets).

**Spec:** `docs/superpowers/specs/2026-12-28-sentai-studio-design.md` (§5.5, §5.6, §6, §7)

## Global Constraints

- Zero forbidden brand references: `Claude`, `Codex`, and `macOS` must have `0` occurrences across `app/`, `src/`, and `server/`.
- 100% local & free: zero paid APIs, zero external audio/texture downloads; all ambient soundscapes are synthesized in-browser with Web Audio API and all 3D backdrops are procedural Three.js geometry.
- Fixed Anchor Map: NEVER modify `DESK_SPOTS`, `STATIONS`, `NODES`, `inside()`, or `REACH()` coordinates in `src/studio/world/layout.js` or `src/studio/people/navigation.js`.
- Performance target: `>= 45–60 FPS` on integrated GPU — every Theme Pack must merge static backdrop geometry per material via `mergeAll` / `mergedTo` and keep `optimizeStatic()` active for all 1,400+ office props (exempting only shared shell materials registered in `THEME_REFS`).
- Windows compatibility: `npm test` (`node --test tests/unit/*.test.mjs`), `npx tsc --noEmit`, and `npm run build` must pass cleanly on Windows PowerShell 5.1. Restore `tsconfig.json` and remove `tsconfig.tsbuildinfo` if Next/tsc touches them.

## Review Focus

1. **Legacy `localStorage` `'office-scene' = 'city'` migration:** Existing Phase 1/2 users have `office-scene: 'city'` stored by default. Reading from new key `'sentai-theme'` first and migrating legacy `'office-scene'` (`city -> office`, `country -> garden`, `beach -> mountain`) prevents existing users from unexpectedly landing in Penthouse instead of Sentai HQ. (Pinned in Task 1 tests.)
2. **Street outings/guard/first-person on non-street themes:** `first-person.js`, `guard.js`, and `outings.js` previously checked `THEME === THEMES.city`. They must check `THEME?.live?.street || null` so street features keep working in `office` and cleanly disable in `garden`, `mountain`, and `city` (Penthouse). (Pinned in Task 3.)
3. **2D Lite mode & SSE `snap.theme` race:** Receiving `snap.theme` or `{ k: 'theme', theme }` while in 2D List mode (`!state.world`) must update `state.themeId`, `#theme-pill`, and `[data-theme]`/`[data-scene]` pressed states WITHOUT calling `buildWorld()` (preserving ~0.1 GB RAM), then apply that theme when 3D initializes. (Pinned in Task 4.)
4. **Web Audio autoplay lock & node leaks on rapid switching:** Rapidly switching `office -> garden -> mountain -> city` before or after user gesture unlock must never throw when `AudioContext` is absent/suspended and must stop/disconnect previous soundscape nodes cleanly with smooth gain ramps. (Pinned in Task 2 tests.)
5. **`optimizeStatic()` baking themed interior materials:** Any wall, floor, or terrace material mutated by `applyInteriorTheme()` must be registered in `THEME_REFS` and included in `denyMat` in `src/studio/core/optimize.js`; otherwise static mesh merging bakes vertex colors and silently disables interior theme hot-swap. (Pinned in Task 3.)

---

### Task 1: Theme Contract, Registry & Server Theme Persistence

**Files:**
- Create: `src/studio/themes/contract.js`
- Modify: `server/http/server.mjs`
- Test: `tests/unit/themes-contract.test.mjs`

**Interfaces:**
- Consumes: `server/config/prefs.mjs` (`prefs.get`, `prefs.set`, `prefs.all`), `server/http/server.mjs` (`createSentaiServer`)
- Produces:
  - `src/studio/themes/contract.js`:
    - `THEME_IDS = ['office', 'garden', 'mountain', 'city']`
    - `AMBIENT_SOUNDS = ['office', 'stream', 'wind', 'rain']`
    - `THEME_STORAGE_KEY = 'sentai-theme'`
    - `LEGACY_SCENE_STORAGE_KEY = 'office-scene'`
    - `normalizeThemeId(id): 'office' | 'garden' | 'mountain' | 'city'`
    - `migrateLegacyScene(id): 'office' | 'garden' | 'mountain' | 'city'`
    - `readStoredTheme(storage): 'office' | 'garden' | 'mountain' | 'city'`
    - `validateThemeContract(theme): theme` (throws `TypeError` on missing/invalid fields)
    - `createThemeRegistry(themes): { ids(), list(), has(id), get(id), resolve(id) }`
  - `server/http/server.mjs`:
    - `buildSnap(req)` includes `theme: getTheme()` (defaults to `'office'`)
    - `POST /api/prefs` validates `body.theme` against `THEME_IDS` (returns `400 { ok: false, error: 'invalid_theme' }` on invalid value), persists via `prefs.set('theme', v)`, and broadcasts `{ k: 'theme', theme }` over SSE when changed.

- [ ] **Step 1: Write failing unit tests in `tests/unit/themes-contract.test.mjs`**

Test cases to assert:
1. `THEME_IDS` equals `['office', 'garden', 'mountain', 'city']` and `AMBIENT_SOUNDS` equals `['office', 'stream', 'wind', 'rain']`.
2. `normalizeThemeId` accepts all 4 valid IDs, maps `'country' -> 'garden'`, `'beach' -> 'mountain'`, trims/lowercases input, and falls back to `'office'` for `null`/`''`/`'unknown'`.
3. `readStoredTheme(storage)` prefers `'sentai-theme'` when set (so `'city'` stays `'city'`), migrates legacy `'office-scene'` (`'city' -> 'office'`, `'country' -> 'garden'`, `'beach' -> 'mountain'`), and defaults to `'office'` when storage throws or is empty.
4. `validateThemeContract(theme)` accepts a complete `ThemeContract` matching Spec §5.5 and throws `TypeError` when `id`, `label.vi`, `palette.accentGlow`, `lighting.sunColor`, `buildBackdrop`, `applyInteriorTheme`, `updateAmbient`, or `ambientSound` is missing or invalid.
5. `createThemeRegistry(themes)` rejects duplicate IDs or invalid contracts and resolves unknown IDs safely to `'office'`.
6. HTTP/SSE integration test using `createSentaiServer` + `createPrefs`:
   - `GET /api/live?since=-1` snapshot includes `theme: 'office'`.
   - `POST /api/prefs` with `{ theme: 'garden' }` returns `200 { ok: true, prefs: { ..., theme: 'garden' } }`, updates snapshot `theme` to `'garden'`, and queues `{ k: 'theme', theme: 'garden' }` in `/api/live`.
   - `POST /api/prefs` with `{ theme: 'mars' }` returns `400 { ok: false, error: 'invalid_theme' }` and does not overwrite stored theme.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/themes-contract.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `src/studio/themes/contract.js`).

- [ ] **Step 3: Implement `src/studio/themes/contract.js` and update `server/http/server.mjs`**

- Implement `src/studio/themes/contract.js` as pure ESM with zero Three.js or DOM imports so it runs in both Node tests and browser bundles.
- In `server/http/server.mjs`: import `THEME_IDS` (or define `VALID_THEMES = new Set(['office', 'garden', 'mountain', 'city'])`), add `getTheme()`, include `theme: getTheme()` in `buildSnap(req)`, validate `k === 'theme'` in `POST /api/prefs` (`400 invalid_theme` if invalid), and broadcast `{ k: 'theme', theme: getTheme() }` when `getTheme() !== prevTheme`.

- [ ] **Step 4: Run test suite to verify pass**

Run: `node --test tests/unit/themes-contract.test.mjs tests/unit/http-auth.test.mjs`
Expected: PASS (0 failures).

- [ ] **Step 5: Commit**

```bash
git add src/studio/themes/contract.js server/http/server.mjs tests/unit/themes-contract.test.mjs
git commit -m "feat(themes): add ThemeContract registry and server prefs/SSE theme sync"
```

---

### Task 2: Procedural Web Audio Ambient Soundscape Engine

**Files:**
- Create: `src/studio/audio/ambient.js`
- Modify: `src/studio/audio/sfx.js`
- Modify: `src/studio/main.js`
- Test: `tests/unit/ambient-audio.test.mjs`

**Interfaces:**
- Consumes: `src/studio/themes/contract.js` (`AMBIENT_SOUNDS`), `src/studio/audio/sfx.js` (`sfx`, `onSfxToggle`), `src/studio/core/env.js` (`replay`)
- Produces:
  - `src/studio/audio/ambient.js`:
    - `AMBIENT_STORAGE_KEY = 'sentai-ambient'`
    - `AMBIENT_VOL_KEY = 'sentai-ambient-vol'`
    - `AMBIENT_PROFILES` (profile descriptors for `'office'`, `'stream'`, `'wind'`, `'rain'`)
    - `createAmbientEngine({ createContext, storage, isMasterOn, isBlocked }): { get on(), get volume(), get sound(), setEnabled(v), setVolume(v), setSound(kind), syncMaster(masterOn), unlock(), dispose(), subscribe(fn) }`
    - Singleton export `ambient` and `setup()`
  - `src/studio/audio/sfx.js`:
    - `onSfxToggle(fn)` listener registration invoked inside `sfx.set(v)`

- [ ] **Step 1: Write failing unit tests in `tests/unit/ambient-audio.test.mjs`**

Test cases using a minimal deterministic fake `AudioContext` (stubbing `sampleRate`, `currentTime`, `state`, `resume`, `createBuffer`, `createBufferSource`, `createBiquadFilter`, `createGain`, `createOscillator`, `destination`) and in-memory `storage`:
1. Initializes with default `on: true`, `volume: 0.28`, `sound: 'office'`; restores persisted `'off'` and custom volume (clamped to `[0, 1]`) from storage.
2. Calling `unlock()` + `setSound(kind)` for each of `'office'`, `'stream'`, `'wind'`, `'rain'` constructs an active audio graph without throwing, sets `engine.sound === kind`, and stops/disconnects the previous profile's source/oscillator nodes when switching rapidly (`office -> stream -> wind -> rain`).
3. `setEnabled(false)` and `syncMaster(false)` ramp/set output gain to `0` and tear down active sources; re-enabling restores active soundscape without leaking duplicate nodes.
4. Unknown sound IDs fall back safely to `'office'`.
5. When `createContext` throws or returns a `suspended` context, all methods (`setSound`, `setEnabled`, `setVolume`, `unlock`, `dispose`) succeed silently without throwing.
6. `subscribe(fn)` fires with `{ on, volume, sound }` on state changes and returns an unsubscribe function.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/ambient-audio.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `src/studio/audio/ambient.js`).

- [ ] **Step 3: Implement `src/studio/audio/ambient.js`, hook `sfx.js`, and wire `main.js`**

- Synthesize a reusable looping noise buffer (2 seconds of smooth pink/brown-weighted noise) per `AudioContext` and build lightweight profile graphs:
  - `'office'`: low-pass `260 Hz` soft room air (`Q = 0.6`) + subtle `110 Hz` sine warmth (`gain 0.015`).
  - `'stream'`: bandpass `820 Hz` (`Q = 1.4`) water flow modulated by `0.22 Hz` LFO on filter frequency (`±220 Hz`) + secondary `1650 Hz` trickle layer.
  - `'wind'`: dual bandpass (`260 Hz` & `540 Hz`, `Q = 2.2`) modulated by slow `0.11 Hz` gust LFO on gain + filter cutoff.
  - `'rain'`: bandpass `1800 Hz` (`Q = 0.7`) patter + low-pass `240 Hz` distant penthouse city rain wash.
- Smooth `0.35s` crossfade/ramp on master gain (`linearRampToValueAtTime` or `setTargetAtTime` with safe fallback), stopping & disconnecting outgoing nodes after fade-out (or immediately when testing synchronously via `fadeMs: 0`).
- In `src/studio/audio/sfx.js`: add `onSfxToggle(fn)` set and notify subscribers inside `sfx.set(v)`.
- In `src/studio/main.js`: import `* as audioAmbient from './audio/ambient.js'` and include in `MODULES` and `LIST` immediately after `audioSfx`.

- [ ] **Step 4: Run test to verify pass**

Run: `node --test tests/unit/ambient-audio.test.mjs`
Expected: PASS (0 failures).

- [ ] **Step 5: Commit**

```bash
git add src/studio/audio/ambient.js src/studio/audio/sfx.js src/studio/main.js tests/unit/ambient-audio.test.mjs
git commit -m "feat(audio): add procedural Web Audio ambient soundscape engine"
```

---

### Task 3: Interior Theme Refs & Four 3D Theme Packs (`office`, `garden`, `mountain`, `city`)

**Files:**
- Create: `src/studio/world/theme-refs.js`
- Create: `src/studio/themes/shared.js`
- Modify: `src/studio/themes/office/index.js`
- Create: `src/studio/themes/garden/index.js`
- Create: `src/studio/themes/mountain/index.js`
- Create: `src/studio/themes/city/index.js`
- Create: `src/studio/themes/index.js`
- Modify: `src/studio/world/pro/floor.js`
- Modify: `src/studio/world/pro/pieces.js`
- Modify: `src/studio/world/pro/wing.js`
- Modify: `src/studio/world/cozy-room.js`
- Modify: `src/studio/world/terrace.js`
- Modify: `src/studio/core/optimize.js`
- Modify: `src/studio/world/backdrops/index.js`
- Modify: `src/studio/world/room-update.js`
- Modify: `src/studio/core/loop.js`
- Modify: `src/studio/interact/first-person.js`
- Modify: `src/studio/people/guard.js`
- Modify: `src/studio/people/outings.js`
- Modify: `src/studio/main.js`
- Test: `tests/unit/themes-packs.test.mjs`

**Interfaces:**
- Consumes: `src/studio/themes/contract.js` (`THEME_IDS`, `validateThemeContract`, `createThemeRegistry`, `readStoredTheme`, `THEME_STORAGE_KEY`), `src/studio/audio/ambient.js` (`ambient`), `src/studio/world/terrace.js` (`GY`, `mergeAll`, `mergedTo`, `vmat`, `boxAt`, `colorize`, `cR`, `cI`, `cPick`, `cr`), `src/studio/world/backdrops/shared.js` (`sdToXZ`, `nearOffice`, `tallOk`, `ribbon`, `curvePts`, `geoAt`, `waterTex`, `karst`, `nightBits`, `poolsAt`, `prism`)
- Produces:
  - `src/studio/world/theme-refs.js`: `THEME_REFS`, `registerWallMat`, `registerFloorMat`, `registerTerraceMat`, `registerAccentMat`, `allThemeMats`, `applyInteriorPalette(refs, palette, opts)`
  - `src/studio/themes/index.js`: `ALL_THEMES`, `THEME_REGISTRY`, `OFFICE_THEME`, `GARDEN_THEME`, `MOUNTAIN_THEME`, `CITY_THEME`
  - `src/studio/world/backdrops/index.js`: `THEMES`, `THEME`, `getThemeId()`, `setTheme(id, opts)`, `setScene(id, apply)`, `onThemeChange(fn)`, `setup()`

- [ ] **Step 1: Write failing unit tests in `tests/unit/themes-packs.test.mjs`**

Test cases (mock-free pure checks + fake Three.js material objects):
1. Import `applyInteriorPalette` & `THEME_REFS` from `src/studio/world/theme-refs.js`: registering wall/floor/terrace/accent fake materials (`{ color: { set(hex) }, emissive?: { set(hex) } }`) and calling `applyInteriorPalette` updates wall colors to `palette.wallColor`, tints floor/terrace mats without throwing, and handles empty/missing refs safely.
2. Static metadata/contract verification of all 4 themes (`office`, `garden`, `mountain`, `city`):
   - Note: `office`, `garden`, `mountain`, `city` theme modules import `three` (`three` is installed in `node_modules`!) and `world/*` helpers. Keep theme metadata (`palette`, `lighting`, `label`, `ambientSound`, `id`) cleanly importable OR verify each pack passes `validateThemeContract` in Node (avoiding eager top-level `document`/`window` access inside theme files!).
   - Assert exact IDs `['office', 'garden', 'mountain', 'city']`, exact `ambientSound` mapping (`office -> 'office'`, `garden -> 'stream'`, `mountain -> 'wind'`, `city -> 'rain'`), non-empty `vi` & `en` labels, and distinct `palette.skyDay`, `palette.fogColor`, `palette.wallColor`, `palette.accentGlow`.
   - Assert `first-person.js`, `guard.js`, and `outings.js` no longer contain `THEME === THEMES.city`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/unit/themes-packs.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `theme-refs.js` / `themes/index.js`).

- [ ] **Step 3: Implement `theme-refs.js`, register shell materials, and exempt them in `optimize.js`**

- Create `src/studio/world/theme-refs.js` exporting `THEME_REFS`, registration helpers, `allThemeMats()`, and `applyInteriorPalette(refs, palette, { floorTint, terraceTint })`.
- Register shared shell materials ONLY (keeping total added draw calls <= 12):
  - `pro/floor.js`: register `wallM` via `registerWallMat`, main dev oak `floorZone` material via `registerFloorMat`.
  - `pro/pieces.js`: register `lowWallM` via `registerWallMat`.
  - `pro/wing.js`: register wing outer `wallM` via `registerWallMat` and corridor `floorZone` material via `registerFloorMat`.
  - `cozy-room.js`: register `wallM` via `registerWallMat` and `floor.material` via `registerFloorMat`.
  - `terrace.js`: register `terrace.material` via `registerTerraceMat`.
- In `src/studio/core/optimize.js`: import `allThemeMats` from `../world/theme-refs.js` and spread `...allThemeMats()` into `denyMat`.

- [ ] **Step 4: Implement `src/studio/themes/shared.js` and all 4 Theme Packs (`office`, `garden`, `mountain`, `city`) + `src/studio/themes/index.js`**

- Every Theme Pack MUST avoid top-level `document`/`window` side effects and conform strictly to `ThemeContract`:
  1. `office` (`src/studio/themes/office/index.js`): **Văn phòng Sentai HQ** / **Sentai HQ Office**, `ambientSound: 'office'`, wraps `buildCity(group)`, applies clean daylight interior palette (`wallColor: '#EEE8DE'`, `floorColor: '#FFFFFF'`, `accentGlow: '#00ACC1'`).
  2. `garden` (`src/studio/themes/garden/index.js`): **Khu vườn Zen** / **Zen Garden**, `ambientSound: 'stream'`.
     - Merged-geometry (`mergedTo` + `vmat`) mossy zen meadow, meandering koi stream with animated `waterTex` UV scroll, arched cedar/vermilion footbridge, raked zen gravel court, bamboo clusters, cherry blossom & Japanese maple trees, stone Toro lanterns glowing warm amber at night (`nightBits` + `poolsAt`), drifting sakura petals (`THREE.Points`, hidden/swapped to golden fireflies at night) animated in `updateAmbient`.
     - All tall props checked with `tallOk(x, z, h)` and `nearOffice(x, z, 4)` so nothing ever overlaps the office or blocks the isometric camera.
     - `applyInteriorTheme`: warm shoji cream walls (`#F3ECDD`), soft warm hinoki floor tint (`#F7EEDB`), mossy stone terrace tint (`#596658`).
  3. `mountain` (`src/studio/themes/mountain/index.js`): **Đồi núi Cabin** / **Mountain Cabin**, `ambientSound: 'wind'`.
     - Merged-geometry alpine meadow & rocky valley floor, layered mountain ridges with snow-capped peaks behind and flanking the office (`tallOk` respected), merged low-poly pine/spruce forest (`ConeGeometry` tiers + trunks), rustic timber fence & cabin porch lanterns glowing warm hearth gold at night (`nightBits` + `poolsAt`), drifting translucent alpine cloud/mist layers animated in `updateAmbient`.
     - `applyInteriorTheme`: cozy cabin cream-timber walls (`#EFE4D2`), warm cedar floor tint (`#EFE0C8`), rustic timber terrace tint (`#635345`).
  4. `city` (`src/studio/themes/city/index.js`): **Thành phố Penthouse** / **Penthouse Skyline**, `ambientSound: 'rain'`.
     - High-altitude penthouse vista: dark-slate abyss/cloud layer far below `GY`, surrounding distant high-rise glass/steel towers (`tallOk` + `nearOffice(x, z, 10)` respected) with lit night window grids (`nightBits` in warm gold & cyan) and pulsing red/cyan rooftop beacons, subtle rooftop glass lounge trim, gentle falling diagonal rain streaks (`THREE.Points` / instanced streaks) animated in `updateAmbient`.
     - `applyInteriorTheme`: sleek modern slate-ivory walls (`#DCE3EE`), cool architectural floor tint (`#DFE6F2`), dark penthouse granite terrace tint (`#333B4A`), neon cyan accent (`#38BDF8`).
- `src/studio/themes/shared.js`: provides `makeSkyTex(top, mid, bottom)` and `makeThemeWindowTex(themeId, nightMode)` (draws crisp panoramic window backdrops for `garden`, `mountain`, `city` day & night; `office` uses `cityDay`/`cityNight`).
- `src/studio/themes/index.js`: registers all 4 themes through `createThemeRegistry(ALL_THEMES)`.

- [ ] **Step 5: Wire `world/backdrops/index.js`, `room-update.js`, `core/loop.js`, `first-person.js`, `guard.js`, `outings.js`, `main.js`**

- `world/backdrops/index.js`:
  - Build `THEMES` keyed by `office`, `garden`, `mountain`, `city` from `THEME_REGISTRY.list()`.
  - Export `getThemeId()`, `setTheme(id, { apply = true, persist = false } = {})`, `setScene(id, apply = true)` (backward-compatible alias), `onThemeChange(fn)`.
  - On `setTheme`: normalize ID (`normalizeThemeId`), update `state.themeId`, persist `'sentai-theme'` to `localStorage`, notify `onThemeChange` listeners, sync `ambient.setSound(contract.ambientSound)`. If `state.world` is booted (`THEMES` initialized): lazily build `t.group` + `t.live` + `t.wins` + `t.skyDay`/`t.skyNight`, toggle group visibility, call `contract.applyInteriorTheme(THEME_REFS, { night })`, rebuild `fp.grid` if active, and call `setNight(night)` when `apply` is true. If `persist` is true and `!DEMO && !STATIC && state.isLocal`, fire `POST /api/prefs` with `{ theme: resolvedId }`.
  - In `setup()`: read initial theme via `state.themeId || readStoredTheme(localStorage)` and call `setTheme(initial, { apply: false, persist: false })`, then run `setNight`.
- `world/room-update.js`:
  - In `setNight(on)`: use `THEME.skyNight || skyNight` at night and `THEME.skyDay || THEME.sky || skyDay` by day; apply `THEME.contract?.lighting` (`sunColor` in day mode, scaled `ambientIntensity`, `nightLamps`), call `THEME.contract?.applyInteriorTheme?.(THEME_REFS, { night: on })`, and guard `if (THEME.wins) glassM.map = THEME.wins[on ? 1 : 0]`.
- `core/loop.js`:
  - After `if (THEME.live?.update) THEME.live.update(dt, state.sim);`, also call `THEME.contract?.updateAmbient?.(dt, state.sim, { night, live: THEME.live });`.
- `interact/first-person.js`, `people/guard.js`, `people/outings.js`:
  - Replace `(THEMES && THEME === THEMES.city && THEME.live?.street) || null` with `(THEME?.live?.street) || null`.
- `src/studio/main.js`:
  - Populate `state.themes` from `THEME_REGISTRY` (removing single-theme `OFFICE_THEME` hardcode).

- [ ] **Step 6: Run unit tests to verify pass**

Run: `node --test tests/unit/themes-packs.test.mjs tests/unit/themes-contract.test.mjs tests/unit/ambient-audio.test.mjs`
Expected: PASS (0 failures).

- [ ] **Step 7: Commit**

```bash
git add src/studio/world/theme-refs.js src/studio/themes/ src/studio/world/ src/studio/core/ src/studio/interact/first-person.js src/studio/people/guard.js src/studio/people/outings.js src/studio/main.js tests/unit/themes-packs.test.mjs
git commit -m "feat(themes): implement 4 3D world theme packs and interior hot-swap engine"
```

---

### Task 4: 1-Click Topbar Theme Switcher, Settings Sync, Ambient UI & Full Verification

**Files:**
- Modify: `src/components/office/TopBar.tsx`
- Modify: `src/components/office/SettingsPanel.tsx`
- Create: `src/studio/ui/theme-switcher.js`
- Modify: `src/studio/ui/settings.js`
- Modify: `src/studio/ui/topbar.js`
- Modify: `src/studio/demo/demo.js`
- Modify: `src/studio/main.js`
- Modify: `src/i18n/locales/vi/ui.js`
- Modify: `src/i18n/locales/en/ui.js`
- Modify: `src/i18n/locales/vi/world.js`
- Modify: `src/i18n/locales/en/world.js`
- Modify: `src/styles/sessions.css`

**Interfaces:**
- Consumes:
  - `src/studio/world/backdrops/index.js` (`getThemeId`, `setTheme`, `onThemeChange`)
  - `src/studio/themes/contract.js` (`THEME_IDS`, `normalizeThemeId`, `readStoredTheme`)
  - `src/studio/audio/ambient.js` (`ambient`)
  - `src/studio/core/world-boot.js` (`needWorld`)
- Produces:
  - `src/studio/ui/theme-switcher.js`: `toggleThemePop(open)`, `syncThemeUi(id)`, `setup()`

- [ ] **Step 1: Add i18n keys for the 4 Sentai themes & Ambient Soundscape (`vi` and `en`)**

Update `src/i18n/locales/vi/ui.js`, `en/ui.js`, `vi/world.js`, `en/world.js`:
- `ui.topBar.scenes`:
  - `office`: `Văn phòng Sentai HQ` / `Sentai HQ Office` (`officeSub`: `Trụ sở chính, phố nhộn nhịp` / `Main HQ, lively street`)
  - `garden`: `Khu vườn Zen` / `Zen Garden` (`gardenSub`: `Tre trúc, hồ cá Koi, suối chảy` / `Bamboo, koi stream, lanterns`)
  - `mountain`: `Đồi núi Cabin` / `Mountain Cabin` (`mountainSub`: `Rừng thông, đỉnh tuyết, gió ngàn` / `Pine forest, snow peaks, breeze`)
  - `city`: `Thành phố Penthouse` / `Penthouse Skyline` (`citySub`: `Tầng cao, ánh đèn đêm, mưa rơi` / `High-rise skyline, neon, rain`)
- `ui.topBar.theme`: `title`, `ambientTitle`, `ambientOn`, `ambientOff`, `ambientVol`, `sounds: { office, stream, wind, rain }`
- `ui.topBar.toggles.ambient`: `Âm thanh nền theo không gian` / `Ambient world soundscape`
- `world.scene`: `{ office, garden, mountain, city }`
- Keep zero `Claude`, `Codex`, or `macOS` strings anywhere.

- [ ] **Step 2: Upgrade `TopBar.tsx`, `SettingsPanel.tsx`, and CSS (`src/styles/sessions.css`)**

- `TopBar.tsx`:
  - Replace static `<span className="demo-chip" id="theme-pill">` with `<div className="pop-wrap theme-wrap">`:
    - Trigger button `#btn-theme` (`className="tb-btn theme-btn"`, `aria-expanded="false"`, `aria-controls="pop-theme"`) containing `<span data-icon="palette"></span>`, `<span id="theme-pill">{t('ui.topBar.scenes.office')}</span>`.
    - Popover `#pop-theme` (`className="pop pop-theme"`, `hidden`, `role="dialog"`) containing:
      - Header + 2×2 grid of 4 theme buttons (`data-theme="office|garden|mountain|city"` with preview swatch `<span className="sc-art sc-...">`, title, subtitle).
      - Compact Ambient Soundscape strip: toggle button `#btn-ambient` (`role="switch"`, `aria-checked="true"`), active sound label `#ambient-sound-lbl`, and range slider `#ambient-vol` (`min="0" max="100" step="5"`).
- `SettingsPanel.tsx`:
  - Update `SCENES` to `[['office', 'sc-office'], ['garden', 'sc-garden'], ['mountain', 'sc-mountain'], ['city', 'sc-city']]` inside `st-cards st-cards--2`.
  - Add `toggle('ambient', true)` next to `toggle('sound', true)` in `Settings -> More -> Behaviour`.
- `src/styles/sessions.css`:
  - Add preview art classes `.sc-office`, `.sc-garden`, `.sc-mountain`, `.sc-city` (Penthouse neon skyline) plus compact styling for `.theme-btn`, `.pop-theme` (`left: 0; right: auto` on desktop so it opens cleanly under the left-side Topbar brand area without clipping!), and `.ambient-row`.

- [ ] **Step 3: Implement `src/studio/ui/theme-switcher.js` and sync `settings.js`, `topbar.js`, `demo.js`, `main.js`**

- `src/studio/ui/theme-switcher.js`:
  - Export `toggleThemePop(open)`, `syncThemeUi(id)`, and `setup()`.
  - Opening `#pop-theme` closes `#pop-look` and `#pop-plan` (and vice versa in `settings.js`).
  - Clicking `[data-theme]` calls `ambient.unlock()`, `needWorld()`, `setTheme(id, { apply: true, persist: true })`, and closes or keeps popover responsive with immediate `aria-pressed` update.
  - Wire `#btn-ambient` click -> `ambient.unlock(); ambient.setEnabled(!ambient.on);` and `#ambient-vol` input -> `ambient.unlock(); ambient.setVolume(Number(e.target.value) / 100);`.
  - Subscribe to `onThemeChange` and `ambient.subscribe` so `#theme-pill`, `[data-theme]`, `[data-scene]`, `#btn-ambient`, `#ambient-vol`, and `[data-tgl="ambient"]` stay synchronized across both Topbar and Settings, including in 2D Lite mode!
- `src/studio/ui/settings.js`:
  - Call `setTheme(sc.dataset.scene, { apply: true, persist: true })` for `[data-scene]`.
  - Handle `k === 'ambient'` in `setToggle` and `syncToggles`.
  - Call `toggleThemePop(false)` inside `togglePop(true)` and `togglePlan(true)`.
- `src/studio/ui/topbar.js`:
  - Close `#pop-theme` on `Escape` key.
- `src/studio/demo/demo.js`:
  - In `applyMsg(d)`: on `d.k === 'snap'` (when `d.theme` present) and `d.k === 'theme'` (when `d.theme` present), call `setTheme(d.theme, { apply: true, persist: false })` — because `setTheme` guards `if (state.world)` before touching 3D groups, 2D Lite mode safely remembers `state.themeId` and updates UI without booting Three.js!
- `src/studio/main.js`:
  - Import `* as uiThemeSwitcher from './ui/theme-switcher.js'` and register in `MODULES` and `LIST` right after `uiSettings`.

- [ ] **Step 4: Run full automated verification & live smoke test**

Run sequentially and verify every check passes:
1. Unit tests: `npm test` (Expected: all suites pass, 0 failures).
2. TypeScript check: `npx tsc --noEmit` (Expected: exit 0).
3. Production build: `npm run build` (Expected: exit 0; retry once if Next.js `16.4.3` emits its transient `SecurityFatalError` nudge; restore `tsconfig.json` & remove `tsconfig.tsbuildinfo` if created).
4. Brand scrub: `Select-String -Path "app\**\*","src\**\*","server\**\*" -Pattern "Claude|Codex|macOS"` (Expected: 0 matches).
5. Live browser smoke check (after starting local server): load `http://localhost:4320/`, open Topbar Theme Switcher, click through all 4 themes (`office`, `garden`, `mountain`, `city`), toggle Day/Night and Ambient toggle, verify 0 console/WebGL errors and clean `POST /api/prefs` persistence.

- [ ] **Step 5: Commit**

```bash
git add src/components/office/TopBar.tsx src/components/office/SettingsPanel.tsx src/studio/ui/theme-switcher.js src/studio/ui/settings.js src/studio/ui/topbar.js src/studio/demo/demo.js src/studio/main.js src/i18n/ src/styles/sessions.css
git commit -m "feat(ui): add 1-click Topbar theme switcher, ambient controls, and Settings sync"
```
