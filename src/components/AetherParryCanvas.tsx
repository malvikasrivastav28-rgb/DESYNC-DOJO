import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  Heart,
  Play,
  RotateCcw,
  Search,
  SplitSquareHorizontal,
  Swords,
} from 'lucide-react';
import {
  PARRY_CONSTANTS,
  type AetherParryOutcome,
  type AetherParryState,
} from '../engine/aetherParry';
import { renderAetherParryCanvas } from '../lib/aetherParryRenderer';
import {
  getLoadedGameSprites,
  preloadGameSprites,
} from '../lib/spriteLoader';
import type { TickClassification } from '../types/simulation';

export interface AetherParryCanvasProps {
  serverState: AetherParryState;
  clientState: AetherParryState;
  classification: TickClassification;
  backdropSrc: string;
  splitView: boolean;
  onToggleSplitView?: () => void;
  demoBanner?: string | null;
  orbDeltaPx?: number;
  lagBehindTicks?: number;
  showStartOverlay?: boolean;
  onStartDuel?: () => void;
  outcome?: AetherParryOutcome | null;
  onRetry?: () => void;
  onRewindSplit?: (tick: number) => void;
  onPointerMoveLogical?: (pos: { x: number; y: number } | null) => void;
  onSlashClick?: () => void;
  compact?: boolean;
}

