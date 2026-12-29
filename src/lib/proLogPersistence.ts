import type { ParsedProLog, ProLogFrame } from './proModeLog';
import { buildParsedProLog } from './proModeLog';
import { supabase } from './supabaseClient';

/** PRD 4.2 `saved_logs` row. `id` and `created_at` use database defaults on insert. */
export interface SavedLogInsert {
  user_id: string;
  title: string;
  first_red_tick: number | null;
  log_json: ProLogFrame[];
}

export interface SavedLogRow extends SavedLogInsert {
  id: string;
  created_at: string;
}

export interface SaveProLogResult {
  savedLocally: boolean;
  savedToSupabase: boolean;
  row: SavedLogRow;
  error?: string;
}

type DbError = { message: string } | null;

/** Injectable Supabase adapter for saving and listing `saved_logs` in production & unit tests. */
export interface SupabaseSavedLogsAdapter {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
  from: (table: 'saved_logs') => {
    insert: (values: SavedLogInsert) => Promise<{ error: DbError }>;
    select: (columns: string) => {
      eq: (
        column: string,
        value: string,
      ) => Promise<{ data: unknown[] | null; error: DbError }>;
    };
    delete: () => {
      eq: (column: string, value: string) => Promise<{ error: DbError }>;
    };
  };
}

const LOCAL_SAVED_LOGS_KEY_PREFIX = 'desync_dojo_saved_logs_v2';
const GUEST_ID = 'guest-demo';

function localKeyFor(userId: string | null | undefined): string {
  return `${LOCAL_SAVED_LOGS_KEY_PREFIX}:${userId || GUEST_ID}`;
}

export function loadLocalSavedProLogs(userId?: string | null): SavedLogRow[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(localKeyFor(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedLogRow[]) : [];
  } catch {
    return [];
  }
}

function saveProLogLocally(row: SavedLogRow, userId: string | null): boolean {
  if (typeof window === 'undefined' || !window.localStorage) {
    return false;
  }
  try {
    const existing = loadLocalSavedProLogs(userId);
    const updated = [row, ...existing].slice(0, 25);
    window.localStorage.setItem(localKeyFor(userId), JSON.stringify(updated));
    return true;
  } catch {
    return false;
  }
}

/**
 * Saves an imported or inspected Pro Mode trace log to Supabase (`saved_logs`)
 * and mirrors it locally (per user) for offline / Guest review on the Dashboard.
 * Guests are stored locally only.
 */
export async function saveProLogToDashboard(
  log: ParsedProLog,
  options: {
    userId?: string | null;
    clientOverride?: SupabaseSavedLogsAdapter | null;
  } = {},
): Promise<SaveProLogResult> {
  const client =
    options.clientOverride !== undefined
      ? options.clientOverride
      : (supabase as unknown as SupabaseSavedLogsAdapter | null);

  let resolvedUserId = options.userId ?? null;
  const isGuest = resolvedUserId === GUEST_ID;
  let authErrorMsg: string | undefined;

  if (!resolvedUserId && client) {
    try {
      const { data, error } = await client.auth.getUser();
      if (error) {
        authErrorMsg = error.message;
      } else if (data.user) {
        resolvedUserId = data.user.id;
      }
    } catch (err) {
      authErrorMsg = err instanceof Error ? err.message : String(err);
    }
  }

  const insertValues: SavedLogInsert = {
    user_id: resolvedUserId ?? GUEST_ID,
    title: log.title,
    first_red_tick: log.summary.firstRedTick,
    log_json: log.frames,
  };

  const row: SavedLogRow = {
    ...insertValues,
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    created_at: new Date().toISOString(),
  };

  const savedLocally = saveProLogLocally(row, resolvedUserId);

  if (!client || !resolvedUserId || isGuest) {
    return {
      savedLocally,
      savedToSupabase: false,
      row,
      ...(authErrorMsg ? { error: authErrorMsg } : {}),
    };
  }

  try {
    const { error } = await client.from('saved_logs').insert(insertValues);
    if (error) {
      return { savedLocally, savedToSupabase: false, row, error: error.message };
    }
    return { savedLocally, savedToSupabase: true, row };
  } catch (err) {
    return {
      savedLocally,
      savedToSupabase: false,
      row,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Lists the signed-in user's saved logs (newest first). RLS restricts rows to `auth.uid() = user_id`;
 * the explicit filter is defence in depth. Guests read their local per-user list.
 */
export async function fetchSavedProLogs(
  userId: string | null,
  clientOverride?: SupabaseSavedLogsAdapter | null,
): Promise<SavedLogRow[]> {
  if (!userId || userId === GUEST_ID) {
    return loadLocalSavedProLogs(userId);
  }

  const client =
    clientOverride !== undefined
      ? clientOverride
      : (supabase as unknown as SupabaseSavedLogsAdapter | null);

  if (!client) return loadLocalSavedProLogs(userId);

  try {
    const { data, error } = await client
      .from('saved_logs')
      .select('*')
      .eq('user_id', userId);
    if (error || !data) return loadLocalSavedProLogs(userId);

    return (data as SavedLogRow[])
      .slice()
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  } catch {
    return loadLocalSavedProLogs(userId);
  }
}

/** Rebuilds a full `ParsedProLog` (canvases, classifications, summary) from a stored row. */
export function savedLogRowToParsedLog(row: SavedLogRow): ParsedProLog {
  return buildParsedProLog(row.log_json, row.title);
}

export interface DeleteSavedLogResult {
  deletedLocally: boolean;
  deletedFromSupabase: boolean;
  error?: string;
}

function removeLogLocally(logId: string, userId: string | null): boolean {
  if (typeof window === 'undefined' || !window.localStorage) {
    return false;
  }
  try {
    const existing = loadLocalSavedProLogs(userId);
    const updated = existing.filter((r) => r.id !== logId);
    window.localStorage.setItem(localKeyFor(userId), JSON.stringify(updated));
    return updated.length !== existing.length;
  } catch {
    return false;
  }
}

/**
 * Deletes a saved Pro log by id (Supabase `saved_logs` plus the local per-user mirror).
 * RLS guarantees a user can only delete their own rows. Guests delete locally only.
 */
export async function deleteSavedProLog(
  logId: string,
  userId: string | null,
  clientOverride?: SupabaseSavedLogsAdapter | null,
): Promise<DeleteSavedLogResult> {
  const deletedLocally = removeLogLocally(logId, userId);

  if (!userId || userId === GUEST_ID) {
    return { deletedLocally, deletedFromSupabase: false };
  }

  const client =
    clientOverride !== undefined
      ? clientOverride
      : (supabase as unknown as SupabaseSavedLogsAdapter | null);

  if (!client) return { deletedLocally, deletedFromSupabase: false };

  try {
    const { error } = await client.from('saved_logs').delete().eq('id', logId);
    if (error) {
      return { deletedLocally, deletedFromSupabase: false, error: error.message };
    }
    return { deletedLocally, deletedFromSupabase: true };
  } catch (err) {
    return {
      deletedLocally,
      deletedFromSupabase: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
