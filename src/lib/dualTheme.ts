import type { AppMode } from '../types/modes';

export interface BodyClassTarget {
  classList: {
    add: (...tokens: string[]) => void;
    remove: (...tokens: string[]) => void;
    contains: (token: string) => boolean;
  };
  dataset?: DOMStringMap | Record<string, string | undefined>;
}

export function isModePro(mode: AppMode): boolean {
  return mode === 'pro';
}

/**
 * Synchronizes `body.mode-pro` across the entire website whenever the active mode changes.
 * Accepts an optional `target` element for deterministic unit testing in non-DOM environments.
 */
export function syncBodyModeClass(
  isProMode: boolean,
  target?: BodyClassTarget | null,
): void {
  const bodyEl: BodyClassTarget | null =
    target !== undefined
      ? target
      : typeof document !== 'undefined' && document.body
        ? document.body
        : null;

  if (!bodyEl) return;

  if (isProMode) {
    bodyEl.classList.add('mode-pro');
    bodyEl.classList.remove('mode-gamified');
    if (bodyEl.dataset) {
      bodyEl.dataset.themeMode = 'pro';
    }
  } else {
    bodyEl.classList.remove('mode-pro');
    bodyEl.classList.add('mode-gamified');
    if (bodyEl.dataset) {
      bodyEl.dataset.themeMode = 'gamified';
    }
  }
}
