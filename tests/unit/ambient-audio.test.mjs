import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AMBIENT_STORAGE_KEY,
  AMBIENT_VOL_KEY,
  AMBIENT_PROFILES,
  createAmbientEngine,
} from '../../src/studio/audio/ambient.js';
import { onSfxToggle, setup as setupSfx, sfx } from '../../src/studio/audio/sfx.js';
import { AMBIENT_SOUNDS } from '../../src/studio/themes/contract.js';

function makeMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, val) {
      store.set(key, String(val));
    },
    dump() {
      return Object.fromEntries(store.entries());
    },
  };
}

function makeAudioParam(initial = 0) {
  const events = [];
  let current = initial;
  return {
    get value() {
      return current;
    },
    set value(v) {
      current = v;
    },
    events,
    setValueAtTime(v, t) {
      current = v;
      events.push({ op: 'setValueAtTime', v, t });
    },
    linearRampToValueAtTime(v, t) {
      current = v;
      events.push({ op: 'linearRampToValueAtTime', v, t });
    },
    setTargetAtTime(v, t, tc) {
      current = v;
      events.push({ op: 'setTargetAtTime', v, t, tc });
    },
    cancelScheduledValues(t) {
      events.push({ op: 'cancelScheduledValues', t });
    },
  };
}

function makeFakeAudioContext({ initialState = 'running', resumeMode = 'sync-running' } = {}) {
  const nodes = {
    buffers: [],
    sources: [],
    oscillators: [],
    gains: [],
    filters: [],
  };
  const destination = { kind: 'destination' };

  const attachConnect = (node) => {
    node.connections = [];
    node.disconnected = false;
    node.disconnectCalls = 0;
    node.connect = (target) => {
      node.connections.push(target);
      return target;
    };
    node.disconnect = () => {
      node.disconnected = true;
      node.disconnectCalls += 1;
    };
    return node;
  };

  const ctx = {
    sampleRate: 48000,
    currentTime: 10,
    state: initialState,
    destination,
    nodes,
    resumeCalls: 0,
    resume() {
      ctx.resumeCalls += 1;
      if (resumeMode === 'sync-running') {
        ctx.state = 'running';
        return Promise.resolve();
      }
      if (resumeMode === 'async-running') {
        return Promise.resolve().then(() => {
          ctx.state = 'running';
        });
      }
      if (resumeMode === 'reject') {
        return Promise.reject(new Error('AudioContext resume blocked'));
      }
      return Promise.resolve();
    },
    createBuffer(channels, length, sampleRate) {
      const channelData = Array.from({ length: channels }, () => new Float32Array(length));
      const buf = {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData(ch) {
          return channelData[ch];
        },
      };
      nodes.buffers.push(buf);
      return buf;
    },
    createBufferSource() {
      const src = attachConnect({
        kind: 'bufferSource',
        buffer: null,
        loop: false,
        started: false,
        stopped: false,
        startCalls: 0,
        stopCalls: 0,
        start() {
          src.started = true;
          src.startCalls += 1;
        },
        stop() {
          src.stopped = true;
          src.stopCalls += 1;
        },
      });
      nodes.sources.push(src);
      return src;
    },
    createOscillator() {
      const osc = attachConnect({
        kind: 'oscillator',
        type: 'sine',
        frequency: makeAudioParam(440),
        started: false,
        stopped: false,
        startCalls: 0,
        stopCalls: 0,
        start() {
          osc.started = true;
          osc.startCalls += 1;
        },
        stop() {
          osc.stopped = true;
          osc.stopCalls += 1;
        },
      });
      nodes.oscillators.push(osc);
      return osc;
    },
    createGain() {
      const gain = attachConnect({
        kind: 'gain',
        gain: makeAudioParam(1),
      });
      nodes.gains.push(gain);
      return gain;
    },
    createBiquadFilter() {
      const filter = attachConnect({
        kind: 'biquadFilter',
        type: 'lowpass',
        frequency: makeAudioParam(350),
        Q: makeAudioParam(1),
        gain: makeAudioParam(0),
      });
      nodes.filters.push(filter);
      return filter;
    },
  };

  return ctx;
}

