// Minimal Alpha HQ chat state engine (zero automatic lunch/tea/birthday/shop chatter).
const MAX = 200;
export const REACTIONS = ['❤️', '👍', '😆', '😮', '😭', '😡'];
const KINDS = new Set(['text', 'sys', 'work', 'loop', 'ci', 'deny']);

export function createChatEngine(ctx) {
  const st = { msgs: [], pinned: null, typing: [] };
  let seq = 0;
  const nid = () => `${ctx.now().toString(36)}${(seq++).toString(36)}`;
  const loaded = ctx.store?.load?.();
  if (loaded && Array.isArray(loaded.msgs)) st.msgs = loaded.msgs.slice(-MAX);
  const save = () => ctx.store?.save?.({ v: 1, msgs: st.msgs.slice(-MAX), pinned: st.pinned });
  const add = (m) => {
    const msg = { id: nid(), at: ctx.now(), reacts: {}, ...m };
    if (!KINDS.has(msg.kind)) msg.kind = 'text';
    st.msgs.push(msg);
    if (st.msgs.length > MAX) st.msgs.splice(0, st.msgs.length - MAX);
    save();
    ctx.emit?.('add', msg);
    return msg;
  };
  const say = (from, text) => {
    const clean = String(text || '').trim().slice(0, 2000);
    if (!clean) return null;
    return add({ from: String(from || 'alpha'), name: String(from || 'Alpha'), kind: 'text', text: clean });
  };
  const send = ({ text = '' } = {}) => {
    const clean = String(text || '').trim().slice(0, 2000);
    if (!clean) return null;
    return add({ from: 'me', name: ctx.tr ? ctx.tr('chat.you') : 'You', kind: 'text', text: clean });
  };
  return {
    state: st,
    byId: (id) => st.msgs.find((m) => m.id === id),
    say,
    send,
    system: (text) => add({ kind: 'sys', text: String(text || '') }),
    react() {},
    vote() {},
    rsvp() {},
    poll() {},
    recall() {},
    photo() {},
    onEvent() {},
    onLeft() {},
    onMoved() {},
    clock() {},
  };
}
