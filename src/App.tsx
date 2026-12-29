import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AnimeBackdrop,
  AuthPortal,
  GamifiedCelebrationOverlay,
  TopNavHeader,
} from './components';
import { playArcadeSfx, stopAllArcadeSfx } from './lib/arcadeSfx';
import {
  mapSupabaseUserToSession,
  restoreAuthSession,
  signOutAuthSession,
} from './lib/authService';
import {
  fetchRemoteDojoProgress,
  loadLocalDojoProgress,
  persistQuestCompletion,
} from './lib/dojoPersistence';
import { isModePro, syncBodyModeClass } from './lib/dualTheme';
import { DEFAULT_PLAYER_HUD_STATS } from './lib/gamification';
import { createModeLifecycleController } from './lib/modeLifecycle';
import type { ParsedProLog } from './lib/proModeLog';
import { savedLogRowToParsedLog } from './lib/proLogPersistence';
import type { DojoQuestId } from './lib/dojoQuests';
import { supabase } from './lib/supabaseClient';
import {
  ChaosSandboxMode,
  DashboardMode,
  DojoMissionsMode,
  ProModeDebugger,
  type QuestClearedEvent,
} from './modes';
import type {
  AppMode,
  CelebrationEvent,
  DojoAuthSession,
  GamifiedMode,
  PlayerHudStats,
} from './types';

export interface DesyncDojoShellProps {
  /** Optional initial mode override (defaults to `'dojo'`). */
  initialMode?: AppMode;
  /** Optional initial HUD stats override for testing & persistence hydration. */
  initialPlayerStats?: PlayerHudStats;
  /** Optional initial celebration event override. */
  initialCelebration?: CelebrationEvent | null;
  /** Optional initial Pro Mode log override. */
  initialProLog?: ParsedProLog;
  /** Active authenticated user or Guest Demo session. */
  authSession?: DojoAuthSession | null;
  /** Callback invoked when the user clicks Sign Out in the top navigation bar. */
  onSignOut?: () => void;
}

