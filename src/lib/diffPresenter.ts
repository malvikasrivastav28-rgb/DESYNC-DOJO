import type { FieldDiff } from '../engine';

export interface EnrichedFieldDiff extends FieldDiff {
  /** Absolute numeric magnitude difference formatted to match field precision, or `null` for non-numeric diffs. */
  delta: string | null;
  /** Formatted one-line summary, e.g. `bullets[0].y: Server 182.0000 | Client 176.4000 (Δ = 5.6000)`. */
  summaryLine: string;
  /** Friendly entity title for Gamified Detective Clue Cards (e.g., `Projectile #0 Position`). */
  objectLabel: string;
  /** Short anomaly classification badge for Gamified Detective Clue Cards. */
  clueCategory: string;
  /** Plain-English explanation of what this mismatch means in the simulation. */
  plainExplanation: string;
}

const PURE_INT_RE = /^-?\d+$/;
const FLOAT_DECIMALS_RE = /^-?\d+\.(\d+)$/;

/**
 * Computes formatted `|server - client|` numeric delta matching the decimal precision of the formatted values,
 * returning `null` when either value is non-numeric (`(missing)`, `NaN`, `Infinity`, objects, etc.).
 */
export function computeNumericDelta(
  serverStr: string,
  clientStr: string,
): string | null {
  const sTrim = serverStr.trim();
  const cTrim = clientStr.trim();
  if (!sTrim || !cTrim) return null;

  const sNum = Number(sTrim);
  const cNum = Number(cTrim);
  if (!Number.isFinite(sNum) || !Number.isFinite(cNum)) {
    return null;
  }

  const absDiff = Math.abs(sNum - cNum);

  if (PURE_INT_RE.test(sTrim) && PURE_INT_RE.test(cTrim)) {
    return String(Math.round(absDiff));
  }

  const sMatch = FLOAT_DECIMALS_RE.exec(sTrim);
  const cMatch = FLOAT_DECIMALS_RE.exec(cTrim);
  const decimals = Math.max(
    sMatch ? sMatch[1].length : 0,
    cMatch ? cMatch[1].length : 0,
    4,
  );

  return absDiff.toFixed(decimals);
}

/**
 * Formats a PRD 2.3 summary string:
 * e.g. `bullets[0].y: Server 182.0000 | Client 176.4000 (Δ = 5.6000)`
 */
export function formatDiffSummaryLine(
  diff: FieldDiff,
  precomputedDelta?: string | null,
): string {
  const delta =
    precomputedDelta !== undefined
      ? precomputedDelta
      : computeNumericDelta(diff.server, diff.client);

  if (delta !== null) {
    return `${diff.path}: Server ${diff.server} | Client ${diff.client} (Δ = ${delta})`;
  }
  return `${diff.path}: Server ${diff.server} | Client ${diff.client}`;
}

/**
 * Maps a variable path (`bullets[0].y`, `p2.hp`, `rngState`, etc.) into a game-object detective clue descriptor
 * for Gamified modes (Dojo & Chaos).
 */
export function describeDiffClue(path: string): {
  objectLabel: string;
  clueCategory: string;
} {
  const bulletPropMatch = /^bullets\[(\d+)\]\.(\w+)$/.exec(path);
  if (bulletPropMatch) {
    const idx = bulletPropMatch[1];
    const prop = bulletPropMatch[2];
    if (prop === 'x' || prop === 'y') {
      return {
        objectLabel: `Projectile #${idx} Position (${prop.toUpperCase()})`,
        clueCategory: 'Trajectory Drift',
      };
    }
    return {
      objectLabel: `Projectile #${idx} Velocity (${prop.toUpperCase()})`,
      clueCategory: 'Spread / Velocity Drift',
    };
  }

  const bulletItemMatch = /^bullets\[(\d+)\]$/.exec(path);
  if (bulletItemMatch) {
    return {
      objectLabel: `Projectile #${bulletItemMatch[1]} Lifecycle`,
      clueCategory: 'Ghost Projectile',
    };
  }

  if (path.startsWith('p1.')) {
    const prop = path.slice(3);
    if (prop === 'x' || prop === 'y') {
      return {
        objectLabel: `Player (P1) Position (${prop.toUpperCase()})`,
        clueCategory: 'Movement Drift',
      };
    }
    if (prop === 'vx' || prop === 'vy') {
      return {
        objectLabel: `Player (P1) Velocity (${prop.toUpperCase()})`,
        clueCategory: 'Velocity Drift',
      };
    }
    if (prop === 'hp') {
      return {
        objectLabel: 'Player (P1) Health',
        clueCategory: 'HP Mismatch',
      };
    }
    return {
      objectLabel: `Player (P1) ${prop.charAt(0).toUpperCase()}${prop.slice(1)}`,
      clueCategory: 'Cooldown Drift',
    };
  }

  if (path.startsWith('p2.')) {
    const prop = path.slice(3);
    if (prop === 'hp') {
      return {
        objectLabel: 'Target Bot (P2) Health',
        clueCategory: 'Hit Registration Mismatch',
      };
    }
    if (prop === 'x' || prop === 'y' || prop === 'vx' || prop === 'vy') {
      return {
        objectLabel: `Target Bot (P2) Motion (${prop.toUpperCase()})`,
        clueCategory: 'Oscillation / Impact Drift',
      };
    }
    return {
      objectLabel: `Target Bot (P2) ${prop.charAt(0).toUpperCase()}${prop.slice(1)}`,
      clueCategory: 'Timer Mismatch',
    };
  }

  if (path.startsWith('orb.')) {
    const prop = path.slice(4);
    return {
      objectLabel: `Spirit Orb (${prop.toUpperCase()})`,
      clueCategory: prop === 'vx' || prop === 'vy' ? 'Velocity Drift' : 'Orb Split',
    };
  }

  if (path === 'parries') {
    return {
      objectLabel: 'Parry Counter',
      clueCategory: 'Hit Registration Split',
    };
  }

  if (path.startsWith('player.')) {
    return {
      objectLabel: `Blade / Gate (${path.slice(7)})`,
      clueCategory: 'Deflect Desync',
    };
  }

  if (path.startsWith('runner.')) {
    const prop = path.slice(7);
    if (prop === 'y' || prop === 'vy') {
      return {
        objectLabel: `Sky Runner ${prop.toUpperCase()}`,
        clueCategory: 'Jump / Gravity Drift',
      };
    }
    if (prop === 'hearts') {
      return {
        objectLabel: 'Runner Hearts',
        clueCategory: 'Fatal Desync',
      };
    }
    if (prop === 'dashTicks') {
      return {
        objectLabel: 'Dash i-Frames',
        clueCategory: 'Step Order Bug',
      };
    }
    return {
      objectLabel: `Runner ${prop.charAt(0).toUpperCase()}${prop.slice(1)}`,
      clueCategory: 'Runner Desync',
    };
  }

  const obsMatch = /^obstacles\[(\d+)\](?:\.(\w+))?$/.exec(path);
  if (obsMatch) {
    return {
      objectLabel: `Laser / Barrier #${obsMatch[1]}${obsMatch[2] ? ` (${obsMatch[2]})` : ''}`,
      clueCategory: 'Obstacle Divergence',
    };
  }

  if (path === 'rngState') {
    return {
      objectLabel: 'Seeded PRNG State',
      clueCategory: 'RNG Desync',
    };
  }

  return {
    objectLabel: path || 'State Root',
    clueCategory: 'Determinism Break',
  };
}

