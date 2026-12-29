// Clean Alpha HQ chat log wired to GET /api/chat and POST /api/chat (no automatic chatter polls).
import { state } from '../core/state.js';
import { replay } from '../core/env.js';
import { dn, npcs, sessions, workers } from '../people/workers.js';
import { sfx } from '../audio/sfx.js';
import { DEMO } from '../demo/demo.js';
import { TOKEN } from '../net/live.js';
import { REACTIONS } from '../../shared/chat-engine.js';
import { createTask } from './kanban.js';
import { t as tr } from '../../i18n/index.js';

export { REACTIONS };
export const chat = { msgs: [], pinned: null, unread: 0, open: false, typing: [] };
const views = new Set();
export const onChat = (fn) => views.add(fn);
const emit = (what, m) => { for (const fn of views) fn(what, m); };
export const byId = (id) => chat.msgs.find((m) => m.id === id);

const lookOf = (cfg) => cfg && { shirt: cfg.shirt, hair: cfg.hair, style: cfg.style, acc: cfg.acc ?? null, outfit: cfg.outfit, skin: cfg.skin };

function toUiMsg(m) {
  if (!m) return null;
  if (m.kind) return m;
  return {
    id: m.id,
    from: m.role === 'user' ? 'me' : '__director',
    name: m.sender || 'Alpha',
    kind: 'text',
    text: m.text || '',
    at: m.at || Date.now(),
    reacts: m.reacts || {},
  };
}

export function who(from) {
  if (from === 'me') return { key: 'me', name: tr('chat.boss'), look: null };
  if (from === '__director' || from === 'alpha' || from === 'Alpha') {
    const n = npcs.find((x) => x.id === '__director');
    return { key: '__director', name: 'Alpha', look: lookOf(n?.cfg), staff: true };
  }
  const s = sessions.get(from);
  if (!s) return null;
  return { key: from, name: dn(s), look: lookOf(workers.get(from)?.cfg) };
}

export function people(resting = false) {
  return [...sessions.values()]
    .filter((s) => (!state.world || (workers.has(s.id) && !workers.get(s.id).offstage)) && (!resting || s.status === 'rest'))
    .map((s) => s.id);
}

function applyAdd(raw) {
  const m = toUiMsg(raw);
  if (!m || chat.msgs.some((x) => x.id === m.id)) return;
  chat.msgs.push(m);
  if (chat.msgs.length > 200) chat.msgs.splice(0, chat.msgs.length - 200);
  if (!chat.open && m.kind !== 'sys' && m.from !== 'me') { chat.unread++; sfx?.play('chat'); }
  emit('add', m);
}

export function chatApply(d) {
  if (!d) return;
  if (d.message) { applyAdd(d.message); return; }
  if (d.op === 'add' && d.m) applyAdd(d.m);
  else if (d.op === 'all') emit('all');
}

export async function chatLoad() {
  if (DEMO) return;
  const r = await fetch(`/api/chat${TOKEN ? `?k=${encodeURIComponent(TOKEN)}` : ''}`).then((x) => x.json()).catch(() => null);
  if (!r) return;
  const list = Array.isArray(r.messages) ? r.messages : Array.isArray(r.msgs) ? r.msgs : [];
  chat.msgs = list.map(toUiMsg).filter(Boolean);
  chat.pinned = r.pinned || null;
  chat.typing = [];
  emit('all');
}

export async function chatSend(text) {
  const trimmed = String(text || '').trim().slice(0, 2000);
  if (!trimmed) return;
  const cmdMatch = /^(?:\/task|@alpha)(?:\s+|$)([\s\S]*)$/i.exec(trimmed);
  if (cmdMatch) {
    const prompt = cmdMatch[1].trim();
    applyAdd({ id: `cmd-${Date.now()}-${chat.msgs.length}`, sender: 'You', role: 'user', text: trimmed, at: Date.now() });
    if (!prompt) {
      chatSay('Alpha', tr('ui.activityPanel.kanban.chatUsage'));
      return;
    }
    const r = await createTask({ prompt, source: 'chat' });
    if (r?.ok && r.task) {
      const tk = r.task;
      const tierKey = tk.dispatchTier === 'local_api' || tk.dispatchTier === 'cli' ? tk.dispatchTier : 'handoff';
      const statusKey = ['queued', 'active', 'attention', 'done'].includes(tk.status) ? tk.status : 'queued';
      chatSay('Alpha', tr('ui.activityPanel.kanban.chatConfirm', {
        id: tk.id,
        ranger: String(tk.ranger || 'blue').toUpperCase(),
        tier: tr(`ui.activityPanel.kanban.tiers.${tierKey}`),
        status: tr(`ui.activityPanel.kanban.cols.${statusKey}`),
      }));
    } else {
      chatSay('Alpha', tr('ui.activityPanel.kanban.chatError', { err: r?.error || 'unknown_error' }));
    }
    return;
  }
  if (DEMO) {
    applyAdd({ id: `demo-${Date.now()}`, sender: 'You', role: 'user', text: trimmed, at: Date.now() });
    return;
  }
  const r = await fetch(`/api/chat${TOKEN ? `?k=${encodeURIComponent(TOKEN)}` : ''}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sender: 'You', role: 'user', text: trimmed }),
  }).then((x) => x.json()).catch(() => null);
  if (r?.message) applyAdd(r.message);
}

export function react() {}
export function vote() {}
export function rsvp() {}
export function recall() {}
export function chatPoll() {}
export function chatSendPhoto() {}
export function setOpen(on) { chat.open = on; if (on && chat.unread) { chat.unread = 0; emit('all'); } }
export function chatSay(from, text) {
  if (replay.on || !text) return;
  applyAdd({ id: `local-${Date.now()}-${chat.msgs.length}`, sender: String(from || 'Alpha'), role: 'agent', text: String(text), at: Date.now() });
}
export function chatEvent() {}
export function chatLeft() {}
export function chatMoved() {}
export function chatLife() {}
export function chatPhoto() { return null; }
export function chatAct() {}

export function setup() {
  if (!DEMO) void chatLoad();
}
