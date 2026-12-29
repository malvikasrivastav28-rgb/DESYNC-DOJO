import type { TickClassification } from '../engine';

export interface TimelineSummary {
  totalFrames: number;
  minTick: number;
  maxTick: number;
  greenCount: number;
  yellowCount: number;
  redCount: number;
  firstRedTick: number | null;
}

export interface TimelinePlaybackState {
  currentTick: number;
  isPlaying: boolean;
}

/**
 * Returns the earliest tick number classified as `"red"`, or `null` if no Red desync exists.
 */
export function findFirstRedTick(
  frames: readonly TickClassification[],
): number | null {
  for (let i = 0; i < frames.length; i += 1) {
    if (frames[i].status === 'red') {
      return frames[i].tick;
    }
  }
  return null;
}

/**
 * Computes aggregate Green / Yellow / Red counts, tick bounds, and `firstRedTick` across a timeline.
 */
export function summarizeTimeline(
  frames: readonly TickClassification[],
): TimelineSummary {
  if (frames.length === 0) {
    return {
      totalFrames: 0,
      minTick: 0,
      maxTick: 0,
      greenCount: 0,
      yellowCount: 0,
      redCount: 0,
      firstRedTick: null,
    };
  }

  let greenCount = 0;
  let yellowCount = 0;
  let redCount = 0;
  let firstRedTick: number | null = null;

  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    if (frame.status === 'green') {
      greenCount += 1;
    } else if (frame.status === 'yellow') {
      yellowCount += 1;
    } else {
      redCount += 1;
      if (firstRedTick === null) {
        firstRedTick = frame.tick;
      }
    }
  }

  return {
    totalFrames: frames.length,
    minTick: frames[0].tick,
    maxTick: frames[frames.length - 1].tick,
    greenCount,
    yellowCount,
    redCount,
    firstRedTick,
  };
}

/**
 * Resolves the array index of `targetTick` inside `frames`, falling back to the nearest valid index.
 */
export function findFrameIndexByTick(
  frames: readonly TickClassification[],
  targetTick: number,
): number {
  if (frames.length === 0) return -1;

  // O(1) direct offset check when ticks are contiguous
  const baseTick = frames[0].tick;
  const directIdx = targetTick - baseTick;
  if (
    directIdx >= 0 &&
    directIdx < frames.length &&
    frames[directIdx].tick === targetTick
  ) {
    return directIdx;
  }

  let closestIdx = 0;
  let closestDist = Math.abs(frames[0].tick - targetTick);
  for (let i = 1; i < frames.length; i += 1) {
    if (frames[i].tick === targetTick) {
      return i;
    }
    const dist = Math.abs(frames[i].tick - targetTick);
    if (dist < closestDist) {
      closestDist = dist;
      closestIdx = i;
    }
  }

  return closestIdx;
}

/**
 * Steps backward or forward by `delta` frames (e.g. `-1` or `+1`), clamping cleanly to timeline bounds.
 */
export function stepTimelineTick(
  frames: readonly TickClassification[],
  currentTick: number,
  delta: number,
): number {
  if (frames.length === 0) return currentTick;
  const currentIdx = findFrameIndexByTick(frames, currentTick);
  const nextIdx = Math.max(0, Math.min(frames.length - 1, currentIdx + delta));
  return frames[nextIdx].tick;
}

/**
 * Maps a horizontal pointer X coordinate across a scrubber track element into the exact hovered tick.
 */
export function pointerOffsetToTick(
  frames: readonly TickClassification[],
  clientX: number,
  trackLeft: number,
  trackWidth: number,
): number {
  if (frames.length === 0) return 0;
  if (trackWidth <= 0) return frames[0].tick;

  const ratio = Math.max(0, Math.min(1, (clientX - trackLeft) / trackWidth));
  const index = Math.min(
    frames.length - 1,
    Math.floor(ratio * frames.length),
  );
  return frames[index].tick;
}

/**
 * Atomic state transition for "Jump to First Red Tick":
 * Pauses playback (`isPlaying: false`) and jumps directly to `firstRedTick` in one step.
 */
export function applyJumpToFirstRed(
  state: TimelinePlaybackState,
  frames: readonly TickClassification[],
): TimelinePlaybackState & { jumped: boolean } {
  const firstRedTick = findFirstRedTick(frames);
  if (firstRedTick === null) {
    return {
      ...state,
      jumped: false,
    };
  }

  return {
    currentTick: firstRedTick,
    isPlaying: false,
    jumped: true,
  };
}
