import { Award, CheckCircle2, X } from 'lucide-react';
import type { CelebrationEvent } from '../types/modes';

export interface GamifiedCelebrationOverlayProps {
  celebration: CelebrationEvent | null;
  isProMode: boolean;
  onDismiss: () => void;
}

/**
 * Renders celebratory `"MISSION CLEARED! +100 XP"` banners backed by `/art/success-dawn.webp`
 * exclusively in non-Pro modes. Returns `null` unconditionally in Clean Pro Mode.
 */
export function GamifiedCelebrationOverlay({
  celebration,
  isProMode,
  onDismiss,
}: GamifiedCelebrationOverlayProps) {
  if (isProMode || !celebration) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="gamified-celebration-banner"
      className="dd-dawn-reveal relative overflow-hidden rounded-xl border border-[#F2C27B]/50 bg-[#0A1424] px-5 py-3.5"
    >
      <img
        src="/art/success-dawn.webp"
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[50%_62%] opacity-60"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0A1424]/85 via-[#0A1424]/55 to-[#0A1424]/80"
      />

      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-[#65C99A]/55 bg-[#0A1424]/75 px-3 py-1 font-editorial text-sm font-semibold tracking-wide text-[#E8EEF7] backdrop-blur-sm">
            <CheckCircle2 className="h-4 w-4 text-[#65C99A]" />
            {celebration.headline} +{celebration.xpAwarded} XP
          </span>

          {celebration.badgeTitle && (
            <span
              data-testid="badge-unlock-toast"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#F2C27B]/60 bg-[#0A1424]/75 px-2.5 py-1 text-xs font-semibold text-[#F2C27B] backdrop-blur-sm"
            >
              <Award className="h-3.5 w-3.5" />
              Badge Unlocked: {celebration.badgeTitle}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#7FA3C8]/30 bg-[#0A1424]/75 px-2.5 py-1 text-xs font-medium text-[#E8EEF7] backdrop-blur-sm transition-colors hover:border-[#F2C27B]/50"
        >
          <X className="h-3 w-3" />
          <span>Dismiss</span>
        </button>
      </div>
    </div>
  );
}

export default GamifiedCelebrationOverlay;
