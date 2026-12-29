// Procedural Web Audio API ambient soundscape engine (zero external audio files).
import { AMBIENT_SOUNDS, safeLocalStorage } from '../themes/contract.js';
import { sfx, onSfxToggle } from './sfx.js';
import { replay } from '../core/env.js';

export const AMBIENT_STORAGE_KEY = 'sentai-ambient';
export const AMBIENT_VOL_KEY = 'sentai-ambient-vol';

const DEFAULT_SOUND = 'office';
const DEFAULT_VOLUME = 0.28;
const DEFAULT_FADE_MS = 350;
const SOUND_SET = new Set(AMBIENT_SOUNDS);
const noiseBuffers = new WeakMap();

export const AMBIENT_PROFILES = Object.freeze({
  office: Object.freeze({
    id: 'office',
    description: 'Low-pass room air with subtle 110 Hz sine warmth',
    airCutoffHz: 260,
    airQ: 0.6,
    airGain: 0.45,
    warmthHz: 110,
    warmthGain: 0.015,
  }),
  stream: Object.freeze({
    id: 'stream',
    description: 'LFO-modulated water flow bandpass with trickle layer',
    flowHz: 820,
    flowQ: 1.4,
    flowGain: 0.48,
    lfoHz: 0.22,
    lfoDepthHz: 220,
    trickleHz: 1650,
    trickleQ: 1.8,
    trickleGain: 0.22,
  }),
  wind: Object.freeze({
    id: 'wind',
    description: 'Dual bandpass wind modulated by slow gust LFO',
    lowHz: 260,
    highHz: 540,
    Q: 2.2,
    lowGain: 0.36,
    highGain: 0.24,
    lfoHz: 0.11,
    lfoCutoffDepthHz: 110,
    lfoAmpDepth: 0.14,
  }),
  rain: Object.freeze({
    id: 'rain',
    description: 'High bandpass rain patter over low city rain wash',
    patterHz: 1800,
    patterQ: 0.7,
    patterGain: 0.4,
    washHz: 240,
    washQ: 0.7,
    washGain: 0.55,
  }),
});

function normalizeSound(kind) {
  if (typeof kind !== 'string') return DEFAULT_SOUND;
  const key = kind.trim().toLowerCase();
  return SOUND_SET.has(key) ? key : DEFAULT_SOUND;
}

function clampVolume(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.min(1, Math.max(0, num));
}

function readStorage(storage, key) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage, key, value) {
  if (!storage || typeof storage.setItem !== 'function') return;
  try {
    storage.setItem(key, String(value));
  } catch {
    // Storage access can throw in restricted contexts.
  }
}

function setParam(param, value, now) {
  if (!param) return;
  try { param.cancelScheduledValues?.(now); } catch { /* ignore */ }
  try { param.setValueAtTime?.(value, now); } catch { /* ignore */ }
  param.value = value;
}

function rampParam(param, value, now, fadeSec) {
  if (!param) return;
  try { param.cancelScheduledValues?.(now); } catch { /* ignore */ }
  if (fadeSec > 0 && typeof param.linearRampToValueAtTime === 'function') {
    try {
      param.setValueAtTime?.(Number.isFinite(param.value) ? param.value : 0, now);
      param.linearRampToValueAtTime(value, now + fadeSec);
      return;
    } catch { /* fall back to direct assignment */ }
  }
  if (fadeSec > 0 && typeof param.setTargetAtTime === 'function') {
    try {
      param.setTargetAtTime(value, now, Math.max(0.01, fadeSec / 3));
      return;
    } catch { /* fall back to direct assignment */ }
  }
  setParam(param, value, now);
}

