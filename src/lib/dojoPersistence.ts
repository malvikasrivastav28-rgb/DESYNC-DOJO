import type { PlayerRank } from '../types/modes';
import { DOJO_QUESTS } from './dojoQuests';
import { computeRankProgress } from './gamification';
import { supabase } from './supabaseClient';

/** PRD 4.2 `user_stats` row. */
export interface UserStatsRow {
  user_id: string;
  xp: number;
  rank: string;
  badges: string[];
  updated_at: string;
}

/** PRD 4.2 `mission_progress` row (`mission_id` is 0, 1, or 2). */
export interface MissionProgressRow {
  user_id: string;
  mission_id: number;
  solved: boolean;
  xp_earned: number;
  solved_at: string;
}

export interface PersistQuestCompletionInput {
  questId: string;
  xpAwarded: number;
  totalXp: number;
  badges: string[];
  submittedCode: string;
  solvedQuestIds: string[];
  userId?: string | null;
}

export interface PersistQuestResult {
  savedLocally: boolean;
  savedToSupabase: boolean;
  rank: PlayerRank;
  missionProgressRow?: MissionProgressRow;
  userStatsRow?: UserStatsRow;
  error?: string;
}

type DbError = { message: string } | null;

/** Minimal injectable Supabase client surface for production & deterministic unit testing. */
export interface SupabasePersistenceAdapter {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
  from: (table: 'mission_progress' | 'user_stats') => {
    upsert: (
      values: MissionProgressRow | UserStatsRow,
      options?: { onConflict?: string },
    ) => Promise<{ error: DbError }>;
    select: (columns: string) => {
      eq: (
        column: string,
        value: string,
      ) => Promise<{ data: unknown[] | null; error: DbError }>;
    };
  };
}

export interface LocalDojoProgressSnapshot {
  xp: number;
  rank: PlayerRank;
  badges: string[];
  solvedQuestIds: string[];
  savedCodeByQuest: Record<string, string>;
}

export interface RemoteDojoProgress {
  xp: number;
  rank: PlayerRank;
  badges: string[];
  solvedQuestIds: string[];
}

const LOCAL_STORAGE_KEY_PREFIX = 'desync_dojo_progress_v2';
export const GUEST_USER_ID = 'guest-demo';

/** Per-user local key so different accounts on one browser never share progress. */
function localKeyFor(userId: string | null | undefined): string {
  return `${LOCAL_STORAGE_KEY_PREFIX}:${userId || GUEST_USER_ID}`;
}

/** Quest IDs map to PRD 4.2 `mission_id` values 0, 1, 2. */
export function questIdToMissionId(questId: string): number {
  const idx = DOJO_QUESTS.findIndex((q) => q.id === questId);
  if (idx === -1) {
    throw new Error(`Unknown quest ID: ${questId}`);
  }
  return idx;
}

export function missionIdToQuestId(missionId: number): string | null {
  return DOJO_QUESTS[missionId]?.id ?? null;
}

/** DB default rank text is `'Netcode Cadet'`; the HUD calls that tier `Cadet`. */
export function normalizeRank(rankText: string | null | undefined): PlayerRank {
  if (rankText === 'Sync Sensei' || rankText === 'Bug Hunter') return rankText;
  return 'Cadet';
}

export function loadLocalDojoProgress(
  userId?: string | null,
): LocalDojoProgressSnapshot | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(localKeyFor(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalDojoProgressSnapshot>;
    if (typeof parsed.xp !== 'number' || !Array.isArray(parsed.solvedQuestIds)) {
      return null;
    }
    return {
      xp: parsed.xp,
      rank: computeRankProgress(parsed.xp).rank,
      badges: Array.isArray(parsed.badges) ? parsed.badges : [],
      solvedQuestIds: parsed.solvedQuestIds,
      savedCodeByQuest:
        parsed.savedCodeByQuest && typeof parsed.savedCodeByQuest === 'object'
          ? parsed.savedCodeByQuest
          : {},
    };
  } catch {
    return null;
  }
}

