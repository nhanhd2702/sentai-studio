import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

const TITLE_MAX_LEN = 80;
const USER_REQUEST_RE = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i;
const STRIP_BLOCKS_RE = /<(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|SYSTEM_MESSAGE|EPHEMERAL_MESSAGE)\b[^>]*>[\s\S]*?<\/\1>/gi;
const ACTIVE_WORKSPACES_RE = /Active Workspaces:\s*\r?\n\s*-\s*([^\r\n]+)/i;
const COMMAND_CWD_RE = /Command Working Directory:\s*([^\r\n]+)/i;
const TOOL_PATH_KEYS = ['AbsolutePath', 'TargetFile', 'Path', 'path'];

/**
 * Strip diacritics, normalize Vietnamese d/D stroke, lowercase, and trim for accent-insensitive search.
 */
export function fold(text) {
  if (typeof text !== 'string') return '';
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function extractCleanPrompt(raw) {
  if (typeof raw !== 'string') return '';
  const match = raw.match(USER_REQUEST_RE);
  if (match) return match[1].trim();
  return raw.replace(STRIP_BLOCKS_RE, '').trim();
}

function isAbsoluteAny(value) {
  return typeof value === 'string' && value.length > 0 && (path.isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value));
}

function extractWorkspaceDir(rawContent, toolArgs) {
  if (typeof rawContent === 'string') {
    const activeMatch = rawContent.match(ACTIVE_WORKSPACES_RE);
    if (activeMatch && activeMatch[1].trim()) {
      return path.normalize(activeMatch[1].trim());
    }
    const cwdMatch = rawContent.match(COMMAND_CWD_RE);
    if (cwdMatch && cwdMatch[1].trim()) {
      return path.normalize(cwdMatch[1].trim());
    }
  }

  if (toolArgs && typeof toolArgs === 'object') {
    for (const key of TOOL_PATH_KEYS) {
      const candidate = toolArgs[key];
      if (typeof candidate === 'string' && isAbsoluteAny(candidate.trim())) {
        return path.normalize(path.dirname(candidate.trim()));
      }
    }
  }
  return '';
}