function getNoiseBuffer(ctx) {
  const cached = noiseBuffers.get(ctx);
  if (cached) return cached;

  const sampleRate = Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const length = Math.max(1, Math.round(sampleRate * 2));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  // Smooth pink/brown-weighted noise so loops remain warm without harsh hiss.
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let brown = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    const pink = (b0 + b1 + b2 + white * 0.1848) * 0.12;
    brown = (brown + 0.04 * white) / 1.04;
    data[i] = Math.max(-1, Math.min(1, pink * 0.65 + brown * 0.85));
  }

  // Crossfade loop seam over ~10 ms for click-free looping.
  const seam = Math.min(Math.floor(length / 8), Math.floor(sampleRate * 0.01));
  for (let i = 0; i < seam; i++) {
    const t = i / seam;
    const tailIdx = length - seam + i;
    const blended = data[i] * t + data[tailIdx] * (1 - t);
    data[i] = blended;
  }

  noiseBuffers.set(ctx, buffer);
  return buffer;
}

function buildProfileGraph(ctx, kind) {
  const now = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
  const buffer = getNoiseBuffer(ctx);
  const sources = [];
  const nodes = [];
  let cleaned = false;

  const trackNode = (node) => {
    nodes.push(node);
    return node;
  };
  const makeGain = (val) => {
    const g = trackNode(ctx.createGain());
    setParam(g.gain, val, now);
    return g;
  };
  const makeFilter = (type, freq, q) => {
    const f = trackNode(ctx.createBiquadFilter());
    f.type = type;
    setParam(f.frequency, freq, now);
    setParam(f.Q, q, now);
    return f;
  };
  const makeNoise = () => {
    const src = trackNode(ctx.createBufferSource());
    src.buffer = buffer;
    src.loop = true;
    sources.push(src);
    return src;
  };
  const makeOsc = (type, freq) => {
    const osc = trackNode(ctx.createOscillator());
    osc.type = type;
    setParam(osc.frequency, freq, now);
    sources.push(osc);
    return osc;
  };

  const profileGain = makeGain(1);
  const noise = makeNoise();
  const cfg = AMBIENT_PROFILES[kind];

  if (kind === 'office') {
    const lp = makeFilter('lowpass', cfg.airCutoffHz, cfg.airQ);
    const airGain = makeGain(cfg.airGain);
    noise.connect(lp).connect(airGain).connect(profileGain);

    const warmthOsc = makeOsc('sine', cfg.warmthHz);
    const warmthGain = makeGain(cfg.warmthGain);
    warmthOsc.connect(warmthGain).connect(profileGain);
  } else if (kind === 'stream') {
    const flowBp = makeFilter('bandpass', cfg.flowHz, cfg.flowQ);
    const flowGain = makeGain(cfg.flowGain);
    noise.connect(flowBp).connect(flowGain).connect(profileGain);

    const lfo = makeOsc('sine', cfg.lfoHz);
    const lfoGain = makeGain(cfg.lfoDepthHz);
    lfo.connect(lfoGain).connect(flowBp.frequency);

    const trickleBp = makeFilter('bandpass', cfg.trickleHz, cfg.trickleQ);
    const trickleGain = makeGain(cfg.trickleGain);
    noise.connect(trickleBp).connect(trickleGain).connect(profileGain);
  } else if (kind === 'wind') {
    const lowBp = makeFilter('bandpass', cfg.lowHz, cfg.Q);
    const highBp = makeFilter('bandpass', cfg.highHz, cfg.Q);
    const lowGain = makeGain(cfg.lowGain);
    const highGain = makeGain(cfg.highGain);
    noise.connect(lowBp).connect(lowGain).connect(profileGain);
    noise.connect(highBp).connect(highGain).connect(profileGain);

    const lfo = makeOsc('sine', cfg.lfoHz);
    const cutoffGain = makeGain(cfg.lfoCutoffDepthHz);
    const ampGain = makeGain(cfg.lfoAmpDepth);
    lfo.connect(cutoffGain).connect(lowBp.frequency);
    cutoffGain.connect(highBp.frequency);
    lfo.connect(ampGain).connect(lowGain.gain);
    ampGain.connect(highGain.gain);
  } else {
    // 'rain'
    const patterBp = makeFilter('bandpass', cfg.patterHz, cfg.patterQ);
    const patterGain = makeGain(cfg.patterGain);
    noise.connect(patterBp).connect(patterGain).connect(profileGain);

    const washLp = makeFilter('lowpass', cfg.washHz, cfg.washQ);
    const washGain = makeGain(cfg.washGain);
    noise.connect(washLp).connect(washGain).connect(profileGain);
  }

  return {
    kind,
    gain: profileGain,
    start(t) {
      for (const src of sources) {
        try { src.start(t); } catch { /* ignore */ }
      }
    },
    stopAndDisconnect() {
      if (cleaned) return;
      cleaned = true;
      for (const src of sources) {
        try { src.stop(); } catch { /* ignore */ }
      }
      for (const node of nodes) {
        try { node.disconnect(); } catch { /* ignore */ }
      }
    },
  };
}

