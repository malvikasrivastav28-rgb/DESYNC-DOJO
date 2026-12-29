import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_PARRY_INPUT,
  createAetherParrySession,
  createInitialAetherParryState,
  evaluateAetherParryOutcome,
  hashAetherParryState,
  stepAetherParry,
} from '../aetherParry';
import {
  SPRITE_DOJO_QUESTS,
  runSpriteQuestVerification,
} from '../../lib/dojoSpriteRunner';
import { DOJO_QUEST_TICK_COUNT } from '../../lib/dojoQuests';

describe('Aether Duel — Ronin vs. Kitsune Sentinel (60Hz Deterministic)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('produces identical hashes across 180 ticks for identical seed and inputs', () => {
    let a = createInitialAetherParryState(0x55aa11);
    let b = createInitialAetherParryState(0x55aa11);

    for (let t = 0; t < 180; t += 1) {
      const inp = {
        pointerX: null,
        pointerY: a.orb.y,
        left: false,
        right: t < 20,
        up: false,
        down: false,
        slash: t % 35 === 0,
        dash: t === 40,
      };
      a = stepAetherParry(a, inp, {});
      b = stepAetherParry(b, inp, {});
      expect(hashAetherParryState(a)).toBe(hashAetherParryState(b));
    }
  });

  it('supports Katana Parry Slash reflecting comet into Kitsune Sentinel HP + Shift Shadow Dash', () => {
    let s = createInitialAetherParryState(0x1234);
    const startX = s.player.x;

    // Trigger Shadow Dash
    s = stepAetherParry(s, { ...EMPTY_PARRY_INPUT, dash: true, right: true });
    expect(s.player.dashTicks).toBeGreaterThan(0);
    expect(s.player.x).toBeGreaterThan(startX);

    // Parry incoming comet and watch it hit Sentinel
    let parried = false;
    let damagedBoss = false;
    for (let t = 0; t < 180; t += 1) {
      const incoming = s.orb.vx < 0 && !s.orb.reflected && s.orb.x - s.player.x < 102;
      s = stepAetherParry(s, {
        ...EMPTY_PARRY_INPUT,
        pointerY: s.orb.y,
        slash: incoming,
      });
      if (s.parries > 0) parried = true;
      if (s.rival.hp < s.rival.maxHp) {
        damagedBoss = true;
        break;
      }
    }

    expect(parried).toBe(true);
    expect(damagedBoss).toBe(true);
  });

  it('distinguishes Wave 1 Green -> Wave 2 Yellow Lag Spike -> Wave 3 Red Float Drift', () => {
    const session = createAetherParrySession(0x777, true);
    let sawYellow = false;
    let sawRed = false;

    for (let t = 0; t < 1200; t += 1) {
      const c = session.getSnapshotAtTick(session.getLatestTick()).clientState;
      const incoming = c.orb.vx < 0 && !c.orb.reflected && c.orb.x - c.player.x < 104;
      const snap = session.step({
        ...EMPTY_PARRY_INPUT,
        pointerY: c.orb.y,
        slash: incoming && c.player.parryCooldown <= 0,
      });
      if (snap.classification.status === 'yellow') sawYellow = true;
      if (snap.classification.status === 'red' && snap.demoBanner?.includes('FLOAT DRIFT')) {
        sawRed = true;
        break;
      }
    }

    expect(sawYellow).toBe(true);
    expect(sawRed).toBe(true);
  });

  it('detects DESYNC ROBBERY when Client parries while Server takes a hit', () => {
    const server = createInitialAetherParryState(1);
    const client = createInitialAetherParryState(1);
    server.player.hearts = 2;
    server.orb.lastBounce = 'goal';
    client.player.hearts = 3;
    client.parries = 4;

    const outcome = evaluateAetherParryOutcome(server, client, [
      { tick: 44, status: 'red', serverHash: 'a', clientHash: 'b', diffs: [] },
    ]);
    expect(outcome?.kind).toBe('desync_robbery');
    expect(outcome?.clientVerdict).toContain('PARRIED');
    expect(outcome?.serverVerdict).toContain('HIT');
    expect(outcome?.fatalTick).toBe(44);
  });

  it('verifies all 3 real-sprite Dojo Quests (buggy starter splits comets, solution passes 150/150 Green in <15ms)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.94);

    // Warm up JIT
    runSpriteQuestVerification(
      SPRITE_DOJO_QUESTS[0].id,
      SPRITE_DOJO_QUESTS[0].solutionCode,
    );

    for (const q of SPRITE_DOJO_QUESTS) {
      const bad = runSpriteQuestVerification(q.id, q.starterCode);
      expect(bad.ok).toBe(true);
      expect(bad.passed).toBe(false);
      expect(bad.firstRedTick).not.toBeNull();

      let bestMs = Number.POSITIVE_INFINITY;
      let good = runSpriteQuestVerification(q.id, q.solutionCode);
      for (let i = 0; i < 3; i += 1) {
        const res = runSpriteQuestVerification(q.id, q.solutionCode);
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
