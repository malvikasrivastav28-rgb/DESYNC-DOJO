import { useEffect, useState } from 'react';

export interface AnimeBackdropProps {
  /** Real painted WebP URL from `/art/`. */
  imageSrc: string;
  /** Tunes directional vignette so painted landmarks stay unobstructed. */
  variant?: 'portal' | 'dojo' | 'mission' | 'arena';
  /** When true, renders ONLY a static 12%-opacity blurred wash behind Pro Mode. */
  isProMode?: boolean;
  /** Smoothly crossfades `/art/success-dawn.webp` over the night scene on mission clear. */
  dawnOverlayActive?: boolean;
  className?: string;
}

const TWINKLING_STARS: ReadonlyArray<{
  left: string;
  top: string;
  size: number;
  delay: string;
}> = [
  { left: '8%', top: '14%', size: 2, delay: '0s' },
  { left: '19%', top: '26%', size: 1.5, delay: '1.2s' },
  { left: '31%', top: '11%', size: 2, delay: '2.6s' },
  { left: '44%', top: '22%', size: 1.5, delay: '0.8s' },
  { left: '57%', top: '16%', size: 2, delay: '3.1s' },
  { left: '68%', top: '28%', size: 1.5, delay: '1.9s' },
  { left: '77%', top: '12%', size: 2, delay: '0.4s' },
  { left: '89%', top: '21%', size: 1.5, delay: '2.3s' },
  { left: '14%', top: '38%', size: 1.5, delay: '3.8s' },
  { left: '62%', top: '9%', size: 1.5, delay: '1.5s' },
];

const LANTERN_MOTES: ReadonlyArray<{
  left: string;
  top: string;
  size: number;
  delay: string;
  duration: string;
}> = [
  { left: '14%', top: '76%', size: 3, delay: '0s', duration: '12s' },
  { left: '29%', top: '64%', size: 2.5, delay: '2.4s', duration: '14s' },
  { left: '48%', top: '80%', size: 3, delay: '1.1s', duration: '11.5s' },
  { left: '67%', top: '69%', size: 2.5, delay: '3.4s', duration: '13s' },
  { left: '81%', top: '74%', size: 3, delay: '0.7s', duration: '15s' },
  { left: '92%', top: '60%', size: 2, delay: '4.1s', duration: '12.5s' },
];

const VIGNETTE_BY_VARIANT: Record<NonNullable<AnimeBackdropProps['variant']>, string> = {
  // Left-biased soft scrim ONLY so the glowing cliffside dojo on the right stays unobstructed
  portal:
    'linear-gradient(95deg, rgba(10, 20, 36, 0.72) 0%, rgba(10, 20, 36, 0.40) 40%, rgba(10, 20, 36, 0.08) 68%, rgba(10, 20, 36, 0.24) 100%)',
  // Gentle radial edge vignette so 65-75% of the painted valley stays crisp & bright
  dojo:
    'radial-gradient(ellipse at 50% 45%, rgba(10, 20, 36, 0.14) 0%, rgba(10, 20, 36, 0.42) 72%, rgba(10, 20, 36, 0.78) 100%)',
  // Slightly deeper bottom fade behind frosted workspace cards
  mission:
    'linear-gradient(180deg, rgba(10, 20, 36, 0.28) 0%, rgba(10, 20, 36, 0.52) 44%, rgba(10, 20, 36, 0.86) 100%)',
  // Crisp sky arena framing
  arena:
    'linear-gradient(180deg, rgba(10, 20, 36, 0.34) 0%, rgba(10, 20, 36, 0.42) 55%, rgba(10, 20, 36, 0.80) 100%)',
};

/**
 * Full-bleed painted 2K WebP artwork backdrop with lightweight atmospheric motion
 * (twinkling stars, golden lantern motes, mouse-move parallax <= 10px, soft vignette, film grain).
 * In Pro Mode, renders ONLY a static, blurred 12%-opacity wash behind DevTools panels.
 */
export function AnimeBackdrop({
  imageSrc,
  variant = 'dojo',
  isProMode = false,
  dawnOverlayActive = false,
  className = '',
}: AnimeBackdropProps) {
  const [parallax, setParallax] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    if (isProMode || typeof window === 'undefined') return undefined;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return undefined;

    let rafId = 0;
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        setParallax({
          x: Math.round(-nx * 10 * 10) / 10,
          y: Math.round(-ny * 8 * 10) / 10,
        });
      });
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isProMode]);

  // CLEAN PRO MODE: Heavy blur, 12% opacity wash, ZERO stars/motes/parallax/grain
  if (isProMode) {
    return (
      <div
        aria-hidden="true"
        data-anime-backdrop="pro-wash"
        className={`pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#0A1424] ${className}`}
      >
        <img
          src={imageSrc}
          alt=""
          className="h-full w-full scale-110 object-cover object-center opacity-[0.12] blur-[24px]"
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      data-anime-backdrop={variant}
      className={`pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#0A1424] ${className}`}
    >
      {/* Painted 2K WebP Artwork with subtle mouse-move parallax */}
      <div
        className="absolute inset-0 transition-transform duration-300 ease-out will-change-transform"
        style={{
          transform: `translate3d(${parallax.x}px, ${parallax.y}px, 0) scale(1.03)`,
        }}
      >
        <img
          src={imageSrc}
          alt=""
          className="h-full w-full object-cover object-center"
        />

        {/* Smooth crossfade into golden sunrise artwork on Mission Complete */}
        <img
          src="/art/success-dawn.webp"
          alt=""
          className={`absolute inset-0 h-full w-full object-cover object-[50%_62%] transition-opacity duration-[1200ms] ease-out ${
            dawnOverlayActive ? 'opacity-75' : 'opacity-0'
          }`}
        />
      </div>

      {/* Soft directional vignette */}
      <div
        className="absolute inset-0"
        style={{ background: VIGNETTE_BY_VARIANT[variant] }}
      />

      {/* Slow twinkling star overlay specks */}
      {TWINKLING_STARS.map((star, idx) => (
        <span
          key={`star-${idx}`}
          className="dd-star-twinkle absolute rounded-full bg-[#E8EEF7]"
          style={{
            left: star.left,
            top: star.top,
            width: `${star.size}px`,
            height: `${star.size}px`,
            animationDelay: star.delay,
          }}
        />
      ))}

      {/* Gentle floating warm lantern-gold light motes */}
      {LANTERN_MOTES.map((mote, idx) => (
        <span
          key={`mote-${idx}`}
          className="dd-mote-float absolute rounded-full bg-[#F2C27B]"
          style={{
            left: mote.left,
            top: mote.top,
            width: `${mote.size}px`,
            height: `${mote.size}px`,
            animationDelay: mote.delay,
            animationDuration: mote.duration,
          }}
        />
      ))}

      {/* Faint film grain */}
      <div className="dd-grain absolute inset-0 opacity-75" />
    </div>
  );
}

export default AnimeBackdrop;
