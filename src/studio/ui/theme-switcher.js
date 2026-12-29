// 1-click Topbar 3D world theme switcher & Ambient Soundscape controls.
import { state } from '../core/state.js';
import { $ } from '../core/env.js';
import { needWorld } from '../core/world-boot.js';
import { THEME_IDS, normalizeThemeId, readStoredTheme } from '../themes/contract.js';
import { getThemeId, onThemeChange, setTheme } from '../world/backdrops/index.js';
import { ambient } from '../audio/ambient.js';
import { onSfxToggle, sfx } from '../audio/sfx.js';
import { togglePlan, togglePop } from './settings.js';
import { t as tr } from '../../i18n/index.js';

const THEME_SOUNDS = Object.freeze({
  office: 'office',
  garden: 'stream',
  mountain: 'wind',
  city: 'rain',
});

let popTheme = null;
let btnTheme = null;
let unsubTheme = null;
let unsubAmbient = null;
let unsubSfx = null;

function resolveThemeId(id) {
  if (id !== undefined && id !== null && id !== '') return normalizeThemeId(id);
  if (state.themeId) return normalizeThemeId(state.themeId);
  return normalizeThemeId(getThemeId() || readStoredTheme());
}

function ensureAudioSubs() {
  if (!unsubSfx) {
    unsubSfx = onSfxToggle(() => syncAmbientUi());
  }
  if (!unsubAmbient && ambient?.subscribe) {
    unsubAmbient = ambient.subscribe(() => syncAmbientUi());
    // In 2D Lite mode, worldBackdropsIndex.setup() does not run, so align ambient sound to the stored theme once.
    if (!state.world) {
      const initialTheme = resolveThemeId();
      const targetSound = THEME_SOUNDS[initialTheme] || 'office';
      if (ambient.sound !== targetSound) {
        ambient.setSound?.(targetSound);
      }
    }
  }
}

export function syncAmbientUi(themeIdFallback) {
  ensureAudioSubs();
  const ambOn = ambient ? Boolean(ambient.on) : true;
  const masterOn = sfx ? Boolean(sfx.on) : true;
  const vol = ambient && Number.isFinite(ambient.volume) ? ambient.volume : 0.28;
  const themeId = resolveThemeId(themeIdFallback);
  const soundKey = ambient?.sound || THEME_SOUNDS[themeId] || 'office';
  const soundLabel = tr(`ui.topBar.theme.sounds.${soundKey}`);
  const offLabel = tr('ui.topBar.theme.ambientOff');
  const displayLabel = !ambOn ? offLabel : (!masterOn ? `${soundLabel} · ${offLabel}` : soundLabel);

  const btnAmb = $('btn-ambient');
  if (btnAmb) {
    btnAmb.setAttribute('aria-checked', String(ambOn));
    btnAmb.dataset.muted = String(!ambOn || !masterOn);
    btnAmb.title = displayLabel;
  }

  const lbl = $('ambient-sound-lbl');
  if (lbl) lbl.textContent = displayLabel;

  const volEl = $('ambient-vol');
  if (volEl && document.activeElement !== volEl) {
    volEl.value = String(Math.round(vol * 100));
  }

  for (const b of document.querySelectorAll('[data-tgl="ambient"]')) {
    b.setAttribute('aria-checked', String(ambOn));
  }
}

export function syncThemeUi(id) {
  const next = resolveThemeId(id);
  const label = tr(`ui.topBar.scenes.${next}`);
  const pill = $('theme-pill');
  if (pill) pill.textContent = label;
  const btn = btnTheme || $('btn-theme');
  if (btn) btn.setAttribute('aria-label', `${label} — ${tr('ui.topBar.theme.title')}`);

  for (const b of document.querySelectorAll('[data-theme]')) {
    b.setAttribute('aria-pressed', String(b.dataset.theme === next));
  }
  for (const b of document.querySelectorAll('[data-scene]')) {
    b.setAttribute('aria-pressed', String(b.dataset.scene === next));
  }

  syncAmbientUi(next);
}

export function toggleThemePop(open = popTheme ? popTheme.hidden : false) {
  if (!popTheme || !btnTheme) return;
  const next = Boolean(open);
  popTheme.hidden = !next;
  btnTheme.setAttribute('aria-expanded', String(next));
  if (next) {
    togglePop(false);
    togglePlan(false);
    ensureAudioSubs();
    syncThemeUi();
  }
}

export function setup() {
  popTheme = $('pop-theme');
  btnTheme = $('btn-theme');
  if (!popTheme || !btnTheme) return;

  btnTheme.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleThemePop();
  });

  popTheme.addEventListener('click', (e) => {
    const th = e.target.closest('[data-theme]');
    if (th) {
      const id = normalizeThemeId(th.dataset.theme);
      if (!THEME_IDS.includes(id)) return;
      const wasBooted = Boolean(state.world);
      ambient?.unlock?.();
      state.themeId = id;
      needWorld();
      if (!wasBooted && state.world && getThemeId() === id) {
        setTheme(id, { apply: false, persist: true });
      } else {
        setTheme(id, { apply: true, persist: true });
        syncThemeUi(id);
      }
      return;
    }

    const ab = e.target.closest('#btn-ambient');
    if (ab) {
      ambient?.unlock?.();
      ambient?.setEnabled?.(!ambient.on);
      syncAmbientUi();
    }
  });

  $('ambient-vol')?.addEventListener('input', (e) => {
    ambient?.unlock?.();
    ambient?.setVolume?.(Number(e.target.value) / 100);
    syncAmbientUi();
  });

  document.addEventListener('click', (e) => {
    if (!popTheme.hidden && !e.target.closest('#pop-theme, #btn-theme')) {
      toggleThemePop(false);
    }
  });

  if (!unsubTheme) {
    unsubTheme = onThemeChange((id) => syncThemeUi(id));
  }

  const initial = state.themeId || readStoredTheme();
  syncThemeUi(initial);
}
