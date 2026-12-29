import { useEffect, useRef, useState } from 'react';
import {
  Heart,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  SplitSquareHorizontal,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  SKY_SPRINT_CONSTANTS,
  type SkySprintOutcome,
  type SkySprintState,
} from '../engine/skySprint';
import {
  renderSkySprintCanvas,
  type ArcPoint,
} from '../lib/skySprintRenderer';
import type { TickClassification } from '../types/simulation';

export interface SkySprintCanvasProps {
  serverState: SkySprintState;
  clientState: SkySprintState;
  classification: TickClassification;
  backdropSrc: string;
  splitView: boolean;
  onToggleSplitView?: () => void;
  showServerGhost?: boolean;
  bestScore?: number;
  outcome?: SkySprintOutcome | null;
  showStartOverlay?: boolean;
  onStartRun?: () => void;
  onRetry?: () => void;
  onRewindFatal?: (fatalTick: number) => void;
  onCanvasJump?: () => void;
  lagBehindTicks?: number;
  compact?: boolean;
  frameless?: boolean;
  labelLeft?: string;
  labelRight?: string;
  serverArc?: readonly ArcPoint[];
  clientArc?: readonly ArcPoint[];
  desyncCallout?: string | null;
}

export function SkySprintCanvas({
  serverState,
  clientState,
  classification,
  backdropSrc,
  splitView,
  onToggleSplitView,
  showServerGhost = true,
  bestScore = 0,
  outcome = null,
  showStartOverlay = false,
  onStartRun,
  onRetry,
  onRewindFatal,
  onCanvasJump,
  lagBehindTicks = 0,
  compact = false,
  frameless = false,
  labelLeft,
  labelRight,
  serverArc,
  clientArc,
  desyncCallout,
}: SkySprintCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgReady, setImgReady] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') return undefined;
    const img = new Image();
    img.src = backdropSrc;
    img.onload = () => {
      imgRef.current = img;
      setImgReady((v) => v + 1);
    };
    if (img.complete && img.naturalWidth > 0) {
      imgRef.current = img;
    }
    return () => {
      img.onload = null;
    };
  }, [backdropSrc]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderSkySprintCanvas(ctx, {
      serverState,
      clientState,
      classification,
      backdropImage: imgRef.current,
      splitView,
      showServerGhost,
      labelLeft,
      labelRight,
      serverArc,
      clientArc,
      desyncCallout,
    });
  }, [
    serverState,
    clientState,
    classification,
    splitView,
    showServerGhost,
    imgReady,
    labelLeft,
    labelRight,
    serverArc,
    clientArc,
    desyncCallout,
  ]);

  const runner = clientState.runner;
  const dashPct =
    runner.dashCooldown <= 0
      ? 100
      : Math.max(
          0,
          Math.round(
            ((SKY_SPRINT_CONSTANTS.DASH_COOLDOWN - runner.dashCooldown) /
              SKY_SPRINT_CONSTANTS.DASH_COOLDOWN) *
              100,
          ),
        );

  const frameClass = frameless
    ? 'border-b border-[#E8EEF7]/12'
    : `rounded-xl border ${
        classification.status === 'red'
          ? 'border-[#E56F76]/75'
          : classification.status === 'yellow'
            ? 'border-[#F0C66A]/65'
            : 'border-[#E8EEF7]/14'
      }`;

  return (
    <div
      data-testid="sky-sprint-viewport"
      className={`relative w-full overflow-hidden bg-[#0A1424] ${frameClass}`}
    >
      {/* Minimal Floating Top-Canvas HUD ONLY */}
      <div className="pointer-events-none absolute top-0 right-0 left-0 z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-[#0A1424]/82 via-[#0A1424]/30 to-transparent px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[10px] tracking-widest uppercase text-[#7FA3C8]">
              SCORE
            </span>
            <span
              data-testid="sky-sprint-score"
              className="text-base font-extrabold text-[#E8EEF7]"
            >
              {runner.score}
            </span>
          </div>

          {runner.comboMultiplier > 1 && (
            <span
              data-testid="sky-sprint-combo"
              className="rounded-md bg-[#F2C27B] px-1.5 py-0.5 text-[10px] font-extrabold text-[#0A1424]"
            >
              COMBO ×{runner.comboMultiplier}
            </span>
          )}

          {!compact && (
            <div className="hidden items-baseline gap-1.5 sm:flex">
              <Trophy className="h-3 w-3 self-center text-[#F2C27B]" />
              <span className="text-[10px] tracking-widest uppercase text-[#7FA3C8]">
                BEST
              </span>
              <span
                data-testid="sky-sprint-best"
                className="text-xs font-bold text-[#F2C27B]"
              >
                {Math.max(bestScore, runner.score)}
              </span>
            </div>
          )}

          {lagBehindTicks > 0 && (
            <span className="rounded border border-[#F0C66A]/60 bg-[#F0C66A]/18 px-1.5 py-0.5 text-[10px] font-bold text-[#F0C66A]">
              LAG +{lagBehindTicks}t
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div
            aria-label={`${runner.hearts} of ${SKY_SPRINT_CONSTANTS.MAX_HEARTS} hearts`}
            className="flex items-center gap-1"
          >
            {Array.from({ length: SKY_SPRINT_CONSTANTS.MAX_HEARTS }, (_, i) => (
              <Heart
                key={i}
                className={`h-4 w-4 ${
                  i < runner.hearts
                    ? 'fill-[#E56F76] text-[#E56F76]'
                    : 'text-[#E8EEF7]/25'
                }`}
              />
            ))}
          </div>

          <div className="hidden items-center gap-1 sm:flex">
            <Zap
              className={`h-3 w-3 ${
                dashPct >= 100 ? 'text-[#5CD8EC]' : 'text-[#7FA3C8]/50'
              }`}
            />
            <div className="h-1.5 w-10 overflow-hidden rounded-full bg-[#0A1424]/80">
              <div
                style={{ width: `${dashPct}%` }}
                className={`h-full transition-all ${
                  dashPct >= 100 ? 'bg-[#5CD8EC]' : 'bg-[#7FA3C8]/60'
                }`}
              />
            </div>
          </div>

          {onToggleSplitView && (
            <button
              type="button"
              onClick={onToggleSplitView}
              data-testid="sky-sprint-split-toggle"
              className={`pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 font-mono text-[10px] font-bold transition-colors ${
                splitView
                  ? 'border-[#F2C27B]/70 bg-[#F2C27B]/20 text-[#F2C27B]'
                  : 'border-[#E8EEF7]/20 bg-[#0A1424]/70 text-[#E8EEF7] hover:border-[#80B8D8]'
              }`}
            >
              <SplitSquareHorizontal className="h-3 w-3" />
              <span>Split View</span>
            </button>
          )}
        </div>
      </div>

      {/* Sync status pill (bottom right inside canvas) */}
      <div className="pointer-events-none absolute right-3 bottom-2.5 z-10 flex items-center gap-1.5 rounded-md bg-[#0A1424]/80 px-2.5 py-1 font-mono text-[10px] font-semibold backdrop-blur-sm">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            classification.status === 'red'
              ? 'bg-[#E56F76]'
              : classification.status === 'yellow'
                ? 'bg-[#F0C66A]'
                : 'bg-[#65C99A]'
          }`}
        />
        <span
          className={
            classification.status === 'red'
              ? 'text-[#E56F76]'
              : classification.status === 'yellow'
                ? 'text-[#F0C66A]'
                : 'text-[#65C99A]'
          }
        >
          {classification.status === 'red'
            ? `DESYNC #${classification.tick}`
            : classification.status === 'yellow'
              ? `LAG #${classification.tick}`
              : `SYNC #${classification.tick}`}
        </span>
      </div>

      {/* Full-Bleed 60Hz Canvas (zero black pillarboxes!) */}
      <canvas
        ref={canvasRef}
        width={SKY_SPRINT_CONSTANTS.WIDTH}
        height={SKY_SPRINT_CONSTANTS.HEIGHT}
        onPointerDown={onCanvasJump}
        className="block h-auto w-full cursor-pointer select-none"
        style={{
          aspectRatio: `${SKY_SPRINT_CONSTANTS.WIDTH} / ${SKY_SPRINT_CONSTANTS.HEIGHT}`,
        }}
      />

      {/* Instant Clear Start Overlay */}
      {showStartOverlay && !outcome && (
        <div
          data-testid="sky-sprint-start-overlay"
          className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0A1424]/62 p-6 text-center backdrop-blur-[3px]"
        >
          <div className="max-w-xl space-y-4">
            <h2
              className="font-editorial text-4xl font-bold tracking-tight text-[#E8EEF7] sm:text-5xl"
              style={{ textShadow: '0 6px 24px rgba(4, 10, 22, 0.9)' }}
            >
              SKY SPRINT
            </h2>

            <div className="flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8EEF7]/20 bg-[#0A1424]/82 px-3 py-1.5 text-[#E8EEF7]">
                <kbd className="rounded bg-[#1F3558] px-1.5 py-0.5 text-[10px] text-[#5CD8EC]">
                  SPACE
                </kbd>
                <span>Jump / Double-Jump</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8EEF7]/20 bg-[#0A1424]/82 px-3 py-1.5 text-[#E8EEF7]">
                <kbd className="rounded bg-[#1F3558] px-1.5 py-0.5 text-[10px] text-[#5CD8EC]">
                  SHIFT
                </kbd>
                <span>Aether Dash</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#F2C27B]/35 bg-[#0A1424]/82 px-3 py-1.5 text-[#F2C27B]">
                <Sparkles className="h-3 w-3" />
                <span>GOLDEN ORBS +10 Combo</span>
              </span>
            </div>

            <p className="text-xs font-medium text-[#E8EEF7]/88 sm:text-sm">
              Clear laser gates to reach 1,000 pts—then toggle a Fault below to trigger a live Desync Robbery!
            </p>

            {onStartRun && (
              <div className="pt-1">
                <button
                  type="button"
                  data-testid="sky-sprint-start-btn"
                  onClick={onStartRun}
                  className="dd-btn-gold inline-flex cursor-pointer items-center gap-2.5 rounded-lg px-8 py-3 text-sm font-bold tracking-wide text-[#0A1424] transition-all duration-200 hover:brightness-105 hover:shadow-[0_0_24px_rgba(242,194,123,0.5)] active:translate-y-0.5"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Start Run</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dramatic Ending Overlays */}
      {outcome && (
        <div
          data-testid={`sky-sprint-outcome-${outcome.kind}`}
          className={`absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center backdrop-blur-sm ${
            outcome.kind === 'desync_robbery'
              ? 'bg-[#2a0910]/80'
              : outcome.kind === 'cleared'
                ? 'bg-[#0A1424]/75'
                : 'bg-[#0A1424]/82'
          }`}
        >
          <div className="max-w-md space-y-3">
            <h2
              className={`font-editorial text-3xl font-extrabold tracking-tight sm:text-4xl ${
                outcome.kind === 'desync_robbery'
                  ? 'text-[#E56F76]'
                  : outcome.kind === 'cleared'
                    ? 'text-[#F2C27B]'
                    : 'text-[#E8EEF7]'
              }`}
            >
              {outcome.kind === 'desync_robbery'
                ? `⚡ ${outcome.headline}`
                : outcome.kind === 'cleared'
                  ? `★ ${outcome.headline}`
                  : outcome.headline}
            </h2>

            <p className="font-mono text-xs text-[#E8EEF7]/90 sm:text-sm">
              {outcome.detail}
            </p>

            <div className="flex items-center justify-center gap-4 pt-1 font-mono text-xs text-[#7FA3C8]">
              <span>
                Score: <strong className="text-[#E8EEF7]">{outcome.clientScore}</strong>
              </span>
              <span>
                Best:{' '}
                <strong className="text-[#F2C27B]">
                  {Math.max(bestScore, outcome.clientScore)}
                </strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {outcome.kind === 'desync_robbery' &&
                outcome.fatalTick !== null &&
                onRewindFatal && (
                  <button
                    type="button"
                    data-testid="rewind-fatal-btn"
                    onClick={() => onRewindFatal(outcome.fatalTick!)}
                    className="dd-btn-gold inline-flex cursor-pointer items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-extrabold tracking-wider uppercase"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>Rewind to Fatal Frame</span>
                  </button>
                )}

              {onRetry && (
                <button
                  type="button"
                  data-testid="sky-sprint-retry-btn"
                  onClick={onRetry}
                  className={
                    outcome.kind === 'desync_robbery'
                      ? 'inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E8EEF7]/25 bg-[#13233D] px-5 py-2.5 text-xs font-bold tracking-wider uppercase text-[#E8EEF7] hover:bg-[#1F3558]'
                      : 'dd-btn-gold inline-flex cursor-pointer items-center gap-2 rounded-lg px-6 py-2.5 text-xs font-extrabold tracking-wider uppercase'
                  }
                >
                  {outcome.kind === 'cleared' ? (
                    <Play className="h-3.5 w-3.5 fill-current" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  <span>PLAY AGAIN</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SkySprintCanvas;
