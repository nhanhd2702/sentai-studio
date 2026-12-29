// Pure ESM World Theme Contract, normalization, storage migration, and registry.
// Zero Three.js, React, or DOM imports so it runs identically in Node and browser bundles.

export const THEME_IDS = Object.freeze(['office', 'garden', 'mountain', 'city']);
export const AMBIENT_SOUNDS = Object.freeze(['office', 'stream', 'wind', 'rain']);
export const THEME_STORAGE_KEY = 'sentai-theme';
export const LEGACY_SCENE_STORAGE_KEY = 'office-scene';

const DEFAULT_THEME_ID = 'office';
const THEME_ID_SET = new Set(THEME_IDS);
const AMBIENT_SOUND_SET = new Set(AMBIENT_SOUNDS);
const PALETTE_KEYS = Object.freeze([
  'skyDay',
  'skyNight',
  'fogColor',
  'floorColor',
  'wallColor',
  'accentGlow',
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidColor(value) {
  return isNonEmptyString(value) || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
}

/**
 * Normalize a theme identifier to one of THEME_IDS, mapping legacy scene names
 * ('country' -> 'garden', 'beach' -> 'mountain') and defaulting unknowns to 'office'.
 */
export function normalizeThemeId(id) {
  if (typeof id !== 'string') return DEFAULT_THEME_ID;
  const key = id.trim().toLowerCase();
  if (key === 'country') return 'garden';
  if (key === 'beach') return 'mountain';
  return THEME_ID_SET.has(key) ? key : DEFAULT_THEME_ID;
}

/**
 * Migrate legacy Phase 1/2 'office-scene' values ('city' -> 'office',
 * 'country' -> 'garden', 'beach' -> 'mountain').
 */
export function migrateLegacyScene(id) {
  if (typeof id !== 'string') return DEFAULT_THEME_ID;
  const key = id.trim().toLowerCase();
  if (key === 'city') return 'office';
  if (key === 'country') return 'garden';
  if (key === 'beach') return 'mountain';
  return THEME_ID_SET.has(key) ? key : DEFAULT_THEME_ID;
}

/**
 * Safely obtain globalThis.localStorage, returning null if reading the
 * property throws (e.g. SecurityError in opaque-origin iframes) or is absent.
 */
export function safeLocalStorage() {
  try {
    return typeof globalThis !== 'undefined' && globalThis.localStorage
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

/**
 * Read the persisted theme ID from a Web Storage-like object, preferring
 * THEME_STORAGE_KEY and migrating LEGACY_SCENE_STORAGE_KEY if present.
 */
export function readStoredTheme(storage) {
  const store = storage === undefined ? safeLocalStorage() : storage;
  if (!store || typeof store.getItem !== 'function') return DEFAULT_THEME_ID;
  try {
    const stored = store.getItem(THEME_STORAGE_KEY);
    if (isNonEmptyString(stored)) return normalizeThemeId(stored);
    const legacy = store.getItem(LEGACY_SCENE_STORAGE_KEY);
    if (isNonEmptyString(legacy)) return migrateLegacyScene(legacy);
  } catch {
    // Storage access can throw in restricted contexts; fall back to default.
  }
  return DEFAULT_THEME_ID;
}

/**
 * Validate a ThemeContract object against Spec 5.5 and return it unchanged.
 * Throws TypeError when any required field or hook is missing or invalid.
 */
export function validateThemeContract(theme) {
  if (!isPlainObject(theme)) {
    throw new TypeError('ThemeContract must be a plain object');
  }
  if (!isNonEmptyString(theme.id) || !THEME_ID_SET.has(theme.id)) {
    throw new TypeError(`Invalid theme.id: ${String(theme.id)}`);
  }
  if (!isPlainObject(theme.label) || !isNonEmptyString(theme.label.vi) || !isNonEmptyString(theme.label.en)) {
    throw new TypeError(`Theme "${theme.id}" requires non-empty label.vi and label.en strings`);
  }
  if (!isPlainObject(theme.palette)) {
    throw new TypeError(`Theme "${theme.id}" requires a palette object`);
  }
  for (const key of PALETTE_KEYS) {
    if (!isValidColor(theme.palette[key])) {
      throw new TypeError(`Theme "${theme.id}" requires valid palette.${key}`);
    }
  }
  if (!isPlainObject(theme.lighting)) {
    throw new TypeError(`Theme "${theme.id}" requires a lighting object`);
  }
  if (!isValidColor(theme.lighting.sunColor)) {
    throw new TypeError(`Theme "${theme.id}" requires valid lighting.sunColor`);
  }
  if (typeof theme.lighting.ambientIntensity !== 'number' || !Number.isFinite(theme.lighting.ambientIntensity) || theme.lighting.ambientIntensity < 0) {
    throw new TypeError(`Theme "${theme.id}" requires non-negative finite lighting.ambientIntensity`);
  }
  if (typeof theme.lighting.nightLamps !== 'boolean') {
    throw new TypeError(`Theme "${theme.id}" requires boolean lighting.nightLamps`);
  }
  for (const hook of ['buildBackdrop', 'applyInteriorTheme', 'updateAmbient']) {
    if (typeof theme[hook] !== 'function') {
      throw new TypeError(`Theme "${theme.id}" requires function ${hook}`);
    }
  }
  if (!isNonEmptyString(theme.ambientSound) || !AMBIENT_SOUND_SET.has(theme.ambientSound)) {
    throw new TypeError(`Theme "${theme.id}" has invalid ambientSound: ${String(theme.ambientSound)}`);
  }
  return theme;
}

/**
 * Create an immutable theme registry validated against ThemeContract.
 */
export function createThemeRegistry(themes) {
  if (!Array.isArray(themes)) {
    throw new TypeError('createThemeRegistry expects an array of ThemeContract objects');
  }
  const byId = new Map();
  for (const entry of themes) {
    const validated = validateThemeContract(entry);
    if (byId.has(validated.id)) {
      throw new TypeError(`Duplicate theme id in registry: ${validated.id}`);
    }
    byId.set(validated.id, validated);
  }

  return {
    ids() {
      return Array.from(byId.keys());
    },
    list() {
      return Array.from(byId.values());
    },
    has(id) {
      return typeof id === 'string' && byId.has(id);
    },
    get(id) {
      return typeof id === 'string' ? (byId.get(id) ?? null) : null;
    },
    resolve(id) {
      const normalized = normalizeThemeId(id);
      return byId.get(normalized) ?? byId.get(DEFAULT_THEME_ID) ?? byId.values().next().value ?? null;
    },
  };
}
