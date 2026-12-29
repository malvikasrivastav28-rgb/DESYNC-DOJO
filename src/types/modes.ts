export type AppMode = 'dashboard' | 'dojo' | 'chaos' | 'pro';

/** Gamified (non-Pro) modes the user can return to when leaving Pro Mode. */
export type GamifiedMode = Exclude<AppMode, 'pro'>;

export type PlayerRank = 'Cadet' | 'Bug Hunter' | 'Sync Sensei';

export interface RankProgress {
  rank: PlayerRank;
  nextRank: PlayerRank | null;
  currentXp: number;
  tierMinXp: number;
  tierMaxXp: number | null;
  progressPercent: number;
}

export interface PlayerHudStats {
  xp: number;
  starsEarned: number;
  maxStars: number;
  badges: string[];
  sfxMuted: boolean;
}

export interface CelebrationEvent {
  id: string;
  headline: string;
  xpAwarded: number;
  badgeTitle?: string;
}
