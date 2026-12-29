import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_SKY_INPUT,
  SKY_SPRINT_CONSTANTS,
  createInitialSkySprintState,
  createSkySprintSession,
  evaluateSkySprintOutcome,
  hashSkySprintState,
  stepSkySprint,
} from '../skySprint';
import {
  SKY_SPRINT_QUESTS,
  runSkySprintQuestVerification,
} from '../../lib/skySprintDojoRunner';
import { DOJO_QUEST_TICK_COUNT } from '../../lib/dojoQuests';

describe('Sky Sprint — Deterministic 60Hz Endless Runner', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('produces identical state hashes across 180 ticks for identical seed and inputs', () => {
    let a = createInitialSkySprintState(0x99887766);
    let b = createInitialSkySprintState(0x99887766);

    for (let t = 0; t < 180; t += 1) {
      const input = {
        jump: t === 15 || t === 28 || t === 95,
        dash: t === 60,
      };
      a = stepSkySprint(a, input, {});
      b = stepSkySprint(b, input, {});
      expect(hashSkySprintState(a)).toBe(hashSkySprintState(b));
    }
  });

  it('supports Jump, Double-Jump ripple, Aether Dash i-frames, and Golden Orb combo multipliers', () => {
    let s = createInitialSkySprintState(0x1234, {
      spawnCooldown: 999,
      orbs: [
        { id: 1, x: SKY_SPRINT_CONSTANTS.PLAYER_X + 6, y: SKY_SPRINT_CONSTANTS.GROUND_Y - 16, collected: false },
        { id: 2, x: SKY_SPRINT_CONSTANTS.PLAYER_X + 12, y: SKY_SPRINT_CONSTANTS.GROUND_Y - 16, collected: false },
        { id: 3, x: SKY_SPRINT_CONSTANTS.PLAYER_X + 18, y: SKY_SPRINT_CONSTANTS.GROUND_Y - 16, collected: false },
      ],
    });

    // Collect 3 orbs -> combo ×2
    s = stepSkySprint(s, EMPTY_SKY_INPUT);
    expect(s.runner.comboCount).toBe(3);
    expect(s.runner.comboMultiplier).toBe(2);
    expect(s.runner.score).toBe(25 + 25 + 50);

    // Jump + release + Double-Jump
    s = stepSkySprint(s, { jump: true, dash: false });
    expect(s.runner.lastEvent).toBe('jump');
    expect(s.runner.jumpsLeft).toBe(1);
    s = stepSkySprint(s, EMPTY_SKY_INPUT);
    s = stepSkySprint(s, { jump: true, dash: false });
    expect(s.runner.lastEvent).toBe('double_jump');
    expect(s.runner.jumpRippleTicks).toBeGreaterThan(0);

    // Dash grants invulnerability frames
    s = stepSkySprint(s, { jump: false, dash: true });
    expect(s.runner.dashTicks).toBeGreaterThan(0);
    expect(s.runner.invulnTicks).toBeGreaterThan(0);
  });

  it('distinguishes Lag Spike (Yellow self-healing) from Float, RNG, and Order faults (Red)', () => {
    // 1. Lag Spike ONLY -> Yellow, ZERO Red ticks
    const lagSession = createSkySprintSession(0xabcd);
    lagSession.toggleHazard('lag');
    for (let i = 0; i < 20; i += 1) {
      lagSession.step({ jump: i === 4, dash: false });
    }
    const lagTl = lagSession.getTimeline();
    expect(lagTl.some((f) => f.status === 'yellow')).toBe(true);
    expect(lagTl.some((f) => f.status === 'red')).toBe(false);

    // 2. Float Drift -> Red on jump
    const floatSession = createSkySprintSession(0xabcd);
    floatSession.toggleHazard('float');
    for (let i = 0; i < 12; i += 1) {
      floatSession.step({ jump: i === 1, dash: false });
    }
    expect(floatSession.getTimeline().some((f) => f.status === 'red')).toBe(true);

    // 3. Bad RNG -> Red when obstacle spawns
    vi.spyOn(Math, 'random').mockReturnValue(0.95);
    const rngSession = createSkySprintSession(0xabcd);
    rngSession.toggleHazard('rng');
    for (let i = 0; i < 55; i += 1) {
      rngSession.step(EMPTY_SKY_INPUT);
    }
    expect(rngSession.getTimeline().some((f) => f.status === 'red')).toBe(true);
  });

  it('triggers Run Cleared, Run Over, and Desync Robbery endings cleanly', () => {
    const alive = createInitialSkySprintState(1, { score: 1050, hearts: 2 });
    const cleared = evaluateSkySprintOutcome(alive, alive, []);
    expect(cleared?.kind).toBe('cleared');

    const dead = createInitialSkySprintState(1, { hearts: 0 });
    dead.runner.alive = false;
    const runOver = evaluateSkySprintOutcome(dead, dead, []);
    expect(runOver?.kind).toBe('run_over');

    const robbery = evaluateSkySprintOutcome(dead, alive, [
      { tick: 42, status: 'red', serverHash: 'a', clientHash: 'b', diffs: [] },
    ]);
    expect(robbery?.kind).toBe('desync_robbery');
    expect(robbery?.fatalTick).toBe(42);
    expect(robbery?.detail).toContain('Tick #42');
  });

  it('verifies all 3 Sky Sprint Dojo Quests (buggy starter fails Red, solution passes 150/150 Green in <15ms)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.93);

    // Warm up JIT
    runSkySprintQuestVerification(
      SKY_SPRINT_QUESTS[0].id,
      SKY_SPRINT_QUESTS[0].solutionCode,
    );

    for (const q of SKY_SPRINT_QUESTS) {
      const bad = runSkySprintQuestVerification(q.id, q.starterCode);
      expect(bad.ok).toBe(true);
      expect(bad.passed).toBe(false);
      expect(bad.firstRedTick).not.toBeNull();
      expect(bad.peakVisualTick).toBeGreaterThan(1);

      let bestMs = Number.POSITIVE_INFINITY;
      let good = runSkySprintQuestVerification(q.id, q.solutionCode);
      for (let i = 0; i < 3; i += 1) {
        const res = runSkySprintQuestVerification(q.id, q.solutionCode);
        if (res.elapsedMs < bestMs) {
          bestMs = res.elapsedMs;
          good = res;
        }
      }
      expect(good.ok).toBe(true);
      expect(good.passed).toBe(true);
      expect(good.greenTickCount).toBe(DOJO_QUEST_TICK_COUNT);
      expect(good.firstRedTick).toBeNull();
      expect(bestMs).toBeLessThan(15);
    }
  });
});
