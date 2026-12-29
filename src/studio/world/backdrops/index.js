// Choosing the backdrop & world theme: office (Sentai HQ), garden (Zen Garden), mountain (Mountain Cabin), city (Penthouse Skyline).
import * as THREE from 'three';
import { state } from '../../core/state.js';
import { HQ, PRO, STATIC } from '../../core/env.js';
import { DEMO } from '../../demo/demo.js';
import { TOKEN } from '../../net/live.js';
import { scene } from '../../scene/renderer.js';
import { canvasTex, mat } from '../../scene/blocks.js';
import { GY, boxAt, cI, cPick, cR, colorize, cr, mergeAll, mergedTo, vmat } from '../terrace.js';
import { REACH } from '../layout.js';
import { THEME_REFS } from '../theme-refs.js';
import { THEME_REGISTRY } from '../../themes/index.js';
import { THEME_STORAGE_KEY, normalizeThemeId, readStoredTheme, safeLocalStorage } from '../../themes/contract.js';
import { makeSkyTex, makeThemeWindowTex } from '../../themes/shared.js';
import { ambient } from '../../audio/ambient.js';
import { buildCity, dotTex, poolTex } from './city.js';
import { curvePts, geoAt, karst, nearOffice, nightBits, poolsAt, prism, ribbon, sdToXZ, tallOk, waterTex } from './shared.js';
import { cityDay, cityNight } from '../windows.js';
import { isNightHour, night, setNight } from '../room-update.js';
import { buildGrid, fp } from '../../interact/first-person.js';
import { t as tr } from '../../../i18n/index.js';

export let THEMES = null;
export let THEME = null;

let currentThemeId = 'office';
const themeListeners = new Set();

export function getThemeId() {
  return currentThemeId;
}

export function onThemeChange(fn) {
  if (typeof fn !== 'function') return () => {};
  themeListeners.add(fn);
  return () => { themeListeners.delete(fn); };
}

function notifyThemeListeners(id, contract) {
  for (const fn of themeListeners) {
    try { fn(id, contract); } catch { /* listener error */ }
  }
}

function persistThemeToServer(themeId) {
  if (DEMO || STATIC || !state.isLocal || typeof fetch !== 'function') return;
  const qs = TOKEN ? `?k=${encodeURIComponent(TOKEN)}` : '';
  fetch(`/api/prefs${qs}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ theme: themeId }),
  }).catch(() => {});
}

export function setTheme(id, { apply = true, persist = false, saveStorage = true } = {}) {
  const resolvedId = normalizeThemeId(id);
  const contract = THEME_REGISTRY.resolve(resolvedId);
  const finalId = contract ? contract.id : resolvedId;
  const themeChanged = finalId !== currentThemeId;
  currentThemeId = finalId;
  state.themeId = finalId;
  if (saveStorage) {
    try { safeLocalStorage()?.setItem(THEME_STORAGE_KEY, finalId); } catch { /* storage blocked */ }
  }
  ambient?.setSound?.(contract?.ambientSound || 'office');
  if (persist) persistThemeToServer(finalId);

  if (typeof document !== 'undefined') {
    for (const b of document.querySelectorAll('[data-scene]')) {
      b.setAttribute('aria-pressed', String(b.dataset.scene === finalId));
    }
  }

  // 2D Lite Safety: stay safe when called before the 3D world finishes booting.
  if (!state.world || !THEMES) {
    if (themeChanged) notifyThemeListeners(finalId, contract);
    return finalId;
  }

  // Skip redundant backdrop/grid/night work when the requested theme is already active and visible.
  if (finalId === THEME?.id && THEME?.group?.visible) {
    if (themeChanged) notifyThemeListeners(finalId, contract);
    return finalId;
  }

  const t = THEMES[finalId] || THEMES.office;
  if (!t.group) {
    t.group = new THREE.Group();
    t.group.userData.noMerge = true;
    scene.add(t.group);
    t.live = t.build(t.group, REACH()) || { night() {} };
    t.live.night?.(night);
  }
  if (!t.wins) {
    t.wins = [
      makeThemeWindowTex(finalId, false, canvasTex),
      makeThemeWindowTex(finalId, true, canvasTex),
    ];
  }
  if (!t.skyDay && finalId !== 'office' && t.contract?.palette) {
    t.skyDay = makeSkyTex(t.contract.palette.skyDay, t.contract.palette.fogColor, '#F2F6FA', canvasTex);
  }
  if (!t.skyNight && finalId !== 'office' && t.contract?.palette) {
    t.skyNight = makeSkyTex('#050914', t.contract.palette.skyNight, '#222F4D', canvasTex);
  }
  for (const x of Object.values(THEMES)) {
    if (x.group) x.group.visible = x === t;
  }
  THEME = t;
  if (!apply) t.contract?.applyInteriorTheme?.(THEME_REFS, { night });
  if (fp.grid) fp.grid = buildGrid();
  if (apply) setNight(night);
  if (themeChanged) notifyThemeListeners(finalId, contract);
  return finalId;
}

export function setScene(id, apply = true) {
  return setTheme(id, { apply, persist: false });
}

export function setup() {
  const terraceBox = HQ
    ? { x0: -8.9, x1: 15.7, z0: -8.5, z1: 28.7 }
    : PRO
      ? { x0: -8.9, x1: 15.7, z0: -8.5, z1: 11.7 }
      : { x0: -8.9, x1: 12.1, z0: -6.7, z1: 10.7 };
  const ctxBase = {
    state,
    terraceBox,
    buildCity,
    dotTex,
    poolTex,
    canvasTex,
    mat,
    GY,
    mergeAll,
    mergedTo,
    vmat,
    boxAt,
    colorize,
    cR,
    cI,
    cPick,
    cr,
    sdToXZ,
    nearOffice,
    tallOk,
    ribbon,
    curvePts,
    geoAt,
    waterTex,
    karst,
    nightBits,
    poolsAt,
    prism,
  };
  THEMES = {};
  for (const contract of THEME_REGISTRY.list()) {
    THEMES[contract.id] = {
      id: contract.id,
      label: contract.label.vi || tr(`world.scene.${contract.id}`),
      contract,
      build: (g, reachBox) => contract.buildBackdrop(g, reachBox, { ...ctxBase, reachBox }),
      fog: [contract.palette.fogColor, contract.palette.skyNight],
      wins: contract.id === 'office' ? [cityDay, cityNight] : null,
    };
  }
  THEME = THEMES.office;
  const initial = state.themeId || readStoredTheme();
  const prevId = currentThemeId;
  setTheme(initial, { apply: false, persist: false });
  if (currentThemeId === prevId) notifyThemeListeners(currentThemeId, THEME?.contract);
  if (!state.nightManual) setNight(isNightHour()); else setNight(night);
  setInterval(() => { if (!state.nightManual && night !== isNightHour()) setNight(isNightHour()); }, 1000);
}
