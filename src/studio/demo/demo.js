// Demo mode: fictional projects and a fictional Mac.
import { state } from '../core/state.js';
import { $, STATIC, officeNow, rand, replay } from '../core/env.js';
import { CHAIR_IDLE, chairs } from '../world/desks.js';
import { sessions, subs, workers } from '../people/workers.js';
import { chatAct, chatApply, chatLeft, chatLoad } from '../ui/group-chat.js';
import { setLiftService } from '../life/lift-service.js';
import { addFeed, queueFeed, queueUi, renderFeed, toast } from '../ui/activity.js';
import { closeSession, drM } from '../ui/session-drawer.js';
import { acctLogin, acctMoved, acctSwitched, limitWarned, liveWindows, loadMac, renderLimits, renderMac } from '../ui/mac-drawer.js';
import { renderAi, setAi } from '../ui/ai-accounts.js';
import { DEMO_TODOS, onTodos } from '../ui/whiteboard.js';
import { TOKEN, freeDesk, removeSession, setConn, upsertSession } from '../net/live.js';
import { onEvent } from '../life/incidents.js';
import { onPerm, perms, renderPerms, reportPresence } from '../ui/permissions.js';
import { renderPhone } from '../ui/topbar.js';
import { setMegazord, setTasks } from '../ui/kanban.js';
import { setTenure } from '../people/farewell.js';
import { setTheme } from '../world/backdrops/index.js';
import { THEME_STORAGE_KEY, safeLocalStorage } from '../themes/contract.js';
import { logLine } from './demo-log.js';
import { t as tr } from '../../i18n/index.js';

