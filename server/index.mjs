import path from 'node:path';
import { fileURLToPath } from 'node:url';
import next from 'next';
import { resolveDataDir } from './config/data-dir.mjs';
import { createPrefs } from './config/prefs.mjs';
import { loadSquadConfig } from './squads/classifier.mjs';
import { createBrainWatcher } from './brain/watcher.mjs';
import { readAntigravityQuota } from './accounts/quota.mjs';
import { createUndo } from './safety/undo.mjs';
import { createLoopGuard } from './safety/loops.mjs';
import { createVault } from './vault/archive.mjs';
import { createTelemetry } from './system/telemetry.mjs';
import { createPinGuard } from './http/auth.mjs';
import { createSentaiServer } from './http/server.mjs';
import { createTaskStore } from './secretary/tasks.mjs';
import { createDispatcher } from './secretary/dispatcher.mjs';
import { parseCliArgs, writePidRecord, removePidRecord } from './lifecycle.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const cli = parseCliArgs(process.argv, process.env);
const isDev = cli.isDev;
process.env.NODE_ENV = isDev ? 'development' : 'production';

const host = cli.host;
const port = cli.port;
const dataDir = resolveDataDir(
  rootDir,
  cli.dataDir ? { ...process.env, SENTAI_DATA_DIR: cli.dataDir } : process.env
);
const prefs = createPrefs(dataDir);
const squadConfig = loadSquadConfig(dataDir);
const undo = createUndo({ dir: path.join(dataDir, 'undo') });
const loopGuard = createLoopGuard();
const telemetry = createTelemetry();
const pinGuard = createPinGuard({ dataDir });
const taskStore = createTaskStore({ dataDir, squadConfig });
const dispatcher = createDispatcher({ dataDir });

let sentai = null;
const brainWatcher = createBrainWatcher({
  maxSessions: 9,
  skipInitialHistory: true,
  onEvent: async (ev) => {
    if (sentai) await sentai.handleBrainEvent(ev);
  },
  onSession: (rec) => {
    if (sentai) sentai.publishSession(rec);
  },
  onError: (err) => {
    console.error('[sentai-brain]', err?.message || err);
  },
});

const vault = createVault({
  dir: path.join(dataDir, 'vault'),
  brainDirs: () => [brainWatcher.brainDir],
});

let lastQuota = null;
let lastQuotaAt = 0;
async function quotaReader() {
  const now = Date.now();
  if (lastQuota && now - lastQuotaAt < 10_000) return lastQuota;
  lastQuota = await readAntigravityQuota();
  lastQuotaAt = now;
  return lastQuota;
}

const nextApp = next({ dev: isDev, dir: rootDir });
const nextHandler = nextApp.getRequestHandler();

await nextApp.prepare();

sentai = createSentaiServer({
  rootDir,
  dataDir,
  port,
  host,
  brainWatcher,
  squadConfig,
  quotaReader,
  undo,
  loopGuard,
  vault,
  telemetry,
  pinGuard,
  prefs,
  taskStore,
  dispatcher,
  nextHandler,
});

let bound;
try {
  bound = await sentai.listen(port, host);
} catch (err) {
  if (err?.code === 'EADDRINUSE') {
    console.error(
      `[sentai-server] Port ${port} on ${host} is already in use (EADDRINUSE). ` +
        `Cổng ${port} đang được sử dụng — hãy dừng tiến trình cũ hoặc chọn cổng khác bằng --port <port>.`
    );
  } else {
    console.error('[sentai-server] Failed to start HTTP server:', err?.message || err);
  }
  process.exit(1);
}

const activePort = bound?.port || port;
writePidRecord(dataDir, {
  pid: process.pid,
  port: activePort,
  host,
  startedAt: Date.now(),
});
console.log(`Sentai Studio listening at http://${host}:${activePort}`);

if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && !pinGuard.hasPin()) {
  console.warn('[sentai-auth] Bound to non-loopback host without a PIN configured yet.');
}

void brainWatcher.scan();
void sentai.refreshQuota();
void vault.scan();

const brainTimer = setInterval(() => void brainWatcher.scan(), 1500);
const quotaTimer = setInterval(() => void sentai.refreshQuota(), 10_000);
const vaultTimer = setInterval(() => void vault.scan(), 60_000);
brainTimer.unref?.();
quotaTimer.unref?.();
vaultTimer.unref?.();

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(brainTimer);
  clearInterval(quotaTimer);
  clearInterval(vaultTimer);
  brainWatcher.stop();
  removePidRecord(dataDir, process.pid);
  await sentai.close();
  process.exit(0);
}

process.on('exit', () => {
  try {
    removePidRecord(dataDir, process.pid);
  } catch {
    // Best-effort PID cleanup on process exit.
  }
});

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