export function AetherParryCanvas({
  serverState,
  clientState,
  classification,
  backdropSrc,
  splitView,
  onToggleSplitView,
  demoBanner = null,
  orbDeltaPx = 0,
  lagBehindTicks = 0,
  showStartOverlay = false,
  onStartDuel,
  outcome = null,
  onRetry,
  onRewindSplit,
  onPointerMoveLogical,
  onSlashClick,
  compact = false,
}: AetherParryCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgReady, setImgReady] = useState(0);

  // Preload all 5 transparent PNG sprites cleanly
  useEffect(() => {
    const unsub = preloadGameSprites(() => {
      setImgReady((v) => v + 1);
    });
    return unsub;
  }, []);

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

    renderAetherParryCanvas(ctx, {
      serverState,
      clientState,
      classification,
      backdropImage: imgRef.current,
      sprites: getLoadedGameSprites(),
      splitView,
      lagBehindTicks,
    });
  }, [serverState, clientState, classification, splitView, lagBehindTicks, imgReady]);

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!onPointerMoveLogical) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    onPointerMoveLogical({
      x: ((e.clientX - rect.left) / rect.width) * PARRY_CONSTANTS.WIDTH,
      y: ((e.clientY - rect.top) / rect.height) * PARRY_CONSTANTS.HEIGHT,
    });
  };

  const bossHpPct = Math.max(
    0,
    Math.min(100, (clientState.rival.hp / Math.max(1, clientState.rival.maxHp)) * 100),
  );

  return (
    <div
      data-testid="aether-parry-viewport"
      className="relative w-full overflow-hidden border-b border-[#E8EEF7]/12 bg-[#0A1424]"
    >
      {/* Minimal Top HUD: Ronin Hearts / Parries | Kitsune Sentinel HP Bar */}
      <div className="pointer-events-none absolute top-0 right-0 left-0 z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-[#0A1424]/84 via-[#0A1424]/30 to-transparent px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          <div
            aria-label={`${clientState.player.hearts} of ${PARRY_CONSTANTS.MAX_HEARTS} hearts`}
            className="flex items-center gap-1"
          >
            {Array.from({ length: PARRY_CONSTANTS.MAX_HEARTS }, (_, i) => (
              <Heart
                key={i}
                className={`h-4 w-4 ${
                  i < clientState.player.hearts
                    ? 'fill-[#E56F76] text-[#E56F76]'
                    : 'text-[#E8EEF7]/25'
                }`}
              />
            ))}
          </div>

          <div className="flex items-baseline gap-1.5">
            <span className="text-[10px] tracking-widest uppercase text-[#7FA3C8]">
              PARRIES
            </span>
            <span
              data-testid="parry-count"
              className="text-sm font-extrabold text-[#5CD8EC]"
            >
              {clientState.parries}
            </span>
          </div>

          {clientState.rallyCount > 0 && !compact && (
            <span
              data-testid="parry-rally"
              className="rounded-full bg-[#F2C27B]/18 px-2 py-0.5 text-[10px] font-bold text-[#F2C27B]"
            >
              RALLY ×{clientState.rallyCount}
            </span>
          )}

          {demoBanner && !showStartOverlay && !outcome && (
            <span
              data-testid="parry-demo-banner"
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                demoBanner.includes('⚠')
                  ? 'bg-[#F0C66A]/22 text-[#F0C66A] ring-1 ring-[#F0C66A]/60'
                  : 'bg-[#E56F76]/22 text-[#FFE4E6] ring-1 ring-[#E56F76]/70'
              }`}
            >
              {demoBanner}
            </span>
          )}
        </div>

        {/* Kitsune Sentinel Boss HP Bar + Split View Toggle */}
        <div className="flex items-center gap-3 font-mono text-[10px]">
          <div className="hidden items-center gap-2 sm:flex">
            <span className="font-semibold tracking-wider uppercase text-[#F2C27B]">
              Kitsune Sentinel
            </span>
            <div className="h-2 w-28 overflow-hidden rounded-full bg-[#0A1424]/85 ring-1 ring-[#F2C27B]/35">
              <div
                style={{ width: `${bossHpPct}%` }}
                className="h-full bg-gradient-to-r from-[#E55C69] to-[#F2C27B] transition-all duration-200"
              />
            </div>
            <span className="text-[#E8EEF7]/85">
              {clientState.rival.hp}/{clientState.rival.maxHp}
            </span>
          </div>

          {onToggleSplitView && (
            <button
              type="button"
              onClick={onToggleSplitView}
              data-testid="parry-split-toggle"
              className={`pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold transition-colors ${
                splitView
                  ? 'bg-[#F2C27B]/20 text-[#F2C27B] ring-1 ring-[#F2C27B]/60'
                  : 'bg-[#0A1424]/70 text-[#E8EEF7] hover:bg-[#1F3558]/80'
              }`}
            >
              <SplitSquareHorizontal className="h-3 w-3" />
              <span>Split View</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom-right live sync / pixel delta badge */}
      <div className="pointer-events-none absolute right-3 bottom-2.5 z-10 flex items-center gap-1.5 rounded-full bg-[#0A1424]/82 px-2.5 py-1 font-mono text-[10px] font-semibold backdrop-blur-sm">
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
            ? `DESYNC #${classification.tick} · Δ ${Math.round(orbDeltaPx)}px`
            : classification.status === 'yellow'
              ? `LAG #${classification.tick}`
              : `SYNC #${classification.tick}`}
        </span>
      </div>

      {/* Full-bleed Widescreen Canvas */}
      <canvas
        ref={canvasRef}
        width={PARRY_CONSTANTS.WIDTH}
        height={PARRY_CONSTANTS.HEIGHT}
        onPointerMove={handlePointerMove}
        onPointerDown={() => onSlashClick?.()}
        onPointerLeave={() => onPointerMoveLogical?.(null)}
        className="block h-auto w-full cursor-crosshair select-none"
        style={{
          aspectRatio: `${PARRY_CONSTANTS.WIDTH} / ${PARRY_CONSTANTS.HEIGHT}`,
        }}
      />

      {/* Clean Translucent Start Overlay */}
      {showStartOverlay && !outcome && (
        <div
          data-testid="aether-parry-start-overlay"
          className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0A1424]/56 p-6 text-center backdrop-blur-[3px]"
        >
          <div className="max-w-xl space-y-4">
            <h2
              className="font-editorial text-4xl font-bold tracking-tight text-[#E8EEF7] sm:text-5xl"
              style={{ textShadow: '0 6px 24px rgba(4, 10, 22, 0.9)' }}
            >
              AETHER DUEL
            </h2>

            <div className="flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0A1424]/82 px-3 py-1.5 text-[#E8EEF7] ring-1 ring-[#E8EEF7]/18">
                <kbd className="rounded bg-[#1F3558] px-1.5 py-0.5 text-[10px] text-[#5CD8EC]">
                  A·D / MOUSE
                </kbd>
                <span>Move</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0A1424]/82 px-3 py-1.5 text-[#E8EEF7] ring-1 ring-[#E8EEF7]/18">
                <kbd className="rounded bg-[#1F3558] px-1.5 py-0.5 text-[10px] text-[#5CD8EC]">
                  CLICK / SPACE
                </kbd>
                <span>Parry Slash</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0A1424]/82 px-3 py-1.5 text-[#F2C27B] ring-1 ring-[#F2C27B]/35">
                <kbd className="rounded bg-[#1F3558] px-1.5 py-0.5 text-[10px] text-[#F2C27B]">
                  SHIFT
                </kbd>
                <Swords className="h-3 w-3" />
                <span>Shadow Dash</span>
              </span>
            </div>

            <p className="text-xs font-medium text-[#E8EEF7]/90 sm:text-sm">
              Deflect the Kitsune Sentinel&apos;s Spirit Comets—and watch reality split when netcode breaks.
            </p>

            {onStartDuel && (
              <div className="pt-1">
                <button
                  type="button"
                  data-testid="aether-parry-start-btn"
                  onClick={onStartDuel}
                  className="dd-btn-gold inline-flex cursor-pointer items-center gap-2.5 rounded-lg px-8 py-3 text-sm font-bold text-[#0A1424] transition-all duration-200 hover:brightness-105 hover:shadow-[0_0_24px_rgba(242,194,123,0.5)] active:translate-y-0.5"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Start Duel</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dramatic DESYNC ROBBERY / Victory / Defeat Freeze Overlay */}
      {outcome && (
        <div
          data-testid={`parry-outcome-${outcome.kind}`}
          className={`absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center backdrop-blur-sm ${
            outcome.kind === 'desync_robbery'
              ? 'bg-[#280911]/82'
              : outcome.kind === 'victory'
                ? 'bg-[#0A1424]/76'
                : 'bg-[#0A1424]/84'
          }`}
        >
          <div className="max-w-lg space-y-4">
            <h2
              className={`font-editorial text-3xl font-bold tracking-tight sm:text-4xl ${
                outcome.kind === 'desync_robbery'
                  ? 'text-[#E56F76]'
                  : outcome.kind === 'victory'
                    ? 'text-[#F2C27B]'
                    : 'text-[#E8EEF7]'
              }`}
            >
              {outcome.kind === 'desync_robbery'
                ? `⚡ ${outcome.headline}`
                : outcome.kind === 'victory'
                  ? `★ ${outcome.headline}`
                  : outcome.headline}
            </h2>

            {outcome.kind === 'desync_robbery' && (
              <div className="grid grid-cols-2 gap-3 font-mono text-xs">
                <div className="rounded-lg bg-[#0A1424]/80 px-4 py-2.5 ring-1 ring-[#5CD8EC]/45">
                  <div className="text-[10px] tracking-wider uppercase text-[#7FA3C8]">
                    YOUR SCREEN
                  </div>
                  <div className="mt-1 text-sm font-bold text-[#65C99A]">
                    {outcome.clientVerdict}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0A1424]/80 px-4 py-2.5 ring-1 ring-[#E56F76]/55">
                  <div className="text-[10px] tracking-wider uppercase text-[#7FA3C8]">
                    SERVER TRUTH
                  </div>
                  <div className="mt-1 text-sm font-bold text-[#E56F76]">
                    {outcome.serverVerdict}
                  </div>
                </div>
              </div>
            )}

            <p className="font-mono text-xs text-[#E8EEF7]/88">{outcome.detail}</p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {outcome.kind === 'desync_robbery' &&
                outcome.fatalTick !== null &&
                onRewindSplit && (
                  <button
                    type="button"
                    data-testid="rewind-fatal-btn"
                    onClick={() => onRewindSplit(outcome.fatalTick!)}
                    className="dd-btn-gold inline-flex cursor-pointer items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-bold"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>Rewind to Split (Tick #{outcome.fatalTick})</span>
                  </button>
                )}

              {onRetry && (
                <button
                  type="button"
                  data-testid="aether-parry-retry-btn"
                  onClick={onRetry}
                  className={
                    outcome.kind === 'desync_robbery'
                      ? 'inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#13233D] px-5 py-2.5 text-xs font-bold text-[#E8EEF7] ring-1 ring-[#E8EEF7]/20 hover:bg-[#1F3558]'
                      : 'dd-btn-gold inline-flex cursor-pointer items-center gap-2 rounded-lg px-6 py-2.5 text-xs font-bold'
                  }
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Play Again</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AetherParryCanvas;
