// Phone modal, notifications, the night switch.
import { state } from '../core/state.js';
import { needWorld } from '../core/world-boot.js';
import { $, el, replay, small } from '../core/env.js';
import { dn } from '../people/workers.js';
import { night, setNight } from '../world/room-update.js';
import { toast } from './activity.js';
import { closeSession, drM, drS, openSession } from './session-drawer.js';
import { closeMac } from './mac-drawer.js';
import { closePlace, plcState } from '../interact/place-cards.js';
import { popLook, togglePlan, togglePop } from './settings.js';
import { toggleThemePop } from './theme-switcher.js';
import { exitFp, fp } from '../interact/first-person.js';
import { closeTimeline } from '../replay/timeline.js';
import { t as tr } from '../../i18n/index.js';
import { pushOff, pushOn, pushState, pushTest } from './notify.js';

export let bellOn = false;
export function renderBell() { $('btn-bell').setAttribute('aria-pressed', String(bellOn)); }
export function notifyWait(s, e) {
  if (replay.on) return;
  if (!bellOn || document.visibilityState === 'visible' && document.hasFocus()) return;
  try { const n = new Notification(tr('topbar.waitTitle', { name: dn(s) }), { body: e.label || tr('topbar.waitBody'), tag: 'wait-' + s.id }); n.onclick = () => { window.focus(); openSession(s.id); n.close(); }; } catch { /* unsupported */ }
}

/* ---------- the phone window: home-LAN QR pairing and PIN configuration backed by GET /api/lan and POST /api/pin. ---------- */
const post = (url, body) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(async (r) => {
      const data = await r.json().catch(() => null);
      if (data && typeof data === 'object') return { ...data, status: r.status };
      return { ok: r.ok, status: r.status };
    })
    .catch(() => null);
