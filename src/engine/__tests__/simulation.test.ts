import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_INITIAL_SEED,
  EMPTY_INPUT,
  SIM_CONSTANTS,
  cloneSimState,
  createInitialState,
  createMulberry32,
  stepSimulation,
  type InputFrame,
  type SimState,
} from '../index';

/**
 * Generates a rich, deterministic 500-tick combat input sequence covering:
 * - Aimed shots aligned with the oscillating target bot
 * - Cardinal + diagonal movement & arena boundary clamping
 * - Sustained rapid-fire bursts to exercise cooldowns, PRNG spread, & collisions
 */
function getDeterministicInputForTick(tick: number): InputFrame {
  const phase = tick % 120;
  return {
    up: phase >= 20 && phase < 55,
    down: phase >= 65 && phase < 100,
    left: phase >= 40 && phase < 65,
    right: phase >= 0 && phase < 30,
    shoot: tick % 11 === 0 || (tick >= 100 && tick <= 160 && tick % 3 === 0),
  };
}

describe('PRD 1.1 — Fixed-Timestep 2D Simulation & Seeded RNG', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps Server and Client 100% identical across 500 ticks with bugFlags = {} and zero wall-clock calls', () => {
    // Prove Functional Requirement 1: stepSimulation never touches Date.now() or performance.now()
    vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('Forbidden Date.now() access inside deterministic simulation');
    });
    vi.spyOn(performance, 'now').mockImplementation(() => {
      throw new Error('Forbidden performance.now() access inside deterministic simulation');
    });

    let serverState = createInitialState(DEFAULT_INITIAL_SEED);
    let clientState = createInitialState(DEFAULT_INITIAL_SEED);

    let totalShotsSpawned = 0;
    let botTookDamage = false;

    for (let t = 0; t < 500; t += 1) {
      const input = getDeterministicInputForTick(t);
      const serverSnapshotBefore = cloneSimState(serverState);

      const nextServer = stepSimulation(serverState, input, {});
      const nextClient = stepSimulation(clientState, input, {});

      // Purity check: prevState was not mutated and shares no object references
      expect(serverState).toStrictEqual(serverSnapshotBefore);
      expect(nextServer).not.toBe(serverState);
      expect(nextServer.p1).not.toBe(serverState.p1);
      expect(nextServer.p2).not.toBe(serverState.p2);
      expect(nextServer.bullets).not.toBe(serverState.bullets);

      // Exact tick increment check
      expect(nextServer.tick).toBe(t + 1);
      expect(nextClient.tick).toBe(t + 1);

      // 100% bit-for-bit state equality between Server and Client at every single tick
      expect(nextClient).toStrictEqual(nextServer);

      if (nextServer.bullets.length > serverState.bullets.length) {
        totalShotsSpawned += 1;
      }
      if (nextServer.p2.hp < SIM_CONSTANTS.INITIAL_HP) {
        botTookDamage = true;
      }

      serverState = nextServer;
      clientState = nextClient;
    }

    // Confirm the 500-tick run genuinely exercised shooting, PRNG advancement, and bot hits
    expect(serverState.tick).toBe(500);
    expect(totalShotsSpawned).toBeGreaterThan(20);
    expect(botTookDamage).toBe(true);
    expect(serverState.rngState).not.toBe(DEFAULT_INITIAL_SEED);
  });

  it('produces reproducible divergence when bugFlags.float is enabled', () => {
    let server = createInitialState(0xabcdef01);
    let clientRunA = createInitialState(0xabcdef01);
    let clientRunB = createInitialState(0xabcdef01);

    let firstDivergentTick: number | null = null;

    for (let t = 0; t < 500; t += 1) {
      const input = getDeterministicInputForTick(t);
      server = stepSimulation(server, input, {});
      clientRunA = stepSimulation(clientRunA, input, { float: true });
      clientRunB = stepSimulation(clientRunB, input, { float: true });

      // Two runs with `{ float: true }` must diverge in the exact same deterministic way
      expect(clientRunA).toStrictEqual(clientRunB);

      if (firstDivergentTick === null && JSON.stringify(server) !== JSON.stringify(clientRunA)) {
        firstDivergentTick = server.tick;
      }
    }

    expect(firstDivergentTick).not.toBeNull();
    expect(firstDivergentTick!).toBeLessThanOrEqual(5);
    expect(clientRunA).not.toStrictEqual(server);
  });

  it('produces reproducible divergence when bugFlags.rng is enabled', () => {
    // Stub Math.random with a known non-Mulberry value to verify deterministic reproducibility of the test
    let fakeUnseededCounter = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => {
      fakeUnseededCounter = (fakeUnseededCounter + 1) % 10;
      return 0.05 * fakeUnseededCounter;
    });

    const shootInput: InputFrame = {
      ...EMPTY_INPUT,
      shoot: true,
    };

    const initial = createInitialState(0x13572468);
    const serverNext = stepSimulation(initial, shootInput, {});
    const clientNext = stepSimulation(initial, shootInput, { rng: true });

    // Server advanced Mulberry32 rngState; bugged Client left rngState untouched and used Math.random()
    expect(serverNext.rngState).not.toBe(initial.rngState);
    expect(clientNext.rngState).toBe(initial.rngState);
    expect(clientNext.bullets[0]).not.toStrictEqual(serverNext.bullets[0]);
    expect(clientNext).not.toStrictEqual(serverNext);
  });

  it('produces reproducible divergence when bugFlags.order is enabled (collision before bullet move)', () => {
    // Position player aligned vertically with stationary-ish / oscillating target bot so shots collide cleanly
    let server = createInitialState(0x42424242);
    let clientRunA = createInitialState(0x42424242);
    let clientRunB = createInitialState(0x42424242);

    let firstDivergentTick: number | null = null;

    for (let t = 0; t < 500; t += 1) {
      // Fire frequently while sweeping vertically to guarantee multiple target bot hits
      const input: InputFrame = {
        up: (t % 80) < 40,
        down: (t % 80) >= 40,
        left: false,
        right: false,
        shoot: true,
      };

      server = stepSimulation(server, input, {});
      clientRunA = stepSimulation(clientRunA, input, { order: true });
      clientRunB = stepSimulation(clientRunB, input, { order: true });

      // Reproducibility: both `{ order: true }` runs stay 100% identical to each other
      expect(clientRunA).toStrictEqual(clientRunB);

      if (firstDivergentTick === null && JSON.stringify(server) !== JSON.stringify(clientRunA)) {
        firstDivergentTick = server.tick;
      }
    }

    expect(firstDivergentTick).not.toBeNull();
    expect(clientRunA).not.toStrictEqual(server);
  });

  it('clamps p1 strictly within the 460x290 arena and oscillates p2 vertically', () => {
    let state = createInitialState(12345);

    // Push player hard into top-left corner for 150 ticks
    for (let t = 0; t < 150; t += 1) {
      state = stepSimulation(state, {
        up: true,
        left: true,
        down: false,
        right: false,
        shoot: false,
      });
    }

    expect(state.p1.x).toBe(SIM_CONSTANTS.PLAYER_RADIUS);
    expect(state.p1.y).toBe(SIM_CONSTANTS.PLAYER_RADIUS);
    expect(state.p1.vx).toBe(0);
    expect(state.p1.vy).toBe(0);

    // Push player hard into bottom-right corner for 200 ticks
    const observedBotYs = new Set<number>();
    let observedPositiveVy = false;
    let observedNegativeVy = false;

    for (let t = 0; t < 200; t += 1) {
      state = stepSimulation(state, {
        up: false,
        left: false,
        down: true,
        right: true,
        shoot: false,
      });
      observedBotYs.add(Math.round(state.p2.y));
      if (state.p2.vy > 0) observedPositiveVy = true;
      if (state.p2.vy < 0) observedNegativeVy = true;
    }

    expect(state.p1.x).toBe(SIM_CONSTANTS.ARENA_WIDTH - SIM_CONSTANTS.PLAYER_RADIUS);
    expect(state.p1.y).toBe(SIM_CONSTANTS.ARENA_HEIGHT - SIM_CONSTANTS.PLAYER_RADIUS);
    expect(observedBotYs.size).toBeGreaterThan(25);
    expect(observedPositiveVy).toBe(true);
    expect(observedNegativeVy).toBe(true);
  });

  it('supports customClientFn override for Dojo Mode while preserving prevState immutability', () => {
    const initial = createInitialState(999);
    const snapshot = cloneSimState(initial);

    const customNext = stepSimulation(
      initial,
      { ...EMPTY_INPUT, right: true, shoot: true },
      {},
      (state: SimState, input, { rng }) => {
        if (input.right) {
          state.p1.x += 12;
        }
        if (input.shoot) {
          const rand = rng.next();
          state.bullets.push({
            x: state.p1.x + 18,
            y: state.p1.y,
            vx: 10,
            vy: (rand - 0.5) * 0.2,
          });
        }
        return state;
      },
    );

    expect(initial).toStrictEqual(snapshot);
    expect(customNext.tick).toBe(1);
    expect(customNext.p1.x).toBe(initial.p1.x + 12);
    expect(customNext.bullets).toHaveLength(1);
    expect(customNext.rngState).not.toBe(initial.rngState);
  });

  it('generates deterministic, uniform [0, 1) values from Mulberry32 PRNG', () => {
    const rngA = createMulberry32(0xdeadbeef);
    const rngB = createMulberry32(0xdeadbeef);
    const rngC = createMulberry32(0xcafebabe);

    for (let i = 0; i < 200; i += 1) {
      const valA = rngA.next();
      const valB = rngB.next();
      expect(valA).toBe(valB);
      expect(valA).toBeGreaterThanOrEqual(0);
      expect(valA).toBeLessThan(1);
    }

    expect(rngA.getState()).toBe(rngB.getState());
    expect(rngC.next()).not.toBe(createMulberry32(0xdeadbeef).next());
  });
});
