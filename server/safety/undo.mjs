import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const EDIT_TOOLS = new Set([
  'edit_file',
  'write_file',
  'write_to_file',
  'replace_file_content',
  'multi_replace_file_content',
]);

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_KEEP = 20;
const CHANGED_AFTER_GRACE_MS = 5000;

function sanitizeSid(sid) {
  const raw = typeof sid === 'string' ? sid : String(sid ?? '');
  const clean = raw.replace(/[^A-Za-z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
  return clean || 'default';
}

function serializeTurn(turn) {
  return {
    id: turn.id,
    prompt: turn.prompt,
    start: turn.start,
    end: turn.end,
    bytes: turn.bytes,
    files: Array.from(turn.files.values()),
  };
}

function deserializeTurn(raw) {
  const files = new Map();
  if (Array.isArray(raw?.files)) {
    for (const entry of raw.files) {
      if (entry && typeof entry.file === 'string') {
        files.set(entry.file, { ...entry });
      }
    }
  }
  return {
    id: String(raw.id),
    prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
    start: Number(raw.start) || 0,
    end: raw.end === null || raw.end === undefined ? null : Number(raw.end),
    bytes: Number(raw.bytes) || 0,
    dir: raw.dir,
    files,
  };
}

/**
 * Create a per-session turn snapshot and rollback manager.
 * Protects files modified after `turn.end + 5000ms` by classifying them as `changedAfter`.
 */
export function createUndo({
  dir,
  now = Date.now,
  maxBytes = DEFAULT_MAX_BYTES,
  keep = DEFAULT_KEEP,
} = {}) {
  const rootDir = path.resolve(dir);
  const sessions = new Map();
  const seqBySid = new Map();
  const maxTurnBytes = maxBytes === undefined ? DEFAULT_MAX_BYTES : Math.max(0, Number(maxBytes) || 0);
  const maxKeep = keep === undefined ? DEFAULT_KEEP : Math.max(1, Number(keep) || DEFAULT_KEEP);

  function sessionDir(sid) {
    return path.join(rootDir, sanitizeSid(sid));
  }

  function writeTurnMeta(turn) {
    fs.mkdirSync(turn.dir, { recursive: true });
    const metaPath = path.join(turn.dir, 'meta.json');
    fs.writeFileSync(metaPath, JSON.stringify(serializeTurn(turn), null, 2), 'utf8');
  }

  function loadSession(sid) {
    if (sessions.has(sid)) return sessions.get(sid);

    const turns = [];
    const sDir = sessionDir(sid);
    try {
      const entries = fs.readdirSync(sDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const turnDir = path.join(sDir, entry.name);
        const metaPath = path.join(turnDir, 'meta.json');
        try {
          const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          if (parsed && parsed.id) {
            turns.push(deserializeTurn({ ...parsed, dir: turnDir }));
          }
        } catch {
          // Ignore incomplete or unreadable turn manifests.
        }
      }
    } catch {
      // Session has no saved snapshots yet.
    }

    turns.sort((a, b) => (a.start - b.start) || a.id.localeCompare(b.id));
    sessions.set(sid, turns);
    return turns;
  }

  function prune(turns) {
    while (turns.length > maxKeep) {
      const oldest = turns.shift();
      if (oldest?.dir) {
        fs.rmSync(oldest.dir, { recursive: true, force: true });
      }
    }
  }

  function prompt(sid, text = '') {
    const turns = loadSession(sid);
    const seq = (seqBySid.get(sid) || 0) + 1;
    seqBySid.set(sid, seq);
    const ts = Number(now());
    const id = `${ts}-${String(seq).padStart(4, '0')}`;
    const turnDir = path.join(sessionDir(sid), id);
    const turn = {
      id,
      prompt: typeof text === 'string' ? text : String(text ?? ''),
      start: ts,
      end: null,
      bytes: 0,
      dir: turnDir,
      files: new Map(),
    };
    turns.push(turn);
    writeTurnMeta(turn);
    prune(turns);
    return id;
  }

  function ensureOpenTurn(sid) {
    const turns = loadSession(sid);
    const latest = turns[turns.length - 1];
    if (latest && latest.end === null) return latest;
    prompt(sid, '');
    const updated = loadSession(sid);
    return updated[updated.length - 1];
  }

  function before(sid, filePath) {
    if (typeof filePath !== 'string' || !filePath.trim()) return false;
    const absFile = path.resolve(filePath);
    const turn = ensureOpenTurn(sid);
    if (turn.files.has(absFile)) return false;

    let entry;
    let stat;
    try {
      stat = fs.statSync(absFile);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        entry = { file: absFile, existed: false, size: 0, snap: null, skipped: null };
        turn.files.set(absFile, entry);
        writeTurnMeta(turn);
        return true;
      }
      entry = { file: absFile, existed: true, size: 0, snap: null, skipped: 'unreadable' };
      turn.files.set(absFile, entry);
      writeTurnMeta(turn);
      return false;
    }

    if (!stat.isFile()) {
      entry = { file: absFile, existed: true, size: 0, snap: null, skipped: 'notFile' };
      turn.files.set(absFile, entry);
      writeTurnMeta(turn);
      return false;
    }

    if (turn.bytes + stat.size > maxTurnBytes) {
      entry = { file: absFile, existed: true, size: stat.size, snap: null, skipped: 'tooLarge' };
      turn.files.set(absFile, entry);
      writeTurnMeta(turn);
      return false;
    }

    let content;
    try {
      content = fs.readFileSync(absFile);
    } catch {
      entry = { file: absFile, existed: true, size: stat.size, snap: null, skipped: 'unreadable' };
      turn.files.set(absFile, entry);
      writeTurnMeta(turn);
      return false;
    }

    if (turn.bytes + content.length > maxTurnBytes) {
      entry = { file: absFile, existed: true, size: content.length, snap: null, skipped: 'tooLarge' };
      turn.files.set(absFile, entry);
      writeTurnMeta(turn);
      return false;
    }

    fs.mkdirSync(turn.dir, { recursive: true });
    const snapPath = path.join(turn.dir, `${turn.files.size}.bak`);
    fs.writeFileSync(snapPath, content);
    turn.bytes += content.length;
    entry = { file: absFile, existed: true, size: content.length, snap: snapPath, skipped: null };
    turn.files.set(absFile, entry);
    writeTurnMeta(turn);
    return true;
  }

  function stop(sid) {
    const turns = loadSession(sid);
    const latest = turns[turns.length - 1];
    if (!latest || latest.end !== null) return false;
    latest.end = Number(now());
    writeTurnMeta(latest);
    return true;
  }

  function latestTargetTurn(sid) {
    const turns = loadSession(sid);
    if (turns.length === 0) return null;
    for (let i = turns.length - 1; i >= 0; i--) {
      if (turns[i].files.size > 0) return turns[i];
    }
    return turns[turns.length - 1];
  }

  async function plan(sid) {
    const turn = latestTargetTurn(sid);
    if (!turn) {
      return { sid, turnId: null, prompt: '', start: 0, end: 0, files: [] };
    }

    const files = [];
    for (const entry of turn.files.values()) {
      if (entry.skipped) {
        files.push({ file: entry.file, action: 'skip', reason: entry.skipped });
        continue;
      }

      let stat = null;
      try {
        stat = await fsp.stat(entry.file);
      } catch (err) {
        if (!err || err.code !== 'ENOENT') {
          files.push({ file: entry.file, action: 'skip', reason: 'unreadable' });
          continue;
        }
      }

      if (stat) {
        if (turn.end !== null && stat.mtimeMs > turn.end + CHANGED_AFTER_GRACE_MS) {
          files.push({ file: entry.file, action: 'changedAfter' });
        } else if (entry.existed) {
          files.push({ file: entry.file, action: 'restore' });
        } else {
          files.push({ file: entry.file, action: 'delete' });
        }
      } else if (entry.existed) {
        files.push({ file: entry.file, action: 'restore' });
      } else {
        files.push({ file: entry.file, action: 'unchanged' });
      }
    }

    return {
      sid,
      turnId: turn.id,
      prompt: turn.prompt,
      start: turn.start,
      end: turn.end ?? 0,
      files,
    };
  }

  async function apply(sid) {
    const turn = latestTargetTurn(sid);
    const planned = await plan(sid);
    const restored = [];
    const deleted = [];
    const skipped = [];

    if (!turn) {
      return { sid, turnId: null, restored, deleted, skipped, files: [] };
    }

    for (const item of planned.files) {
      const entry = turn.files.get(item.file);
      if (item.action === 'restore' && entry?.snap) {
        await fsp.mkdir(path.dirname(item.file), { recursive: true });
        await fsp.copyFile(entry.snap, item.file);
        restored.push(item.file);
      } else if (item.action === 'delete') {
        try {
          await fsp.unlink(item.file);
        } catch (err) {
          if (!err || err.code !== 'ENOENT') throw err;
        }
        deleted.push(item.file);
      } else {
        skipped.push(item.file);
      }
    }

    return {
      sid,
      turnId: planned.turnId,
      restored,
      deleted,
      skipped,
      files: planned.files,
    };
  }

  function list(sid) {
    const turns = loadSession(sid);
    return turns
      .slice()
      .reverse()
      .map((turn) => ({
        id: turn.id,
        prompt: turn.prompt,
        start: turn.start,
        end: turn.end,
        bytes: turn.bytes,
        fileCount: turn.files.size,
        files: Array.from(turn.files.values()).map((entry) => entry.file),
      }));
  }

  return { prompt, before, stop, plan, apply, list };
}
