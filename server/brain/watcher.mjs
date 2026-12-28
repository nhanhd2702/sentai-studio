import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_MAX_SESSIONS = 9;
const DEFAULT_ACTIVE_WINDOW_MS = 48 * 3600 * 1000;
const BOOT_HYDRATE_BYTES = 16 * 1024;
const FAST_FORWARD_THRESHOLD_BYTES = 4096;
const TAIL_SEARCH_CHUNK_BYTES = 16 * 1024;
const TITLE_MAX_LEN = 80;

const USER_REQUEST_RE = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i;
const STRIP_BLOCKS_RE = /<(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|SYSTEM_MESSAGE|EPHEMERAL_MESSAGE)\b[^>]*>[\s\S]*?<\/\1>/gi;
const ACTIVE_WORKSPACES_RE = /Active Workspaces:\s*\r?\n\s*-\s*([^\r\n]+)/i;
const COMMAND_CWD_RE = /Command Working Directory:\s*([^\r\n]+)/i;
const TOOL_PATH_KEYS = ['AbsolutePath', 'TargetFile', 'Path', 'path'];

/**
 * Extract the clean user prompt from a raw transcript USER_INPUT content string.
 * @param {string} raw
 * @returns {string}
 */
export function extractCleanPrompt(raw) {
  if (typeof raw !== 'string') return '';
  const match = raw.match(USER_REQUEST_RE);
  if (match) return match[1].trim();
  return raw.replace(STRIP_BLOCKS_RE, '').trim();
}

function isAbsoluteAny(value) {
  return typeof value === 'string' && value.length > 0 && (path.isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value));
}

/**
 * Extract and normalize the workspace directory from prompt metadata or tool arguments.
 * @param {string} promptText
 * @param {Record<string, unknown>} [toolArgs]
 * @returns {string | null}
 */
export function extractWorkspaceDir(promptText, toolArgs) {
  if (typeof promptText === 'string') {
    const activeMatch = promptText.match(ACTIVE_WORKSPACES_RE);
    if (activeMatch && activeMatch[1].trim()) {
      return path.normalize(activeMatch[1].trim());
    }
    const cwdMatch = promptText.match(COMMAND_CWD_RE);
    if (cwdMatch && cwdMatch[1].trim()) {
      return path.normalize(cwdMatch[1].trim());
    }
  }

  if (toolArgs && typeof toolArgs === 'object') {
    for (const key of TOOL_PATH_KEYS) {
      const candidate = toolArgs[key];
      if (typeof candidate === 'string') {
        const trimmed = candidate.trim();
        if (isAbsoluteAny(trimmed)) {
          return path.normalize(path.dirname(trimmed));
        }
      }
    }
  }

  return null;
}

function toTitle(prompt) {
  return prompt.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX_LEN);
}

function extractUsage(entry) {
  const hasTokens =
    entry.input_tokens !== undefined ||
    entry.cache_read_tokens !== undefined ||
    entry.output_tokens !== undefined;
  const model = typeof entry.model === 'string' && entry.model ? entry.model : undefined;
  if (!hasTokens && !model) return undefined;
  return {
    ...(model ? { model } : {}),
    in: Number(entry.input_tokens) || 0,
    cacheRead: Number(entry.cache_read_tokens) || 0,
    out: Number(entry.output_tokens) || 0,
  };
}

function getToolInput(call) {
  if (call?.args && typeof call.args === 'object') return call.args;
  if (call?.input && typeof call.input === 'object') return call.input;
  return {};
}

async function readRange(handle, start, length) {
  if (length <= 0) return Buffer.alloc(0);
  const buffer = Buffer.allocUnsafe(length);
  let totalRead = 0;
  while (totalRead < length) {
    const { bytesRead } = await handle.read(buffer, totalRead, length - totalRead, start + totalRead);
    if (bytesRead === 0) break;
    totalRead += bytesRead;
  }
  return totalRead < length ? buffer.subarray(0, totalRead) : buffer;
}

async function findLastNewlineOffset(handle, fileSize) {
  let cursor = fileSize;
  while (cursor > 0) {
    const chunkStart = Math.max(0, cursor - TAIL_SEARCH_CHUNK_BYTES);
    const chunk = await readRange(handle, chunkStart, cursor - chunkStart);
    const lastNl = chunk.lastIndexOf(0x0A);
    if (lastNl !== -1) {
      return chunkStart + lastNl + 1;
    }
    cursor = chunkStart;
  }
  return 0;
}