export let DEMO;
// The fictional projects. Paths, search terms and commands are the same in every language; what people write (prompts,
// a command's description, what needs approval) comes from the demo dictionary, read when the demo starts.
function demoProjects() {
  const d = (k) => tr(`demo.tasks.${k}`);
  return [
    { name: 'shop-api', dir: '~/projects/shop-api', tasks: [
      { prompt: d('cart.prompt'), steps: [['read', 'src/routes/cart.ts'], ['grep', 'paginate'], ['edit', 'src/routes/cart.ts'], ['test', d('cart.test'), 'fail', 'npm test'], ['edit', 'src/routes/cart.test.ts'], ['test', d('cart.retest'), 'ok', 'npm test']], wait: d('cart.wait') },
      { prompt: d('shipping.prompt'), steps: [['grep', 'shippingFee'], ['read', 'src/lib/shipping.ts'], ['edit', 'src/lib/shipping.ts'], ['test', d('shipping.test'), null, 'vitest']], deploy: 'v2.4.1' } ] },
    { name: 'landing-page', dir: '~/projects/landing-page', tasks: [
      { prompt: d('hero.prompt'), steps: [['read', 'app/page.tsx'], ['read', 'components/Hero.tsx'], ['edit', 'components/Hero.tsx'], ['write', 'components/HeroArt.tsx'], ['bash', d('hero.build')], ['fetch', 'dribbble.com']], sub: ['general-purpose', d('hero.sub')] },
      { prompt: d('images.prompt'), steps: [['glob', 'public/**/*.png'], ['bash', d('images.webp')], ['edit', 'next.config.ts'], ['bash', d('images.lighthouse')]] } ] },
    { name: 'data-pipeline', dir: '~/projects/data-pipeline', tasks: [
      { prompt: d('orders.prompt'), steps: [['read', 'etl/orders.py'], ['edit', 'etl/orders.py'], ['test', d('orders.pytest'), null, 'pytest'], ['web', 'pandas drop_duplicates subset']], sub: ['Explore', d('orders.sub')] },
      { prompt: d('schedule.prompt'), steps: [['read', 'airflow/dags/daily.py'], ['edit', 'airflow/dags/daily.py'], ['bash', d('schedule.check')]], wait: d('schedule.wait') } ] },
    { name: 'mobile-app', dir: '~/projects/mobile-app', tasks: [
      { prompt: d('login.prompt'), steps: [['read', 'src/screens/Login.tsx'], ['web', 'expo auth session google'], ['edit', 'src/screens/Login.tsx'], ['bash', d('login.typecheck')]] },
      { prompt: d('keyboard.prompt'), steps: [['grep', 'KeyboardAvoidingView'], ['edit', 'src/components/Form.tsx'], ['test', d('keyboard.uiTest'), null, 'playwright']] } ] },
    { name: 'docs-site', dir: '~/projects/docs-site', tasks: [
      { prompt: d('install.prompt'), steps: [['read', 'docs/intro.md'], ['write', 'docs/install.md'], ['bash', d('install.build')]], deploy: 'docs' } ] },
    { name: 'infra', dir: '~/projects/infra', tasks: [
      { prompt: d('staging.prompt'), steps: [['read', 'terraform/staging.tf'], ['edit', 'terraform/staging.tf'], ['bash', 'terraform plan']], wait: d('staging.wait') } ] },
  ];
}
let demoSeq = 0, demoReleases = 3;
export const demoLog = new Map(), demoTimers = new Set();   // (a timer leaves the set when it fires: the demo runs for days)
const demoLater = (fn, ms) => { const id = setTimeout(() => { demoTimers.delete(id); fn(); }, ms); demoTimers.add(id); };
function demoEmit(s, type, label = '', extra = {}) {
  const now = Date.now(), e = { id: ++demoSeq, ts: now, sess: s.id, name: s.name, type, label, ...extra };
  if (!extra.agent && !['wait', 'stop', 'substart', 'substop', 'deploy'].includes(type)) s.last = { type, label };
  s.lastAt = now;
  const k = { read: 'read', grep: 'read', glob: 'read', edit: 'edit', write: 'edit', bash: 'cmd', web: 'web', fetch: 'web' }[type];
  if (k && !extra.agent) s.counts[k] = (s.counts[k] || 0) + 1;
  if (s.usage && !extra.agent) { s.usage.ctx = Math.min(190000, s.usage.ctx + 1800 + Math.random() * 2600); }
  if (type === 'prompt') state.stats.prompts = (state.stats.prompts || 0) + 1;
  if (type === 'read' || type === 'grep' || type === 'glob') state.stats.read = (state.stats.read || 0) + 1;
  if (type === 'edit' || type === 'write') state.stats.edit = (state.stats.edit || 0) + 1;
  if (type === 'bash' || type === 'test') state.stats.cmd = (state.stats.cmd || 0) + 1;
  if (type === 'deploy') state.stats.deploy = (state.stats.deploy || 0) + 1;
  logLine(demoLog, extra.agent || s.id, type === 'prompt' ? { role: 'user', text: label, ts: now }
    : type === 'stop' ? { role: 'agent', text: demoReply(demoSeq % REPLY_KEYS.length), ts: now }
    : !['wait', 'substart', 'substop', 'testok', 'testfail', 'commit', 'push'].includes(type) ? { role: 'tool', type: type === 'test' ? 'bash' : type, label, ts: now } : null);
  upsertSession({ ...s, subs: s.subs.map((x) => ({ ...x })) });
  onEvent(e);
}
function demoRun(s, task, at = 0) {
  const later = (ms, fn) => demoLater(fn, ms);
  const step = () => rand(1500, 3200);
  let t = at;
  later(t, () => { s.status = 'work'; s.taskStart = Date.now(); s.lastPrompt = task.prompt; demoEmit(s, 'prompt', task.prompt); });
  task.steps.forEach(([type, label, outcome, runner], i) => {
    t += step();
    if (task.wait && i === Math.floor(task.steps.length / 2)) {
      later(t, () => { s.status = 'wait'; demoEmit(s, 'wait', task.wait); });
      t += rand(7000, 11000);
      later(t, () => { s.status = 'work'; demoEmit(s, 'bash', task.wait); });
      t += step();
    }
    if (task.sub && i === 1) {
      const id = `demo-sub-${++demoSeq}`, [kind, desc] = task.sub;
      later(t, () => { s.subs.push({ id, type: kind, desc, last: null, startedAt: Date.now(), steps: 0, model: 'gemini-2.5-flash' }); demoEmit(s, 'agent', kind, { desc }); demoEmit(s, 'substart', kind, { agent: id, quiet: false }); });
      for (const [k, l] of [['grep', 'useCart'], ['read', 'src/index.ts'], ['web', desc]]) {
        t += rand(1200, 2200);
        later(t, () => { const x = s.subs.find((y) => y.id === id); if (x) { x.last = { type: k, label: l }; x.steps++; } demoEmit(s, k, l, { agent: id, agentType: kind, quiet: true }); });
      }
      t += rand(1500, 2500);
      later(t, () => { s.subs = s.subs.filter((y) => y.id !== id); demoEmit(s, 'substop', kind, { agent: id }); });
    }
    if (type === 'test') {   // the run at the test board, then its result (mostly green; the first run of a new test red)
      later(t, () => demoEmit(s, 'test', label, { runner }));
      t += rand(3500, 6500);
      const ok = outcome ? outcome === 'ok' : Math.random() < 0.85, n = 12 + Math.floor(Math.random() * 30);   // (how many passed and failed, as a runner's summary says)
      later(t, () => demoEmit(s, ok ? 'testok' : 'testfail', runner, ok ? { pass: n, fail: 0 } : { pass: n - 1, fail: 1 }));
    } else later(t, () => demoEmit(s, type, label));
  });
  // most tasks end in a commit (a letter in the lobby's post box); every third one is pushed (the postman comes)
  if (Math.random() < 0.6) {
    t += step();
    later(t, () => {
      demoEmit(s, 'commit', task.prompt); s.commits = (s.commits || 0) + 1;
      if (s.commits % 3 === 0) later(rand(4000, 9000), () => demoEmit(s, 'push', 'main', { branch: 'main', repo: s.name }));
      if (s.commits % 6 === 0) later(rand(12000, 16000), () => demoEmit(s, 'release', `v1.${(demoReleases += 1)}.0`, { repo: s.name }));   // (a version tag now and then: the photo booth, people/photobooth.js)
    });
  }
  if (task.deploy) { t += step(); later(t, () => demoEmit(s, 'deploy', task.deploy)); }
  if (s.usage && s.usage.ctx > 150000) { t += step(); later(t, () => { demoEmit(s, 'compact', 'auto'); }); t += 4800; later(t, () => { s.usage.ctx = 42000; upsertSession({ ...s }); }); }
  t += step();
  later(t, () => { s.status = 'rest'; s.taskStart = 0; demoEmit(s, 'stop'); });
  return t;
}
function demoLoop(s, p, first) {
  let k = first ? 0 : Math.floor(Math.random() * p.tasks.length);
  // between tasks a short pause, now and then a long break: long enough to nap, fetch the lunch or pop out to the shop
  // (people/outings.js)
  const go = (delay) => { const task = p.tasks[k++ % p.tasks.length]; const end = demoRun(s, task, delay); demoLater(() => go(Math.random() < 0.22 ? rand(70000, 150000) : rand(6000, 16000)), end + 50); };
  go(first ? rand(300, 2500) : rand(4000, 14000));
}
const demoAuto = { hours: 0, last: null };
// the demo's battery, by the office clock: four hours a round, three and a third of them running down from full to
// 12% (the e-scooters in the street follow it: street-ev.js), then charging back up
function demoBattery() {
  const m = (officeNow().getTime() / 60000) % 240;
  return m < 200 ? { pct: Math.round(100 - m * 0.44), charging: false, ac: false } : { pct: Math.round(12 + (m - 200) * 2.2), charging: true, ac: true };
}
export function demoMac() {
  const GBb = 1024 ** 3, now = Math.round(Date.now() / 1000), list = [...sessions.values()];
  const owner = list.find((s) => s.desk >= 0 && s.name === 'landing-page') || list.find((s) => s.desk >= 0);
  const sessionsList = list.map((s, i) => ({ pid: 52000 + i, start: now - 3600 * (i + 1), name: s.name, dir: s.dir, busy: s.status !== 'rest', idle: s.status === 'rest' ? Math.round((Date.now() - s.lastAt) / 1000) + 3600 * i : 0, mem: (260 + i * 90) * 1024 ** 2, remote: i === 0,
    title: tr(`demo.mac.titles.${s.name}`), app: ['VS Code', 'Cursor', 'Terminal', 'VS Code', 'Antigravity IDE', 'Terminal'][i % 6], agents: s.subs?.length || 0, you: s === owner }));
  const dev = { pid: 41001, start: now - 2 * 86400 - 3 * 3600, label: 'next dev', ports: [3000], dir: '~/projects/landing-page', up: 2 * 86400 + 3 * 3600, cpu: 290, mem: 2.3 * GBb,
    owner: owner ? { sid: owner.id, name: owner.name, alive: true } : null };
  const lost = { pid: 41007, start: now - 9 * 3600, label: 'vite', ports: [5173], dir: '~/projects/old-prototype', up: 9 * 3600, cpu: 2, mem: 0.7 * GBb, owner: { sid: 'demo-gone', name: 'old-prototype', alive: false } };
  const M = (k) => tr(`demo.mac.${k}`);
  const fmtD = (sec) => tr('time.hourMin', { h: Math.floor(sec / 3600), m: Math.floor((sec % 3600) / 60) });
  const tips = [
    ...sessionsList.filter((c) => !c.busy && c.idle > 2700).map((c) => ({ id: `kill:${c.pid}`, action: 'kill', target: c.pid, start: c.start, gain: c.mem, level: 'mid',
      title: tr('server.sys.closeSession', { name: c.name }), detail: tr('server.sys.sessionDetail', { time: fmtD(c.idle), size: `${Math.round(c.mem / 1024 ** 2)} MB` }), verb: tr('common.close') })),
    { id: 'kill:41001', action: 'kill', target: 41001, start: dev.start, gain: dev.mem, level: 'high', title: M('devTitle'), detail: M('devDetail'), verb: M('stop') },
    { id: 'kill:41007', action: 'kill', target: 41007, start: lost.start, gain: lost.mem, level: 'high', title: M('lostTitle'), detail: M('lostDetail'), verb: M('stop') },
    { id: 'quit:Google Chrome', action: 'quit', target: 'Google Chrome', gain: 4.8 * GBb, level: 'mid', title: M('chromeTitle'), detail: M('chromeDetail'), verb: M('quit') },
  ];
  return { at: Date.now(), mem: { used: 12.6 * GBb, total: 16 * GBb, pressure: 'warn', swapUsed: 3.1 * GBb, swapTotal: 6 * GBb }, cpu: { percent: 42 + Math.round(Math.random() * 10), cores: 10, load: 4.2 },
    disk: { used: 301 * GBb, total: 460 * GBb, free: 159 * GBb }, tight: true, diskTight: false, devServers: [dev, lost], sessions: sessionsList, orphans: [],
    battery: demoBattery(),
    apps: [{ name: 'Google Chrome', mem: 4.8 * GBb, cpu: 31, count: 22, quit: true }, { name: 'Slack', mem: 1.2 * GBb, cpu: 3, count: 6, quit: true }, { name: 'Spotify', mem: 0.6 * GBb, cpu: 2, count: 5, quit: true }, { name: 'Antigravity', mem: 2.1 * GBb, cpu: 14, count: 6, quit: false }],
    ide: { name: 'Antigravity', mem: 2.1 * GBb, windows: 2, ui: { mem: 0.9 * GBb, n: 6 }, ts: { mem: 0, n: 0 }, ext: { mem: 0.6 * GBb, n: 2 }, other: 0.6 * GBb, chats: sessionsList.length, idleChats: sessionsList.filter((c) => !c.busy).length },
    held: 15.2 * GBb, rules: { sessionIdle: 2700, devIdle: 7200, pressure: 'warn' }, auto: demoAuto,
    trend: Array.from({ length: 31 }, (_, i) => ({ t: Date.now() - (30 - i) * 60e3, used: (11.4 + Math.sin(i / 4) * 0.5 + i * 0.04) * GBb, total: 16 * GBb, swap: (2.2 + i * 0.03) * GBb })),
    tips, cleanups: [{ id: 'next-cache', title: M('nextTitle'), detail: M('nextDetail'), size: 0.7 * GBb }, { id: 'npm-cache', title: M('npmTitle'), detail: M('npmDetail'), size: 0.3 * GBb }], cleanupsAt: Date.now() };
}
// Replies in the demo conversation: what Agent usually writes (lists, code, tables), so the reader can be judged.
// Agent's to-do lists, by project (the second project has none).
function demoChecklist(i) {
  const c = (k) => tr(`demo.checklist.${k}`);
  return [
    [{ text: c('cart.params'), status: 'done' }, { text: c('cart.lastPage'), status: 'doing' }, { text: c('cart.docs'), status: 'todo' }],
    null,
    [{ text: c('schedule.read'), status: 'done' }, { text: c('schedule.move'), status: 'done' }, { text: c('schedule.crontab'), status: 'todo' }, { text: c('schedule.trial'), status: 'todo' }],
  ][i] || null;
}
const REPLY_KEYS = ['cart', 'speed', 'schedule'];
const demoReply = (i) => tr(`demo.replies.${REPLY_KEYS[i]}`);
export function startDemo() {
  $('demo-chip').hidden = false;
  state.todos = DEMO_TODOS.map((t) => ({ ...t })); onTodos();
  state.stats = { prompts: 0, read: 0, edit: 0, cmd: 0, deploy: 0 };
  demoProjects().forEach((p, i) => {
    const s = { usage: { ctx: i === 0 ? 168000 : 38000 + i * 21000, ctxMax: 200000, model: 'gemini-2.5-pro', out: 0 }, id: `demo-${i}`, pid: 52000 + i, name: p.name, project: p.name, squad: { id: i % 3 === 0 ? 'dev' : i % 3 === 1 ? 'content' : 'support', label: i % 3 === 0 ? 'DEV' : i % 3 === 1 ? 'CONTENT' : 'SUPPORT' }, ranger: ['red', 'blue', 'yellow', 'green', 'pink'][i % 5], dir: p.dir, link: null, desk: i, status: 'rest', lastPrompt: '', taskStart: 0, counts: { read: 0, edit: 0, cmd: 0, web: 0 }, subs: [], doneSubs: [], last: null, lastAt: Date.now() - (i + 1) * 9 * 60e3, todos: demoChecklist(i) || [] };
    upsertSession(s, false);
    demoLoop(s, p, i < 4);
  });
  // the first project was continued from a long session: it opens with Agent's own summary
  const t0 = Date.now() - 50 * 60e3;
  demoLog.set('demo-0', [
    { role: 'summary', ts: t0, text: tr('demo.summary') },
    { role: 'user', ts: t0 + 60e3, text: tr('demo.chat.keepGoing') },
    { role: 'tool', type: 'read', label: 'cart.ts', ts: t0 + 70e3 }, { role: 'tool', type: 'grep', label: 'paginate', ts: t0 + 80e3 },
    { role: 'tool', type: 'edit', label: 'cart.ts', ts: t0 + 90e3 }, { role: 'tool', type: 'bash', label: tr('demo.tasks.cart.test'), ts: t0 + 100e3 },
    { role: 'agent', ts: t0 + 110e3, text: demoReply(0) },
    { role: 'note', ts: t0 + 130e3, text: tr('demo.chat.stopped') },
    { role: 'agent', ts: t0 + 150e3, text: demoReply(1) },
    { role: 'user', ts: t0 + 160e3, text: tr('demo.chat.schedule') },
    { role: 'agent', ts: t0 + 170e3, text: demoReply(2) },
  ]);
  state.connectedOnce = true; setConn(true); queueUi();
  const demoNow = Date.now();
  setTasks([
    {
      id: 'demo-t-1',
      title: tr('ui.activityPanel.kanban.demo.t1Title'),
      prompt: tr('ui.activityPanel.kanban.demo.t1Prompt'),
      workspace: '~/projects/shop-api',
      squad: { id: 'dev', label: 'DEV' },
      ranger: 'pink',
      source: 'chat',
      status: 'queued',
      createdAt: demoNow - 180e3,
      updatedAt: demoNow - 180e3,
      dispatchTier: 'handoff',
      handoffPrompt: tr('ui.activityPanel.kanban.demo.t1Handoff'),
      sid: null,
      dispatchError: null,
    },
    {
      id: 'demo-t-2',
      title: tr('ui.activityPanel.kanban.demo.t2Title'),
      prompt: tr('ui.activityPanel.kanban.demo.t2Prompt'),
      workspace: '~/projects/landing-page',
      squad: { id: 'dev', label: 'DEV' },
      ranger: 'blue',
      source: 'web',
      status: 'active',
      createdAt: demoNow - 600e3,
      updatedAt: demoNow - 90e3,
      dispatchTier: 'local_api',
      handoffPrompt: '',
      sid: 'demo-1',
      dispatchError: null,
    },
    {
      id: 'demo-t-3',
      title: tr('ui.activityPanel.kanban.demo.t3Title'),
      prompt: tr('ui.activityPanel.kanban.demo.t3Prompt'),
      workspace: '~/projects/infra',
      squad: { id: 'support', label: 'SUPPORT' },
      ranger: 'red',
      source: 'web',
      status: 'attention',
      createdAt: demoNow - 900e3,
      updatedAt: demoNow - 30e3,
      dispatchTier: 'cli',
      handoffPrompt: '',
      sid: 'demo-5',
      dispatchError: tr('ui.activityPanel.kanban.demo.t3Error'),
    },
    {
      id: 'demo-t-4',
      title: tr('ui.activityPanel.kanban.demo.t4Title'),
      prompt: tr('ui.activityPanel.kanban.demo.t4Prompt'),
      workspace: '~/projects/docs-site',
      squad: { id: 'content', label: 'CONTENT' },
      ranger: 'yellow',
      source: 'web',
      status: 'done',
      createdAt: demoNow - 3600e3,
      updatedAt: demoNow - 1200e3,
      dispatchTier: 'local_api',
      handoffPrompt: '',
      sid: 'demo-4',
      dispatchError: null,
    },
  ]);
  setMegazord({ active: true, projects: [{ project: 'shop-api', count: 3, rangers: ['red', 'blue', 'pink'] }] });
  // one scripted incident so the red alarm can be seen: three failing commands in a row
  demoLater(() => { const list = [...sessions.values()]; [0, 1, 2].forEach((k) => setTimeout(() => demoEmit(list[k % list.length], 'fail', tr('demo.incident')), k * 900)); }, 45000);
}
// One handler for the live stream and for replays. `quiet` (fast-forwarding a replay) places people without walking
// and fills the feed without bubbles or animations.
// a newer office than this page (it was updated and restarted): load it, once nothing typed would be lost
function reloadSoon() {
  const typing = () => document.activeElement?.matches?.('input, textarea') || [...document.querySelectorAll('textarea')].some((t) => t.value.trim());
  if (typing()) { setTimeout(reloadSoon, 5000); return; }
  location.reload();
}
export function applyMsg(d, quiet = false) {
  if (d.k === 'snap' || d.k === 'lang') {   // the office's language changed while this page was open: load it again in the new one
    if (d.lang && d.lang !== document.documentElement.lang && !new URLSearchParams(location.search).has('lang')) { location.reload(); return; }
    if (d.k === 'lang') return;
  }
  if (d.k === 'snap') {
    const rawSessions = d.sessions || [];
    const ids = new Set(rawSessions.map((s) => s.id || s.sid).filter(Boolean));
    for (const id of [...sessions.keys()]) if (!ids.has(id)) (quiet ? dropSessionNow : removeSession)(id);
    for (const s of rawSessions) upsertSession(s, false);
    state.feed = (d.feed || []).map((item) => {
      if (typeof item.id === 'number' && Number.isFinite(item.id)) demoSeq = Math.max(demoSeq, item.id);
      return {
        ...item,
        id: item.id || ++demoSeq,
        ts: item.ts || item.at || Date.now(),
        sess: item.sess || item.sid || '',
        type: item.type || 'info',
        label: item.label || '',
      };
    });
    state.stats = d.stats || {}; renderFeed();
    if ('tasks' in d) setTasks(d.tasks);
    if ('megazord' in d) setMegazord(d.megazord);
    if (d.theme) {
      if (d.local) {
        setTheme(d.theme, { apply: true, persist: false });
      } else {
        let hasStoredTheme = false;
        try {
          const raw = safeLocalStorage()?.getItem(THEME_STORAGE_KEY);
          hasStoredTheme = typeof raw === 'string' && raw.trim().length > 0;
        } catch {
          hasStoredTheme = false;
        }
        if (!hasStoredTheme) {
          setTheme(d.theme, { apply: true, persist: false, saveStorage: false });
        }
      }
    }
    if ('local' in d) {   // only the live snapshot carries these
      perms.clear(); for (const p of d.perms || []) perms.set(p.id, p); renderPerms(); reportPresence();
      if (!quiet) chatLoad();   // (the group chat as it is now: after a reconnect, what was missed)
      state.isLocal = !!d.local; state.lanUrl = d.lan || null; state.lanBase = d.lanBase || null; state.phonePin = d.pin || null; state.tsUrl = d.ts || null; state.tsHere = !!d.tsHere; state.phoneApprove = !!d.phoneApprove; state.phoneTasks = !!d.phoneTasks; state.lanFixed = !!d.lanFixed;
      if (d.build) { if (state.build && d.build !== state.build) reloadSoon(); else state.build = d.build; }   // (the office was updated: this page is an older one)
      state.todos = d.todos || []; onTodos();
      if (d.lift) setLiftService(d.lift);
      state.limits = d.limits || null; state.limitsNote = d.limitsNote || ''; for (const w of liveWindows()) if (w.pct >= 80) limitWarned.add(`${w.key}:${w.resetsAt}:${w.pct >= 95 ? 95 : 80}`); renderLimits();
      setAi(d.quota || d.ai);
      $('btn-phone').hidden = false; if ($('btn-phone-top')) $('btn-phone-top').hidden = !state.isLocal;
      $('btn-bell').hidden = !('Notification' in window) || !window.isSecureContext;
    }
    state.connectedOnce = true; queueUi();
  } else if (d.k === 'sess') { const s = d.session || d.s; if (s) upsertSession(s, !quiet); if (d.stats) state.stats = d.stats; }
  else if (d.k === 'sess_evict' || d.k === 'gone') { const id = d.sid || d.id; if (!quiet) chatLeft(sessions.get(id)); (quiet ? dropSessionNow : removeSession)(id); }
  else if (d.k === 'feed' && d.item) {
    if (typeof d.item.id === 'number' && Number.isFinite(d.item.id)) demoSeq = Math.max(demoSeq, d.item.id);
    if (!quiet) addFeed({ ...d.item, id: d.item.id || ++demoSeq, ts: d.item.ts || d.item.at || Date.now(), sess: d.item.sess || d.item.sid || '', type: d.item.type || 'info', label: d.item.label || '' });
  }
  else if (d.k === 'ev') {
    if (d.stats) state.stats = d.stats;
    const s = d.session || d.s; if (s) upsertSession(s, !quiet);
    if (d.e) { if (!quiet) onEvent(d.e); else if (!d.e.quiet && d.e.type !== 'start') addFeed(d.e); }
  }
  else if (d.k === 'stats') { state.stats = d.stats; if (d.s) upsertSession(d.s, !quiet); }
  else if (d.k === 'perm') onPerm(d.p);
  else if (d.k === 'permDone') { perms.delete(d.id); renderPerms(); }
  else if (d.k === 'todos') { state.todos = d.todos || []; onTodos(); }
  else if (d.k === 'tasks') setTasks(d.tasks);
  else if (d.k === 'megazord') setMegazord(d.megazord);
  else if (d.k === 'theme') { if (d.theme) setTheme(d.theme, { apply: true, persist: false, saveStorage: Boolean(state.isLocal) }); }
  else if (d.k === 'phone') { state.phoneApprove = !!d.approve; state.phoneTasks = !!d.tasks; for (const c of [...$('perm-stack').children]) c.remove(); renderPerms(); reportPresence(); if (!$('phone-modal').hidden) renderPhone(); }
  else if (d.k === 'acctlogin') acctLogin(d);
  else if (d.k === 'acctswitch') acctSwitched(d);
  else if (d.k === 'acctmove') { if (!quiet) acctMoved(d); }
  else if (d.k === 'chat') chatApply(d);
  else if (d.k === 'chatact') { if (!quiet) chatAct(d.what); }
  else if (d.k === 'quota') setAi(d.quota);
  else if (d.k === 'limits') { state.limits = d.limits || null; state.limitsNote = d.note || ''; renderLimits(); renderAi(); if (!drM.hidden) renderMac(); }
  else if (d.k === 'ai') setAi(d.ai);
  else if (d.k === 'sysauto') { if (!quiet) { toast(d.message, 8000); loadMac(); } }
  else if (d.k === 'tenure') setTenure(d);
  else if (d.k === 'vi') relabel(d.from, d.to);
}
// a translation that arrived after its event: swap the words in bubbles, the feed and the session list
function relabel(from, to) {
  if (!from || !to) return;
  for (const w of [...workers.values(), ...subs.values()]) if (w.lastSay?.text?.includes(from) && w.bubbleObj.visible) w.say(w.lastSay.type, w.lastSay.text.replace(from, to), w.lastSay.kind);
  for (const e of state.feed) { if (e.label === from) e.label = to; if (e.desc === from) e.desc = to; }
  for (const s of sessions.values()) for (const o of [s, ...(s.subs || [])]) { if (o.last?.label === from) o.last.label = to; if (o.desc === from) o.desc = to; }
  queueFeed(); queueUi();
}
export let liveES = null;
// Through the Cloudflare quick tunnel a stream's data is held back until it ends (quick tunnels don't do server-sent
// events): there the page asks instead, GET /api/live, which answers as soon as there is something new (the same messages)
const VIA_TUNNEL = /\.trycloudflare\.com$/.test(location.hostname);
function ask() {
  const stop = new AbortController();
  liveES = { close: () => stop.abort() };
  (async () => {
    let since = -1, fails = 0;
    while (!stop.signal.aborted) {
      if (document.hidden) await new Promise((ok) => document.addEventListener('visibilitychange', ok, { once: true }));   // (a phone in a pocket asks nothing)
      try {
        const r = await fetch(`/api/live?since=${since}`, { cache: 'no-store', signal: stop.signal });
        if (r.status === 401) { location.reload(); return; }   // (signed out: back to the PIN)
        const j = await r.json();
        fails = 0; setConn(true); since = j.seq;
        if (!replay.on) for (const d of j.msgs) applyMsg(d);
      } catch {
        if (stop.signal.aborted) return;
        setConn(false); await new Promise((ok) => setTimeout(ok, Math.min(15_000, 1000 * 2 ** fails++)));
      }
    }
  })();
}
export function connect() {
  if (VIA_TUNNEL) { ask(); return; }
  const es = new EventSource(`/stream${TOKEN ? `?k=${encodeURIComponent(TOKEN)}` : ''}`);
  liveES = es;
  es.onopen = () => setConn(true);
  es.onerror = () => setConn(false);
  es.onmessage = (m) => {
    if (replay.on) return;
    let d; try { d = JSON.parse(m.data); } catch { return; }
    applyMsg(d);
  };
}
export function dropSessionNow(id) {
  const s = sessions.get(id); sessions.delete(id); freeDesk(id);
  const w = workers.get(id);
  if (w) { workers.delete(id); for (const [aid, sw] of subs) if (sw.parent === w) { subs.delete(aid); sw.remove(); } w.remove(); }
  if (s && s.desk >= 0) chairs[s.desk].color.set(CHAIR_IDLE);
  if (state.selectedId === id) closeSession();
}

export function setup() {
  /* ---------- demo mode (?demo): fictional projects and a fictional Mac, so the office can be shown or screenshotted
     without any real sessions, paths or commands. Nothing is sent to the server and no action touches the machine. ---------- */
  DEMO = STATIC || new URLSearchParams(location.search).has('demo');
}