function pinErrorText(r) {
  if (r?.locked || r?.status === 429) return tr('topbar.phone.lanPinLocked');
  if (r?.error === 'invalid_current_pin') return tr('topbar.phone.lanPinWrongCurrent');
  if (r?.error === 'weak_pin') return tr('topbar.phone.lanPinWeak');
  return r?.message || r?.error || tr('drawer.unreachable');
}
let lanInfo = null;
let lanLoading = false;
let lanError = false;
async function loadLan() {
  if (!state.isLocal) return null;
  lanLoading = true;
  lanError = false;
  try {
    const r = await fetch('/api/lan', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (r?.ok) {
      lanInfo = r;
      state.lanUrl = r.lanUrl || null;
      state.lanBase = r.lanUrl || null;
      state.hasPin = Boolean(r.hasPin);
    } else {
      lanError = true;
    }
  } catch {
    lanError = true;
  } finally {
    lanLoading = false;
  }
  return lanInfo;
}
function urlRow(url) {
  const row = el('div', 'pm-urlrow'), copy = el('button', 'btn btn--sm', tr('topbar.phone.copy')); copy.type = 'button';
  copy.addEventListener('click', () => navigator.clipboard?.writeText(url).then(() => toast(tr('topbar.phone.copied')), () => {}));
  row.append(el('b', 'url pm-url', url), copy);
  return row;
}
function isLoopbackHost(host) {
  const h = String(host || '').trim().toLowerCase();
  return !h || h === '127.0.0.1' || h === 'localhost' || h === '::1';
}
export function renderPhone() {
  const body = $('pm-body'); body.replaceChildren();
  if (!state.isLocal) { phoneSide(body); return; }
  const qr = (text) => { const box = el('div', 'qr'); try { new window.QRCode(box, { text, width: 132, height: 132 }); } catch { return el('span'); } return box; };
  const where = (code, shown, lead, foot) => { const row = el('div', 'pm-where'), info = el('div', 'pm-info'); info.append(el('p', 'muted', lead), urlRow(shown)); if (foot) info.append(el('p', 'muted pm-note', foot)); row.append(qr(code), info); return row; };

  const boundOpen = Boolean(lanInfo && !isLoopbackHost(lanInfo.host));
  const tabs = el('div', 'pm-tabs'); tabs.setAttribute('role', 'tablist');
  const homeTab = el('button', 'pm-tab is-sel'); homeTab.type = 'button'; homeTab.setAttribute('role', 'tab'); homeTab.setAttribute('aria-selected', 'true');
  homeTab.append(el('span', null, tr('topbar.phone.tabHome')), el('i', `pm-dot${boundOpen ? ' is-on' : ''}`, tr(boundOpen ? 'topbar.phone.lanStatusBound' : 'topbar.phone.lanStatusLocal')));
  const awayTab = el('button', 'pm-tab'); awayTab.type = 'button'; awayTab.setAttribute('role', 'tab'); awayTab.setAttribute('aria-selected', 'false'); awayTab.disabled = true; awayTab.title = tr('topbar.phone.lanUnavailable');
  awayTab.append(el('span', null, tr('topbar.phone.tabAway')), el('i', 'pm-dot', tr('topbar.phone.isOff')));
  tabs.append(homeTab, awayTab);

  const conn = el('div', 'pm-conn');
  body.append(tabs, conn);

  if (lanLoading && !lanInfo) {
    conn.append(el('p', 'muted pm-wait', tr('topbar.phone.lanLoading')));
  } else if (lanError && !lanInfo) {
    conn.append(el('p', 'pm-err', tr('topbar.phone.lanLoadError')));
  } else if (lanInfo) {
    const host = lanInfo.host || '127.0.0.1';
    if (isLoopbackHost(host)) {
      conn.append(el('p', 'pm-awake is-battery', tr('topbar.phone.lanLoopbackHint', { host })));
    } else {
      conn.append(el('p', 'pm-awake', tr('topbar.phone.lanBoundOpen', { host, port: lanInfo.port || '' })));
    }
    if (lanInfo.lanUrl) {
      conn.append(where(lanInfo.lanUrl, lanInfo.lanUrl, tr('topbar.phone.lanReady')));
      const extraUrls = Array.isArray(lanInfo.urls) ? lanInfo.urls.slice(1) : [];
      if (extraUrls.length) {
        conn.append(el('p', 'muted pm-note', tr('topbar.phone.lanOtherUrls')));
        for (const extraUrl of extraUrls) conn.append(urlRow(extraUrl));
      }
    } else {
      conn.append(el('p', 'muted pm-note', tr('topbar.phone.lanNoIp')));
    }
    if (lanError) {
      conn.append(el('p', 'pm-err', tr('topbar.phone.lanLoadError')));
    }
  } else {
    conn.append(el('p', 'muted pm-wait', tr('topbar.phone.lanLoading')));
  }

  const refresh = el('button', 'btn btn--sm', tr('topbar.phone.lanRefresh')); refresh.type = 'button';
  refresh.disabled = lanLoading;
  refresh.addEventListener('click', async () => {
    refresh.disabled = true;
    lanLoading = true;
    lanError = false;
    renderPhone();
    await loadLan();
    renderPhone();
  });
  conn.append(refresh);

  // PIN management: set or rotate a strong 6–10 digit PIN right from localhost via POST /api/pin.
  const hasPin = Boolean(lanInfo?.hasPin ?? state.hasPin);
  const pinBox = el('div', 'pm-pinbox');
  pinBox.append(el('p', hasPin ? 'pm-on' : 'pm-err', tr(hasPin ? 'topbar.phone.lanPinConfigured' : 'topbar.phone.lanPinUnset')));
  const form = el('form', 'pm-pin pm-setpin');
  const field = el('input', 'pm-pinin');
  const save = el('button', 'btn btn--sm btn--confirm', tr('topbar.phone.lanPinSave'));
  const err = el('p', 'pm-err');
  err.hidden = true;
  field.type = 'password';
  field.inputMode = 'numeric';
  field.maxLength = 10;
  field.autocomplete = 'new-password';
  field.placeholder = tr('topbar.phone.lanPinPlaceholder');
  field.setAttribute('aria-label', tr('topbar.phone.lanPinPlaceholder'));
  field.addEventListener('input', () => { field.value = field.value.replace(/\D/g, '').slice(0, 10); });
  field.addEventListener('keydown', (e) => e.stopPropagation());
  save.type = 'submit';
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    save.disabled = true;
    const r = await post('/api/pin', { pin: field.value });
    save.disabled = false;
    if (r?.ok) {
      field.value = '';
      if (lanInfo) lanInfo.hasPin = true;
      state.hasPin = true;
      toast(tr('topbar.phone.lanPinSaved'));
      renderPhone();
      return;
    }
    err.textContent = pinErrorText(r);
    err.hidden = false;
    field.focus();
  });
  form.append(field, save);
  pinBox.append(form, err, el('p', 'muted pm-note', tr('topbar.phone.pinNote')));
  body.append(pinBox);
}

