// "Giao việc": giving Agent work from the group chat (server/tasks.mjs runs it on the Mac). A sheet over the chat: who
// it goes to (a conversation, carried on with its whole context as a branch of it, or a new conversation in a folder
// sessions have worked in), what to do (typed, or spoken: 🎤 in the office's language), photos (from the camera or the
// gallery, made smaller here before they go). From a phone only once the Mac allows it (the phone window).
import { el } from '../core/env.js';
import { icon } from './icons.js';
import { toast } from './activity.js';
import { avatar } from './chat-avatars.js';
import { dn, sessions } from '../people/workers.js';
import { chatSay, who } from './group-chat.js';
import { TOKEN } from '../net/live.js';
import { t as tr, locale } from '../../i18n/index.js';

const q = () => (TOKEN ? `?k=${encodeURIComponent(TOKEN)}` : '');
let sheet = null;

/* ---------- speaking instead of typing: the browser's speech recognition, in the office's language ---------- */
const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const canDictate = () => !!SR && window.isSecureContext;
/** 🎤 on a button: speak, and the words go into the field as they come; again to stop. -> stop() */
export function dictate(btn, field, onChange) {
  if (!canDictate()) { toast(tr('chat.task.noMic'), 6000); return null; }
  const rec = new SR(), start = field.value, sep = start && !/\s$/.test(start) ? ' ' : '';
  rec.lang = locale() === 'vi-VN' ? 'vi-VN' : 'en-US'; rec.interimResults = true; rec.continuous = true;
  let done = '';
  rec.onresult = (e) => {
    let live = '';
    for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) done += e.results[i][0].transcript; else live += e.results[i][0].transcript; }
    field.value = `${start}${sep}${done}${live}`.slice(0, 4000); onChange?.();
  };
  const end = () => { btn.classList.remove('is-rec'); btn.setAttribute('aria-pressed', 'false'); };
  rec.onend = end; rec.onerror = (e) => { end(); if (e.error === 'not-allowed') toast(tr('chat.task.micBlocked'), 6000); };
  try { rec.start(); } catch { end(); return null; }
  btn.classList.add('is-rec'); btn.setAttribute('aria-pressed', 'true');
  return () => { try { rec.stop(); } catch { /* stopped */ } end(); };
}

/* ---------- photos: made smaller here (1600 px, JPEG) so they go quickly over a phone's connection ---------- */
export async function shrink(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  let url = c.toDataURL('image/jpeg', 0.82);
  if (url.length > 480_000) url = c.toDataURL('image/jpeg', 0.6);   // (under what the group chat shows too)
  return url;
}

const dirOf = (s) => String(s?.cwd || s?.dir || '').trim();
const projectBase = (dir) => {
  const clean = String(dir || '').trim().replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || clean;
};

