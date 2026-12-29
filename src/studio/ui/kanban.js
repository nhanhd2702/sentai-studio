// Alpha Inbox, 4-column Mini-Kanban board, and Topbar Megazord HUD pill.
import { state } from '../core/state.js';
import { $, STATIC, el } from '../core/env.js';
import { RANGER_COLORS, sessions } from '../people/workers.js';
import { toast } from './activity.js';
import { TOKEN } from '../net/live.js';
import { DEMO } from '../demo/demo.js';
import { t as tr } from '../../i18n/index.js';

const STATUSES = ['queued', 'active', 'attention', 'done'];
const TIER_KEYS = new Set(['local_api', 'cli', 'handoff']);
let demoTaskSeq = 100;

function isDemoMode() {
  return Boolean(DEMO || STATIC || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo')));
}

function tokenQs() {
  return TOKEN ? `?k=${encodeURIComponent(TOKEN)}` : '';
}

function projectBase(ws) {
  const clean = String(ws || '').trim().replace(/[\\/]+$/, '');
  if (!clean) return '';
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || clean;
}

function buildFallbackHandoff(task) {
  const lines = [];
  if (task?.workspace) lines.push(`Workspace: ${task.workspace}`);
  if (task?.squad?.label || task?.squad?.id) lines.push(`Squad: ${task.squad.label || task.squad.id}`);
  lines.push(`Ranger: ${String(task?.ranger || 'blue').toUpperCase()}`);
  if (task?.prompt || task?.title) lines.push('', String(task.prompt || task.title));
  return lines.join('\n');
}

function demoClassifyRanger(prompt) {
  const text = String(prompt || '').toLowerCase();
  if (/(kiểm tra|kiểm thử|sửa lỗi|rà soát|\btest\b|\breview\b|\baudit\b|\bqa\b|\bbug\b)/i.test(text)) return 'pink';
  if (/(kế hoạch|thiết kế|kiến trúc|\bplan\b|\bspec\b|\barchitect\b|\bbrainstorm\b)/i.test(text)) return 'red';
  if (/(tìm hiểu|đọc|nghiên cứu|phân tích|\bresearch\b|\bread\b|\bsearch\b|\banaly[sz])/i.test(text)) return 'yellow';
  if (/(chạy lệnh|dựng video|\bbuild\b|\bdeploy\b|\bffmpeg\b|\bremotion\b|\bserver\b|\brender\b)/i.test(text)) return 'green';
  return 'blue';
}

function mergeTaskIntoState(task) {
  if (!task?.id) return;
  const current = Array.isArray(state.tasks) ? state.tasks : [];
  const next = [task, ...current.filter((item) => item.id !== task.id)];
  next.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  state.tasks = next;
}

async function copyText(text) {
  const value = String(text || '');
  if (!value) return false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback below when clipboard permission is restricted on HTTP LAN origins.
    }
  }
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function openAntigravityUri() {
  try {
    const link = document.createElement('a');
    link.href = 'antigravity://';
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    link.remove();
  } catch {
    // Ignore environments without a custom protocol handler.
  }
}

export function setTasks(list) {
  state.tasks = Array.isArray(list) ? list : [];
  renderKanban();
}

export function setMegazord(megazord) {
  state.megazord = megazord && typeof megazord === 'object' ? megazord : { active: false, projects: [] };
  renderMegazord();
}

export async function loadTasks() {
  if (isDemoMode()) {
    renderKanban();
    return state.tasks || [];
  }
  const r = await fetch(`/api/tasks${tokenQs()}`, { cache: 'no-store' }).then((x) => x.json()).catch(() => null);
  if (r?.ok && Array.isArray(r.tasks)) {
    state.tasks = r.tasks;
    renderKanban();
  }
  return state.tasks || [];
}

