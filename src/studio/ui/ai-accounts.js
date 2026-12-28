// Antigravity Quota Pill controller powered by GET /api/quota and SSE { k: 'quota' }.
import { state } from '../core/state.js';
import { $, el, fmtAgo, hhmm, pad2 } from '../core/env.js';
import { lang as curLang, t as tr } from '../../i18n/index.js';

const level = (pct) => (pct >= 95 ? 'critical' : pct >= 80 ? 'warn' : 'normal');

function formatReset(ts) {
  if (!ts) return '';
  const d = new Date(ts), now = new Date(), time = hhmm(ts);
  if (d.toDateString() === now.toDateString()) return tr('mac.plan.at', { time });
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} ${time}`;
}

function renderQuotaRow(container, row) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(row.pct) || 0)));
  const m = el('span', 'hl-m');
  const bar = el('span', 'hl-bar');
  const fill = el('b', level(pct));
  fill.style.width = `${Math.max(pct ? 2 : 0, pct)}%`;
  bar.append(fill);
  m.append(el('span', null, row.label || row.key || 'Model'), bar, el('em', null, `${pct}%`));
  container.append(m);
  if (row.resetsAt) {
    container.append(el('small', 'plan-reset', tr('mac.plan.resets', { when: formatReset(row.resetsAt) })));
  }
}

export function renderAi() {
  const q = state.quota || null;
  const pill = $('btn-plan');
  const card = $('plan-card');
  const mini = $('plan-mini');
  const bar = $('plan-bar');
  const atEl = $('plan-at');
  const acctEl = $('plan-acct');
  const rowsEl = $('plan-rows');
  const emptyEl = $('plan-empty');
  const aiEl = $('plan-ai');
  if (aiEl) aiEl.hidden = true;
  if (!pill || !card || !rowsEl || !emptyEl) return;

  pill.hidden = false;
  const rows = Array.isArray(q?.rows) ? q.rows : [];
  const top = rows[0] || null;
  if (mini) {
    mini.textContent = top
      ? `${String(top.label || top.key).split(' ')[0]} ${Math.round(top.pct)}%`
      : q?.available === false ? 'Offline' : tr('ui.topBar.reading');
  }
  if (bar) bar.style.width = `${top ? Math.min(100, Math.max(2, Math.round(top.pct))) : 0}%`;
  pill.dataset.level = top ? level(top.pct) : 'normal';

  const tier = q?.account?.tierName || q?.account?.tier || '';
  if (acctEl) {
    acctEl.hidden = !tier && !q?.account?.email;
    acctEl.textContent = [tier, q?.account?.name || q?.account?.email].filter(Boolean).join(' · ');
  }
  if (atEl) {
    atEl.textContent = q?.updatedAt
      ? (Date.now() - q.updatedAt < 60e3 ? tr('mac.plan.justUpdated') : tr('time.ago', { time: fmtAgo((Date.now() - q.updatedAt) / 1000) }))
      : '';
  }
  card.classList.toggle('is-empty', rows.length === 0);
  if (!rows.length) {
    rowsEl.replaceChildren();
    emptyEl.textContent =
      q?.error || q?.available === false
        ? curLang() === 'vi'
          ? 'Chưa đọc được dữ liệu hạn mức Antigravity IDE trên máy này.'
          : 'Antigravity IDE quota database is not available on this machine.'
        : tr('ui.topBar.reading');
    return;
  }
  rowsEl.replaceChildren();
  for (const r of rows) renderQuotaRow(rowsEl, r);
}

export function setAi(quota) {
  state.quota = quota || null;
  renderAi();
}

export async function loadQuota() {
  try {
    const r = await fetch('/api/quota', { cache: 'no-store' });
    if (r.ok) setAi(await r.json());
  } catch { /* retry on next tick */ }
}

export function primaryLine() { return ['', 'off']; }
export function secondaryLine() { return ['', 'off']; }
export function agLine() {
  const top = state.quota?.rows?.[0];
  return top ? [`${top.label} ${Math.round(top.pct)}%`, level(top.pct)] : ['Offline', 'off'];
}
