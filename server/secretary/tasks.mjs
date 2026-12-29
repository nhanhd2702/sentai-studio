import fs from 'node:fs';
import path from 'node:path';
import { classifySquad } from '../squads/classifier.mjs';

export const TASK_STATUSES = Object.freeze(['queued', 'active', 'attention', 'done']);

const VALID_RANGERS = new Set(['red', 'blue', 'yellow', 'green', 'pink']);
const HANDOFF_PREFIX_LEN = 32;

const ROLE_RULES = [
  {
    role: 'pink',
    patterns: [
      /(?<![\p{L}\p{N}])kiểm\s+tra(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])kiểm\s+thử(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])sửa\s+lỗi(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])rà\s+soát(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])fix[\s_-]+bugs?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])test(?:s|ing|er)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])review(?:s|ing|er)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])audit(?:s|ing|or)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])qa(?![\p{L}\p{N}])/iu,
    ],
  },
  {
    role: 'red',
    patterns: [
      /(?<![\p{L}\p{N}])(?:lập\s+)?kế\s+hoạch(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])thiết\s+kế(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])kiến\s+trúc(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])plan(?:ning|ner|s)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])spec(?:s|ification)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])architect(?:ure|ural)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])brainstorm(?:ing)?(?![\p{L}\p{N}])/iu,
    ],
  },
  {
    role: 'yellow',
    patterns: [
      /(?<![\p{L}\p{N}])tìm\s+hiểu(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])đọc(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])nghiên\s+cứu(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])phân\s+tích(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])research(?:ing|er)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])read(?:s|ing)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])search(?:ing)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])analy[sz](?:e|ing|is)(?![\p{L}\p{N}])/iu,
    ],
  },
  {
    role: 'green',
    patterns: [
      /(?<![\p{L}\p{N}])chạy\s+lệnh(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])dựng\s+video(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])run[\s_-]+command(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])build(?:s|ing)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])deploy(?:s|ing|ment)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])ffmpeg(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])remotion(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])server(?:s)?(?![\p{L}\p{N}])/iu,
      /(?<![\p{L}\p{N}])render(?:s|ing)?(?![\p{L}\p{N}])/iu,
    ],
  },
];

/**
 * Local zero-cost Vietnamese + English keyword classifier mapping a prompt
 * to one of the 5 Ranger roles, defaulting to `'blue'`.
 *
 * @param {string} prompt
 * @returns {'red' | 'blue' | 'yellow' | 'green' | 'pink'}
 */
export function classifyTaskRole(prompt) {
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return 'blue';
  }
  const normalized = prompt.normalize('NFC').toLowerCase();

  let bestRole = 'blue';
  let bestScore = 0;

  for (const { role, patterns } of ROLE_RULES) {
    let score = 0;
    for (const pattern of patterns) {
      if (pattern.test(normalized)) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestRole = role;
    }
  }

  return bestRole;
}

function assertValidStatus(status) {
  if (typeof status !== 'string' || !TASK_STATUSES.includes(status)) {
    throw new Error(`Invalid task status: ${String(status)}`);
  }
}

function cloneTask(task) {
  if (!task) return null;
  return {
    ...task,
    squad: task.squad && typeof task.squad === 'object' ? { ...task.squad } : task.squad,
  };
}

function normalizeTaskRecord(raw, squadConfig) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.id !== 'string' || raw.id.length === 0) return null;

  const prompt = typeof raw.prompt === 'string' ? raw.prompt : '';
  const title = typeof raw.title === 'string' && raw.title.trim()
    ? raw.title.trim()
    : prompt.trim().slice(0, 80) || 'Untitled task';
  const workspace = typeof raw.workspace === 'string' ? raw.workspace : '';
  const status = TASK_STATUSES.includes(raw.status) ? raw.status : 'queued';
  const ranger = typeof raw.ranger === 'string' && VALID_RANGERS.has(raw.ranger)
    ? raw.ranger
    : classifyTaskRole(prompt || title);
  const squad = raw.squad && typeof raw.squad === 'object' && typeof raw.squad.id === 'string'
    ? { ...raw.squad }
    : classifySquad(workspace, squadConfig);

  return {
    id: raw.id,
    title,
    prompt,
    workspace,
    squad,
    ranger,
    source: typeof raw.source === 'string' && raw.source ? raw.source : 'web',
    status,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
    dispatchTier: typeof raw.dispatchTier === 'string' ? raw.dispatchTier : null,
    handoffPrompt: typeof raw.handoffPrompt === 'string' ? raw.handoffPrompt : '',
    sid: typeof raw.sid === 'string' && raw.sid ? raw.sid : null,
    dispatchError: typeof raw.dispatchError === 'string' && raw.dispatchError ? raw.dispatchError : null,
  };
}

