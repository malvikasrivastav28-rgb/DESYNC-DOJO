import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_INPUT, type InputFrame } from '../../engine';
import {
  CHAOS_LAG_DELAY_TICKS,
  computeChaosLevel,
  createChaosSession,
  DEFAULT_CHAOS_HAZARDS,
} from '../chaosEngine';

function getPlayerInput(tick: number): InputFrame {
  return {
    up: tick % 40 < 20,
    down: tick % 40 >= 20,
    left: tick % 30 >= 15,
    right: tick % 30 < 15,
    shoot: tick % 9 === 0,
  };
}

describe('PRD 3.3 — Chaos Sandbox Engine, Hazard Switches & Callouts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stays 100% Green when playing with all hazard switches OFF', () => {
    const session = createChaosSession(0x12345678);
    expect(computeChaosLevel(session.getHazards()).percent).toBe(0);

    for (let t = 0; t < 120; t += 1) {
      session.step(getPlayerInput(t));
    }

    const timeline = session.getTimelineClassifications();
    expect(timeline.length).toBe(121);
    expect(timeline.every((f) => f.status === 'green')).toBe(true);
  });

  it('produces self-healing Yellow ticks (never Red) when Lag Spike is toggled ON', () => {
    const session = createChaosSession(0x87654321);
    const { callout } = session.toggleHazard('lag');

    expect(callout.severity).toBe('yellow');
    expect(callout.title).toContain('Lag Spike');
    expect(computeChaosLevel(session.getHazards())).toMatchObject({
      percent: 25,
      severity: 'yellow',
    });

    for (let t = 0; t < 40; t += 1) {
      session.step(getPlayerInput(t));
    }

    const duringLag = session.getTimelineClassifications();
    // Zero Red ticks ever during lag-only play
    expect(duringLag.some((f) => f.status === 'red')).toBe(false);

    const yellowFrames = duringLag.filter((f) => f.status === 'yellow');
    const greenFrames = duringLag.filter((f) => f.status === 'green');
    expect(yellowFrames).toHaveLength(CHAOS_LAG_DELAY_TICKS);
    expect(greenFrames.length).toBe(duringLag.length - CHAOS_LAG_DELAY_TICKS);

    // Turning Lag Spike back OFF heals the remaining Yellow window back to 100% Green
    const offResult = session.toggleHazard('lag');
    expect(offResult.callout.severity).toBe('green');
    const healed = session.getTimelineClassifications();
    expect(healed.every((f) => f.status === 'green')).toBe(true);
  });

  it('produces inspectable Red ticks and plain-English callouts for Bad Rounding, Unseeded RNG, and Wrong Order', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.91);

    // 1. Bad Rounding (`float`) — even with EMPTY_INPUT, auto-tracer shot triggers immediate Red drift
    const floatSession = createChaosSession(0x11112222);
    const floatToggle = floatSession.toggleHazard('float');
    expect(floatToggle.callout.severity).toBe('red');
    for (let t = 0; t < 6; t += 1) {
      floatSession.step(EMPTY_INPUT);
    }
    const floatRed = floatSession
      .getTimelineClassifications()
      .find((f) => f.status === 'red');
    expect(floatRed).toBeDefined();
    expect(floatRed!.diffs.some((d) => d.path.startsWith('bullets[0].'))).toBe(true);

    // Rewind inspection check + Reset Arena check
    const rewound = floatSession.getSnapshotAtTick(floatRed!.tick);
    expect(rewound.classification.status).toBe('red');
    expect(rewound.tick).toBe(floatRed!.tick);

    floatSession.setHazards({ ...DEFAULT_CHAOS_HAZARDS });
    const resetSnap = floatSession.resetArena();
    expect(resetSnap.tick).toBe(0);
    expect(
      floatSession.getTimelineClassifications().every((f) => f.status === 'green'),
    ).toBe(true);

    // 2. Unseeded RNG (`rng`)
    const rngSession = createChaosSession(0x33334444);
    const rngToggle = rngSession.toggleHazard('rng');
    expect(rngToggle.callout.severity).toBe('red');
    rngSession.step(EMPTY_INPUT);
    const rngRed = rngSession
      .getTimelineClassifications()
      .find((f) => f.status === 'red');
    expect(rngRed).toBeDefined();
    expect(rngRed!.diffs.some((d) => d.path === 'rngState')).toBe(true);

    // 3. Wrong Order (`order`)
    const orderSession = createChaosSession(0x42424242);
    const orderToggle = orderSession.toggleHazard('order');
    expect(orderToggle.callout.severity).toBe('red');
    for (let t = 0; t < 150; t += 1) {
      orderSession.step({
        up: t % 80 < 40,
        down: t % 80 >= 40,
        left: false,
        right: false,
        shoot: true,
      });
    }
    const orderRed = orderSession
      .getTimelineClassifications()
      .find((f) => f.status === 'red');
    expect(orderRed).toBeDefined();
    expect(orderRed!.diffs.length).toBeGreaterThan(0);

    // 4. Chaos Level scales up to 100% when all 4 injectors are active
    expect(
      computeChaosLevel({ lag: true, float: true, rng: true, order: true }).percent,
    ).toBe(100);
  });
});
