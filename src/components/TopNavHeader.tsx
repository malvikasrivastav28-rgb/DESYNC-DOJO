import { useMemo } from 'react';
import {
  LogOut,
  SlidersHorizontal,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { computeRankProgress } from '../lib/gamification';
import type { DojoAuthSession } from '../types/auth';
import type { AppMode, PlayerHudStats, PlayerRank } from '../types/modes';

export interface TopNavHeaderProps {
  activeMode: AppMode;
  onSelectMode: (mode: AppMode) => void;
  onToggleProMode: () => void;
  playerStats: PlayerHudStats;
  onToggleSfxMute: () => void;
  authSession?: DojoAuthSession | null;
  onSignOut?: () => void;
}

const MODE_TABS: ReadonlyArray<{
  mode: AppMode;
  label: string;
}> = [
  { mode: 'dashboard', label: 'World Map' },
  { mode: 'dojo', label: 'Quests' },
  { mode: 'chaos', label: 'Aether Duel' },
  { mode: 'pro', label: 'Pro Mode' },
];

const PRO_MODE_TABS = MODE_TABS.filter((t) => t.mode !== 'dashboard');

function getRankColor(rank: PlayerRank): string {
  if (rank === 'Sync Sensei') return 'text-[#F2C27B]';
  if (rank === 'Bug Hunter') return 'text-[#9C8FD1]';
  return 'text-[#7FA3C8]';
}

export function TopNavHeader({
  activeMode,
  onSelectMode,
  onToggleProMode,
  playerStats,
  onToggleSfxMute,
  authSession,
  onSignOut,
}: TopNavHeaderProps) {
  const isProMode = activeMode === 'pro';
  const rankProgress = useMemo(
    () => computeRankProgress(playerStats.xp),
    [playerStats.xp],
  );

  // ==========================================================================
  // CLEAN PRO MODE HEADER (100% zero gamification)
  // ==========================================================================
  if (isProMode) {
    return (
      <header
        data-visual-mode="pro"
        className="h-14 border-b border-[#1F3558] bg-[#13233D]/95 px-4 font-mono text-xs text-[#E8EEF7]"
      >
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onSelectMode('dashboard')}
            data-testid="nav-home-btn"
            className="flex cursor-pointer items-center gap-2 hover:text-white"
          >
            <span className="inline-block h-2 w-2 bg-[#7FA3C8]" />
            <span className="font-semibold tracking-wider">DESYNC DOJO</span>
            <span className="border border-[#1F3558] bg-[#0A1424] px-1.5 py-0.5 text-[10px] text-[#7FA3C8]">
              DEVTOOLS WORKSPACE
            </span>
          </button>

          <nav
            role="tablist"
            aria-label="Application Modes"
            className="flex items-center gap-1 border border-[#1F3558] bg-[#0A1424] p-0.5"
          >
            {PRO_MODE_TABS.map((tab) => {
              const selected = activeMode === tab.mode;
              return (
                <button
                  key={tab.mode}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`mode-tab-${tab.mode}`}
                  onClick={() => onSelectMode(tab.mode)}
                  className={`cursor-pointer px-2.5 py-1 text-xs ${
                    selected
                      ? 'bg-[#1F3558] font-semibold text-[#E8EEF7]'
                      : 'text-[#7FA3C8] hover:text-[#E8EEF7]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {authSession && (
              <span
                data-testid="auth-session-badge"
                className="border border-[#1F3558] bg-[#0A1424] px-2 py-0.5 text-[11px] text-[#7FA3C8]"
              >
                {authSession.kind === 'guest'
                  ? 'GUEST'
                  : authSession.email ?? authSession.displayName}
              </span>
            )}
            <button
              type="button"
              onClick={onToggleProMode}
              aria-pressed={true}
              data-testid="pro-mode-toggle"
              className="cursor-pointer border border-[#7FA3C8]/45 bg-[#1F3558] px-2.5 py-1 text-xs font-medium hover:bg-[#284572]"
            >
              Exit Pro Mode
            </button>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                data-testid="auth-sign-out-btn"
                className="cursor-pointer border border-[#1F3558] bg-[#0A1424] px-2.5 py-1 text-xs text-[#7FA3C8] hover:text-[#E8EEF7]"
              >
                Sign Out
              </button>
            )}
          </div>
        </div>
      </header>
    );
  }

  // ==========================================================================
  // SINGLE SLIM h-14 CODÉDEX-STYLE TOP BAR
  // ==========================================================================
  const starsArray = Array.from(
    { length: Math.max(1, playerStats.maxStars) },
    (_, idx) => idx < playerStats.starsEarned,
  );

  const xpBarVisualPercent =
    rankProgress.tierMaxXp !== null
      ? Math.min(100, Math.max(0, (rankProgress.currentXp / rankProgress.tierMaxXp) * 100))
      : 100;

  return (
    <header
      data-visual-mode="gamified"
      className="sticky top-0 z-30 h-14 border-b border-[#E8EEF7]/12 bg-[#0A1424]/82 px-4 backdrop-blur-md"
    >
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-3">
        {/* Brand + 4 Clean Tabs */}
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => onSelectMode('dashboard')}
            data-testid="nav-home-btn"
            className="flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap"
          >
            <span className="h-3 w-1 rounded-full bg-[#7FA3C8]" />
            <span className="-ml-1 h-3 w-1 rounded-full bg-[#F2C27B]" />
            <span className="font-editorial text-base font-bold tracking-tight text-[#E8EEF7]">
              Desync Dojo
            </span>
          </button>

          <nav
            role="tablist"
            aria-label="Application Modes"
            className="flex items-center gap-1"
          >
            {MODE_TABS.map((tab) => {
              const selected = activeMode === tab.mode;
              return (
                <button
                  key={tab.mode}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`mode-tab-${tab.mode}`}
                  onClick={() => onSelectMode(tab.mode)}
                  className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    selected
                      ? 'bg-[#1F3558]/80 text-[#F2C27B]'
                      : 'text-[#7FA3C8] hover:bg-[#13233D]/70 hover:text-[#E8EEF7]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Compact Codédex-style XP + Rank Pill, SFX, Pro Switch, Sign Out */}
        <div
          data-testid="gamified-player-hud"
          className="gamified-only flex items-center gap-2.5"
        >
          <div className="flex items-center gap-2 rounded-full border border-[#E8EEF7]/14 bg-[#13233D]/80 px-3 py-1">
            <span
              data-testid="player-rank-badge"
              className={`font-mono text-[10px] font-bold tracking-wider uppercase ${getRankColor(
                rankProgress.rank,
              )}`}
            >
              {rankProgress.rank}
            </span>
            <span className="text-[#E8EEF7]/25">•</span>
            <div
              data-testid="player-xp-bar"
              className="flex items-center gap-2"
            >
              <span className="font-mono text-[10px] font-semibold text-[#E8EEF7]">
                {rankProgress.currentXp}
                {rankProgress.tierMaxXp !== null
                  ? ` / ${rankProgress.tierMaxXp} XP`
                  : ' XP'}
              </span>
              <div className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-[#0A1424] sm:block">
                <div
                  style={{ width: `${xpBarVisualPercent}%` }}
                  className="h-full rounded-full bg-[#F2C27B] transition-all duration-500"
                />
              </div>
            </div>
            <div
              data-testid="player-mission-stars"
              aria-label={`${playerStats.starsEarned} of ${playerStats.maxStars} Mission Stars`}
              className="hidden items-center gap-0.5 md:flex"
            >
              {starsArray.map((earned, idx) => (
                <Star
                  key={idx}
                  className={`h-2.5 w-2.5 ${
                    earned ? 'fill-[#F2C27B] text-[#F2C27B]' : 'text-[#E8EEF7]/25'
                  }`}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleSfxMute}
            aria-pressed={!playerStats.sfxMuted}
            data-testid="sfx-mute-toggle"
            title={playerStats.sfxMuted ? 'Unmute SFX' : 'Mute SFX'}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#E8EEF7]/12 bg-[#13233D]/60 text-[#7FA3C8] hover:text-[#E8EEF7]"
          >
            {playerStats.sfxMuted ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
            <span className="sr-only">SFX</span>
          </button>

          <button
            type="button"
            onClick={onToggleProMode}
            aria-pressed={false}
            data-testid="pro-mode-toggle"
            className="hidden cursor-pointer items-center gap-1.5 rounded-md border border-[#E8EEF7]/16 bg-[#13233D]/70 px-2.5 py-1 font-mono text-[10px] font-semibold text-[#E8EEF7] hover:border-[#7FA3C8] sm:inline-flex"
          >
            <SlidersHorizontal className="h-3 w-3 text-[#7FA3C8]" />
            <span>Pro Mode</span>
          </button>

          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              data-testid="auth-sign-out-btn"
              title="Sign Out"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#E8EEF7]/12 bg-[#13233D]/60 text-[#7FA3C8] hover:text-[#E56F76]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="sr-only">Sign Out</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

export default TopNavHeader;