describe('Procedural Web Audio ambient engine', () => {
  test('exports constants, profile descriptors, and restores/clamps persisted state', () => {
    assert.equal(AMBIENT_STORAGE_KEY, 'sentai-ambient');
    assert.equal(AMBIENT_VOL_KEY, 'sentai-ambient-vol');
    for (const kind of AMBIENT_SOUNDS) {
      assert.ok(AMBIENT_PROFILES[kind], `missing AMBIENT_PROFILES.${kind}`);
    }

    const defaultEngine = createAmbientEngine({
      storage: makeMemoryStorage(),
      fadeMs: 0,
    });
    assert.equal(defaultEngine.on, true);
    assert.equal(defaultEngine.volume, 0.28);
    assert.equal(defaultEngine.sound, 'office');

    const restoredEngine = createAmbientEngine({
      storage: makeMemoryStorage({
        [AMBIENT_STORAGE_KEY]: 'off',
        [AMBIENT_VOL_KEY]: '0.62',
      }),
      fadeMs: 0,
    });
    assert.equal(restoredEngine.on, false);
    assert.equal(restoredEngine.volume, 0.62);

    const clampedHigh = createAmbientEngine({
      storage: makeMemoryStorage({ [AMBIENT_VOL_KEY]: '1.8' }),
      fadeMs: 0,
    });
    assert.equal(clampedHigh.volume, 1);

    const clampedLow = createAmbientEngine({
      storage: makeMemoryStorage({ [AMBIENT_VOL_KEY]: '-0.25' }),
      fadeMs: 0,
    });
    assert.equal(clampedLow.volume, 0);

    const badVol = createAmbientEngine({
      storage: makeMemoryStorage({ [AMBIENT_VOL_KEY]: 'not-a-number' }),
      fadeMs: 0,
    });
    assert.equal(badVol.volume, 0.28);

    const throwingStorage = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    };
    const safeEngine = createAmbientEngine({ storage: throwingStorage, fadeMs: 0 });
    assert.equal(safeEngine.on, true);
    assert.equal(safeEngine.volume, 0.28);
    assert.doesNotThrow(() => {
      safeEngine.setEnabled(false);
      safeEngine.setVolume(0.5);
    });
  });

  test('unlock + setSound builds each profile graph and stops/disconnects previous nodes on rapid switch', () => {
    const ctx = makeFakeAudioContext();
    const engine = createAmbientEngine({
      createContext: () => ctx,
      storage: makeMemoryStorage(),
      fadeMs: 0,
    });

    engine.unlock();
    assert.equal(engine.sound, 'office');
    assert.ok(ctx.nodes.sources.length >= 1);
    assert.ok(ctx.nodes.gains[0].connections.includes(ctx.destination));

    for (const kind of ['office', 'stream', 'wind', 'rain']) {
      engine.setSound(kind);
      assert.equal(engine.sound, kind);
    }

    // All buffer sources and oscillators created before the final 'rain' profile must be stopped & disconnected.
    const activeSources = ctx.nodes.sources.filter((s) => !s.stopped && !s.disconnected);
    const stoppedSources = ctx.nodes.sources.filter((s) => s.stopped && s.disconnected);
    assert.equal(activeSources.length, 1);
    assert.ok(stoppedSources.length >= 3);

    for (const osc of ctx.nodes.oscillators) {
      assert.equal(osc.stopped, true);
      assert.equal(osc.disconnected, true);
    }

    // Only a single reusable 2s noise buffer should be created for the AudioContext.
    assert.equal(ctx.nodes.buffers.length, 1);
    assert.equal(ctx.nodes.buffers[0].length, 48000 * 2);

    engine.dispose();
    for (const s of ctx.nodes.sources) {
      assert.equal(s.stopped, true);
      assert.equal(s.disconnected, true);
    }
  });

  test('setEnabled(false) and syncMaster(false) zero output gain, tear down sources, and restore cleanly without leaks', () => {
    const ctx = makeFakeAudioContext();
    const storage = makeMemoryStorage();
    const engine = createAmbientEngine({
      createContext: () => ctx,
      storage,
      fadeMs: 0,
    });

    engine.unlock();
    engine.setSound('stream');
    const masterGain = ctx.nodes.gains[0];
    assert.equal(masterGain.gain.value, 0.28);

    engine.setEnabled(false);
    assert.equal(engine.on, false);
    assert.equal(storage.getItem(AMBIENT_STORAGE_KEY), 'off');
    assert.equal(masterGain.gain.value, 0);
    assert.equal(ctx.nodes.sources.filter((s) => !s.stopped).length, 0);
    assert.equal(ctx.nodes.oscillators.filter((o) => !o.stopped).length, 0);

    // Re-enabling restores active soundscape without duplicate nodes.
    engine.setEnabled(true);
    assert.equal(engine.on, true);
    assert.equal(storage.getItem(AMBIENT_STORAGE_KEY), 'on');
    assert.equal(masterGain.gain.value, 0.28);
    assert.equal(ctx.nodes.sources.filter((s) => !s.stopped).length, 1);
    assert.equal(ctx.nodes.oscillators.filter((o) => !o.stopped).length, 1);

    // Calling setEnabled(true) again when already active must not leak duplicate nodes.
    const countBefore = ctx.nodes.sources.length;
    engine.setEnabled(true);
    assert.equal(ctx.nodes.sources.length, countBefore);

    // syncMaster(false) mutes and tears down without overwriting user's persisted ambient preference.
    engine.syncMaster(false);
    assert.equal(engine.on, true);
    assert.equal(storage.getItem(AMBIENT_STORAGE_KEY), 'on');
    assert.equal(masterGain.gain.value, 0);
    assert.equal(ctx.nodes.sources.filter((s) => !s.stopped).length, 0);

    // syncMaster(true) restores active soundscape.
    engine.syncMaster(true);
    assert.equal(masterGain.gain.value, 0.28);
    assert.equal(ctx.nodes.sources.filter((s) => !s.stopped).length, 1);

    engine.dispose();
  });

  test('unknown sound IDs fall back safely to office', () => {
    const ctx = makeFakeAudioContext();
    const engine = createAmbientEngine({
      createContext: () => ctx,
      storage: makeMemoryStorage(),
      fadeMs: 0,
    });

    engine.unlock();
    engine.setSound('rain');
    assert.equal(engine.sound, 'rain');

    engine.setSound('volcano');
    assert.equal(engine.sound, 'office');

    engine.setSound('wind');
    engine.setSound(null);
    assert.equal(engine.sound, 'office');

    engine.dispose();
  });

  test('handles throwing createContext and permanently suspended context without throwing', async () => {
    const throwingEngine = createAmbientEngine({
      createContext: () => {
        throw new Error('Web Audio disabled');
      },
      storage: makeMemoryStorage(),
      fadeMs: 0,
    });

    assert.doesNotThrow(() => {
      throwingEngine.unlock();
      throwingEngine.setSound('wind');
      throwingEngine.setVolume(0.4);
      throwingEngine.setEnabled(false);
      throwingEngine.setEnabled(true);
      throwingEngine.syncMaster(false);
      throwingEngine.dispose();
    });

    const stuckCtx = makeFakeAudioContext({
      initialState: 'suspended',
      resumeMode: 'reject',
    });
    const suspendedEngine = createAmbientEngine({
      createContext: () => stuckCtx,
      storage: makeMemoryStorage(),
      fadeMs: 0,
    });

    assert.doesNotThrow(() => {
      suspendedEngine.unlock();
      suspendedEngine.setSound('stream');
      suspendedEngine.setVolume(0.5);
      suspendedEngine.setEnabled(false);
      suspendedEngine.setEnabled(true);
      suspendedEngine.dispose();
    });
    assert.equal(stuckCtx.nodes.sources.length, 0);

    // Suspended context that resumes asynchronously starts playback cleanly once running.
    const asyncCtx = makeFakeAudioContext({
      initialState: 'suspended',
      resumeMode: 'async-running',
    });
    const asyncEngine = createAmbientEngine({
      createContext: () => asyncCtx,
      storage: makeMemoryStorage(),
      fadeMs: 0,
    });
    asyncEngine.unlock();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(asyncCtx.state, 'running');
    assert.equal(asyncCtx.nodes.sources.filter((s) => !s.stopped).length, 1);
    asyncEngine.dispose();
  });

  test('subscribe fires with { on, volume, sound } on state changes and returns unsubscribe', () => {
    const ctx = makeFakeAudioContext();
    const engine = createAmbientEngine({
      createContext: () => ctx,
      storage: makeMemoryStorage(),
      fadeMs: 0,
    });

    const seen = [];
    const unsub = engine.subscribe((snap) => {
      seen.push(snap);
    });

    engine.setSound('garden-invalid'); // stays 'office', no state change
    engine.setSound('stream');
    engine.setVolume(0.55);
    engine.setEnabled(false);
    unsub();
    engine.setSound('rain');
    engine.setEnabled(true);

    assert.deepEqual(seen, [
      { on: true, volume: 0.28, sound: 'stream' },
      { on: true, volume: 0.55, sound: 'stream' },
      { on: false, volume: 0.55, sound: 'stream' },
    ]);

    engine.dispose();
  });

  test('default fadeMs crossfades smoothly and dispose clears pending fade timers; isBlocked halts audio', () => {
    let blocked = false;
    const ctx = makeFakeAudioContext();
    const engine = createAmbientEngine({
      createContext: () => ctx,
      storage: makeMemoryStorage(),
      isBlocked: () => blocked,
    });

    engine.unlock();
    engine.setSound('stream');
    engine.setSound('wind');
    engine.setSound('rain');

    // Only one active source should remain for 'rain'; dispose cancels any pending fade timer cleanly.
    engine.dispose();
    for (const s of ctx.nodes.sources) {
      assert.equal(s.stopped, true);
      assert.equal(s.disconnected, true);
    }

    // Blocked engine does not start audio nodes when unlocked.
    blocked = true;
    const blockedCtx = makeFakeAudioContext();
    const blockedEngine = createAmbientEngine({
      createContext: () => blockedCtx,
      storage: makeMemoryStorage(),
      isBlocked: () => blocked,
      fadeMs: 0,
    });
    blockedEngine.unlock();
    assert.equal(blockedCtx.nodes.sources.length, 0);
    blockedEngine.dispose();
  });

  test('second unlock() while already running with same sound/volume does not reschedule linearRampToValueAtTime', () => {
    const ctx = makeFakeAudioContext();
    const engine = createAmbientEngine({
      createContext: () => ctx,
      storage: makeMemoryStorage(),
      fadeMs: 350,
    });

    engine.unlock();
    const masterGain = ctx.nodes.gains[0];
    const rampsAfterFirst = masterGain.gain.events.filter((e) => e.op === 'linearRampToValueAtTime').length;
    assert.equal(rampsAfterFirst, 1);

    engine.unlock();
    const rampsAfterSecond = masterGain.gain.events.filter((e) => e.op === 'linearRampToValueAtTime').length;
    assert.equal(rampsAfterSecond, 1);

    engine.dispose();
  });

  test('sfx.set(v) notifies onSfxToggle subscribers and supports unsubscribe', () => {
    const prevAdd = globalThis.addEventListener;
    globalThis.addEventListener = () => {};
    try {
      setupSfx();
      const events = [];
      const unsub = onSfxToggle((masterOn) => {
        events.push(masterOn);
      });
      sfx.set(false);
      sfx.set(true);
      unsub();
      sfx.set(false);
      assert.deepEqual(events, [false, true]);
    } finally {
      if (prevAdd === undefined) delete globalThis.addEventListener;
      else globalThis.addEventListener = prevAdd;
    }
  });
});