function saveLocalDojoProgress(
  input: PersistQuestCompletionInput,
  rank: PlayerRank,
): boolean {
  if (typeof window === 'undefined' || !window.localStorage) {
    return false;
  }
  try {
    const existing = loadLocalDojoProgress(input.userId);
    const nextSnapshot: LocalDojoProgressSnapshot = {
      xp: input.totalXp,
      rank,
      badges: [...input.badges],
      solvedQuestIds: [...input.solvedQuestIds],
      savedCodeByQuest: {
        ...(existing?.savedCodeByQuest ?? {}),
        [input.questId]: input.submittedCode,
      },
    };
    window.localStorage.setItem(
      localKeyFor(input.userId),
      JSON.stringify(nextSnapshot),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Persists a solved Dojo Quest and updated XP / Rank / Badges to Supabase (`mission_progress` & `user_stats`),
 * while mirroring progress locally (per user) so Guest and offline sessions retain progression.
 * Guests are never written to Supabase.
 */
export async function persistQuestCompletion(
  input: PersistQuestCompletionInput,
  clientOverride?: SupabasePersistenceAdapter | null,
): Promise<PersistQuestResult> {
  const rank = computeRankProgress(input.totalXp).rank;
  const savedLocally = saveLocalDojoProgress(input, rank);

  const client =
    clientOverride !== undefined
      ? clientOverride
      : (supabase as unknown as SupabasePersistenceAdapter | null);

  if (!client || input.userId === GUEST_USER_ID) {
    return { savedLocally, savedToSupabase: false, rank };
  }

  try {
    let resolvedUserId = input.userId ?? null;
    if (!resolvedUserId) {
      const { data, error: authErr } = await client.auth.getUser();
      if (authErr || !data.user) {
        return {
          savedLocally,
          savedToSupabase: false,
          rank,
          ...(authErr ? { error: authErr.message } : {}),
        };
      }
      resolvedUserId = data.user.id;
    }

    const nowIso = new Date().toISOString();

    const missionProgressRow: MissionProgressRow = {
      user_id: resolvedUserId,
      mission_id: questIdToMissionId(input.questId),
      solved: true,
      xp_earned: input.xpAwarded,
      solved_at: nowIso,
    };

    const userStatsRow: UserStatsRow = {
      user_id: resolvedUserId,
      xp: input.totalXp,
      rank,
      badges: [...input.badges],
      updated_at: nowIso,
    };

    const [missionRes, statsRes] = await Promise.all([
      client
        .from('mission_progress')
        .upsert(missionProgressRow, { onConflict: 'user_id,mission_id' }),
      client.from('user_stats').upsert(userStatsRow, { onConflict: 'user_id' }),
    ]);

    if (missionRes.error || statsRes.error) {
      return {
        savedLocally,
        savedToSupabase: false,
        rank,
        missionProgressRow,
        userStatsRow,
        error:
          missionRes.error?.message ??
          statsRes.error?.message ??
          'Supabase persistence failed',
      };
    }

    return {
      savedLocally,
      savedToSupabase: true,
      rank,
      missionProgressRow,
      userStatsRow,
    };
  } catch (err) {
    return {
      savedLocally,
      savedToSupabase: false,
      rank,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Loads the signed-in user's XP, rank, badges, and solved quests from Supabase so progress
 * survives refreshes and device changes. RLS guarantees only this user's rows are returned;
 * the explicit `user_id` filter is defence in depth.
 */
export async function fetchRemoteDojoProgress(
  userId: string,
  clientOverride?: SupabasePersistenceAdapter | null,
): Promise<RemoteDojoProgress | null> {
  const client =
    clientOverride !== undefined
      ? clientOverride
      : (supabase as unknown as SupabasePersistenceAdapter | null);

  if (!client || !userId || userId === GUEST_USER_ID) return null;

  try {
    const [statsRes, missionsRes] = await Promise.all([
      client.from('user_stats').select('*').eq('user_id', userId),
      client.from('mission_progress').select('*').eq('user_id', userId),
    ]);

    if (statsRes.error || missionsRes.error) return null;

    const statsRow = (statsRes.data?.[0] ?? null) as Partial<UserStatsRow> | null;
    const missionRows = (missionsRes.data ?? []) as Partial<MissionProgressRow>[];

    const solvedQuestIds: string[] = [];
    for (const row of missionRows) {
      if (row.solved && typeof row.mission_id === 'number') {
        const questId = missionIdToQuestId(row.mission_id);
        if (questId && !solvedQuestIds.includes(questId)) {
          solvedQuestIds.push(questId);
        }
      }
    }

    if (!statsRow && solvedQuestIds.length === 0) return null;

    const xp = typeof statsRow?.xp === 'number' ? statsRow.xp : 0;
    return {
      xp,
      rank: normalizeRank(statsRow?.rank),
      badges: Array.isArray(statsRow?.badges) ? statsRow.badges : [],
      solvedQuestIds,
    };
  } catch {
    return null;
  }
}
