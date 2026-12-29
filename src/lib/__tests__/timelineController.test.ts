import { describe, expect, it } from 'vitest';
import type { TickClassification } from '../../engine';
import {
  applyJumpToFirstRed,
  findFirstRedTick,
  pointerOffsetToTick,
  stepTimelineTick,
  summarizeTimeline,
} from '../timelineController';

function makeMockTimeline(
  statuses: Array<'green' | 'yellow' | 'red'>,
  startTick = 0,
): TickClassification[] {
  return statuses.map((status, idx) => ({
    tick: startTick + idx,
    status,
    diffs:
      status === 'red'
        ? [{ path: 'bullets[0].y', server: '145.0000', client: '145.0450' }]
        : [],
    serverHash: `aa0000${idx.toString(16).padStart(2, '0')}`,
    clientHash:
      status === 'red'
        ? `ff0000${idx.toString(16).padStart(2, '0')}`
        : `aa0000${idx.toString(16).padStart(2, '0')}`,
  }));
}

describe('PRD 2.2 — Timeline Scrubber Controller Logic', () => {
  it('summarizes Green/Yellow/Red frame counts and locates the exact first Red tick', () => {
    const frames = makeMockTimeline([
      'green',
      'green',
      'yellow',
      'yellow',
      'green',
      'red',
      'red',
    ]);

    expect(findFirstRedTick(frames)).toBe(5);
    expect(summarizeTimeline(frames)).toEqual({
      totalFrames: 7,
      minTick: 0,
      maxTick: 6,
      greenCount: 3,
      yellowCount: 2,
      redCount: 2,
      firstRedTick: 5,
    });

    const lagOnly = makeMockTimeline(['green', 'yellow', 'yellow', 'green']);
    expect(findFirstRedTick(lagOnly)).toBeNull();
  });

  it('steps -1 and +1 ticks cleanly and clamps at timeline boundaries (including non-zero start ticks)', () => {
    const proLogFrames = makeMockTimeline(
      ['green', 'green', 'yellow', 'red', 'red'],
      500,
    );

    expect(stepTimelineTick(proLogFrames, 500, -1)).toBe(500);
    expect(stepTimelineTick(proLogFrames, 500, 1)).toBe(501);
    expect(stepTimelineTick(proLogFrames, 503, 1)).toBe(504);
    expect(stepTimelineTick(proLogFrames, 504, 1)).toBe(504);
    expect(stepTimelineTick(proLogFrames, 504, -1)).toBe(503);
  });

  it('maps click and drag pointer positions accurately to timeline ticks', () => {
    const frames = makeMockTimeline(
      Array.from({ length: 10 }, (_, i) => (i >= 6 ? 'red' : 'green')),
    );

    // Track positioned at left = 100, width = 200 (20px per tick cell)
    expect(pointerOffsetToTick(frames, 80, 100, 200)).toBe(0); // Clamped left
    expect(pointerOffsetToTick(frames, 105, 100, 200)).toBe(0);
    expect(pointerOffsetToTick(frames, 205, 100, 200)).toBe(5);
    expect(pointerOffsetToTick(frames, 299, 100, 200)).toBe(9);
    expect(pointerOffsetToTick(frames, 450, 100, 200)).toBe(9); // Clamped right
  });

  it('atomically pauses playback and snaps to the earliest Red frame on Jump to First Red Tick', () => {
    const frames = makeMockTimeline([
      'green',
      'green',
      'yellow',
      'green',
      'red',
      'red',
    ]);

    const next = applyJumpToFirstRed({ currentTick: 1, isPlaying: true }, frames);
    expect(next).toEqual({
      currentTick: 4,
      isPlaying: false,
      jumped: true,
    });

    // When no Red ticks exist, playback state is untouched
    const cleanFrames = makeMockTimeline(['green', 'yellow', 'green']);
    const unchanged = applyJumpToFirstRed(
      { currentTick: 1, isPlaying: true },
      cleanFrames,
    );
    expect(unchanged).toEqual({
      currentTick: 1,
      isPlaying: true,
      jumped: false,
    });
  });
});
