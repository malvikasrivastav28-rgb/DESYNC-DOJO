import type { SeededRng } from '../types/simulation';

export const DEFAULT_INITIAL_SEED = 0x5eed1234;

/**
 * Pure single-step Mulberry32 transition.
 * Takes a 32-bit integer seed and returns a uniform float in [0, 1) plus the next 32-bit unsigned seed.
 */
export function mulberry32Step(seed: number): { value: number; nextSeed: number } {
  const nextSeed = (seed + 0x6d2b79f5) >>> 0;
  let t = nextSeed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextSeed };
}

/**
 * Creates a deterministic Mulberry32 PRNG instance initialized from `initialSeed`.
 * Call `rng.getState()` after stepping to persist the updated seed back into `SimState.rngState`.
 */
export function createMulberry32(initialSeed: number): SeededRng {
  let state = initialSeed >>> 0;

  const next = (): number => {
    const result = mulberry32Step(state);
    state = result.nextSeed;
    return result.value;
  };

  const nextRange = (min: number, max: number): number => {
    return min + next() * (max - min);
  };

  const getState = (): number => state;

  return {
    next,
    nextRange,
    getState,
  };
}