async function hydrateMetadataFromHead(handle, fileSize, session) {
  const headLen = Math.min(fileSize, BOOT_HYDRATE_BYTES);
  const headBuf = await readRange(handle, 0, headLen);
  const lastNl = headBuf.lastIndexOf(0x0A);
  if (lastNl === -1) return;

  const lines = headBuf.subarray(0, lastNl).toString('utf8').split('\n');
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    let entry;
    try {
      entry = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;

    if (entry.type === 'USER_INPUT') {
      const content = typeof entry.content === 'string' ? entry.content : '';
      if (!session.cwd) {
        const cwd = extractWorkspaceDir(content);
        if (cwd) session.cwd = cwd;
      }
      if (!session.title) {
        const prompt = extractCleanPrompt(content);
        if (prompt) session.title = toTitle(prompt);
      }
    } else if (!session.cwd && entry.type === 'PLANNER_RESPONSE' && Array.isArray(entry.tool_calls)) {
      for (const call of entry.tool_calls) {
        const cwd = extractWorkspaceDir('', getToolInput(call));
        if (cwd) {
          session.cwd = cwd;
          break;
        }
      }
    }

    if (session.cwd && session.title) break;
  }
}

/**
 * Create an incremental watcher for Antigravity brain transcript logs.
 */
export function createBrainWatcher({
  brainDir = process.env.ANTIGRAVITY_BRAIN_DIR || path.join(os.homedir(), '.gemini', 'antigravity', 'brain'),
  maxSessions = DEFAULT_MAX_SESSIONS,
  activeWindowMs = DEFAULT_ACTIVE_WINDOW_MS,
  skipInitialHistory = false,
  onEvent = async () => {},
  onSession = () => {},
  onError = () => {},
} = {}) {
  const sessions = new Map();
  const offsets = new Map();
  const lastStepSeen = new Map();
  const pendingTools = new Map();
  let stopped = false;
  let timer = null;
  let activeScan = null;

  function reportError(err) {
    try {
      onError(err);
    } catch {
      // Prevent error handler failures from interrupting scans.
    }
  }

  function emitSession(record) {
    try {
      onSession({ ...record });
    } catch (err) {
      reportError(err);
    }
  }

  async function emitEvent(event) {
    try {
      await onEvent(event);
    } catch (err) {
      reportError(err);
    }
  }

  function evictSession(sid) {
    const oldSession = sessions.get(sid);
    sessions.delete(sid);
    offsets.delete(sid);
    lastStepSeen.delete(sid);
    pendingTools.delete(sid);
    if (oldSession) {
      emitSession({ ...oldSession, evicted: true });
    }
  }

  async function listCandidates() {
    let entries;
    try {
      entries = await fsp.readdir(brainDir, { withFileTypes: true });
    } catch (err) {
      if (err && err.code === 'ENOENT') return [];
      reportError(err);
      return null;
    }

    const now = Date.now();
    const candidates = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const sid = entry.name;
      const transcriptPath = path.join(brainDir, sid, '.system_generated', 'logs', 'transcript.jsonl');
      let stat;
      try {
        stat = await fsp.stat(transcriptPath);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      if (activeWindowMs > 0 && now - stat.mtimeMs > activeWindowMs) continue;
      candidates.push({ sid, transcriptPath, mtimeMs: stat.mtimeMs, size: stat.size });
    }

    candidates.sort((a, b) => (b.mtimeMs - a.mtimeMs) || b.sid.localeCompare(a.sid));
    return candidates.slice(0, maxSessions);
  }

  async function processEntry(sid, session, entry) {
    if (!entry || typeof entry !== 'object') return false;

    if (typeof entry.step_index === 'number' && Number.isFinite(entry.step_index)) {
      const prevStep = lastStepSeen.get(sid);
      if (prevStep !== undefined && entry.step_index <= prevStep) return false;
      lastStepSeen.set(sid, entry.step_index);
      session.lastStepSeen = entry.step_index;
    }

    if (entry.type === 'USER_INPUT') {
      const rawContent = typeof entry.content === 'string' ? entry.content : '';
      const detectedCwd = extractWorkspaceDir(rawContent);
      if (detectedCwd) session.cwd = detectedCwd;
      const prompt = extractCleanPrompt(rawContent);
      if (!session.title && prompt) session.title = toTitle(prompt);
      session.status = 'running';
      session.lastEventAt = Date.now();
      await emitEvent({ event: 'prompt', sid, cwd: session.cwd, prompt });
      return true;
    }

    if (entry.type === 'PLANNER_RESPONSE') {
      const usage = extractUsage(entry);
      const calls = Array.isArray(entry.tool_calls) ? entry.tool_calls : [];
      if (calls.length > 0) {
        let queue = pendingTools.get(sid);
        if (!queue) {
          queue = [];
          pendingTools.set(sid, queue);
        }
        for (let i = 0; i < calls.length; i++) {
          const call = calls[i];
          const toolName = typeof call?.name === 'string' && call.name ? call.name : 'unknown';
          const toolInput = getToolInput(call);
          if (!session.cwd) {
            const detectedCwd = extractWorkspaceDir('', toolInput);
            if (detectedCwd) session.cwd = detectedCwd;
          }
          queue.push({ name: toolName, input: toolInput });
          session.status = 'running';
          session.lastEventAt = Date.now();
          await emitEvent({
            event: 'tool_start',
            sid,
            cwd: session.cwd,
            toolName,
            toolInput,
            ...(i === 0 && usage ? { usage } : {}),
          });
        }
        return true;
      }

      if (entry.status === 'DONE') {
        pendingTools.set(sid, []);
        session.status = 'idle';
        session.lastEventAt = Date.now();
        await emitEvent({
          event: 'stop',
          sid,
          cwd: session.cwd,
          ...(usage ? { usage } : {}),
        });
        return true;
      }
      return false;
    }

    if (entry.type === 'GENERIC' || entry.source === 'TOOL') {
      const queue = pendingTools.get(sid);
      const pending = queue && queue.length > 0 ? queue.shift() : undefined;
      const toolName =
        pending?.name ??
        (typeof entry.tool_name === 'string'
          ? entry.tool_name
          : typeof entry.name === 'string'
            ? entry.name
            : undefined);
      const contentText =
        typeof entry.content === 'string'
          ? entry.content
          : entry.content !== undefined
            ? String(entry.content)
            : undefined;
      session.lastEventAt = Date.now();

      if (entry.status === 'ERROR') {
        await emitEvent({
          event: 'tool_error',
          sid,
          cwd: session.cwd,
          ...(toolName ? { toolName } : {}),
          ...(pending?.input ? { toolInput: pending.input } : {}),
          error: typeof entry.error === 'string' ? entry.error : (contentText ?? 'Tool error'),
        });
      } else {
        await emitEvent({
          event: 'tool_end',
          sid,
          cwd: session.cwd,
          ...(toolName ? { toolName } : {}),
          ...(pending?.input ? { toolInput: pending.input } : {}),
          ...(contentText !== undefined ? { toolResponse: contentText } : {}),
        });
      }
      return true;
    }

    return false;
  }

  async function processCandidate(candidate) {
    const { sid, transcriptPath, mtimeMs, size } = candidate;
    let session = sessions.get(sid);
    let dirty = false;
    if (!session) {
      session = {
        sid,
        cwd: '',
        title: '',
        transcriptPath,
        mtimeMs,
        size,
        status: 'idle',
        lastStepSeen: -1,
        lastEventAt: 0,
      };
      sessions.set(sid, session);
      dirty = true;
    } else if (session.mtimeMs !== mtimeMs || session.size !== size) {
      session.mtimeMs = mtimeMs;
      session.size = size;
      dirty = true;
    }

    let handle;
    try {
      const isInitial = !offsets.has(sid);
      let prevOffset = isInitial ? 0 : offsets.get(sid);

      if (isInitial && skipInitialHistory && size > FAST_FORWARD_THRESHOLD_BYTES) {
        handle = await fsp.open(transcriptPath, 'r');
        await hydrateMetadataFromHead(handle, size, session);
        const startOffset = await findLastNewlineOffset(handle, size);
        offsets.set(sid, startOffset);
        prevOffset = startOffset;
        dirty = true;
      } else if (isInitial) {
        offsets.set(sid, 0);
      }

      if (size < prevOffset) {
        prevOffset = 0;
        offsets.set(sid, 0);
        lastStepSeen.delete(sid);
        pendingTools.set(sid, []);
        session.lastStepSeen = -1;
        dirty = true;
      }

      if (size > prevOffset) {
        if (!handle) {
          handle = await fsp.open(transcriptPath, 'r');
        }
        const chunk = await readRange(handle, prevOffset, size - prevOffset);
        const lastNewline = chunk.lastIndexOf(0x0A);
        if (lastNewline !== -1) {
          offsets.set(sid, prevOffset + lastNewline + 1);
          const lines = chunk.subarray(0, lastNewline).toString('utf8').split('\n');
          for (const rawLine of lines) {
            const trimmed = rawLine.trim();
            if (!trimmed) continue;
            let entry;
            try {
              entry = JSON.parse(trimmed);
            } catch (err) {
              reportError(err);
              continue;
            }
            if (await processEntry(sid, session, entry)) {
              dirty = true;
            }
          }
        }
      }
    } catch (err) {
      reportError(err);
    } finally {
      if (handle) {
        await handle.close().catch(() => {});
      }
    }

    if (dirty) {
      emitSession(session);
    }
  }

  async function doScan() {
    if (stopped) return 0;
    const active = await listCandidates();
    if (stopped || active === null) return 0;

    const activeIds = new Set(active.map((c) => c.sid));
    for (const existingSid of Array.from(sessions.keys())) {
      if (!activeIds.has(existingSid)) {
        evictSession(existingSid);
      }
    }

    for (const candidate of active) {
      if (stopped) break;
      await processCandidate(candidate);
    }

    // Reorder sessions Map newest mtimeMs first to preserve deterministic iteration order.
    const ordered = active
      .map((c) => [c.sid, sessions.get(c.sid)])
      .filter(([, rec]) => Boolean(rec));
    sessions.clear();
    for (const [sid, rec] of ordered) {
      sessions.set(sid, rec);
    }

    return active.length;
  }

  return {
    brainDir,
    scan() {
      if (stopped) return Promise.resolve(0);
      if (activeScan) return activeScan;
      const run = doScan().finally(() => {
        activeScan = null;
      });
      activeScan = run;
      return run;
    },
    getSessions() {
      return new Map(sessions);
    },
    stop() {
      stopped = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}
