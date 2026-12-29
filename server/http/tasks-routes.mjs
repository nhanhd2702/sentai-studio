import os from 'node:os';
import { TASK_STATUSES } from '../secretary/tasks.mjs';

/**
 * Collect non-internal IPv4 LAN addresses and build phone-accessible studio URLs.
 */
export function defaultLanInfo({ port, host, hasPin = false } = {}) {
  const ips = [];
  const seen = new Set();
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!Array.isArray(entries)) continue;
    for (const info of entries) {
      if (!info || info.internal) continue;
      if (info.family !== 'IPv4' && info.family !== 4) continue;
      if (!info.address || seen.has(info.address)) continue;
      seen.add(info.address);
      ips.push(info.address);
    }
  }
  const urls = ips.map((ip) => `http://${ip}:${port}`);
  return {
    ok: true,
    port,
    host,
    lanIp: ips[0] || null,
    lanUrl: urls[0] || null,
    hasPin: Boolean(hasPin),
    urls,
  };
}

function decodeTaskId(rawId) {
  try {
    return { ok: true, id: decodeURIComponent(rawId) };
  } catch (err) {
    if (err instanceof URIError) return { ok: false, id: '' };
    throw err;
  }
}

async function runDispatch(taskStore, dispatcher, task) {
  if (!dispatcher) return task;
  try {
    const result = await dispatcher.dispatch(task);
    return taskStore.attachDispatch(task.id, result) || task;
  } catch (err) {
    return taskStore.attachDispatch(task.id, {
      tier: 'handoff',
      status: 'queued',
      error: err?.message || 'dispatch_failed',
    }) || task;
  }
}

/**
 * Handle `/api/lan` and `/api/tasks*` routes. Returns `false` when unmatched.
 */
export async function handleTaskAndLanRoutes({
  method,
  cleanPath,
  req,
  res,
  local,
  taskStore,
  dispatcher,
  lanHostProvider = defaultLanInfo,
  getPort,
  host,
  hasPin,
  broadcast,
  readJsonBody,
  sendJson,
}) {
  if (cleanPath === '/api/lan' && (method === 'GET' || method === 'POST')) {
    if (!local) {
      sendJson(res, 403, { ok: false, error: 'loopback_only' });
      return true;
    }
    const info = await lanHostProvider({ port: getPort(), host, hasPin: hasPin() });
    sendJson(res, 200, { ok: true, ...info });
    return true;
  }

  if (cleanPath === '/api/tasks' && method === 'GET') {
    sendJson(res, 200, { ok: true, tasks: taskStore ? taskStore.list() : [] });
    return true;
  }

  if (cleanPath === '/api/tasks' && method === 'POST') {
    if (!taskStore) {
      sendJson(res, 503, { ok: false, error: 'tasks_unavailable' });
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, err.status || 400, { ok: false, error: err.message });
      return true;
    }
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      sendJson(res, 400, { ok: false, error: 'empty_prompt' });
      return true;
    }
    let task = taskStore.create({
      title: body.title,
      prompt,
      workspace: body.workspace,
      ranger: body.ranger,
      source: body.source,
    });
    task = await runDispatch(taskStore, dispatcher, task);
    broadcast({ k: 'tasks', tasks: taskStore.list() });
    sendJson(res, 201, { ok: true, task });
    return true;
  }

  const dispatchMatch = /^\/api\/tasks\/([^/]+)\/dispatch$/.exec(cleanPath);
  if (dispatchMatch && method === 'POST') {
    const decoded = decodeTaskId(dispatchMatch[1]);
    if (!decoded.ok) {
      sendJson(res, 400, { ok: false, error: 'invalid_task_id' });
      return true;
    }
    if (!taskStore) {
      sendJson(res, 503, { ok: false, error: 'tasks_unavailable' });
      return true;
    }
    if (!dispatcher) {
      sendJson(res, 503, { ok: false, error: 'dispatcher_unavailable' });
      return true;
    }
    const existing = taskStore.get(decoded.id);
    if (!existing) {
      sendJson(res, 404, { ok: false, error: 'not_found' });
      return true;
    }
    const task = await runDispatch(taskStore, dispatcher, existing);
    broadcast({ k: 'tasks', tasks: taskStore.list() });
    sendJson(res, 200, { ok: true, task });
    return true;
  }

  const itemMatch = /^\/api\/tasks\/([^/]+)$/.exec(cleanPath);
  if (itemMatch && method === 'PATCH') {
    const decoded = decodeTaskId(itemMatch[1]);
    if (!decoded.ok) {
      sendJson(res, 400, { ok: false, error: 'invalid_task_id' });
      return true;
    }
    if (!taskStore) {
      sendJson(res, 503, { ok: false, error: 'tasks_unavailable' });
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, err.status || 400, { ok: false, error: err.message });
      return true;
    }
    const patch = {};
    if (body.status !== undefined) {
      if (typeof body.status !== 'string' || !TASK_STATUSES.includes(body.status)) {
        sendJson(res, 400, { ok: false, error: 'invalid_status' });
        return true;
      }
      patch.status = body.status;
    }
    if (body.title !== undefined) patch.title = body.title;
    if (body.ranger !== undefined) patch.ranger = body.ranger;
    if (body.workspace !== undefined) patch.workspace = body.workspace;
    const task = taskStore.update(decoded.id, patch);
    if (!task) {
      sendJson(res, 404, { ok: false, error: 'not_found' });
      return true;
    }
    broadcast({ k: 'tasks', tasks: taskStore.list() });
    sendJson(res, 200, { ok: true, task });
    return true;
  }

  if (itemMatch && method === 'DELETE') {
    const decoded = decodeTaskId(itemMatch[1]);
    if (!decoded.ok) {
      sendJson(res, 400, { ok: false, error: 'invalid_task_id' });
      return true;
    }
    if (!taskStore) {
      sendJson(res, 503, { ok: false, error: 'tasks_unavailable' });
      return true;
    }
    if (!taskStore.remove(decoded.id)) {
      sendJson(res, 404, { ok: false, error: 'not_found' });
      return true;
    }
    broadcast({ k: 'tasks', tasks: taskStore.list() });
    sendJson(res, 200, { ok: true, id: decoded.id });
    return true;
  }

  return false;
}