// Notifications on this phone: one button (an iPhone asks only right after a tap), what went wrong if it didn't work,
// or how to get them (an iPhone: the office added to its home screen first)
export function notifyBox(body) {
  const box = el('div', 'pm-notify');
  body.append(el('h4', 'pm-h', tr('topbar.phone.notifyTitle')), box);
  const btn = (text, cls, fn) => { const b = el('button', `btn ${cls}`, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const draw = async (said = '') => {
    const st = await pushState();
    box.replaceChildren();
    if (st === 'install') {
      const ol = el('ol', 'pm-steps');
      for (const k of ['notifyStep1', 'notifyStep2', 'notifyStep3']) ol.append(el('li', null, tr(`topbar.phone.${k}`)));
      box.append(el('p', 'muted pm-note', tr('topbar.phone.notifyInstall')), ol);
      return;
    }
    if (st === 'none' || st === 'blocked') { box.append(el('p', 'pm-err', tr(st === 'none' ? 'topbar.phone.notifyNone' : 'topbar.phone.notifyBlocked'))); return; }
    if (st === 'on') {
      box.append(el('p', 'pm-on', tr('topbar.phone.notifyIsOn')));
      const row = el('div', 'pm-btns');
      row.append(btn(tr('topbar.phone.notifyTest'), 'btn--sm', async (e) => { e.target.disabled = true; toast(tr((await pushTest()) ? 'topbar.phone.notifySent' : 'topbar.phone.notifyFail')); e.target.disabled = false; }),
        btn(tr('topbar.phone.notifyOff'), 'btn--sm', async () => { await pushOff(); draw(); }));
      box.append(row);
      return;
    }
    box.append(el('p', 'muted pm-note', tr('topbar.phone.notifyDesc')));
    const on = btn(tr('topbar.phone.notifyOn'), 'btn--confirm pm-big', async () => {
      on.disabled = true; on.textContent = tr('topbar.phone.notifyAsking');
      const r = await pushOn();
      if (r.ok) { toast(tr('topbar.phone.notifyDone')); pushTest(); draw(); return; }
      draw(tr(r.why === 'denied' ? 'topbar.phone.notifyDenied' : 'topbar.phone.notifyWhy', { why: r.why, detail: r.detail || '' }));
    });
    box.append(on);
    if (said) box.append(el('p', 'pm-err', said));
  };
  draw();
}

// The same window on a phone: changing the PIN (with the one it has now), and what the Mac allows phones (switched there)
function phoneSide(body) {
  notifyBox(body);
  const form = el('form', 'pm-setpin pm-side'), now = el('input', 'pm-pinin'), next = el('input', 'pm-pinin'), err = el('p', 'pm-err');
  for (const [f, ph] of [[now, 'topbar.phone.pinCurrent'], [next, 'topbar.phone.pinNew']]) {
    f.inputMode = 'numeric'; f.maxLength = 10; f.autocomplete = 'off'; f.placeholder = tr(ph); f.setAttribute('aria-label', tr(ph));
    f.addEventListener('input', () => { f.value = f.value.replace(/\D/g, '').slice(0, 10); });
    f.addEventListener('keydown', (e) => e.stopPropagation());
  }
  now.type = 'password';
  const save = el('button', 'btn btn--sm btn--confirm', tr('topbar.phone.save')); save.type = 'submit'; err.hidden = true;
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); save.disabled = true;
    const r = await post('/api/pin', { current: now.value, pin: next.value }); save.disabled = false;
    if (r?.ok) { renderPhone(); toast(tr('topbar.phone.pinChanged')); return; }
    err.textContent = pinErrorText(r); err.hidden = false;
  });
  form.append(now, next, save);
  body.append(el('h4', 'pm-h', tr('topbar.phone.pinChangeTitle')), form, err, el('p', 'muted pm-note', tr('topbar.phone.pinPhoneNote')));
  // what the Mac allows: each on, or off with where to turn it on
  body.append(el('h4', 'pm-h', tr('topbar.phone.macAllows')));
  for (const [on, what] of [[state.phoneApprove, 'topbar.phone.approve'], [state.phoneTasks, 'topbar.phone.tasksSwitch']]) {
    body.append(el('p', `pm-allow${on ? ' is-on' : ''}`, tr(on ? 'topbar.phone.allowOn' : 'topbar.phone.allowOff', { what: tr(what) })));
  }
}