/**
 * Create a procedural Web Audio ambient soundscape controller.
 */
export function createAmbientEngine({
  createContext = null,
  storage = safeLocalStorage(),
  isMasterOn = null,
  isBlocked = null,
  fadeMs = DEFAULT_FADE_MS,
} = {}) {
  let on = readStorage(storage, AMBIENT_STORAGE_KEY) !== 'off';
  const storedVol = readStorage(storage, AMBIENT_VOL_KEY);
  const parsedVol = storedVol !== null && String(storedVol).trim() !== '' ? clampVolume(storedVol) : null;
  let volume = parsedVol !== null ? parsedVol : DEFAULT_VOLUME;
  let sound = DEFAULT_SOUND;
  let masterOn = typeof isMasterOn === 'function' ? Boolean(isMasterOn()) : true;

  const normalizedFadeMs = Number.isFinite(fadeMs) && fadeMs > 0 ? fadeMs : 0;
  const fadeSec = normalizedFadeMs / 1000;

  let ctx = null;
  let masterGain = null;
  let activeProfile = null;
  let lastAppliedGain = null;
  let disposed = false;
  const outgoing = new Set();
  const listeners = new Set();

  const snapshot = () => ({ on, volume, sound });

  const notify = () => {
    const snap = snapshot();
    for (const fn of listeners) {
      try { fn(snap); } catch { /* listener error */ }
    }
  };

  const shouldPlay = () => (
    !disposed &&
    on &&
    masterOn &&
    !(typeof isBlocked === 'function' && isBlocked())
  );

  const flushOutgoingEntry = (entry) => {
    if (!outgoing.has(entry)) return;
    outgoing.delete(entry);
    if (entry.timer !== null) clearTimeout(entry.timer);
    entry.profile.stopAndDisconnect();
  };

  const teardownProfile = (profile, immediate = false) => {
    if (!profile) return;
    if (immediate || normalizedFadeMs <= 0) {
      profile.stopAndDisconnect();
      return;
    }
    while (outgoing.size >= 1) {
      const oldest = outgoing.values().next().value;
      flushOutgoingEntry(oldest);
    }
    const now = Number.isFinite(ctx?.currentTime) ? ctx.currentTime : 0;
    rampParam(profile.gain.gain, 0, now, fadeSec);
    const entry = { profile, timer: null };
    entry.timer = setTimeout(() => {
      flushOutgoingEntry(entry);
    }, normalizedFadeMs);
    outgoing.add(entry);
  };

  const ensureMasterGain = () => {
    if (masterGain || !ctx) return masterGain;
    try {
      const g = ctx.createGain();
      const now = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
      const target = shouldPlay() ? volume : 0;
      setParam(g.gain, target, now);
      g.connect(ctx.destination);
      masterGain = g;
      lastAppliedGain = target;
    } catch {
      masterGain = null;
    }
    return masterGain;
  };

  const syncGraph = () => {
    if (disposed) return;
    const now = Number.isFinite(ctx?.currentTime) ? ctx.currentTime : 0;

    if (!shouldPlay()) {
      if (masterGain) {
        rampParam(masterGain.gain, 0, now, fadeSec);
        lastAppliedGain = 0;
      }
      if (activeProfile) {
        const prev = activeProfile;
        activeProfile = null;
        teardownProfile(prev);
      }
      return;
    }

    if (!ctx || ctx.state !== 'running') return;
    const out = ensureMasterGain();
    if (!out) return;

    rampParam(out.gain, volume, now, fadeSec);
    lastAppliedGain = volume;

    if (activeProfile && activeProfile.kind === sound) return;
    if (activeProfile) {
      const prev = activeProfile;
      activeProfile = null;
      teardownProfile(prev);
    }

    try {
      const next = buildProfileGraph(ctx, sound);
      if (fadeSec > 0) {
        setParam(next.gain.gain, 0, now);
        next.gain.connect(out);
        next.start(now);
        rampParam(next.gain.gain, 1, now, fadeSec);
      } else {
        setParam(next.gain.gain, 1, now);
        next.gain.connect(out);
        next.start(now);
      }
      activeProfile = next;
    } catch {
      activeProfile = null;
    }
  };

  const unlock = () => {
    if (disposed) return;
    if (!ctx && typeof createContext === 'function') {
      try {
        ctx = createContext() || null;
      } catch {
        ctx = null;
      }
    }
    if (!ctx) return;

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        const res = ctx.resume();
        if (res && typeof res.then === 'function') {
          res.then(() => {
            if (!disposed && ctx?.state === 'running') syncGraph();
          }).catch(() => {});
        }
      } catch {
        // Resume blocked; remain silent.
      }
    }

    if (ctx.state === 'running') {
      const playing = shouldPlay();
      if (!playing && !activeProfile && (!masterGain || lastAppliedGain === 0)) return;
      if (playing && activeProfile?.kind === sound && lastAppliedGain === volume) return;
      syncGraph();
    }
  };

  const setEnabled = (v) => {
    const next = Boolean(v);
    const changed = next !== on;
    on = next;
    writeStorage(storage, AMBIENT_STORAGE_KEY, on ? 'on' : 'off');
    syncGraph();
    if (changed) notify();
  };

  const setVolume = (v) => {
    const next = clampVolume(v);
    if (next === null) return;
    const changed = next !== volume;
    volume = next;
    writeStorage(storage, AMBIENT_VOL_KEY, volume);
    if (shouldPlay() && masterGain && ctx?.state === 'running') {
      const now = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
      rampParam(masterGain.gain, volume, now, fadeSec);
      lastAppliedGain = volume;
    }
    if (changed) notify();
  };

  const setSound = (kind) => {
    const next = normalizeSound(kind);
    const changed = next !== sound;
    sound = next;
    syncGraph();
    if (changed) notify();
  };

  const syncMaster = (nextMasterOn) => {
    masterOn = Boolean(nextMasterOn);
    syncGraph();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const entry of [...outgoing]) {
      flushOutgoingEntry(entry);
    }
    if (activeProfile) {
      activeProfile.stopAndDisconnect();
      activeProfile = null;
    }
    if (masterGain) {
      try { masterGain.disconnect(); } catch { /* ignore */ }
      masterGain = null;
      lastAppliedGain = null;
    }
    listeners.clear();
  };

  const subscribe = (fn) => {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  };

  return {
    get on() { return on; },
    get volume() { return volume; },
    get sound() { return sound; },
    setEnabled,
    setVolume,
    setSound,
    syncMaster,
    unlock,
    dispose,
    subscribe,
  };
}

export let ambient;

export function setup() {
  if (ambient) return ambient;
  ambient = createAmbientEngine({
    createContext: () => {
      const Ctx = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
      return Ctx ? new Ctx() : null;
    },
    storage: safeLocalStorage(),
    isMasterOn: () => (sfx ? sfx.on : true),
    isBlocked: () => Boolean(replay?.on),
  });

  const onGesture = () => { ambient?.unlock(); };
  if (typeof addEventListener === 'function') {
    addEventListener('pointerdown', onGesture, { passive: true });
    addEventListener('keydown', onGesture);
  }
  onSfxToggle((masterOn) => {
    ambient?.syncMaster(masterOn);
  });
  return ambient;
}