export async function createTask({ title = '', prompt = '', workspace = '', ranger = '', source = 'web' } = {}) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) return { ok: false, error: 'empty_prompt' };

  if (isDemoMode()) {
    const now = Date.now();
    const resolvedRanger = ranger || demoClassifyRanger(cleanPrompt);
    const task = {
      id: `demo-t-${++demoTaskSeq}`,
      title: String(title || '').trim() || cleanPrompt.slice(0, 80),
      prompt: cleanPrompt,
      workspace: String(workspace || '').trim(),
      squad: { id: 'dev', label: 'DEV' },
      ranger: resolvedRanger,
      source: source || 'web',
      status: 'queued',
      createdAt: now,
      updatedAt: now,
      dispatchTier: 'handoff',
      handoffPrompt: '',
      sid: null,
      dispatchError: null,
    };
    task.handoffPrompt = buildFallbackHandoff(task);
    mergeTaskIntoState(task);
    renderKanban();
    return { ok: true, task };
  }

  const payload = {
    prompt: cleanPrompt,
    source: source || 'web',
    ...(String(title || '').trim() ? { title: String(title).trim() } : {}),
    ...(String(workspace || '').trim() ? { workspace: String(workspace).trim() } : {}),
    ...(String(ranger || '').trim() ? { ranger: String(ranger).trim() } : {}),
  };
  const r = await fetch(`/api/tasks${tokenQs()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then((x) => x.json()).catch(() => null);

  if (r?.ok && r.task) {
    mergeTaskIntoState(r.task);
    renderKanban();
    return { ok: true, task: r.task };
  }
  return { ok: false, error: r?.error || 'request_failed' };
}

export async function updateTask(id, patch) {
  if (!id) return null;
  if (isDemoMode()) {
    const list = Array.isArray(state.tasks) ? state.tasks : [];
    const idx = list.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const updated = { ...list[idx], ...patch, updatedAt: Date.now() };
    state.tasks = list.map((t, i) => (i === idx ? updated : t));
    renderKanban();
    return { ok: true, task: updated };
  }

  const r = await fetch(`/api/tasks/${encodeURIComponent(id)}${tokenQs()}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch || {}),
  }).then((x) => x.json()).catch(() => null);

  if (r?.ok && r.task) {
    mergeTaskIntoState(r.task);
    renderKanban();
    return { ok: true, task: r.task };
  }
  toast(tr('ui.activityPanel.kanban.createFailed', { err: r?.error || 'request_failed' }));
  return null;
}

