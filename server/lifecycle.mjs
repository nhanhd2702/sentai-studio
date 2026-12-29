import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4320;
const DEFAULT_LOG_MAX_BYTES = 2 * 1024 * 1024;

function parseValidPort(raw) {
  if (raw === undefined || raw === null) return DEFAULT_PORT;
  const text = String(raw).trim();
  if (!text) return DEFAULT_PORT;
  const num = Number(text);
  return Number.isInteger(num) && num >= 1 && num <= 65535 ? num : DEFAULT_PORT;
}

function writeAtomicJson(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    // Windows file locks / AV scanners can trigger EPERM or EACCES on atomic rename.
    if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
      fs.copyFileSync(tmpPath, filePath);
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure for temporary file.
      }
      return;
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failure for temporary file.
    }
    throw err;
  }
}

/**
 * Parse Sentai Studio CLI flags with environment variable fallbacks.
 */
export function parseCliArgs(argv = process.argv, env = process.env) {
  const args = Array.isArray(argv) ? argv : [];
  let isDev = env?.NODE_ENV === 'development';
  let cliHost;
  let cliPort;
  let cliDataDir;

  for (let i = 0; i < args.length; i += 1) {
    const token = String(args[i] ?? '');
    if (token === '--dev') {
      isDev = true;
    } else if (token.startsWith('--port=')) {
      cliPort = token.slice('--port='.length);
    } else if (token === '--port' && i + 1 < args.length && !String(args[i + 1]).startsWith('--')) {
      cliPort = String(args[++i]);
    } else if (token.startsWith('--host=')) {
      cliHost = token.slice('--host='.length);
    } else if (token === '--host' && i + 1 < args.length && !String(args[i + 1]).startsWith('--')) {
      cliHost = String(args[++i]);
    } else if (token.startsWith('--data-dir=')) {
      cliDataDir = token.slice('--data-dir='.length);
    } else if (token === '--data-dir' && i + 1 < args.length && !String(args[i + 1]).startsWith('--')) {
      cliDataDir = String(args[++i]);
    }
  }

  const trimmedCliHost = typeof cliHost === 'string' ? cliHost.trim() : '';
  const trimmedEnvHost = typeof env?.SENTAI_HOST === 'string' ? env.SENTAI_HOST.trim() : '';
  const host = trimmedCliHost || trimmedEnvHost || DEFAULT_HOST;

  const port = parseValidPort(cliPort !== undefined ? cliPort : env?.SENTAI_PORT);

  const trimmedCliDir = typeof cliDataDir === 'string' ? cliDataDir.trim() : '';
  const trimmedEnvDir = typeof env?.SENTAI_DATA_DIR === 'string' ? env.SENTAI_DATA_DIR.trim() : '';
  const dataDir = trimmedCliDir || trimmedEnvDir || null;

  return { isDev, host, port, dataDir };
}

/**
 * Return the canonical PID lockfile path inside `dataDir`.
 */
export function pidFilePath(dataDir) {
  return path.join(path.resolve(dataDir), 'sentai.pid');
}

/**
 * Atomically persist the active server PID record to `sentai.pid`.
 */
export function writePidRecord(dataDir, record) {
  const resolvedDir = path.resolve(dataDir);
  fs.mkdirSync(resolvedDir, { recursive: true });
  const target = pidFilePath(resolvedDir);
  const payload = {
    pid: Number(record?.pid),
    port: Number(record?.port),
    host: String(record?.host || DEFAULT_HOST),
    startedAt: Number(record?.startedAt) || Date.now(),
  };
  writeAtomicJson(target, payload);
  return target;
}

/**
 * Read and validate `sentai.pid`, returning null when missing or corrupt.
 */
export function readPidRecord(dataDir) {
  const target = pidFilePath(dataDir);
  if (!fs.existsSync(target)) return null;
  try {
    const raw = fs.readFileSync(target, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (!Number.isInteger(parsed.pid) || parsed.pid <= 0) return null;
    if (!Number.isInteger(parsed.port) || parsed.port < 1 || parsed.port > 65535) return null;
    if (typeof parsed.host !== 'string' || !parsed.host.trim()) return null;
    return {
      pid: parsed.pid,
      port: parsed.port,
      host: parsed.host.trim(),
      startedAt: Number.isFinite(Number(parsed.startedAt)) ? Number(parsed.startedAt) : 0,
    };
  } catch {
    return null;
  }
}

/**
 * Remove `sentai.pid` only if `expectedPid` is omitted or matches the stored PID.
 */
export function removePidRecord(dataDir, expectedPid) {
  const target = pidFilePath(dataDir);
  if (!fs.existsSync(target)) return false;
  if (expectedPid !== undefined && expectedPid !== null) {
    const current = readPidRecord(dataDir);
    if (!current || current.pid !== expectedPid) return false;
  }
  try {
    fs.unlinkSync(target);
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
}

/**
 * Safely check whether a positive OS process ID is alive.
 */
export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

/**
 * Rotate `logPath` to `${logPath}.1` when its size reaches `maxBytes`.
 */
export function rotateLogIfNeeded(logPath, { maxBytes = DEFAULT_LOG_MAX_BYTES } = {}) {
  if (!logPath || !fs.existsSync(logPath)) return false;
  const stat = fs.statSync(logPath);
  if (!stat.isFile() || stat.size < maxBytes) return false;
  const backupPath = `${logPath}.1`;
  try {
    fs.renameSync(logPath, backupPath);
  } catch (err) {
    if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
      fs.copyFileSync(logPath, backupPath);
      try {
        fs.unlinkSync(logPath);
      } catch {
        fs.truncateSync(logPath, 0);
      }
      return true;
    }
    throw err;
  }
  return true;
}