function sanitizeSid(sid) {
  const raw = typeof sid === 'string' ? sid : String(sid ?? '');
  const clean = raw.replace(/[^A-Za-z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
  return clean || 'conversation';
}

function parseTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function publicRecord(entry) {
  return {
    sid: entry.sid,
    title: entry.title,
    cwd: entry.cwd,
    firstAt: entry.firstAt,
    lastAt: entry.lastAt,
    turnCount: entry.turnCount,
    mtimeMs: entry.mtimeMs,
    size: entry.size,
    archivedAt: entry.archivedAt,
  };
}

async function writeFileAtomic(filePath, content) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    await fsp.writeFile(tmpPath, content);
    await fsp.rename(tmpPath, filePath);
  } catch (err) {
    await fsp.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

/**
 * Stream and normalize an Antigravity `transcript.jsonl` file.
 */
export async function readTranscript(file) {
  let cwd = '';
  let title = '';
  let firstAt = 0;
  let lastAt = 0;
  const turns = [];

  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  try {
    for await (const rawLine of rl) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;

      let entry;
      try {
        entry = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (!entry || typeof entry !== 'object') continue;

      const ts = parseTimestamp(entry.created_at);
      if (ts > 0) {
        if (firstAt === 0 || ts < firstAt) firstAt = ts;
        if (ts > lastAt) lastAt = ts;
      }

      if (entry.type === 'USER_INPUT') {
        const rawContent = typeof entry.content === 'string' ? entry.content : '';
        if (!cwd) {
          cwd = extractWorkspaceDir(rawContent);
        }
        const text = extractCleanPrompt(rawContent);
        if (text) {
          if (!title) {
            title = text.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX_LEN);
          }
          turns.push({ role: 'user', text, ts });
        }
      } else if (entry.type === 'PLANNER_RESPONSE') {
        if (!cwd && Array.isArray(entry.tool_calls)) {
          for (const call of entry.tool_calls) {
            const args = call?.args && typeof call.args === 'object' ? call.args : call?.input;
            const foundCwd = extractWorkspaceDir('', args);
            if (foundCwd) {
              cwd = foundCwd;
              break;
            }
          }
        }
        const text = typeof entry.content === 'string' ? entry.content.trim() : '';
        if (text) {
          turns.push({ role: 'assistant', text, ts });
        }
      }
    }
  } finally {
    rl.close();
    stream.destroy();
  }

  return { cwd, title, firstAt, lastAt, turns };
}

/**
 * Create a gzipped Antigravity conversation vault with accent-insensitive Vietnamese search.
 */
export function createVault({
  dir,
  brainDirs = () => [],
  now = Date.now,
} = {}) {
  const rootDir = path.resolve(dir);
  const archiveDir = path.join(rootDir, 'c');
  const indexPath = path.join(rootDir, 'index.json');
  let indexMap = null;

  async function loadIndex() {
    if (indexMap) return indexMap;
    indexMap = new Map();
    try {
      const raw = JSON.parse(await fsp.readFile(indexPath, 'utf8'));
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
      for (const item of list) {
        if (item && typeof item.sid === 'string' && item.sid) {
          indexMap.set(item.sid, item);
        }
      }
    } catch {
      // Missing or corrupted index starts clean.
    }
    return indexMap;
  }

  async function saveIndex(map) {
    const items = Array.from(map.values()).sort(
      (a, b) => (b.lastAt - a.lastAt) || (b.mtimeMs - a.mtimeMs) || b.sid.localeCompare(a.sid)
    );
    await writeFileAtomic(indexPath, JSON.stringify({ items }));
  }

  function gzPath(sid) {
    return path.join(archiveDir, `${sanitizeSid(sid)}.json.gz`);
  }

  async function scan() {
    const map = await loadIndex();
    const dirs = await Promise.resolve(brainDirs());
    let updated = 0;

    for (const brainDir of Array.isArray(dirs) ? dirs : []) {
      if (typeof brainDir !== 'string' || !brainDir) continue;
      let entries;
      try {
        entries = await fsp.readdir(brainDir, { withFileTypes: true });
      } catch {
        continue;
      }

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

        const prev = map.get(sid);
        if (prev && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) {
          continue;
        }

        try {
          const parsed = await readTranscript(transcriptPath);
          if (parsed.turns.length === 0) continue;

          const payload = {
            sid,
            cwd: parsed.cwd,
            title: parsed.title,
            firstAt: parsed.firstAt,
            lastAt: parsed.lastAt,
            turns: parsed.turns,
          };
          const compressed = await gzip(Buffer.from(JSON.stringify(payload), 'utf8'));
          await writeFileAtomic(gzPath(sid), compressed);

          map.set(sid, {
            sid,
            title: parsed.title,
            cwd: parsed.cwd,
            titleFold: fold(parsed.title),
            cwdFold: fold(parsed.cwd),
            firstAt: parsed.firstAt,
            lastAt: parsed.lastAt,
            turnCount: parsed.turns.length,
            mtimeMs: stat.mtimeMs,
            size: stat.size,
            archivedAt: Number(now()),
          });
          updated++;
        } catch {
          continue;
        }
      }
    }

    if (updated > 0) {
      await saveIndex(map);
    }
    return updated;
  }

  async function list() {
    const map = await loadIndex();
    return Array.from(map.values())
      .sort((a, b) => (b.lastAt - a.lastAt) || (b.mtimeMs - a.mtimeMs) || b.sid.localeCompare(a.sid))
      .map(publicRecord);
  }

  async function get(sid) {
    if (typeof sid !== 'string' || !sid.trim()) return null;
    try {
      const compressed = await fsp.readFile(gzPath(sid));
      const raw = await gunzip(compressed);
      return JSON.parse(raw.toString('utf8'));
    } catch {
      return null;
    }
  }

  async function search(query) {
    const folded = fold(query);
    if (!folded) return list();
    const terms = folded.split(/\s+/).filter(Boolean);
    const map = await loadIndex();
    const ordered = Array.from(map.values()).sort(
      (a, b) => (b.lastAt - a.lastAt) || (b.mtimeMs - a.mtimeMs) || b.sid.localeCompare(a.sid)
    );
    const matches = [];
    for (const entry of ordered) {
      const metaHaystack = `${entry.titleFold ?? fold(entry.title)} ${entry.cwdFold ?? fold(entry.cwd)}`;
      if (terms.every((term) => metaHaystack.includes(term))) {
        matches.push(publicRecord(entry));
        continue;
      }
      const detail = await get(entry.sid);
      if (!detail || !Array.isArray(detail.turns)) continue;
      const bodyText = detail.turns.map((turn) => turn.text).join(' ');
      const fullHaystack = `${metaHaystack} ${fold(bodyText)}`;
      if (terms.every((term) => fullHaystack.includes(term))) {
        matches.push(publicRecord(entry));
      }
    }
    return matches;
  }

  return { scan, list, get, search };
}
