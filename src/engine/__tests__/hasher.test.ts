import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INITIAL_SEED,
  EMPTY_INPUT,
  cloneSimState,
  createCheckpointStore,
  createInitialState,
  fnv1a32,
  hashState,
  serializeCanonicalValue,
  serializeState,
  stepSimulation,
  type HashableState,
  type InputFrame,
  type SimState,
} from '../index';

function getCombatInput(tick: number): InputFrame {
  return {
    up: tick % 50 < 25,
    down: tick % 50 >= 25,
    left: tick % 40 >= 20,
    right: tick % 40 < 20,
    shoot: tick % 6 === 0,
  };
}

describe('PRD 1.2 — Per-Tick State Hasher & Checkpoint Store', () => {
  it('computes spec-compliant 32-bit FNV-1a 8-character lowercase hex hashes', () => {
    // Official IETF FNV-1a 32-bit test vectors
    expect(fnv1a32('')).toBe('811c9dc5');
    expect(fnv1a32('a')).toBe('e40c292c');
    expect(fnv1a32('foobar')).toBe('bf9cf968');

    const initialHash = hashState(createInitialState(DEFAULT_INITIAL_SEED));
    expect(initialHash).toMatch(/^[0-9a-f]{8}$/);
  });

  it('serializes and hashes p1, p2, bullets, and rngState deterministically regardless of key insertion order', () => {
    const base = stepSimulation(
      createInitialState(0x99887766),
      { ...EMPTY_INPUT, shoot: true, right: true },
    );

    // Construct an equivalent HashableState with reversed object key insertion order everywhere
    const scrambledKeyOrder: HashableState = {
      rngState: base.rngState,
      bullets: base.bullets.map((b) => ({
        vy: b.vy,
        vx: b.vx,
        y: b.y,
        x: b.x,
      })),
      p2: {
        cooldown: base.p2.cooldown,
        hp: base.p2.hp,
        vy: base.p2.vy,
        vx: base.p2.vx,
        y: base.p2.y,
        x: base.p2.x,
      },
      p1: {
        cooldown: base.p1.cooldown,
        hp: base.p1.hp,
        vy: base.p1.vy,
        vx: base.p1.vx,
        y: base.p1.y,
        x: base.p1.x,
      },
    };

    // Verify zero-allocation streaming hashState matches fnv1a32(serializeState(state)) bit-for-bit
    expect(hashState(base)).toBe(fnv1a32(serializeState(base)));
    expect(serializeState(scrambledKeyOrder)).toBe(serializeState(base));
    expect(hashState(scrambledKeyOrder)).toBe(hashState(base));

    // Also verify canonical arbitrary JSON serializer sorts keys deterministically
    expect(serializeCanonicalValue({ b: 2, a: [1, { z: true, m: -0 }] })).toBe(
      serializeCanonicalValue({ a: [1, { m: 0, z: true }], b: 2 }),
    );
  });

  it('produces a different hash when ANY numeric field changes by 0.0001', () => {
    const baseline = stepSimulation(
      createInitialState(0x1234abcd),
      { ...EMPTY_INPUT, shoot: true, down: true, right: true },
    );
    expect(baseline.bullets.length).toBeGreaterThan(0);

    const baselineHash = hashState(baseline);

    const mutators: Array<{ label: string; mutate: (s: SimState, delta: number) => void }> = [
      { label: 'p1.x', mutate: (s, d) => { s.p1.x += d; } },
      { label: 'p1.y', mutate: (s, d) => { s.p1.y += d; } },
      { label: 'p1.vx', mutate: (s, d) => { s.p1.vx += d; } },
      { label: 'p1.vy', mutate: (s, d) => { s.p1.vy += d; } },
      { label: 'p1.hp', mutate: (s, d) => { s.p1.hp += d; } },
      { label: 'p1.cooldown', mutate: (s, d) => { s.p1.cooldown += d; } },
      { label: 'p2.x', mutate: (s, d) => { s.p2.x += d; } },
      { label: 'p2.y', mutate: (s, d) => { s.p2.y += d; } },
      { label: 'p2.vx', mutate: (s, d) => { s.p2.vx += d; } },
      { label: 'p2.vy', mutate: (s, d) => { s.p2.vy += d; } },
      { label: 'p2.hp', mutate: (s, d) => { s.p2.hp += d; } },
      { label: 'p2.cooldown', mutate: (s, d) => { s.p2.cooldown += d; } },
      { label: 'bullets[0].x', mutate: (s, d) => { s.bullets[0].x += d; } },
      { label: 'bullets[0].y', mutate: (s, d) => { s.bullets[0].y += d; } },
      { label: 'bullets[0].vx', mutate: (s, d) => { s.bullets[0].vx += d; } },
      { label: 'bullets[0].vy', mutate: (s, d) => { s.bullets[0].vy += d; } },
      { label: 'rngState', mutate: (s, d) => { s.rngState += d; } },
    ];

    for (const { label, mutate } of mutators) {
      const plusCopy = cloneSimState(baseline);
      mutate(plusCopy, 0.0001);
      const plusHash = hashState(plusCopy);
      expect(plusHash, `Expected +0.0001 on ${label} to change hash`).not.toBe(baselineHash);

      const minusCopy = cloneSimState(baseline);
      mutate(minusCopy, -0.0001);
      const minusHash = hashState(minusCopy);
      expect(minusHash, `Expected -0.0001 on ${label} to change hash`).not.toBe(baselineHash);
      expect(minusHash, `Expected +0.0001 vs -0.0001 on ${label} to differ`).not.toBe(plusHash);
    }
  });

  it('hashes 300 active combat ticks in < 5ms', () => {
    const states: SimState[] = [];
    let current = createInitialState(DEFAULT_INITIAL_SEED);

    for (let t = 0; t < 300; t += 1) {
      current = stepSimulation(current, getCombatInput(t));
      states.push(current);
    }

    // Complete V8 JIT warm-up pass before benchmarking
    for (let i = 0; i < 300; i += 1) {
      hashState(states[i]);
    }

    const hashes: string[] = new Array<string>(300);
    let bestElapsedMs = Number.POSITIVE_INFINITY;

    // Sample 5 consecutive 300-tick runs to avoid OS thread preemption spikes from parallel test workers
    for (let sample = 0; sample < 5; sample += 1) {
      const startMs = performance.now();
      for (let i = 0; i < 300; i += 1) {
        hashes[i] = hashState(states[i]);
      }
      const elapsed = performance.now() - startMs;
      if (elapsed < bestElapsedMs) {
        bestElapsedMs = elapsed;
      }
    }

    expect(hashes).toHaveLength(300);
    expect(hashes[0]).toMatch(/^[0-9a-f]{8}$/);
    expect(bestElapsedMs).toBeLessThan(5);
  });

  it('stores checkpoints in frames[] for O(1) scrubbing and fast mid-stream re-simulation', () => {
    const store = createCheckpointStore();
    const inputs: InputFrame[] = [];

    let state = createInitialState(0x55aa55aa);
    store.record(state);

    for (let t = 0; t < 300; t += 1) {
      const input = getCombatInput(t);
      inputs.push(input);
      state = stepSimulation(state, input);
      store.record(state, input);
    }

    // 301 frames total: tick 0 + ticks 1..300
    expect(store.size).toBe(301);
    expect(store.frames).toHaveLength(301);
    expect(store.frames[0].tick).toBe(0);
    expect(store.frames[300].tick).toBe(300);

    // Instant O(1) scrubbing lookup & snapshot immutability protection
    const frame150 = store.getFrame(150);
    expect(frame150).toBeDefined();
    expect(frame150!.hash).toBe(hashState(frame150!.state));

    const originalTick300Hash = store.getHash(300);
    const snapshot200 = store.getStateSnapshot(200)!;
    snapshot200.p1.x = -9999;
    expect(store.getFrame(200)!.state.p1.x).not.toBe(-9999);

    // Re-simulate ticks 201..300 directly from checkpoint 200 without re-running ticks 0..200
    const tailInputs = inputs.slice(200);
    const resimulated = store.resimulateFrom(200, tailInputs, {});

    expect(resimulated).toHaveLength(100);
    expect(store.size).toBe(301);
    expect(store.getHash(300)).toBe(originalTick300Hash);

    // Re-simulate from checkpoint 200 with bugFlags.float = true and confirm divergence
    store.resimulateFrom(200, tailInputs, { float: true });
    expect(store.getHash(300)).not.toBe(originalTick300Hash);
  });
});
