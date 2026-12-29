import type {
  PlayerHudStats,
  PlayerRank,
  RankProgress,
} from '../types/modes';

export interface RankTierDefinition {
  rank: PlayerRank;
  minXp: number;
  maxXp: number | null;
}

export const RANK_TIERS: readonly RankTierDefinition[] = Object.freeze([
  { rank: 'Cadet', minXp: 0, maxXp: 100 },
  { rank: 'Bug Hunter', minXp: 100, maxXp: 300 },
  { rank: 'Sync Sensei', minXp: 300, maxXp: null },
]);

export const DEFAULT_PLAYER_HUD_STATS: Readonly<PlayerHudStats> = Object.freeze({
  xp: 0,
  starsEarned: 0,
  maxStars: 3,
  badges: [],
  sfxMuted: false,
});

/** Total XP available across all 3 Dojo quests (+100, +150, +200). */
export const MAX_TOTAL_XP = 450;

/** Dashboard profile title for a rank (`Cadet` tier is shown as `Netcode Cadet`). */
export function getRankTitle(rank: PlayerRank): string {
  return rank === 'Cadet' ? 'Netcode Cadet' : rank;
}

/** Two-letter avatar initials from an email or display name. */
export function getInitials(nameOrEmail: string | null | undefined): string {
  const base = (nameOrEmail ?? '').split('@')[0].trim();
  if (!base) return 'DD';
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  const letters =
    parts.length >= 2 ? parts[0][0] + parts[1][0] : base.slice(0, 2);
  return letters.toUpperCase();
}

/**
 * Computes the user's current Cyber-Dojo Rank (`Cadet` -> `Bug Hunter` -> `Sync Sensei`)
 * and percentage progress toward the next rank tier.
 */
export function computeRankProgress(rawXp: number): RankProgress {
  const currentXp = Math.max(0, Math.floor(Number.isFinite(rawXp) ? rawXp : 0));

  if (currentXp < 100) {
    return {
      rank: 'Cadet',
      nextRank: 'Bug Hunter',
      currentXp,
      tierMinXp: 0,
      tierMaxXp: 100,
      progressPercent: Math.min(100, Math.max(0, (currentXp / 100) * 100)),
    };
  }

  if (currentXp < 300) {
    const span = 300 - 100;
    const withinTier = currentXp - 100;
    return {
      rank: 'Bug Hunter',
      nextRank: 'Sync Sensei',
      currentXp,
      tierMinXp: 100,
      tierMaxXp: 300,
      progressPercent: Math.min(100, Math.max(0, (withinTier / span) * 100)),
    };
  }

  return {
    rank: 'Sync Sensei',
    nextRank: null,
    currentXp,
    tierMinXp: 300,
    tierMaxXp: null,
    progressPercent: 100,
  };
}
