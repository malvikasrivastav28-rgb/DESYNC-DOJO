import type { AppMode } from '../types/modes';
import type { DojoAuthSession } from '../types/auth';
import { supabase } from './supabaseClient';

export interface SupabaseUserLike {
  id: string;
  email?: string | null;
}

export interface SupabaseAuthAdapter {
  auth: {
    signUp: (credentials: { email: string; password: string }) => Promise<{
      data: {
        user: SupabaseUserLike | null;
        session: { user: SupabaseUserLike } | null;
      };
      error: { message: string } | null;
    }>;
    signInWithPassword: (credentials: {
      email: string;
      password: string;
    }) => Promise<{
      data: {
        user: SupabaseUserLike | null;
        session: { user: SupabaseUserLike } | null;
      };
      error: { message: string } | null;
    }>;
    getSession: () => Promise<{
      data: { session: { user: SupabaseUserLike } | null };
      error: { message: string } | null;
    }>;
    signOut: () => Promise<{ error: { message: string } | null }>;
    onAuthStateChange?: (
      callback: (
        event: string,
        session: { user: SupabaseUserLike } | null,
      ) => void,
    ) => { data: { subscription: { unsubscribe: () => void } } };
  };
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export type AuthOperationResult =
  | {
      ok: true;
      session: DojoAuthSession | null;
      confirmationRequired?: boolean;
      notice?: string;
    }
  | {
      ok: false;
      error: string;
    };

const GUEST_SESSION_STORAGE_KEY = 'desync_dojo_guest_session_v1';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;

function getDefaultStorage(): StorageLike | null {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function getDefaultAuthClient(): SupabaseAuthAdapter | null {
  return supabase as unknown as SupabaseAuthAdapter | null;
}

export function formatDisplayNameFromEmail(email: string | null | undefined): string {
  if (!email) return 'Dojo Engineer';
  const localPart = email.split('@')[0]?.trim();
  return localPart || email;
}

export function mapSupabaseUserToSession(
  user: SupabaseUserLike,
  preferredInitialMode?: AppMode,
): DojoAuthSession {
  const email = user.email ?? null;
  return {
    kind: 'authenticated',
    userId: user.id,
    email,
    displayName: formatDisplayNameFromEmail(email),
    ...(preferredInitialMode ? { preferredInitialMode } : {}),
  };
}

/**
 * Validates email and password inputs before calling Supabase Auth.
 */
export function validateAuthCredentials(
  email: string,
  password: string,
): string | null {
  const trimmedEmail = email.trim();
  if (!trimmedEmail) {
    return 'Email address is required.';
  }
  if (!EMAIL_REGEX.test(trimmedEmail)) {
    return 'Please enter a valid email address (e.g., player@desyncdojo.dev).';
  }
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

/**
 * Registers a new user via Supabase Email + Password Auth.
 */
export async function signUpWithEmailPassword(
  email: string,
  password: string,
  options: {
    preferredMode?: AppMode;
    clientOverride?: SupabaseAuthAdapter | null;
    storageOverride?: StorageLike | null;
  } = {},
): Promise<AuthOperationResult> {
  const validationError = validateAuthCredentials(email, password);
  if (validationError) {
    return { ok: false, error: validationError };
  }

  const client =
    options.clientOverride !== undefined
      ? options.clientOverride
      : getDefaultAuthClient();

  if (!client) {
    return {
      ok: false,
      error:
        'Supabase credentials are not configured in this environment. Click "Play as Guest (Instant Demo)" to enter immediately, or set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    };
  }

  try {
    const { data, error } = await client.auth.signUp({
      email: email.trim(),
      password,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    const storage =
      options.storageOverride !== undefined
        ? options.storageOverride
        : getDefaultStorage();
    storage?.removeItem(GUEST_SESSION_STORAGE_KEY);

    if (data.session?.user) {
      return {
        ok: true,
        session: mapSupabaseUserToSession(
          data.session.user,
          options.preferredMode,
        ),
      };
    }

    if (data.user) {
      return {
        ok: true,
        session: null,
        confirmationRequired: true,
        notice:
          'Account created! Check your email inbox to confirm your address, then sign in.',
      };
    }

    return {
      ok: false,
      error: 'Registration did not return a valid user record.',
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Signs in an existing user via Supabase Email + Password Auth.
 */
export async function signInWithEmailPassword(
  email: string,
  password: string,
  options: {
    preferredMode?: AppMode;
    clientOverride?: SupabaseAuthAdapter | null;
    storageOverride?: StorageLike | null;
  } = {},
): Promise<AuthOperationResult> {
  const validationError = validateAuthCredentials(email, password);
  if (validationError) {
    return { ok: false, error: validationError };
  }

  const client =
    options.clientOverride !== undefined
      ? options.clientOverride
      : getDefaultAuthClient();

  if (!client) {
    return {
      ok: false,
      error:
        'Supabase credentials are not configured in this environment. Click "Play as Guest (Instant Demo)" to enter immediately, or set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    };
  }

  try {
    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    const authedUser = data.session?.user ?? data.user;
    if (!authedUser) {
      return { ok: false, error: 'Sign-in succeeded without a session user.' };
    }

    const storage =
      options.storageOverride !== undefined
        ? options.storageOverride
        : getDefaultStorage();
    storage?.removeItem(GUEST_SESSION_STORAGE_KEY);

    return {
      ok: true,
      session: mapSupabaseUserToSession(authedUser, options.preferredMode),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Starts and persists a 1-click Judge-Friendly Guest Demo session locally.
 */
export function startGuestDemoSession(
  options: {
    preferredMode?: AppMode;
    storageOverride?: StorageLike | null;
  } = {},
): DojoAuthSession {
  const guestSession: DojoAuthSession = {
    kind: 'guest',
    userId: 'guest-demo',
    email: null,
    displayName: 'Guest Challenger',
    ...(options.preferredMode
      ? { preferredInitialMode: options.preferredMode }
      : {}),
  };

  const storage =
    options.storageOverride !== undefined
      ? options.storageOverride
      : getDefaultStorage();

  try {
    storage?.setItem(GUEST_SESSION_STORAGE_KEY, JSON.stringify(guestSession));
  } catch {
    // Ignore storage quota errors
  }

  return guestSession;
}

export function loadPersistedGuestSession(
  storageOverride?: StorageLike | null,
): DojoAuthSession | null {
  const storage =
    storageOverride !== undefined ? storageOverride : getDefaultStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(GUEST_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DojoAuthSession>;
    if (parsed.kind !== 'guest' || typeof parsed.userId !== 'string') {
      return null;
    }
    return {
      kind: 'guest',
      userId: parsed.userId,
      email: null,
      displayName:
        typeof parsed.displayName === 'string' && parsed.displayName
          ? parsed.displayName
          : 'Guest Challenger',
      ...(parsed.preferredInitialMode
        ? { preferredInitialMode: parsed.preferredInitialMode }
        : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Restores an active Supabase Auth session across browser refreshes,
 * falling back to a persisted Guest Demo session if present.
 */
export async function restoreAuthSession(
  options: {
    clientOverride?: SupabaseAuthAdapter | null;
    storageOverride?: StorageLike | null;
  } = {},
): Promise<DojoAuthSession | null> {
  const client =
    options.clientOverride !== undefined
      ? options.clientOverride
      : getDefaultAuthClient();

  if (client) {
    try {
      const { data, error } = await client.auth.getSession();
      if (!error && data.session?.user) {
        return mapSupabaseUserToSession(data.session.user);
      }
    } catch {
      // Fall back to persisted guest session if network check fails
    }
  }

  return loadPersistedGuestSession(options.storageOverride);
}

/**
 * Signs out the active user from Supabase Auth and clears any persisted Guest Demo session.
 */
export async function signOutAuthSession(
  options: {
    clientOverride?: SupabaseAuthAdapter | null;
    storageOverride?: StorageLike | null;
  } = {},
): Promise<void> {
  const storage =
    options.storageOverride !== undefined
      ? options.storageOverride
      : getDefaultStorage();

  try {
    storage?.removeItem(GUEST_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }

  const client =
    options.clientOverride !== undefined
      ? options.clientOverride
      : getDefaultAuthClient();

  if (client) {
    try {
      await client.auth.signOut();
    } catch {
      // Ignore network sign-out errors after clearing local state
    }
  }
}
