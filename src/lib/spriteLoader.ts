export const SPRITE_PATHS = Object.freeze({
  ronin: '/art/sprites/ronin-player.png',
  sentinel: '/art/sprites/sentinel-boss.png',
  slash: '/art/sprites/slash-vfx.png',
  orbCyan: '/art/sprites/spirit-orb.png',
  orbCrimson: '/art/sprites/spirit-orb-crimson.png',
});

export interface GameSpriteSet {
  ronin: HTMLImageElement | null;
  sentinel: HTMLImageElement | null;
  slash: HTMLImageElement | null;
  orbCyan: HTMLImageElement | null;
  orbCrimson: HTMLImageElement | null;
  readyCount: number;
  allReady: boolean;
}

type SpriteKey = 'ronin' | 'sentinel' | 'slash' | 'orbCyan' | 'orbCrimson';

const loadedImages: Record<SpriteKey, HTMLImageElement | null> = {
  ronin: null,
  sentinel: null,
  slash: null,
  orbCyan: null,
  orbCrimson: null,
};

let loadStarted = false;
const listeners = new Set<() => void>();

function notifyAll(): void {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

export function getLoadedGameSprites(): GameSpriteSet {
  const keys: SpriteKey[] = ['ronin', 'sentinel', 'slash', 'orbCyan', 'orbCrimson'];
  let readyCount = 0;
  for (const k of keys) {
    const img = loadedImages[k];
    if (img && img.complete && img.naturalWidth > 0) {
      readyCount += 1;
    }
  }
  return {
    ronin: loadedImages.ronin,
    sentinel: loadedImages.sentinel,
    slash: loadedImages.slash,
    orbCyan: loadedImages.orbCyan,
    orbCrimson: loadedImages.orbCrimson,
    readyCount,
    allReady: readyCount === keys.length,
  };
}

/**
 * SSR-safe singleton preloader for all 5 studio anime PNG sprites in `/art/sprites/`.
 * Returns an unsubscribe callback.
 */
export function preloadGameSprites(onLoaded?: () => void): () => void {
  if (onLoaded) listeners.add(onLoaded);

  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return () => {
      if (onLoaded) listeners.delete(onLoaded);
    };
  }

  if (!loadStarted) {
    loadStarted = true;
    const keys: SpriteKey[] = ['ronin', 'sentinel', 'slash', 'orbCyan', 'orbCrimson'];
    for (const key of keys) {
      const img = new Image();
      img.onload = () => {
        loadedImages[key] = img;
        notifyAll();
      };
      img.onerror = () => {
        loadedImages[key] = null;
        notifyAll();
      };
      img.src = SPRITE_PATHS[key];
      if (img.complete && img.naturalWidth > 0) {
        loadedImages[key] = img;
      }
    }
  }

  return () => {
    if (onLoaded) listeners.delete(onLoaded);
  };
}
