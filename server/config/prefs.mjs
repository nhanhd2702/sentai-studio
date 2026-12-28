import fs from 'node:fs';
import path from 'node:path';

const BASE_DEFAULTS = {
  lang: 'vi',
  theme: 'office',
};

function readPrefsFile(filePath, initialDefaults) {
  if (!fs.existsSync(filePath)) {
    return { ...initialDefaults };
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ...initialDefaults, ...parsed };
    }
  } catch {
    // Corrupted prefs file falls back to defaults.
  }
  return { ...initialDefaults };
}

function writeAtomicJson(filePath, data) {
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    // Windows file locks / AV scanners can trigger EPERM or EACCES on atomic rename.
    if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
      fs.copyFileSync(tmpPath, filePath);
      fs.unlinkSync(tmpPath);
      return;
    }
    throw err;
  }
}

/**
 * Create a JSON-backed preferences store inside `dataDir`.
 */
export function createPrefs(dataDir, defaults = {}) {
  const resolvedDir = path.resolve(dataDir);
  fs.mkdirSync(resolvedDir, { recursive: true });

  const prefsPath = path.join(resolvedDir, 'prefs.json');
  const initialDefaults = { ...BASE_DEFAULTS, ...defaults };
  const state = readPrefsFile(prefsPath, initialDefaults);

  return {
    get(key, fallback) {
      if (Object.prototype.hasOwnProperty.call(state, key) && state[key] !== undefined) {
        return state[key];
      }
      return fallback;
    },
    set(key, value) {
      state[key] = value;
      writeAtomicJson(prefsPath, state);
    },
    all() {
      return { ...state };
    },
    lang() {
      return state.lang === 'en' ? 'en' : 'vi';
    },
  };
}