function readTasksFile(filePath, squadConfig) {
  if (!fs.existsSync(filePath)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    let list = null;
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.tasks)) {
      list = parsed.tasks;
    }
    if (!list) return [];
    return list
      .map((item) => normalizeTaskRecord(item, squadConfig))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function writeAtomicJson(filePath, payload) {
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    // Windows file locks / AV scanners can raise EPERM or EACCES during rename.
    if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
      fs.copyFileSync(tmpPath, filePath);
      fs.unlinkSync(tmpPath);
      return;
    }
    throw err;
  }
}

function normalizeWorkspace(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  return path.normalize(value.trim()).replace(/[\\/]+$/, '').toLowerCase();
}

function normalizeText(value) {
  if (typeof value !== 'string') return '';
  return value.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

function matchesHandoffSession(task, session) {
  if (task.status !== 'queued' || task.sid || task.dispatchTier !== 'handoff') return false;
  const isActiveSession =
    session.status === 'running' ||
    Boolean(session.stuck || session.danger || session.lastError);
  if (!isActiveSession) return false;

  const taskWs = normalizeWorkspace(task.workspace);
  const sessionWs = normalizeWorkspace(session.cwd);
  if (!taskWs || !sessionWs || taskWs !== sessionWs) return false;

  const sourceText = normalizeText(task.prompt || task.title);
  if (!sourceText) return false;

  const sessionTitle = normalizeText(session.title);
  const sessionPrompt = normalizeText(session.lastPrompt ?? session.prompt);

  if (sourceText.length < 6) {
    return sessionTitle === sourceText || sessionPrompt === sourceText;
  }

  const prefix = sourceText.slice(0, HANDOFF_PREFIX_LEN);
  return (
    (sessionTitle.length > 0 && sessionTitle.includes(prefix)) ||
    (sessionPrompt.length > 0 && sessionPrompt.includes(prefix))
  );
}

function computeNextSessionStatus(currentStatus, session) {
  if (currentStatus === 'done') return 'done';
  if (session.stuck || session.danger || session.lastError) {
    return 'attention';
  }
  if (session.status === 'running') {
    return 'active';
  }
  if (session.status === 'idle' && currentStatus === 'active') {
    return 'done';
  }
  return currentStatus;
}

/**
 * Create a JSON-backed Mini-Kanban task store inside `dataDir`.
 *
 * @param {{ dataDir: string, squadConfig?: Array<Record<string, unknown>>, now?: () => number }} options
 */
export function createTaskStore({ dataDir, squadConfig = [], now = Date.now } = {}) {
  const resolvedDir = path.resolve(dataDir);
  fs.mkdirSync(resolvedDir, { recursive: true });
  const tasksPath = path.join(resolvedDir, 'tasks.json');

  const tasks = readTasksFile(tasksPath, squadConfig);
  let seq = tasks.reduce((maxSeq, task) => {
    const match = /^t-\d+-(\d+)$/.exec(task.id);
    if (!match) return maxSeq;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) && parsed > maxSeq ? parsed : maxSeq;
  }, tasks.length);

  function persist() {
    writeAtomicJson(tasksPath, { tasks });
  }

  function findIndex(id) {
    if (typeof id !== 'string' || !id) return -1;
    return tasks.findIndex((task) => task.id === id);
  }

  return {
    list() {
      return tasks
        .slice()
        .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0))
        .map(cloneTask);
    },

    get(id) {
      const idx = findIndex(id);
      return idx === -1 ? null : cloneTask(tasks[idx]);
    },

    create({ title = '', prompt = '', workspace = '', ranger = '', source = 'web' } = {}) {
      const ts = now();
      let id;
      do {
        seq += 1;
        id = `t-${ts}-${seq}`;
      } while (findIndex(id) !== -1);
      const cleanPrompt = typeof prompt === 'string' ? prompt : '';
      const cleanTitle = typeof title === 'string' && title.trim()
        ? title.trim()
        : cleanPrompt.trim().slice(0, 80) || 'Untitled task';
      const cleanWorkspace = typeof workspace === 'string' ? workspace : '';
      const resolvedRanger = typeof ranger === 'string' && VALID_RANGERS.has(ranger)
        ? ranger
        : classifyTaskRole(cleanPrompt || cleanTitle);

      const record = {
        id,
        title: cleanTitle,
        prompt: cleanPrompt,
        workspace: cleanWorkspace,
        squad: classifySquad(cleanWorkspace, squadConfig),
        ranger: resolvedRanger,
        source: typeof source === 'string' && source ? source : 'web',
        status: 'queued',
        createdAt: ts,
        updatedAt: ts,
        dispatchTier: null,
        handoffPrompt: '',
        sid: null,
        dispatchError: null,
      };

      tasks.push(record);
      persist();
      return cloneTask(record);
    },

    update(id, patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        return null;
      }
      if (patch.status !== undefined) {
        assertValidStatus(patch.status);
      }
      const idx = findIndex(id);
      if (idx === -1) return null;

      const current = tasks[idx];
      const nextWorkspace = patch.workspace !== undefined
        ? (typeof patch.workspace === 'string' ? patch.workspace : '')
        : current.workspace;
      const nextSquad = patch.squad !== undefined
        ? patch.squad
        : patch.workspace !== undefined
          ? classifySquad(nextWorkspace, squadConfig)
          : current.squad;
      const nextRanger = patch.ranger !== undefined && VALID_RANGERS.has(patch.ranger)
        ? patch.ranger
        : current.ranger;

      const updated = {
        ...current,
        ...(patch.title !== undefined ? { title: String(patch.title).trim() || current.title } : {}),
        ...(patch.prompt !== undefined ? { prompt: typeof patch.prompt === 'string' ? patch.prompt : '' } : {}),
        workspace: nextWorkspace,
        squad: nextSquad,
        ranger: nextRanger,
        ...(patch.source !== undefined && typeof patch.source === 'string' && patch.source
          ? { source: patch.source }
          : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.dispatchTier !== undefined ? { dispatchTier: patch.dispatchTier } : {}),
        ...(patch.handoffPrompt !== undefined
          ? { handoffPrompt: typeof patch.handoffPrompt === 'string' ? patch.handoffPrompt : '' }
          : {}),
        ...(patch.sid !== undefined ? { sid: patch.sid || null } : {}),
        ...(patch.dispatchError !== undefined ? { dispatchError: patch.dispatchError || null } : {}),
        updatedAt: now(),
      };

      tasks[idx] = updated;
      persist();
      return cloneTask(updated);
    },

    move(id, status) {
      assertValidStatus(status);
      const idx = findIndex(id);
      if (idx === -1) return null;
      tasks[idx] = {
        ...tasks[idx],
        status,
        updatedAt: now(),
      };
      persist();
      return cloneTask(tasks[idx]);
    },

    remove(id) {
      const idx = findIndex(id);
      if (idx === -1) return false;
      tasks.splice(idx, 1);
      persist();
      return true;
    },

    attachDispatch(id, result = {}) {
      const res = result && typeof result === 'object' ? result : {};
      if (res.status !== undefined) {
        assertValidStatus(res.status);
      }
      const idx = findIndex(id);
      if (idx === -1) return null;

      const current = tasks[idx];
      const updated = {
        ...current,
        dispatchTier: res.tier ?? current.dispatchTier ?? null,
        status: res.status ?? current.status,
        sid: res.conversationId || res.sid || current.sid,
        handoffPrompt: res.handoffPrompt || current.handoffPrompt,
        dispatchError: res.error || null,
        updatedAt: now(),
      };

      tasks[idx] = updated;
      persist();
      return cloneTask(updated);
    },

    syncFromSession(session) {
      if (!session || typeof session !== 'object' || session.evicted) {
        return false;
      }
      const sid = typeof session.sid === 'string' && session.sid ? session.sid : '';
      if (!sid) return false;

      let changed = false;
      const hasBoundOpenTask = tasks.some((t) => t.sid === sid && t.status !== 'done');
      let boundHandoffInCall = false;

      for (let i = 0; i < tasks.length; i += 1) {
        const task = tasks[i];
        const directMatch = task.sid === sid;
        const handoffMatch =
          !directMatch &&
          !hasBoundOpenTask &&
          !boundHandoffInCall &&
          matchesHandoffSession(task, session);

        if (!directMatch && !handoffMatch) continue;
        if (handoffMatch) boundHandoffInCall = true;

        const nextStatus = computeNextSessionStatus(task.status, session);
        const sidChanged = task.sid !== sid;
        const statusChanged = nextStatus !== task.status;
        const nextDispatchError =
          session.lastError && nextStatus === 'attention'
            ? String(session.lastError)
            : nextStatus === 'active' || nextStatus === 'done'
              ? null
              : task.dispatchError;
        const errorChanged = nextDispatchError !== task.dispatchError;

        if (sidChanged || statusChanged || errorChanged) {
          tasks[i] = {
            ...task,
            sid,
            status: nextStatus,
            dispatchError: nextDispatchError,
            updatedAt: now(),
          };
          changed = true;
        }
      }

      if (changed) {
        persist();
      }
      return changed;
    },
  };
}
