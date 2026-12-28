import path from 'node:path';

/**
 * Resolve the persistent data directory for Sentai Studio.
 * Prefers `env.SENTAI_DATA_DIR` when non-empty; otherwise falls back to `<rootDir>/data`.
 */
export function resolveDataDir(rootDir, env = process.env) {
  const override = typeof env?.SENTAI_DATA_DIR === 'string' ? env.SENTAI_DATA_DIR.trim() : '';
  if (override) {
    return path.resolve(override);
  }
  return path.join(path.resolve(rootDir), 'data');
}