export function setup() {
  /* ---------- phone modal, bell, night, closing ---------- */
  state.lanUrl = null; state.lanBase = null; state.phonePin = null;
  for (const id of ['btn-phone', 'btn-phone-top']) $(id)?.addEventListener('click', async () => {
    $('phone-modal').hidden = false;
    if (state.isLocal) { lanLoading = true; lanError = false; }
    renderPhone();
    if (state.isLocal) { await loadLan(); renderPhone(); }
  });
  try { bellOn = localStorage.getItem('office-bell') === '1' && Notification.permission === 'granted'; } catch { /* storage blocked */ }
  $('btn-bell').addEventListener('click', async () => {
    if (!bellOn && Notification.permission !== 'granted') { const p = await Notification.requestPermission(); if (p !== 'granted') { toast(tr('topbar.bellBlocked')); return; } }
    bellOn = !bellOn; try { localStorage.setItem('office-bell', bellOn ? '1' : '0'); } catch { /* ignore */ }
    renderBell(); toast(tr(bellOn ? 'topbar.bellOn' : 'topbar.bellOff'));
  });
  $('btn-night').addEventListener('click', () => { needWorld(); state.nightManual = true; setNight(!night); });
  document.addEventListener('click', (ev) => {
    const c = ev.target.closest('[data-close]'); if (!c) return;
    if (c.closest('#dr-session')) closeSession(); else if (c.closest('#dr-mac')) closeMac(); else if (c.closest('#phone-modal')) $('phone-modal').hidden = true;
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (!$('tl').hidden) closeTimeline(); else if (plcState.id) closePlace(); else if (!popLook.hidden) togglePop(false); else if (!$('pop-plan').hidden) togglePlan(false); else if ($('pop-theme') && !$('pop-theme').hidden) { toggleThemePop(false); $('btn-theme')?.focus(); } else if (!$('phone-modal').hidden) $('phone-modal').hidden = true; else if (!drS.hidden) closeSession(); else if (!drM.hidden) closeMac(); else if (fp.on) exitFp();
  });
  $('feed-toggle').addEventListener('click', () => { if (!small.matches) return; const open = $('feed').classList.toggle('feed--open'); $('feed-toggle').setAttribute('aria-expanded', String(open)); });
}
