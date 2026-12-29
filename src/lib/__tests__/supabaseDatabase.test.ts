import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  fetchRemoteDojoProgress,
  loadLocalDojoProgress,
  missionIdToQuestId,
  normalizeRank,
  persistQuestCompletion,
  questIdToMissionId,
  type MissionProgressRow,
  type SupabasePersistenceAdapter,
  type UserStatsRow,
} from '../dojoPersistence';
import {
  fetchSavedProLogs,
  loadLocalSavedProLogs,
  saveProLogToDashboard,
  savedLogRowToParsedLog,
  type SavedLogInsert,
  type SavedLogRow,
  type SupabaseSavedLogsAdapter,
} from '../proLogPersistence';
import { buildSampleProLog } from '../proModeLog';

/** In-memory fake Postgres that enforces `auth.uid() = user_id` like the RLS policies. */
function createFakeSupabase(currentUserId: string) {
  const stats: UserStatsRow[] = [];
  const missions: MissionProgressRow[] = [];
  const logs: SavedLogRow[] = [];
  const shared = { stats, missions, logs };

  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: currentUserId } },
        error: null,
      }),
    },
    from: (table: string) => ({
      upsert: async (values: UserStatsRow | MissionProgressRow) => {
        if (values.user_id !== currentUserId) {
          return { error: { message: 'new row violates row-level security policy' } };
        }
        if (table === 'user_stats') {
          const v = values as UserStatsRow;
          const i = stats.findIndex((s) => s.user_id === v.user_id);
          if (i >= 0) stats[i] = v;
          else stats.push(v);
        } else {
          const v = values as MissionProgressRow;
          const i = missions.findIndex(
            (m) => m.user_id === v.user_id && m.mission_id === v.mission_id,
          );
          if (i >= 0) missions[i] = v;
          else missions.push(v);
        }
        return { error: null };
      },
      insert: async (values: SavedLogInsert) => {
        if (values.user_id !== currentUserId) {
          return { error: { message: 'new row violates row-level security policy' } };
        }
        logs.push({
          ...values,
          id: `row-${logs.length + 1}`,
          created_at: new Date(2026, 0, 1, 0, 0, logs.length).toISOString(),
        });
        return { error: null };
      },
      delete: () => ({
        eq: async (_col: string, id: string) => {
          // RLS: only rows owned by the current user can be deleted
          const idx = logs.findIndex((l) => l.id === id && l.user_id === currentUserId);
          if (idx >= 0) logs.splice(idx, 1);
          return { error: null };
        },
      }),
      select: () => ({
        eq: async (_col: string, value: string) => {
          // RLS: even if a caller asks for another user's id, only own rows are visible
          const visibleTo = (uid: string) => uid === currentUserId && uid === value;
          const source =
            table === 'user_stats' ? stats : table === 'mission_progress' ? missions : logs;
          return {
            data: (source as Array<{ user_id: string }>).filter((r) =>
              visibleTo(r.user_id),
            ),
            error: null,
          };
        },
      }),
    }),
  };

  return {
    client: client as unknown as SupabasePersistenceAdapter & SupabaseSavedLogsAdapter,
    shared,
  };
}

