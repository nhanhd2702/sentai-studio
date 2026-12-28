const DEFAULT_THRESHOLD = 3;
const DEFAULT_WINDOW_MS = 120_000;

function stableSerialize(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return String(value);
  if (typeof value !== 'object') return JSON.stringify(value);
  if (seen.has(value)) return '"[Circular]"';
  seen.add(value);

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item, seen)).join(',')}]`;
  }

  const keys = Object.keys(value).sort();
  const pairs = keys.map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key], seen)}`);
  return `{${pairs.join(',')}}`;
}

function buildSignature(toolName, toolInput) {
  const name = typeof toolName === 'string' ? toolName.trim() : String(toolName ?? '');
  return `${name}:${stableSerialize(toolInput)}`;
}

/**
 * Track consecutive identical tool failures per session and trip after `threshold` within `windowMs`.
 */
export function createLoopGuard({
  threshold = DEFAULT_THRESHOLD,
  windowMs = DEFAULT_WINDOW_MS,
  now = Date.now,
} = {}) {
  const maxFailures = Math.max(1, Number(threshold) || DEFAULT_THRESHOLD);
  const windowDuration = Math.max(1, Number(windowMs) || DEFAULT_WINDOW_MS);
  const sessions = new Map();

  function record(sid, toolName, toolInput, failed) {
    if (!failed) {
      sessions.delete(sid);
      return false;
    }

    const ts = Number(now());
    const signature = buildSignature(toolName, toolInput);
    const existing = sessions.get(sid);

    let state;
    if (existing && existing.signature === signature && ts - existing.firstAt <= windowDuration) {
      state = {
        ...existing,
        count: existing.count + 1,
        lastAt: ts,
      };
    } else {
      state = {
        toolName: typeof toolName === 'string' ? toolName : String(toolName ?? ''),
        signature,
        count: 1,
        firstAt: ts,
        lastAt: ts,
        tripped: false,
      };
    }

    if (state.count >= maxFailures) {
      state.tripped = true;
    }

    sessions.set(sid, state);
    return state.tripped;
  }

  function isTripped(sid) {
    return Boolean(sessions.get(sid)?.tripped);
  }

  function info(sid) {
    const state = sessions.get(sid);
    if (!state) return null;
    return {
      sid,
      toolName: state.toolName,
      signature: state.signature,
      count: state.count,
      firstAt: state.firstAt,
      lastAt: state.lastAt,
      tripped: state.tripped,
    };
  }

  function reset(sid) {
    sessions.delete(sid);
  }

  return { record, isTripped, info, reset };
}