/**
 * Returns a concise plain-English explanation of what a diverged state path means.
 */
export function explainDiffPlainly(path: string): string {
  const bulletPropMatch = /^bullets\[(\d+)\]\.(\w+)$/.exec(path);
  if (bulletPropMatch) {
    const prop = bulletPropMatch[2];
    if (prop === 'y') {
      return 'Client bullet is at a different vertical height than the Server bullet.';
    }
    if (prop === 'x') {
      return 'Client bullet is further ahead or behind horizontally than the Server bullet.';
    }
    return 'Client bullet is flying at a different speed or angle than the Server bullet.';
  }

  if (/^bullets\[\d+\]$/.test(path)) {
    return 'A bullet exists on one screen but has already disappeared or not spawned on the other.';
  }

  if (path === 'p2.hp') {
    return 'Server and Client disagree on how much health the Target Bot has left.';
  }
  if (path.startsWith('p2.cooldown')) {
    return 'Server and Client disagree on the Target Bot hit-flash or respawn timer.';
  }
  if (path.startsWith('p2.')) {
    return 'Server and Client disagree on the Target Bot position or movement.';
  }
  if (path.startsWith('p1.')) {
    return "Server and Client disagree on the Player's position, health, or movement.";
  }
  if (path.startsWith('orb.')) {
    return 'The Spirit Orb split into separate trajectories between your screen and the Server.';
  }
  if (path === 'parries') {
    return 'Server and Client disagree on whether your Parry Slash deflected the orb.';
  }
  if (path.startsWith('player.hearts')) {
    return 'Server and Client disagree on whether the orb passed through your energy gate.';
  }
  if (path.startsWith('runner.')) {
    const prop = path.slice(7);
    if (prop === 'y' || prop === 'vy') {
      return 'Your Client runner is at a different jump height or vertical speed than the Server runner.';
    }
    if (prop === 'hearts') {
      return 'Server and Client disagree on whether you survived the obstacle hit.';
    }
    if (prop === 'dashTicks') {
      return 'Dash invulnerability frames fell out of sync between Server and Client.';
    }
    return 'Server and Client disagree on the Sky Runner state.';
  }
  if (/^obstacles\[\d+\]/.test(path)) {
    return 'A Laser Gate or Barrier Crystal spawned or shifted differently between Server and Client.';
  }
  if (path === 'rngState') {
    return 'Server and Client random number generators are out of sequence.';
  }
  return 'Client value diverged from the Authoritative Server state.';
}

/**
 * Enriches raw PRD 1.3 `FieldDiff[]` entries with numeric deltas, formatted summary lines, and detective clue metadata.
 */
export function enrichFieldDiffs(diffs: readonly FieldDiff[]): EnrichedFieldDiff[] {
  return diffs.map((diff) => {
    const delta = computeNumericDelta(diff.server, diff.client);
    const summaryLine = formatDiffSummaryLine(diff, delta);
    const { objectLabel, clueCategory } = describeDiffClue(diff.path);
    const plainExplanation = explainDiffPlainly(diff.path);
    return {
      ...diff,
      delta,
      summaryLine,
      objectLabel,
      clueCategory,
      plainExplanation,
    };
  });
}

/**
 * Collects every exact leaf path AND ancestor branch path (e.g. `"bullets[0].y"` -> `"bullets"`, `"bullets[0]"`, `"bullets[0].y"`)
 * so Pro Mode's expandable raw JSON tree can highlight diverged branches at every depth.
 */
export function collectDivergedTreePaths(diffs: readonly FieldDiff[]): Set<string> {
  const result = new Set<string>();

  for (let i = 0; i < diffs.length; i += 1) {
    const fullPath = diffs[i].path;
    if (!fullPath) continue;
    result.add(fullPath);

    for (let c = 0; c < fullPath.length; c += 1) {
      const ch = fullPath[c];
      if (ch === '.' || ch === '[') {
        if (c > 0) {
          result.add(fullPath.slice(0, c));
        }
      }
    }
  }

  return result;
}