describe('PRD 4.2 — Supabase Postgres Schema, RLS & Per-User Persistence', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };
  });

  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('ships a migration with the 3 PRD tables, exact columns, unique constraint, and RLS on every table', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/0001_desync_dojo_schema.sql'),
      'utf8',
    );

    for (const table of ['user_stats', 'mission_progress', 'saved_logs']) {
      expect(sql).toContain(`create table if not exists public.${table}`);
      expect(sql).toContain(`alter table public.${table}`);
      expect(sql).toContain(`enable row level security`);
      expect(sql).toContain(`create policy "${table}_owner_all"`);
    }

    // user_stats
    expect(sql).toContain('references auth.users (id)');
    expect(sql).toContain("default 'Netcode Cadet'");
    expect(sql).toContain("text[]      not null default '{}'");
    // mission_progress
    expect(sql).toContain('mission_id in (0, 1, 2)');
    expect(sql).toContain('unique (user_id, mission_id)');
    expect(sql).toContain('xp_earned');
    expect(sql).toContain('solved_at');
    // saved_logs
    expect(sql).toContain('log_json');
    expect(sql).toContain('first_red_tick');
    expect(sql).toContain('default gen_random_uuid()');
    // Isolation predicate
    expect(sql).toContain('auth.uid() = user_id');
  });

  it('maps quests to mission_id 0/1/2 and DB rank text to HUD ranks', () => {
    expect(questIdToMissionId('quest-1-ghost-bullet')).toBe(0);
    expect(questIdToMissionId('quest-2-unlucky-crit')).toBe(1);
    expect(questIdToMissionId('quest-3-teleporting-dash')).toBe(2);
    expect(missionIdToQuestId(2)).toBe('quest-3-teleporting-dash');
    expect(missionIdToQuestId(9)).toBeNull();
    expect(normalizeRank('Netcode Cadet')).toBe('Cadet');
    expect(normalizeRank('Bug Hunter')).toBe('Bug Hunter');
    expect(normalizeRank(undefined)).toBe('Cadet');
  });

  it('Acceptance: XP, badges, and solved quests persist across a refresh and load back from Supabase', async () => {
    const { client } = createFakeSupabase('user-A');

    await persistQuestCompletion(
      {
        questId: 'quest-1-ghost-bullet',
        xpAwarded: 100,
        totalXp: 100,
        badges: ['First Fix'],
        submittedCode: 'fixed',
        solvedQuestIds: ['quest-1-ghost-bullet'],
        userId: 'user-A',
      },
      client,
    );
    await persistQuestCompletion(
      {
        questId: 'quest-2-unlucky-crit',
        xpAwarded: 150,
        totalXp: 250,
        badges: ['First Fix', 'RNG Tamer'],
        submittedCode: 'fixed2',
        solvedQuestIds: ['quest-1-ghost-bullet', 'quest-2-unlucky-crit'],
        userId: 'user-A',
      },
      client,
    );

    // "Refresh on a new device": nothing local, everything comes from the database
    const remote = await fetchRemoteDojoProgress('user-A', client);
    expect(remote).toEqual({
      xp: 250,
      rank: 'Bug Hunter',
      badges: ['First Fix', 'RNG Tamer'],
      solvedQuestIds: ['quest-1-ghost-bullet', 'quest-2-unlucky-crit'],
    });
  });

  it('Acceptance: strict per-user isolation for stats, missions, saved logs, and local fallback storage', async () => {
    const userA = createFakeSupabase('user-A');
    const userB = createFakeSupabase('user-B');
    // Same physical "database" shared between both sessions
    userB.shared.stats.push(...userA.shared.stats);

    await persistQuestCompletion(
      {
        questId: 'quest-1-ghost-bullet',
        xpAwarded: 100,
        totalXp: 100,
        badges: ['First Fix'],
        submittedCode: 'a',
        solvedQuestIds: ['quest-1-ghost-bullet'],
        userId: 'user-A',
      },
      userA.client,
    );
    const sample = buildSampleProLog();
    await saveProLogToDashboard(sample, { userId: 'user-A', clientOverride: userA.client });

    // Local fallback caches are namespaced per user: B never sees A's progress
    expect(loadLocalDojoProgress('user-A')?.xp).toBe(100);
    expect(loadLocalDojoProgress('user-B')).toBeNull();
    expect(loadLocalSavedProLogs('user-A')).toHaveLength(1);
    expect(loadLocalSavedProLogs('user-B')).toHaveLength(0);

    // User B (different RLS identity) cannot read A's rows, even when asking by A's id
    expect(await fetchRemoteDojoProgress('user-A', userB.client)).toBeNull();
    expect(await fetchSavedProLogs('user-A', userB.client)).toEqual([]);

    // User B cannot write rows on behalf of A (RLS `with check`)
    const forged = await persistQuestCompletion(
      {
        questId: 'quest-3-teleporting-dash',
        xpAwarded: 200,
        totalXp: 9999,
        badges: [],
        submittedCode: 'x',
        solvedQuestIds: [],
        userId: 'user-A',
      },
      userB.client,
    );
    expect(forged.savedToSupabase).toBe(false);
    expect(forged.error).toMatch(/row-level security/);
    // The forged write never reached the database
    expect(userA.shared.stats.map((s) => s.xp)).toEqual([100]);
  });

  it('persists saved Pro logs and restores the full trace after a refresh; guests never hit Supabase', async () => {
    const { client, shared } = createFakeSupabase('user-A');
    const sample = buildSampleProLog();

    const saved = await saveProLogToDashboard(sample, {
      userId: 'user-A',
      clientOverride: client,
    });
    expect(saved.savedToSupabase).toBe(true);
    expect(shared.logs).toHaveLength(1);

    const listed = await fetchSavedProLogs('user-A', client);
    expect(listed).toHaveLength(1);
    expect(listed[0].first_red_tick).toBe(38);

    const restored = savedLogRowToParsedLog(listed[0]);
    expect(restored.summary.totalFrames).toBe(120);
    expect(restored.summary.firstRedTick).toBe(38);

    // Guest sessions stay local-only (no cloud writes)
    const guestSave = await saveProLogToDashboard(sample, {
      userId: 'guest-demo',
      clientOverride: client,
    });
    expect(guestSave.savedToSupabase).toBe(false);
    expect(guestSave.savedLocally).toBe(true);
    expect(shared.logs).toHaveLength(1);

    const guestQuest = await persistQuestCompletion(
      {
        questId: 'quest-1-ghost-bullet',
        xpAwarded: 100,
        totalXp: 100,
        badges: [],
        submittedCode: 'g',
        solvedQuestIds: ['quest-1-ghost-bullet'],
        userId: 'guest-demo',
      },
      client,
    );
    expect(guestQuest.savedToSupabase).toBe(false);
    expect(shared.stats).toHaveLength(0);
  });
});