export async function dispatchTask(id) {
  if (!id || isDemoMode()) return null;
  const r = await fetch(`/api/tasks/${encodeURIComponent(id)}/dispatch${tokenQs()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  }).then((x) => x.json()).catch(() => null);

  if (r?.ok && r.task) {
    mergeTaskIntoState(r.task);
    renderKanban();
    const tier = tr(`ui.activityPanel.kanban.tiers.${TIER_KEYS.has(r.task.dispatchTier) ? r.task.dispatchTier : 'handoff'}`);
    toast(tr('ui.activityPanel.kanban.created', { ranger: String(r.task.ranger || 'blue').toUpperCase(), tier, id: r.task.id }));
    return { ok: true, task: r.task };
  }
  toast(tr('ui.activityPanel.kanban.createFailed', { err: r?.error || 'dispatch_failed' }));
  return null;
}

export async function deleteTask(id) {
  if (!id) return false;
  if (isDemoMode()) {
    state.tasks = (state.tasks || []).filter((t) => t.id !== id);
    renderKanban();
    return true;
  }

  const r = await fetch(`/api/tasks/${encodeURIComponent(id)}${tokenQs()}`, {
    method: 'DELETE',
  }).then((x) => x.json()).catch(() => null);

  if (r?.ok) {
    state.tasks = (state.tasks || []).filter((t) => t.id !== id);
    renderKanban();
    return true;
  }
  return false;
}

export async function copyAndOpenHandoff(task) {
  const prompt = task?.handoffPrompt || buildFallbackHandoff(task);
  const copied = await copyText(prompt);
  toast(tr(copied ? 'ui.activityPanel.kanban.handoffCopied' : 'ui.activityPanel.kanban.handoffCopyFailed'), 4200);
  openAntigravityUri();
}

export function renderMegazord() {
  const pill = $('megazord-pill');
  const textEl = $('megazord-text');
  if (!pill || !textEl) return;
  const mz = state.megazord;
  const projects = Array.isArray(mz?.projects) ? mz.projects : [];
  if (!mz?.active || !projects.length) {
    pill.hidden = true;
    return;
  }
  const top = projects[0];
  textEl.textContent = `${tr('ui.topBar.megazordLabel')} · ${top.project} (${top.count})`;
  const summary = projects
    .map((p) => {
      const rangers = Array.isArray(p.rangers) && p.rangers.length ? `: ${p.rangers.join(', ')}` : '';
      return `${p.project} (${p.count})${rangers}`;
    })
    .join(' · ');
  pill.title = tr('ui.activityPanel.kanban.megazordTitle', { projects: summary });
  pill.hidden = false;
}

export function syncWorkspaceOptions() {
  const select = $('kb-ws-select');
  if (!select) return;
  const currentVal = select.value;
  const seen = new Set();
  const options = [];
  for (const s of sessions.values()) {
    const dir = String(s?.cwd || s?.dir || '').trim();
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    options.push({ dir, label: s?.project || projectBase(dir) || dir });
  }
  options.sort((a, b) => a.label.localeCompare(b.label));

  const frag = document.createDocumentFragment();
  const def = el('option', null, tr('ui.activityPanel.kanban.workspaceAuto'));
  def.value = '';
  frag.append(def);
  for (const opt of options) {
    const o = el('option', null, opt.label);
    o.value = opt.dir;
    o.title = opt.dir;
    frag.append(o);
  }
  select.replaceChildren(frag);
  if (currentVal && seen.has(currentVal)) select.value = currentVal;
}

function buildCard(task, colIdx) {
  const card = el('article', 'kb-card');
  card.dataset.id = task.id;

  const top = el('div', 'kb-card-top');
  const dot = el('i', 'kb-dot');
  const rangerKey = String(task.ranger || 'blue').toLowerCase();
  dot.style.background = RANGER_COLORS[rangerKey] || RANGER_COLORS.blue;
  dot.title = rangerKey.toUpperCase();

  const title = el('span', 'kb-title', task.title || String(task.prompt || '').slice(0, 80) || task.id);
  const del = el('button', 'kb-del', '✕');
  del.type = 'button';
  del.title = tr('ui.activityPanel.kanban.delete');
  del.setAttribute('aria-label', tr('ui.activityPanel.kanban.delete'));
  del.addEventListener('click', () => void deleteTask(task.id));
  top.append(dot, title, del);

  const meta = el('div', 'kb-meta');
  const wsName = projectBase(task.workspace) || tr('ui.activityPanel.kanban.noWorkspace');
  const wsBadge = el('span', 'kb-pill', wsName);
  wsBadge.title = task.workspace || wsName;
  meta.append(wsBadge);

  const tierKey = TIER_KEYS.has(task.dispatchTier) ? task.dispatchTier : 'handoff';
  const tierBadge = el('span', `kb-pill kb-pill--tier-${tierKey}`, tr(`ui.activityPanel.kanban.tiers.${tierKey}`));
  meta.append(tierBadge);

  if (task.source === 'chat') {
    meta.append(el('span', 'kb-pill kb-pill--chat', tr('ui.activityPanel.kanban.sourceChat')));
  }

  card.append(top, meta);

  if (task.dispatchError) {
    card.append(el('p', 'kb-err', String(task.dispatchError).slice(0, 140)));
  }

  const acts = el('div', 'kb-acts');
  const prevBtn = el('button', 'kb-btn', '◀');
  prevBtn.type = 'button';
  prevBtn.disabled = colIdx <= 0;
  prevBtn.title = tr('ui.activityPanel.kanban.moveLeft');
  prevBtn.setAttribute('aria-label', tr('ui.activityPanel.kanban.moveLeft'));
  if (colIdx > 0) {
    prevBtn.addEventListener('click', () => void updateTask(task.id, { status: STATUSES[colIdx - 1] }));
  }

  const nextBtn = el('button', 'kb-btn', '▶');
  nextBtn.type = 'button';
  nextBtn.disabled = colIdx >= STATUSES.length - 1;
  nextBtn.title = tr('ui.activityPanel.kanban.moveRight');
  nextBtn.setAttribute('aria-label', tr('ui.activityPanel.kanban.moveRight'));
  if (colIdx < STATUSES.length - 1) {
    nextBtn.addEventListener('click', () => void updateTask(task.id, { status: STATUSES[colIdx + 1] }));
  }

  acts.append(prevBtn, nextBtn);

  if (!isDemoMode() && (task.status === 'queued' || task.status === 'attention')) {
    const retryBtn = el('button', 'kb-btn', '↻');
    retryBtn.type = 'button';
    retryBtn.title = tr('ui.activityPanel.kanban.dispatch');
    retryBtn.setAttribute('aria-label', tr('ui.activityPanel.kanban.dispatch'));
    retryBtn.addEventListener('click', () => void dispatchTask(task.id));
    acts.append(retryBtn);
  }

  if (tierKey === 'handoff' || task.status === 'queued') {
    const hoBtn = el('button', 'kb-btn kb-btn--handoff', tr('ui.activityPanel.kanban.handoff'));
    hoBtn.type = 'button';
    hoBtn.addEventListener('click', () => void copyAndOpenHandoff(task));
    acts.append(hoBtn);
  }

  card.append(acts);
  return card;
}

export function renderKanban() {
  const board = $('kb-board');
  const badge = $('kanban-count');
  const tasks = Array.isArray(state.tasks) ? state.tasks : [];

  if (badge) {
    const openCount = tasks.filter((t) => t.status !== 'done').length;
    badge.hidden = openCount === 0;
    badge.textContent = String(openCount);
  }

  syncWorkspaceOptions();
  if (!board) return;

  const grouped = Object.fromEntries(STATUSES.map((s) => [s, []]));
  for (const task of tasks) {
    const col = STATUSES.includes(task?.status) ? task.status : 'queued';
    grouped[col].push(task);
  }

  const frag = document.createDocumentFragment();
  STATUSES.forEach((status, idx) => {
    const col = el('section', 'kb-col');
    col.dataset.status = status;

    const head = el('div', 'kb-col-head');
    head.append(el('span', null, tr(`ui.activityPanel.kanban.cols.${status}`)), el('b', null, String(grouped[status].length)));
    col.append(head);

    const list = el('div', 'kb-cards');
    if (!grouped[status].length) {
      list.append(el('div', 'kb-col-empty', tr('ui.activityPanel.kanban.colEmpty')));
    } else {
      for (const task of grouped[status]) list.append(buildCard(task, idx));
    }
    col.append(list);
    frag.append(col);
  });

  board.replaceChildren(frag);
}

export function switchFeedTab(tab) {
  const isKanban = tab === 'kanban';
  const tabAct = $('tab-act');
  const tabKanban = $('tab-kanban');
  const actPane = $('act-pane');
  const kanbanPane = $('kanban-pane');

  if (tabAct) tabAct.setAttribute('aria-selected', String(!isKanban));
  if (tabKanban) tabKanban.setAttribute('aria-selected', String(isKanban));
  if (actPane) actPane.hidden = isKanban;
  if (kanbanPane) kanbanPane.hidden = !isKanban;

  if (isKanban) {
    renderKanban();
    if (!isDemoMode()) void loadTasks();
  }
}

export function setup() {
  if (!Array.isArray(state.tasks)) state.tasks = [];
  if (!state.megazord) state.megazord = { active: false, projects: [] };

  $('tab-act')?.addEventListener('click', () => switchFeedTab('act'));
  $('tab-kanban')?.addEventListener('click', () => switchFeedTab('kanban'));

  const form = $('kb-form');
  const promptEl = $('kb-prompt');
  const wsSelect = $('kb-ws-select');
  const wsCustom = $('kb-ws-custom');
  const rangerEl = $('kb-ranger');
  const submitBtn = $('kb-submit');

  form?.addEventListener('keydown', (e) => {
    e.stopPropagation();
  });
  promptEl?.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      form?.requestSubmit();
    }
  });
  wsCustom?.addEventListener('keydown', (e) => e.stopPropagation());
  wsSelect?.addEventListener('focus', syncWorkspaceOptions);
  wsSelect?.addEventListener('mousedown', syncWorkspaceOptions);

  let submitting = false;
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    const prompt = String(promptEl?.value || '').trim();
    if (!prompt) return;
    const workspace = String(wsCustom?.value || '').trim() || String(wsSelect?.value || '').trim();
    const ranger = String(rangerEl?.value || '').trim();

    submitting = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = tr('ui.activityPanel.kanban.submitting');
    }
    let r = null;
    try {
      r = await createTask({ prompt, workspace, ranger, source: 'web' });
    } finally {
      submitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = tr('ui.activityPanel.kanban.submit');
      }
    }

    if (r?.ok && r.task) {
      if (promptEl) promptEl.value = '';
      if (wsCustom) wsCustom.value = '';
      const tier = tr(`ui.activityPanel.kanban.tiers.${TIER_KEYS.has(r.task.dispatchTier) ? r.task.dispatchTier : 'handoff'}`);
      toast(tr('ui.activityPanel.kanban.created', {
        ranger: String(r.task.ranger || 'blue').toUpperCase(),
        tier,
        id: r.task.id,
      }));
    } else {
      toast(tr('ui.activityPanel.kanban.createFailed', { err: r?.error || 'unknown_error' }), 5000);
    }
  });

  renderKanban();
  renderMegazord();
}
