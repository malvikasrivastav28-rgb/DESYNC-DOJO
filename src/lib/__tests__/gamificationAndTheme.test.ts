import { describe, expect, it, vi } from 'vitest';
import { isModePro, syncBodyModeClass, type BodyClassTarget } from '../dualTheme';
import { computeRankProgress } from '../gamification';
import { createModeLifecycleController } from '../modeLifecycle';

function createMockBody(): {
  target: BodyClassTarget;
  classes: Set<string>;
  dataset: Record<string, string | undefined>;
} {
  const classes = new Set<string>();
  const dataset: Record<string, string | undefined> = {};

  const target: BodyClassTarget = {
    classList: {
      add: (...tokens: string[]) => tokens.forEach((t) => classes.add(t)),
      remove: (...tokens: string[]) => tokens.forEach((t) => classes.delete(t)),
      contains: (token: string) => classes.has(token),
    },
    dataset,
  };

  return { target, classes, dataset };
}

describe('PRD 3.1 — Dual-Theme Body Sync, Rank Progression & Mode Lifecycle', () => {
  it('computes Cadet -> Bug Hunter -> Sync Sensei rank tiers and XP bar percentages', () => {
    const cadet = computeRankProgress(50);
    expect(cadet.rank).toBe('Cadet');
    expect(cadet.nextRank).toBe('Bug Hunter');
    expect(cadet.progressPercent).toBe(50);

    const hunter = computeRankProgress(200);
    expect(hunter.rank).toBe('Bug Hunter');
    expect(hunter.nextRank).toBe('Sync Sensei');
    expect(hunter.progressPercent).toBe(50);

    const sensei = computeRankProgress(450);
    expect(sensei.rank).toBe('Sync Sensei');
    expect(sensei.nextRank).toBeNull();
    expect(sensei.progressPercent).toBe(100);
  });

  it('toggles body.mode-pro cleanly across the entire document body', () => {
    const mockBody = createMockBody();

    expect(isModePro('dojo')).toBe(false);
    expect(isModePro('chaos')).toBe(false);
    expect(isModePro('pro')).toBe(true);

    syncBodyModeClass(true, mockBody.target);
    expect(mockBody.classes.has('mode-pro')).toBe(true);
    expect(mockBody.classes.has('mode-gamified')).toBe(false);
    expect(mockBody.dataset.themeMode).toBe('pro');

    syncBodyModeClass(false, mockBody.target);
    expect(mockBody.classes.has('mode-pro')).toBe(false);
    expect(mockBody.classes.has('mode-gamified')).toBe(true);
    expect(mockBody.dataset.themeMode).toBe('gamified');
  });

  it('stops active intervals, timeouts, and custom animation disposers cleanly on mode switch', () => {
    vi.useFakeTimers();
    try {
      const lifecycle = createModeLifecycleController();
      let intervalTicks = 0;
      let timeoutFired = false;
      let customLoopStopped = false;

      const intervalId = setInterval(() => {
        intervalTicks += 1;
      }, 20);
      lifecycle.trackInterval(intervalId);

      const timeoutId = setTimeout(() => {
        timeoutFired = true;
      }, 100);
      lifecycle.trackTimeout(timeoutId);

      lifecycle.registerCleanup(() => {
        customLoopStopped = true;
      });

      expect(lifecycle.getActiveCount()).toBe(3);

      vi.advanceTimersByTime(45);
      expect(intervalTicks).toBe(2);
      expect(timeoutFired).toBe(false);

      let appliedMode = 'dojo';
      lifecycle.switchMode('dojo', 'pro', (next) => {
        appliedMode = next;
      });

      expect(appliedMode).toBe('pro');
      expect(customLoopStopped).toBe(true);
      expect(lifecycle.getActiveCount()).toBe(0);

      // Advance timers well past 200ms: neither interval nor timeout should fire after switchMode!
      vi.advanceTimersByTime(250);
      expect(intervalTicks).toBe(2);
      expect(timeoutFired).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