export function DesyncDojoShell({
  initialMode = 'dashboard',
  initialPlayerStats = DEFAULT_PLAYER_HUD_STATS,
  initialCelebration = null,
  initialProLog,
  authSession = null,
  onSignOut,
}: DesyncDojoShellProps) {
  const [proLog, setProLog] = useState<ParsedProLog | undefined>(initialProLog);
  const [dojoStartQuestId, setDojoStartQuestId] = useState<
    DojoQuestId | undefined
  >(undefined);
  const [activeMode, setActiveMode] = useState<AppMode>(initialMode);
  const lastGamifiedModeRef = useRef<GamifiedMode>(
    initialMode === 'pro' ? 'dashboard' : initialMode,
  );

  const [playerStats, setPlayerStats] = useState<PlayerHudStats>(() => {
    if (initialPlayerStats !== DEFAULT_PLAYER_HUD_STATS) {
      return initialPlayerStats;
    }
    const saved = loadLocalDojoProgress(authSession?.userId);
    if (!saved) return DEFAULT_PLAYER_HUD_STATS;
    return {
      xp: saved.xp,
      starsEarned: Math.min(3, saved.solvedQuestIds.length),
      maxStars: 3,
      badges: saved.badges,
      sfxMuted: false,
    };
  });

  const [solvedQuestIds, setSolvedQuestIds] = useState<string[]>(() => {
    const saved = loadLocalDojoProgress(authSession?.userId);
    return saved ? saved.solvedQuestIds : [];
  });

  // Hydrate XP / Rank / Badges / solved quests from Supabase for signed-in users (RLS-isolated)
  const authedUserId =
    authSession?.kind === 'authenticated' ? authSession.userId : null;
  useEffect(() => {
    if (!authedUserId) return undefined;
    let active = true;
    void fetchRemoteDojoProgress(authedUserId).then((remote) => {
      if (!active || !remote) return;
      setSolvedQuestIds((prev) =>
        Array.from(new Set([...prev, ...remote.solvedQuestIds])),
      );
      setPlayerStats((prev) => ({
        ...prev,
        xp: Math.max(prev.xp, remote.xp),
        badges: Array.from(new Set([...prev.badges, ...remote.badges])),
        starsEarned: Math.min(
          prev.maxStars,
          Math.max(prev.starsEarned, remote.solvedQuestIds.length),
        ),
      }));
    });
    return () => {
      active = false;
    };
  }, [authedUserId]);

  const [celebration, setCelebration] = useState<CelebrationEvent | null>(
    initialCelebration,
  );

  const lifecycleRef = useRef(createModeLifecycleController());
  const proModeActive = isModePro(activeMode);

  // Synchronize `body.mode-pro` across the entire website on mount & mode changes
  useEffect(() => {
    syncBodyModeClass(proModeActive);
  }, [proModeActive]);

  // Dispose any active timers or animation loops on unmount
  useEffect(() => {
    const controller = lifecycleRef.current;
    return () => {
      controller.teardownAll();
      stopAllArcadeSfx();
    };
  }, []);

  const handleSelectMode = useCallback(
    (nextMode: AppMode) => {
      if (nextMode === activeMode) return;

      lifecycleRef.current.switchMode(activeMode, nextMode, (appliedMode) => {
        setCelebration(null);

        if (appliedMode === 'pro') {
          stopAllArcadeSfx();
          syncBodyModeClass(true);
        } else {
          lastGamifiedModeRef.current = appliedMode;
          syncBodyModeClass(false);
          playArcadeSfx('tab', {
            sfxMuted: playerStats.sfxMuted,
            isProMode: false,
          });
        }

        setActiveMode(appliedMode);
      });
    },
    [activeMode, playerStats.sfxMuted],
  );

  const handleToggleProMode = useCallback(() => {
    if (proModeActive) {
      handleSelectMode(lastGamifiedModeRef.current);
    } else {
      handleSelectMode('pro');
    }
  }, [proModeActive, handleSelectMode]);

  const handleToggleSfxMute = useCallback(() => {
    setPlayerStats((prev) => ({
      ...prev,
      sfxMuted: !prev.sfxMuted,
    }));
  }, []);

  const handleDojoQuestCleared = useCallback(
    ({ quest, submittedCode }: QuestClearedEvent) => {
      if (proModeActive) return;

      const alreadySolved = solvedQuestIds.includes(quest.id);
      const nextSolvedIds = alreadySolved
        ? solvedQuestIds
        : [...solvedQuestIds, quest.id];

      const nextXp = alreadySolved
        ? playerStats.xp
        : playerStats.xp + quest.xpReward;
      const nextBadges = playerStats.badges.includes(quest.badgeTitle)
        ? playerStats.badges
        : [...playerStats.badges, quest.badgeTitle];
      const nextStars = Math.min(playerStats.maxStars, nextSolvedIds.length);

      if (!alreadySolved) {
        setSolvedQuestIds(nextSolvedIds);
        setPlayerStats((prev) => ({
          ...prev,
          xp: nextXp,
          starsEarned: nextStars,
          badges: nextBadges,
        }));
      }

      const eventId = `quest-clear-${quest.id}-${Date.now()}`;
      setCelebration({
        id: eventId,
        headline: 'QUEST CLEARED!',
        xpAwarded: quest.xpReward,
        badgeTitle: quest.badgeTitle,
      });

      const timeoutId = setTimeout(() => {
        setCelebration((curr) => (curr?.id === eventId ? null : curr));
      }, 6000);
      lifecycleRef.current.trackTimeout(timeoutId);

      // Persist solved mission & updated XP/Rank/Badges to Supabase (`mission_progress` & `user_stats`)
      void persistQuestCompletion({
        questId: quest.id,
        xpAwarded: quest.xpReward,
        totalXp: nextXp,
        badges: nextBadges,
        submittedCode,
        solvedQuestIds: nextSolvedIds,
        userId: authSession?.userId ?? null,
      });
    },
    [
      proModeActive,
      solvedQuestIds,
      playerStats.xp,
      playerStats.badges,
      playerStats.maxStars,
      authSession,
    ],
  );

  const activeSceneArt =
    lastGamifiedModeRef.current === 'chaos'
      ? '/art/arena-sky.webp'
      : lastGamifiedModeRef.current === 'dojo'
        ? dojoStartQuestId === 'quest-2-unlucky-crit'
          ? '/art/mission2-shrine.webp'
          : dojoStartQuestId === 'quest-3-teleporting-dash'
            ? '/art/mission3-bridge.webp'
            : '/art/mission1-rain-deck.webp'
        : '/art/dashboard-valley-night.webp';

  return (
    <div
      data-app-mode={activeMode}
      data-visual-mode={proModeActive ? 'pro' : 'gamified'}
      className={
        proModeActive
          ? 'relative min-h-screen bg-[#0A1424] font-mono text-[#E8EEF7]'
          : 'relative min-h-screen bg-[#0A1424] text-[#E8EEF7]'
      }
    >
      {proModeActive && (
        <AnimeBackdrop imageSrc={activeSceneArt} isProMode={true} className="!z-0" />
      )}

      <div className="relative z-10">
        <TopNavHeader
          activeMode={activeMode}
          onSelectMode={handleSelectMode}
          onToggleProMode={handleToggleProMode}
          playerStats={playerStats}
          onToggleSfxMute={handleToggleSfxMute}
          authSession={authSession}
          onSignOut={onSignOut}
        />

        <main className="w-full">
          {/* Gamified Celebration Overlay & Badge Toast (unmounted in Pro Mode) */}
          <GamifiedCelebrationOverlay
            celebration={celebration}
            isProMode={proModeActive}
            onDismiss={() => setCelebration(null)}
          />

          {activeMode === 'dashboard' && (
            <DashboardMode
              authSession={authSession}
              playerStats={playerStats}
              solvedQuestIds={solvedQuestIds}
              onPlayQuest={(questId) => {
                setDojoStartQuestId(questId as DojoQuestId);
                handleSelectMode('dojo');
              }}
              onLaunchMode={handleSelectMode}
              onOpenSavedLog={(row) => {
                setProLog(savedLogRowToParsedLog(row));
                handleSelectMode('pro');
              }}
            />
          )}

          {activeMode === 'dojo' && (
            <DojoMissionsMode
              key={dojoStartQuestId ?? 'default'}
              initialQuestId={dojoStartQuestId}
              solvedQuestIds={solvedQuestIds}
              onQuestCleared={handleDojoQuestCleared}
              sfxMuted={playerStats.sfxMuted}
            />
          )}

          {activeMode === 'chaos' && (
            <ChaosSandboxMode sfxMuted={playerStats.sfxMuted} />
          )}

          {activeMode === 'pro' && (
            <ProModeDebugger
              initialLog={proLog}
              userId={authSession?.userId ?? null}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<DojoAuthSession | null>(null);
  const [isHydrating, setIsHydrating] = useState<boolean>(true);

  useEffect(() => {
    let active = true;

    void restoreAuthSession().then((restored) => {
      if (!active) return;
      setSession(restored);
      setIsHydrating(false);
    });

    const subscription = supabase?.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      if (nextSession?.user) {
        setSession(mapSupabaseUserToSession(nextSession.user));
      }
    });

    return () => {
      active = false;
      subscription?.data.subscription.unsubscribe();
    };
  }, []);

  const handleSignOut = useCallback(async () => {
    stopAllArcadeSfx();
    await signOutAuthSession();
    setSession(null);
  }, []);

  if (isHydrating) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0A1424] text-xs font-medium text-[#7FA3C8]">
        Loading Desync Dojo...
      </div>
    );
  }

  if (!session) {
    return <AuthPortal onAuthenticated={setSession} />;
  }

  return (
    <DesyncDojoShell
      key={`${session.userId}-${session.preferredInitialMode ?? 'dashboard'}`}
      initialMode={session.preferredInitialMode ?? 'dashboard'}
      authSession={session}
      onSignOut={handleSignOut}
    />
  );
}
