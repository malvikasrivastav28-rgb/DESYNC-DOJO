import { describe, expect, it } from 'vitest';
import {
  loadPersistedGuestSession,
  restoreAuthSession,
  signInWithEmailPassword,
  signOutAuthSession,
  signUpWithEmailPassword,
  startGuestDemoSession,
  validateAuthCredentials,
  type StorageLike,
  type SupabaseAuthAdapter,
} from '../authService';

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

function createMockClient(opts: {
  signInError?: string;
  signUpSession?: boolean;
  existingSessionUser?: { id: string; email: string } | null;
}): SupabaseAuthAdapter & { signedOut: boolean } {
  const state = { signedOut: false };
  const user = { id: 'user-42', email: 'ninja@dojo.dev' };
  return {
    get signedOut() {
      return state.signedOut;
    },
    auth: {
      signUp: async () => ({
        data: {
          user,
          session: opts.signUpSession ? { user } : null,
        },
        error: null,
      }),
      signInWithPassword: async () =>
        opts.signInError
          ? { data: { user: null, session: null }, error: { message: opts.signInError } }
          : { data: { user, session: { user } }, error: null },
      getSession: async () => ({
        data: {
          session: opts.existingSessionUser ? { user: opts.existingSessionUser } : null,
        },
        error: null,
      }),
      signOut: async () => {
        state.signedOut = true;
        return { error: null };
      },
    },
  };
}

describe('PRD 4.1 — Supabase Auth, Guest Demo & Session Persistence', () => {
  it('validates credentials and surfaces inline errors for invalid input and auth failures', async () => {
    expect(validateAuthCredentials('', 'secret1')).toMatch(/required/i);
    expect(validateAuthCredentials('not-an-email', 'secret1')).toMatch(/valid email/i);
    expect(validateAuthCredentials('a@b.dev', '123')).toMatch(/at least 6/);
    expect(validateAuthCredentials('a@b.dev', 'secret1')).toBeNull();

    const bad = await signInWithEmailPassword('a@b.dev', 'wrongpass', {
      clientOverride: createMockClient({ signInError: 'Invalid login credentials' }),
      storageOverride: createMemoryStorage(),
    });
    expect(bad).toEqual({ ok: false, error: 'Invalid login credentials' });

    // No Supabase configured -> graceful guidance toward Guest mode (never crashes)
    const noClient = await signInWithEmailPassword('a@b.dev', 'secret1', {
      clientOverride: null,
    });
    expect(noClient.ok).toBe(false);
    if (!noClient.ok) expect(noClient.error).toContain('Play as Guest');
  });

  it('signs up and signs in with email+password, mapping to an authenticated session with preferred mode', async () => {
    const storage = createMemoryStorage();

    const signedIn = await signInWithEmailPassword('ninja@dojo.dev', 'secret1', {
      clientOverride: createMockClient({}),
      storageOverride: storage,
      preferredMode: 'pro',
    });
    expect(signedIn.ok).toBe(true);
    if (signedIn.ok) {
      expect(signedIn.session).toMatchObject({
        kind: 'authenticated',
        userId: 'user-42',
        email: 'ninja@dojo.dev',
        preferredInitialMode: 'pro',
      });
    }

    const confirmFlow = await signUpWithEmailPassword('ninja@dojo.dev', 'secret1', {
      clientOverride: createMockClient({ signUpSession: false }),
      storageOverride: storage,
    });
    expect(confirmFlow.ok).toBe(true);
    if (confirmFlow.ok) {
      expect(confirmFlow.session).toBeNull();
      expect(confirmFlow.confirmationRequired).toBe(true);
    }

    const instantFlow = await signUpWithEmailPassword('ninja@dojo.dev', 'secret1', {
      clientOverride: createMockClient({ signUpSession: true }),
      storageOverride: storage,
    });
    expect(instantFlow.ok && instantFlow.session?.kind).toBe('authenticated');
  });

  it('persists Guest Demo sessions across refresh, restores Supabase sessions, and clears everything on sign out', async () => {
    const storage = createMemoryStorage();

    const guest = startGuestDemoSession({ preferredMode: 'dojo', storageOverride: storage });
    expect(guest).toMatchObject({ kind: 'guest', userId: 'guest-demo' });
    expect(loadPersistedGuestSession(storage)).toMatchObject({ kind: 'guest' });

    // "Refresh": no Supabase client -> guest session restored
    const restoredGuest = await restoreAuthSession({
      clientOverride: null,
      storageOverride: storage,
    });
    expect(restoredGuest?.kind).toBe('guest');

    // Supabase session takes priority on refresh
    const restoredAuthed = await restoreAuthSession({
      clientOverride: createMockClient({
        existingSessionUser: { id: 'user-42', email: 'ninja@dojo.dev' },
      }),
      storageOverride: storage,
    });
    expect(restoredAuthed).toMatchObject({ kind: 'authenticated', userId: 'user-42' });

    // Sign out clears guest storage and calls Supabase signOut
    const client = createMockClient({});
    await signOutAuthSession({ clientOverride: client, storageOverride: storage });
    expect(client.signedOut).toBe(true);
    expect(loadPersistedGuestSession(storage)).toBeNull();
    expect(
      await restoreAuthSession({ clientOverride: null, storageOverride: storage }),
    ).toBeNull();
  });
});