/** Opens the sheet inside the chat window; to: { id } / { sid } (a conversation) or { dir } (a folder) to start with; text. */
export async function openTaskSheet(host, { to = null, text = '' } = {}) {
  sheet?.remove();
  let stopMic = null;
  const liveSessions = [...sessions.values()]
    .filter(Boolean)
    .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0))
    .map((s) => {
      const id = s.id || s.sid;
      const sid = s.sid || s.id;
      const dir = dirOf(s);
      return { id, sid, dir, name: dn(s) || sid || id, project: s.project || projectBase(dir) || dir };
    });
  const seenDirs = new Set();
  const projects = [];
  for (const s of liveSessions) {
    if (!s.dir || seenDirs.has(s.dir)) continue;
    seenDirs.add(s.dir);
    projects.push({ dir: s.dir, name: s.project || s.dir });
  }
  sheet = el('div', 'zc-task'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', tr('chat.task.title'));
  const head = el('div', 'zc-task-head'), close = el('button', 'zc-ib'); close.type = 'button'; close.title = tr('chat.close'); close.append(icon('x'));
  close.addEventListener('click', () => { stopMic?.(); sheet.remove(); sheet = null; });
  head.append(el('b', null, `📋 ${tr('chat.task.title')}`), close);
  sheet.append(head);
  // who it goes to: active conversations, unique workspaces, or auto/empty workspace
  const matched = to?.id ? liveSessions.find((s) => s.id === to.id) : to?.sid ? liveSessions.find((s) => s.sid === to.sid) : null;
  let pick = matched ? { sid: matched.sid, dir: matched.dir } : to?.dir ? { dir: String(to.dir).trim() } : liveSessions[0] ? { sid: liveSessions[0].sid, dir: liveSessions[0].dir } : { dir: '' };
  const list = el('div', 'zc-task-list');
  const option = (key, label, sub, face, sel) => {
    const b = el('button', `zc-task-o${sel ? ' is-on' : ''}`); b.type = 'button';
    const t = el('span', 'zc-men-t'); t.append(el('b', null, label), el('small', null, sub)); b.append(face, t);
    b.addEventListener('click', () => { pick = key; for (const x of list.querySelectorAll('.zc-task-o')) x.classList.toggle('is-on', x === b); sync(); });
    return b;
  };
  if (liveSessions.length) list.append(el('small', 'zc-task-h', tr('chat.task.conversations')));
  for (const s of liveSessions) list.append(option({ sid: s.sid, dir: s.dir }, s.name, s.dir ? `📁 ${s.dir}` : tr('ui.activityPanel.kanban.workspaceAuto'), avatar({ ...(who(s.id) || {}), key: s.id, name: s.name }, 30), pick?.sid === s.sid));
  if (projects.length) list.append(el('small', 'zc-task-h', tr('chat.task.newIn')));
  for (const p of projects) { const f = el('span', 'zc-task-folder', '📁'); list.append(option({ dir: p.dir }, p.name, p.dir, f, pick?.dir === p.dir && !pick.sid)); }
  list.append(option({ dir: '' }, tr('ui.activityPanel.kanban.workspaceAuto'), tr('ui.activityPanel.kanban.noWorkspace'), el('span', 'zc-task-folder', '✨'), !pick?.sid && !pick?.dir));
  const wsInput = el('input', 'zc-more-in'); wsInput.type = 'text'; wsInput.placeholder = tr('ui.activityPanel.kanban.workspaceCustomPlaceholder');
  wsInput.addEventListener('keydown', (e) => e.stopPropagation());
  // what to do: typed or spoken, and photos
  const field = el('textarea', 'zc-task-in'); field.rows = 4; field.maxLength = 4000; field.placeholder = tr('chat.task.placeholder'); field.value = text;
  field.addEventListener('keydown', (e) => e.stopPropagation());
  const photos = [], thumbs = el('div', 'zc-task-thumbs');
  const drawThumbs = () => thumbs.replaceChildren(...photos.map((u, i) => { const t = el('span', 'zc-task-thumb'), img = el('img'), x = el('button', null, '✕'); img.src = u; x.type = 'button'; x.addEventListener('click', () => { photos.splice(i, 1); drawThumbs(); sync(); }); t.append(img, x); return t; }));
  const file = el('input'); file.type = 'file'; file.accept = 'image/*'; file.multiple = true; file.hidden = true;
  file.addEventListener('change', async () => { for (const f of [...file.files].slice(0, 4 - photos.length)) { try { photos.push(await shrink(f)); } catch { /* not an image it can read */ } } file.value = ''; drawThumbs(); sync(); });
  const mic = el('button', 'zc-task-tool'); mic.type = 'button'; mic.title = tr('chat.task.mic'); mic.append(icon('mic'), el('span', null, tr('chat.task.mic')));
  mic.addEventListener('click', () => { if (stopMic) { stopMic(); stopMic = null; } else stopMic = dictate(mic, field, sync); });
  const cam = el('button', 'zc-task-tool'); cam.type = 'button'; cam.title = tr('chat.task.photo'); cam.append(icon('image'), el('span', null, tr('chat.task.photo')));
  cam.addEventListener('click', () => file.click());
  const tools = el('div', 'zc-task-tools'); tools.append(mic, cam, file);
  const go = el('button', 'zc-task-go', tr('chat.task.send')); go.type = 'button';
  const sync = () => { go.disabled = !field.value.trim(); };
  field.addEventListener('input', sync);
  go.addEventListener('click', async () => {
    const prompt = field.value.trim();
    if (!prompt) return;
    const selectedDir = String(wsInput.value || '').trim() || String(pick?.dir || '').trim();
    stopMic?.(); stopMic = null; go.disabled = true; go.textContent = tr('chat.task.sending');
    let httpOk = false;
    let res = null;
    try {
      const resp = await fetch(`/api/tasks${q()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, workspace: selectedDir, source: 'chat' }),
      });
      httpOk = resp.ok;
      res = await resp.json().catch(() => null);
    } catch {
      httpOk = false;
      res = null;
    }
    if (httpOk && res?.ok) {
      const tk = res.task;
      if (tk) {
        const tierKey = tk.dispatchTier === 'local_api' || tk.dispatchTier === 'cli' ? tk.dispatchTier : 'handoff';
        const statusKey = ['queued', 'active', 'attention', 'done'].includes(tk.status) ? tk.status : 'queued';
        const tier = tr(`ui.activityPanel.kanban.tiers.${tierKey}`);
        const status = tr(`ui.activityPanel.kanban.cols.${statusKey}`);
        const ranger = String(tk.ranger || 'blue').toUpperCase();
        toast(tr('ui.activityPanel.kanban.created', { ranger, tier, id: tk.id }), 5000);
        chatSay('Alpha', tr('ui.activityPanel.kanban.chatConfirm', { id: tk.id, ranger, tier, status }));
      } else {
        toast(tr('chat.task.started'), 5000);
      }
      sheet.remove(); sheet = null;
      return;
    }
    const err = res?.error || res?.message || 'request_failed';
    toast(tr('ui.activityPanel.kanban.createFailed', { err }), 6000);
    go.textContent = tr('chat.task.send');
    sync();
  });
  sheet.append(list, wsInput, field, thumbs, tools, el('p', 'zc-task-note', tr('chat.task.note')), go);
  host.append(sheet);
  sync(); setTimeout(() => field.focus({ preventScroll: true }), 50);
}
