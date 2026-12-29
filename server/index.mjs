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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isDev = process.argv.includes('--dev') || process.env.NODE_ENV === 'development';
process.env.NODE_ENV = isDev ? 'development' : 'production';

const host = process.env.SENTAI_HOST || '127.0.0.1';
const port = Number(process.env.SENTAI_PORT) || 4320;
const dataDir = resolveDataDir(rootDir, process.env);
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

await sentai.listen(port, host);
console.log(`Sentai Studio listening at http://${host}:${port}`);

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
  await sentai.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
