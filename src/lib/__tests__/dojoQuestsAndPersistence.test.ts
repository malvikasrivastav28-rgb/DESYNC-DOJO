import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DOJO_QUEST_TICK_COUNT,
  DOJO_QUESTS,
  runDojoQuestVerification,
} from '../dojoQuests';
import {
  persistQuestCompletion,
  type MissionProgressRow,
  type SupabasePersistenceAdapter,
  type UserStatsRow,
} from '../dojoPersistence';

describe('PRD 3.2 — Dojo Quests, <15ms Sandboxed Verifier & Supabase Persistence', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Acceptance Criterion: fixing the buggy line in each of the 3 quests turns all 150 ticks Green in < 15ms', () => {
    // Deterministically stub Math.random so Quest 2 starterCode cannot accidentally collide with Mulberry32
    vi.spyOn(Math, 'random').mockReturnValue(0.97);

    // Warm up verifier JIT once
    runDojoQuestVerification(DOJO_QUESTS[0].id, DOJO_QUESTS[0].solutionCode);

    for (const quest of DOJO_QUESTS) {
      // 1. Pre-filled buggy starterCode diverges Red
      const buggyResult = runDojoQuestVerification(quest.id, quest.starterCode);
      expect(buggyResult.ok).toBe(true);
      expect(buggyResult.passed).toBe(false);
      expect(buggyResult.firstRedTick).not.toBeNull();
      expect(buggyResult.greenTickCount).toBeLessThan(DOJO_QUEST_TICK_COUNT);

      // 2. Fixed solutionCode turns all 150 ticks Green in < 15ms
      let bestElapsedMs = Number.POSITIVE_INFINITY;
      let solvedResult = runDojoQuestVerification(quest.id, quest.solutionCode);
      for (let sample = 0; sample < 3; sample += 1) {
        const res = runDojoQuestVerification(quest.id, quest.solutionCode);
        if (res.elapsedMs < bestElapsedMs) {
          bestElapsedMs = res.elapsedMs;
          solvedResult = res;
        }
      }

      expect(solvedResult.ok).toBe(true);
      expect(solvedResult.passed).toBe(true);
      expect(solvedResult.firstRedTick).toBeNull();
      expect(solvedResult.greenTickCount).toBe(DOJO_QUEST_TICK_COUNT);
      expect(
        bestElapsedMs,
        `Expected ${quest.title} 150-tick verification (${bestElapsedMs.toFixed(2)}ms) < 15ms`,
      ).toBeLessThan(15);
    }
  });

  it('catches syntax errors, runtime exceptions, and shadows browser globals safely in new Function', () => {
    const syntaxRes = runDojoQuestVerification(
      'quest-1-ghost-bullet',
      'function moveBullet(bullet {',
    );
    expect(syntaxRes.ok).toBe(false);
    expect(syntaxRes.errorType).toBe('syntax');
    expect(syntaxRes.errorMessage).toBeTruthy();

    const runtimeRes = runDojoQuestVerification(
      'quest-1-ghost-bullet',
      'function moveBullet() { throw new Error("kaboom"); }',
    );
    expect(runtimeRes.ok).toBe(false);
    expect(runtimeRes.errorType).toBe('runtime');
    expect(runtimeRes.errorMessage).toContain('kaboom');

    // Verify `window` and `fetch` are shadowed to `undefined` inside sandbox
    const globalCheckRes = runDojoQuestVerification(
      'quest-1-ghost-bullet',
      `function moveBullet(bullet) {
        if (typeof window !== 'undefined' || typeof fetch !== 'undefined') {
          throw new Error('Globals leaked');
        }
        bullet.x += bullet.vx;
        bullet.y += bullet.vy;
      }`,
    );
    expect(globalCheckRes.ok).toBe(true);
    expect(globalCheckRes.passed).toBe(true);
  });

  it('persists solved missions, cumulative XP, Rank upgrades, and badges to Supabase mission_progress & user_stats', async () => {
    const missionUpserts: MissionProgressRow[] = [];
    const statsUpserts: UserStatsRow[] = [];

    const mockSupabase: SupabasePersistenceAdapter = {
      auth: {
        getUser: async () => ({
          data: { user: { id: 'user-dojo-001' } },
          error: null,
        }),
      },
      from: (table) => ({
        upsert: async (values) => {
          if (table === 'mission_progress') {
            missionUpserts.push(values as MissionProgressRow);
          } else {
            statsUpserts.push(values as UserStatsRow);
          }
          return { error: null };
        },
        select: () => ({
          eq: async () => ({ data: [], error: null }),
        }),
      }),
    };

    let totalXp = 0;
    const badges: string[] = [];
    const solvedIds: string[] = [];

    for (const quest of DOJO_QUESTS) {
      totalXp += quest.xpReward;
      badges.push(quest.badgeTitle);
      solvedIds.push(quest.id);

      const saved = await persistQuestCompletion(
        {
          questId: quest.id,
          xpAwarded: quest.xpReward,
          totalXp,
          badges,
          submittedCode: quest.solutionCode,
          solvedQuestIds: solvedIds,
        },
        mockSupabase,
      );

      expect(saved.savedToSupabase).toBe(true);
    }

    expect(missionUpserts).toHaveLength(3);
    expect(statsUpserts).toHaveLength(3);

    // PRD 4.2 schema: mission_id is 0/1/2, xp_earned + solved_at columns
    expect(missionUpserts.map((m) => m.mission_id)).toEqual([0, 1, 2]);
    expect(missionUpserts.map((m) => m.xp_earned)).toEqual([100, 150, 200]);
    expect(missionUpserts.every((m) => m.solved && Boolean(m.solved_at))).toBe(true);

    // Quest 1 (+100 XP) promotes Cadet -> Bug Hunter; Quest 1+2+3 (450 XP) promotes -> Sync Sensei
    expect(statsUpserts[0]).toMatchObject({
      user_id: 'user-dojo-001',
      xp: 100,
      rank: 'Bug Hunter',
      badges: ['First Fix'],
    });
    expect(statsUpserts[1]).toMatchObject({
      user_id: 'user-dojo-001',
      xp: 250,
      rank: 'Bug Hunter',
      badges: ['First Fix', 'RNG Tamer'],
    });
    expect(statsUpserts[2]).toMatchObject({
      user_id: 'user-dojo-001',
      xp: 450,
      rank: 'Sync Sensei',
      badges: ['First Fix', 'RNG Tamer', 'Sync Master'],
    });
  });
});
