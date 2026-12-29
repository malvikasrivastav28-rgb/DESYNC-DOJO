import { describe, expect, it } from 'vitest';
import {
  collectDivergedTreePaths,
  computeNumericDelta,
  describeDiffClue,
  enrichFieldDiffs,
  formatDiffSummaryLine,
} from '../diffPresenter';

describe('PRD 2.3 — Diff Presenter & JSON Tree Highlight Helpers', () => {
  it('computes formatted numeric deltas and exact PRD 2.3 summary lines', () => {
    expect(computeNumericDelta('182.0000', '176.4000')).toBe('5.6000');
    expect(computeNumericDelta('90', '100')).toBe('10');
    expect(computeNumericDelta('(missing)', '{x: 100}')).toBeNull();
    expect(computeNumericDelta('70', 'NaN')).toBeNull();

    const line = formatDiffSummaryLine({
      path: 'bullets[0].y',
      server: '182.0000',
      client: '176.4000',
    });
    expect(line).toBe('bullets[0].y: Server 182.0000 | Client 176.4000 (Δ = 5.6000)');
  });

  it('maps variable paths to detective Clue Card titles and categories', () => {
    expect(describeDiffClue('bullets[0].y')).toEqual({
      objectLabel: 'Projectile #0 Position (Y)',
      clueCategory: 'Trajectory Drift',
    });
    expect(describeDiffClue('p2.hp')).toEqual({
      objectLabel: 'Target Bot (P2) Health',
      clueCategory: 'Hit Registration Mismatch',
    });
    expect(describeDiffClue('rngState')).toEqual({
      objectLabel: 'Seeded PRNG State',
      clueCategory: 'RNG Desync',
    });

    const enriched = enrichFieldDiffs([
      { path: 'bullets[0].y', server: '182.0000', client: '176.4000' },
    ]);
    expect(enriched[0].delta).toBe('5.6000');
    expect(enriched[0].objectLabel).toBe('Projectile #0 Position (Y)');
  });

  it('collects ancestor and leaf paths for highlighting Pro Mode expandable JSON tree nodes', () => {
    const paths = collectDivergedTreePaths([
      { path: 'bullets[0].y', server: '182.0000', client: '176.4000' },
      { path: 'p2.hp', server: '90', client: '100' },
    ]);

    expect(paths.has('bullets')).toBe(true);
    expect(paths.has('bullets[0]')).toBe(true);
    expect(paths.has('bullets[0].y')).toBe(true);
    expect(paths.has('p2')).toBe(true);
    expect(paths.has('p2.hp')).toBe(true);
    expect(paths.has('p1')).toBe(false);
  });
});
