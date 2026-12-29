import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Play, Terminal, X } from 'lucide-react';
import {
  signInWithEmailPassword,
  signUpWithEmailPassword,
  startGuestDemoSession,
  type SupabaseAuthAdapter,
  type StorageLike,
} from '../lib/authService';
import { syncBodyModeClass } from '../lib/dualTheme';
import type { DojoAuthSession } from '../types/auth';
import { AnimeBackdrop } from './AnimeBackdrop';

export interface AuthPortalProps {
  onAuthenticated: (session: DojoAuthSession) => void;
  initialTab?: 'signin' | 'signup';
  initialPreferProMode?: boolean;
  initialAuthModalOpen?: boolean;
  initialError?: string | null;
  authClientOverride?: SupabaseAuthAdapter | null;
  storageOverride?: StorageLike | null;
}

export function AuthPortal({
  onAuthenticated,
  initialTab = 'signin',
  initialPreferProMode = false,
  initialAuthModalOpen = false,
  initialError = null,
  authClientOverride,
  storageOverride,
}: AuthPortalProps) {
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>(initialTab);
  const [preferProMode, setPreferProMode] = useState<boolean>(
    initialPreferProMode,
  );
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(
    initialAuthModalOpen || Boolean(initialError),
  );
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    syncBodyModeClass(preferProMode);
  }, [preferProMode]);

  useEffect(() => {
    if (!authModalOpen || typeof window === 'undefined') return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAuthModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen]);

  const targetMode = preferProMode ? 'pro' : 'dashboard';

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);
    setIsSubmitting(true);

    try {
      const fn =
        authTab === 'signup'
          ? signUpWithEmailPassword
          : signInWithEmailPassword;

      const result = await fn(email, password, {
        preferredMode: targetMode,
        ...(authClientOverride !== undefined
          ? { clientOverride: authClientOverride }
          : {}),
        ...(storageOverride !== undefined
          ? { storageOverride }
          : {}),
      });

      if (!result.ok) {
        setErrorMsg(result.error);
        return;
      }

      if (result.session) {
        onAuthenticated(result.session);
        return;
      }

      if (result.confirmationRequired) {
        setNoticeMsg(
          result.notice ??
            'Account registered! Please confirm your email address, then sign in.',
        );
        setAuthTab('signin');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGuestLaunch = (overridePro?: boolean) => {
    setErrorMsg(null);
    const launchPro = overridePro ?? preferProMode;
    const guestSession = startGuestDemoSession({
      preferredMode: launchPro ? 'pro' : 'dashboard',
      ...(storageOverride !== undefined ? { storageOverride } : {}),
    });
    onAuthenticated(guestSession);
  };

  // ==========================================================================
  // CLEAN PRO MODE PORTAL (zero gamification)
  // ==========================================================================
  if (preferProMode) {
    return (
      <div
        data-testid="auth-portal"
        data-visual-mode="pro"
        className="relative flex min-h-screen items-center justify-center bg-[#0A1424] p-6 font-mono text-xs text-[#E8EEF7]"
      >
        <AnimeBackdrop imageSrc="/art/login-night.webp" isProMode={true} />

        <div className="relative z-10 w-full max-w-sm rounded-xs border border-[#1F3558] bg-[#13233D]/95 p-6">
          <div className="mb-4 flex items-center justify-between border-b border-[#1F3558] pb-3">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2 w-2 bg-[#7FA3C8]" />
              <h1 className="text-xs font-semibold tracking-wider text-[#E8EEF7]">
                DESYNC DOJO // PRO WORKSPACE
              </h1>
            </div>
            <button
              type="button"
              onClick={() => setPreferProMode(false)}
              data-testid="portal-pro-toggle"
              className="shrink-0 cursor-pointer border border-[#1F3558] bg-[#0A1424] px-2 py-1 text-[10px] text-[#7FA3C8] hover:text-[#E8EEF7]"
            >
              Standard
            </button>
          </div>

          <div className="mb-4 grid grid-cols-2 border border-[#1F3558] bg-[#0A1424]">
            <button
              type="button"
              data-testid="auth-tab-signin"
              onClick={() => {
                setAuthTab('signin');
                setErrorMsg(null);
              }}
              className={`cursor-pointer py-1.5 text-xs ${
                authTab === 'signin'
                  ? 'bg-[#1F3558] font-semibold text-[#E8EEF7]'
                  : 'text-[#7FA3C8]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              data-testid="auth-tab-signup"
              onClick={() => {
                setAuthTab('signup');
                setErrorMsg(null);
              }}
              className={`cursor-pointer py-1.5 text-xs ${
                authTab === 'signup'
                  ? 'bg-[#1F3558] font-semibold text-[#E8EEF7]'
                  : 'text-[#7FA3C8]'
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3" noValidate>
            <input
              id="pro-auth-email"
              type="email"
              autoComplete="email"
              data-testid="auth-email-input"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-[#1F3558] bg-[#0A1424] px-3 py-2 text-xs text-[#E8EEF7] focus:border-[#7FA3C8] focus:outline-none"
            />
            <input
              id="pro-auth-password"
              type="password"
              autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
              data-testid="auth-password-input"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-[#1F3558] bg-[#0A1424] px-3 py-2 text-xs text-[#E8EEF7] focus:border-[#7FA3C8] focus:outline-none"
            />

            {errorMsg && (
              <div
                role="alert"
                data-testid="auth-error-banner"
                className="border border-[#E56F76]/60 bg-[#E56F76]/15 px-3 py-2 text-[11px]"
              >
                {errorMsg}
              </div>
            )}

            {noticeMsg && (
              <div
                role="status"
                data-testid="auth-notice-banner"
                className="border border-[#65C99A]/50 bg-[#65C99A]/15 px-3 py-2 text-[11px] text-[#65C99A]"
              >
                {noticeMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              data-testid="auth-submit-btn"
              className="w-full cursor-pointer border border-[#7FA3C8]/50 bg-[#1F3558] py-2 text-xs font-semibold hover:bg-[#284572] disabled:opacity-50"
            >
              {isSubmitting ? 'Authenticating...' : authTab === 'signup' ? 'Create Account' : 'Sign In'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => handleGuestLaunch(true)}
            data-testid="play-as-guest-btn"
            className="mt-3 w-full cursor-pointer border border-[#1F3558] bg-[#0A1424] py-2 text-xs text-[#E8EEF7] hover:bg-[#1F3558]"
          >
            Play as Guest (Instant Demo)
          </button>
        </div>
      </div>
    );
  }

  // ==========================================================================
  // REAL GAME TITLE SCREEN (JRPG / Indie Cover Art — NO inline form box!)
  // ==========================================================================
  return (
    <div
      data-testid="auth-portal"
      data-visual-mode="gamified"
      className="relative flex min-h-screen items-center bg-transparent px-6 py-12 text-[#E8EEF7] sm:px-14 lg:px-24"
    >
      {/* Explicit full-bleed cover artwork — root stays bg-transparent so -z-10 is always visible */}
      <img
        src="/art/login-night.webp"
        alt="Moonlit cliffside dojo beneath starry sky"
        className="pointer-events-none fixed inset-0 -z-10 h-full w-full object-cover object-center"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(105deg, rgba(10, 20, 36, 0.72) 0%, rgba(10, 20, 36, 0.42) 42%, rgba(10, 20, 36, 0.08) 72%, rgba(10, 20, 36, 0.22) 100%), linear-gradient(0deg, rgba(10, 20, 36, 0.65) 0%, rgba(10, 20, 36, 0) 36%)',
        }}
      />

      {/* Upper-left/center sky composition keeping the cliffside dojo on the right unobstructed */}
      <div className="relative z-10 w-full max-w-lg -translate-y-6 sm:-translate-y-10">
        <p className="font-mono text-[11px] font-semibold tracking-[0.34em] uppercase text-[#F2C27B]">
          Netcode Playground · Aether Duel
        </p>

        <h1
          className="font-editorial mt-3 text-5xl font-bold leading-[1.02] tracking-tight text-[#E8EEF7] sm:text-6xl lg:text-7xl"
          style={{ textShadow: '0 8px 32px rgba(4, 10, 22, 0.85)' }}
        >
          DESYNC DOJO
        </h1>

        <p
          className="mt-4 max-w-md text-base font-medium text-[#E8EEF7]/90 sm:text-lg"
          style={{ textShadow: '0 2px 14px rgba(4, 10, 22, 0.9)' }}
        >
          Play the run. Catch the desync. Fix the code.
        </p>

        {/* Single Chunky 3D-Press RPG Start Button */}
        <div className="mt-8 flex flex-col items-start gap-4">
          <button
            type="button"
            onClick={() => handleGuestLaunch(false)}
            data-testid="play-as-guest-btn"
            style={{ fontFamily: "'Outfit', 'Plus Jakarta Sans', system-ui, sans-serif" }}
            className="dd-btn-gold inline-flex cursor-pointer items-center gap-2.5 rounded-lg border-b-4 border-[#b5843c] bg-[#F2C27B] px-8 py-3.5 text-base font-bold tracking-normal text-[#0A1424] transition-all duration-200 hover:brightness-105 hover:shadow-[0_0_28px_rgba(242,194,123,0.55)] active:translate-y-0.5"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>Play Demo</span>
          </button>

          {/* Subtle secondary links underneath */}
          <div
            style={{ fontFamily: "'Outfit', 'Plus Jakarta Sans', system-ui, sans-serif" }}
            className="flex flex-wrap items-center gap-5 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setNoticeMsg(null);
                setAuthModalOpen(true);
              }}
              data-testid="open-signin-modal-btn"
              className="cursor-pointer font-medium text-[#E8EEF7]/85 transition-colors duration-200 hover:text-[#F2C27B]"
            >
              Sign In / Sign Up
            </button>

            <span className="h-3 w-px bg-[#E8EEF7]/25" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setPreferProMode(true)}
              data-testid="portal-pro-toggle"
              className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-[#9ABCE0] transition-colors duration-200 hover:text-[#E8EEF7]"
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>Pro Workstation</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Centered Frosted-Glass Supabase Sign In / Sign Up Modal (ONLY when clicked) */}
      {authModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
          data-testid="auth-signin-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1424]/70 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAuthModalOpen(false);
          }}
        >
          <div className="dd-glass w-full max-w-sm rounded-xl p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2
                  id="auth-modal-title"
                  className="font-editorial text-xl font-bold text-[#E8EEF7]"
                >
                  Save Your Progress
                </h2>
                <p className="mt-0.5 text-xs text-[#7FA3C8]">
                  Sync XP, badges &amp; Pro logs to your account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Close sign in dialog"
                data-testid="close-signin-modal-btn"
                className="cursor-pointer rounded-md p-1 text-[#7FA3C8] hover:bg-[#1F3558]/60 hover:text-[#E8EEF7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-[#0A1424]/70 p-1">
              <button
                type="button"
                data-testid="auth-tab-signin"
                onClick={() => {
                  setAuthTab('signin');
                  setErrorMsg(null);
                }}
                className={`cursor-pointer rounded-md py-1.5 text-xs font-semibold transition-colors ${
                  authTab === 'signin'
                    ? 'bg-[#1F3558] text-[#E8EEF7]'
                    : 'text-[#7FA3C8] hover:text-[#E8EEF7]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                data-testid="auth-tab-signup"
                onClick={() => {
                  setAuthTab('signup');
                  setErrorMsg(null);
                }}
                className={`cursor-pointer rounded-md py-1.5 text-xs font-semibold transition-colors ${
                  authTab === 'signup'
                    ? 'bg-[#1F3558] text-[#E8EEF7]'
                    : 'text-[#7FA3C8] hover:text-[#E8EEF7]'
                }`}
              >
                Sign Up
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3" noValidate>
              <div>
                <label htmlFor="dojo-auth-email" className="sr-only">
                  Email Address
                </label>
                <input
                  id="dojo-auth-email"
                  type="email"
                  autoComplete="email"
                  data-testid="auth-email-input"
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-[#E8EEF7]/18 bg-[#0A1424]/75 px-3 py-2.5 text-xs text-[#E8EEF7] placeholder:text-[#7FA3C8]/65 focus:border-[#F2C27B]/70 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="dojo-auth-password" className="sr-only">
                  Password
                </label>
                <input
                  id="dojo-auth-password"
                  type="password"
                  autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
                  data-testid="auth-password-input"
                  placeholder="Password (6+ chars)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#E8EEF7]/18 bg-[#0A1424]/75 px-3 py-2.5 text-xs text-[#E8EEF7] placeholder:text-[#7FA3C8]/65 focus:border-[#F2C27B]/70 focus:outline-none"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  data-testid="auth-error-banner"
                  className="rounded-lg border border-[#E56F76]/60 bg-[#E56F76]/18 px-3 py-2 text-[11px]"
                >
                  {errorMsg}
                </div>
              )}

              {noticeMsg && (
                <div
                  role="status"
                  data-testid="auth-notice-banner"
                  className="rounded-lg border border-[#65C99A]/50 bg-[#65C99A]/15 px-3 py-2 text-[11px] text-[#65C99A]"
                >
                  {noticeMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                data-testid="auth-submit-btn"
                className="dd-btn-gold w-full cursor-pointer rounded-lg py-2.5 text-xs font-extrabold tracking-wider uppercase text-[#0A1424] disabled:opacity-50"
              >
                {isSubmitting
                  ? 'Connecting...'
                  : authTab === 'signup'
                    ? 'Create Account'
                    : 'Sign In'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default AuthPortal;
