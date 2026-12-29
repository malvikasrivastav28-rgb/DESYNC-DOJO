import type { AppMode } from '../types/modes';

export type LifecycleDisposer = () => void;

export interface ModeLifecycleController {
  /** Registers a cleanup callback (timer, animation frame, audio node, key listener) for the active mode. */
  registerCleanup: (disposer: LifecycleDisposer) => () => void;
  /** Convenience wrapper registering an interval ID so it is guaranteed to clear on mode switch. */
  trackInterval: (intervalId: ReturnType<typeof setInterval>) => void;
  /** Convenience wrapper registering a timeout ID so it is guaranteed to clear on mode switch. */
  trackTimeout: (timeoutId: ReturnType<typeof setTimeout>) => void;
  /** Convenience wrapper registering a `requestAnimationFrame` handle so it cancels on mode switch. */
  trackAnimationFrame: (rafId: number) => void;
  /** Number of currently active tracked resources. */
  getActiveCount: () => number;
  /** Synchronously disposes and clears all active timers, animation loops, and cleanup callbacks. */
  teardownAll: () => void;
  /** Executes clean teardown before transitioning to `nextMode`. */
  switchMode: (currentMode: AppMode, nextMode: AppMode, onApply: (mode: AppMode) => void) => void;
}

/**
 * Coordinates clean resource teardown across mode switches (`Dojo` <-> `Chaos` <-> `Pro Mode`),
 * ensuring zero active timers, animation loops, or gamified effects leak across modes.
 */
export function createModeLifecycleController(): ModeLifecycleController {
  const disposers = new Set<LifecycleDisposer>();

  const registerCleanup = (disposer: LifecycleDisposer): (() => void) => {
    disposers.add(disposer);
    return () => {
      disposers.delete(disposer);
    };
  };

  const trackInterval = (intervalId: ReturnType<typeof setInterval>): void => {
    registerCleanup(() => {
      clearInterval(intervalId);
    });
  };

  const trackTimeout = (timeoutId: ReturnType<typeof setTimeout>): void => {
    registerCleanup(() => {
      clearTimeout(timeoutId);
    });
  };

  const trackAnimationFrame = (rafId: number): void => {
    registerCleanup(() => {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
    });
  };

  const teardownAll = (): void => {
    if (disposers.size === 0) return;
    const snapshot = Array.from(disposers);
    disposers.clear();
    for (let i = 0; i < snapshot.length; i += 1) {
      try {
        snapshot[i]();
      } catch {
        // Ensure a single disposer error never blocks remaining cleanups
      }
    }
  };

  const switchMode = (
    currentMode: AppMode,
    nextMode: AppMode,
    onApply: (mode: AppMode) => void,
  ): void => {
    if (currentMode === nextMode) return;
    teardownAll();
    onApply(nextMode);
  };

  const getActiveCount = (): number => disposers.size;

  return {
    registerCleanup,
    trackInterval,
    trackTimeout,
    trackAnimationFrame,
    getActiveCount,
    teardownAll,
    switchMode,
  };
}
