import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  SIM_CONSTANTS,
  classifyTick,
  type SimState,
  type TickClassification,
} from '../engine';
import {
  detectDivergedEntities,
  renderArenaCanvas,
} from '../lib/arenaRenderer';

export interface ArenaPointerInput {
  x: number;
  y: number;
  active: boolean;
}

export interface DualArenaRendererProps {
  serverState: SimState;
  clientState: SimState;
  /** Optional precomputed PRD 1.3 classification; computed automatically via `classifyTick` if omitted. */
  classification?: TickClassification;
  /** Optional network lag prediction flag used if `classification` is omitted. */
  lagActive?: boolean;
  /** Clean Wireframe Visuals (`true`) vs. Cinematic Cel-Shaded Visuals (`false`, default). */
  isProMode?: boolean;
  /** Controlled Ghost Overlay flag (non-Pro modes). Defaults to internal `true` when omitted. */
  showGhostOverlay?: boolean;
  /** Fired when user toggles Ghost Overlay in non-Pro modes. */
  onToggleGhostOverlay?: (nextValue: boolean) => void;
  /** Optional delayed tick count shown on the Server badge during live Lag Spike simulation. */
  lagBehindTicks?: number;
  /** Enables clicking/dragging directly on the arena canvases to steer and fire. */
  interactive?: boolean;
  /** Fired with normalized arena coordinates (`0..460`, `0..290`) when dragging/releasing. */
  onArenaPointer?: (pos: ArenaPointerInput) => void;
  /** Optional painted 2K WebP arena backdrop URL (defaults to `/art/arena-sky.webp` in non-Pro mode). */
  arenaBackdropSrc?: string;
  /** Flush hairline layout for edge-to-edge Pro Mode workstation. */
  frameless?: boolean;
}

function paintCanvasWithDpr(
  canvas: HTMLCanvasElement,
  draw: (ctx: CanvasRenderingContext2D) => void,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const targetWidth = Math.round(SIM_CONSTANTS.ARENA_WIDTH * dpr);
  const targetHeight = Math.round(SIM_CONSTANTS.ARENA_HEIGHT * dpr);

  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw(ctx);
  ctx.restore();
}

export function DualArenaRenderer({
  serverState,
  clientState,
  classification,
  lagActive = false,
  isProMode = false,
  showGhostOverlay,
  onToggleGhostOverlay,
  lagBehindTicks = 0,
  interactive = false,
  onArenaPointer,
  arenaBackdropSrc = '/art/arena-sky.webp',
  frameless = false,
}: DualArenaRendererProps) {
  const [internalGhostOverlay, setInternalGhostOverlay] = useState<boolean>(true);
  const ghostEnabled =
    showGhostOverlay !== undefined ? showGhostOverlay : internalGhostOverlay;

  const serverCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const clientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerActiveRef = useRef<boolean>(false);
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);

  // Client-only SSR-safe SVG/image loading for the painted anime arena sky
  useEffect(() => {
    if (isProMode || typeof window === 'undefined' || typeof Image === 'undefined') {
      setBgImage(null);
      return undefined;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setBgImage(img);
    };
    img.onerror = () => {
      if (!cancelled) setBgImage(null);
    };
    img.src = arenaBackdropSrc;

    return () => {
      cancelled = true;
    };
  }, [arenaBackdropSrc, isProMode]);

  const resolvedClassification = useMemo(
    () => classification ?? classifyTick(serverState, clientState, lagActive),
    [classification, serverState, clientState, lagActive],
  );

  const diverged = useMemo(
    () => detectDivergedEntities(serverState, clientState, resolvedClassification),
    [serverState, clientState, resolvedClassification],
  );

  useEffect(() => {
    const paintPair = (animTimeMs: number) => {
      if (serverCanvasRef.current) {
        paintCanvasWithDpr(serverCanvasRef.current, (ctx) => {
          renderArenaCanvas(ctx, {
            role: 'server',
            state: serverState,
            isProMode,
            animTimeMs,
            backgroundImage: isProMode ? null : bgImage,
          });
        });
      }

      if (clientCanvasRef.current) {
        paintCanvasWithDpr(clientCanvasRef.current, (ctx) => {
          renderArenaCanvas(ctx, {
            role: 'client',
            state: clientState,
            serverState,
            diverged,
            isProMode,
            showGhostOverlay: ghostEnabled,
            animTimeMs,
            backgroundImage: isProMode ? null : bgImage,
          });
        });
      }
    };

    paintPair(typeof performance !== 'undefined' ? performance.now() : 0);

    if (!isProMode && diverged.hasAnyDivergence && typeof window !== 'undefined') {
      let rafId = 0;
      const tickAnim = (now: number) => {
        paintPair(now);
        rafId = window.requestAnimationFrame(tickAnim);
      };
      rafId = window.requestAnimationFrame(tickAnim);
      return () => {
        window.cancelAnimationFrame(rafId);
      };
    }

    return undefined;
  }, [serverState, clientState, diverged, isProMode, ghostEnabled, bgImage]);

  const handleGhostToggle = () => {
    const next = !ghostEnabled;
    if (showGhostOverlay === undefined) {
      setInternalGhostOverlay(next);
    }
    onToggleGhostOverlay?.(next);
  };

  const emitPointer = (e: PointerEvent<HTMLCanvasElement>, active: boolean) => {
    if (!interactive || !onArenaPointer) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(
      0,
      Math.min(
        SIM_CONSTANTS.ARENA_WIDTH,
        ((e.clientX - rect.left) / rect.width) * SIM_CONSTANTS.ARENA_WIDTH,
      ),
    );
    const y = Math.max(
      0,
      Math.min(
        SIM_CONSTANTS.ARENA_HEIGHT,
        ((e.clientY - rect.top) / rect.height) * SIM_CONSTANTS.ARENA_HEIGHT,
      ),
    );
    onArenaPointer({ x, y, active });
  };

  const handleCanvasPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!interactive || !onArenaPointer) return;
    pointerActiveRef.current = true;
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic test environments
      }
    }
    emitPointer(e, true);
  };

  const handleCanvasPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!interactive || !onArenaPointer || !pointerActiveRef.current) return;
    emitPointer(e, true);
  };

  const handleCanvasPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!interactive || !onArenaPointer) return;
    pointerActiveRef.current = false;
    if (typeof e.currentTarget.releasePointerCapture === 'function') {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic test environments
      }
    }
    emitPointer(e, false);
  };

  const isRed = resolvedClassification.status === 'red';
  const isYellow = resolvedClassification.status === 'yellow';

  const serverPanelClass = isProMode
    ? frameless
      ? 'bg-[#0A1424] p-3'
      : 'rounded-md border border-[#1F3558] bg-[#13233D] p-3'
    : 'dd-glass rounded-xl p-3.5';

  const clientPanelClass = isProMode
    ? frameless
      ? `bg-[#0A1424] p-3 ${isRed ? 'border-l border-[#E56F76]/45' : 'border-l border-[#7FA3C8]/14'}`
      : `rounded-md border ${
          isRed
            ? 'border-[#E56F76]/85'
            : isYellow
              ? 'border-[#F0C66A]/75'
              : 'border-[#1F3558]'
        } bg-[#13233D] p-3`
    : `dd-glass rounded-xl p-3.5 transition-colors ${
        isRed
          ? '!border-[#E56F76]/75'
          : isYellow
            ? '!border-[#F0C66A]/70'
            : ''
      }`;

  const headerTitleClass = isProMode
    ? 'font-mono text-xs font-semibold tracking-wide text-[#E8EEF7]'
    : 'text-xs font-bold tracking-wider text-[#E8EEF7]';

  const clientTitleClass = isProMode
    ? 'font-mono text-xs font-semibold tracking-wide text-[#E8EEF7]'
    : `text-xs font-bold tracking-wider ${
        isRed ? 'text-[#E56F76]' : isYellow ? 'text-[#F0C66A]' : 'text-[#E8EEF7]'
      }`;

  const tickBadgeClass = isProMode
    ? 'rounded border border-[#1F3558] bg-[#0A1424] px-2 py-0.5 font-mono text-xs text-[#7FA3C8]'
    : 'rounded-md border border-[#7FA3C8]/35 bg-[#0A1424]/70 px-2 py-0.5 font-mono text-[11px] font-medium text-[#7FA3C8]';

  const clientTickBadgeClass = isProMode
    ? `rounded border px-2 py-0.5 font-mono text-xs ${
        isRed
          ? 'border-[#E56F76]/60 bg-[#E56F76]/15 text-[#E8EEF7]'
          : isYellow
            ? 'border-[#F0C66A]/55 bg-[#F0C66A]/15 text-[#F0C66A]'
            : 'border-[#1F3558] bg-[#0A1424] text-[#65C99A]'
      }`
    : `rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
        isRed
          ? 'border-[#E56F76]/55 bg-[#E56F76]/18 text-[#E8EEF7]'
          : isYellow
            ? 'border-[#F0C66A]/55 bg-[#F0C66A]/18 text-[#F0C66A]'
            : 'border-[#65C99A]/45 bg-[#65C99A]/15 text-[#65C99A]'
      }`;

  const canvasWrapperClass = isProMode
    ? 'flex justify-center overflow-hidden rounded border border-[#1F3558] bg-[#0A1424]'
    : 'flex justify-center overflow-hidden rounded-lg border border-[#7FA3C8]/25 bg-[#0A1424]';

  const canvasInteractionClass = interactive
    ? 'block max-w-full cursor-crosshair touch-none select-none'
    : 'block max-w-full';

  return (
    <section
      aria-label="Dual-Pane 2D Arena"
      data-visual-mode={isProMode ? 'pro' : 'gamified'}
      className={frameless ? 'grid grid-cols-1 lg:grid-cols-2' : 'grid grid-cols-1 gap-4 lg:grid-cols-2'}
    >
      {/* LEFT PANE: SERVER (Authoritative Truth) */}
      <div className={serverPanelClass}>
        <header className="mb-2.5 flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={
                  isProMode
                    ? 'inline-block h-2 w-2 rounded-xs bg-sky-400'
                    : 'inline-block h-2 w-2 rounded-full bg-[#80B8D8]'
                }
              />
              <h2 className={headerTitleClass}>SERVER (Authoritative Truth)</h2>
            </div>
            {!isProMode && (
              <p className="mt-0.5 text-[11px] text-[#F3F1E9]/60">
                Official game state that clients must match
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {!isProMode && lagBehindTicks > 0 && (
              <span
                data-testid="server-lag-behind-badge"
                className="rounded-md border border-[#F0C66A]/55 bg-[#F0C66A]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#F0C66A]"
              >
                {lagBehindTicks} ticks behind
              </span>
            )}
            <span data-testid="server-tick-badge" className={tickBadgeClass}>
              Tick #{serverState.tick}
            </span>
          </div>
        </header>

        <div className={canvasWrapperClass}>
          <canvas
            ref={serverCanvasRef}
            data-testid="server-arena-canvas"
            width={SIM_CONSTANTS.ARENA_WIDTH}
            height={SIM_CONSTANTS.ARENA_HEIGHT}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            style={{
              width: '100%',
              maxWidth: `${SIM_CONSTANTS.ARENA_WIDTH}px`,
              height: 'auto',
              aspectRatio: `${SIM_CONSTANTS.ARENA_WIDTH} / ${SIM_CONSTANTS.ARENA_HEIGHT}`,
            }}
            className={canvasInteractionClass}
          />
        </div>
      </div>

      {/* RIGHT PANE: CLIENT (Predicted) */}
      <div className={clientPanelClass}>
        <header className="mb-2.5 flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={
                  isProMode
                    ? `inline-block h-2 w-2 rounded-xs ${
                        isRed
                          ? 'bg-red-500'
                          : isYellow
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                      }`
                    : `inline-block h-2 w-2 rounded-full ${
                        isRed
                          ? 'bg-[#E56F76]'
                          : isYellow
                            ? 'bg-[#F0C66A]'
                            : 'bg-[#65C99A]'
                      }`
                }
              />
              <h2 className={clientTitleClass}>CLIENT (Predicted)</h2>
            </div>
            {!isProMode && (
              <p className="mt-0.5 text-[11px] text-[#F3F1E9]/60">
                Local simulation running on the player&apos;s screen
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {!isProMode && (
              <button
                type="button"
                onClick={handleGhostToggle}
                aria-pressed={ghostEnabled}
                data-testid="ghost-overlay-toggle"
                title="Draws faint Server positions on the Client canvas so you can see drift directly"
                className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  ghostEnabled
                    ? 'border-[#80B8D8]/45 bg-[#263F60]/60 text-[#F3F1E9] hover:bg-[#263F60]/85'
                    : 'border-[#F3F1E9]/15 bg-[#101C32]/60 text-[#F3F1E9]/60 hover:text-[#F3F1E9]'
                }`}
              >
                Ghost Overlay: {ghostEnabled ? 'ON' : 'OFF'}
              </button>
            )}
            <span data-testid="client-tick-badge" className={clientTickBadgeClass}>
              Tick #{clientState.tick}
            </span>
          </div>
        </header>

        <div className={canvasWrapperClass}>
          <canvas
            ref={clientCanvasRef}
            data-testid="client-arena-canvas"
            width={SIM_CONSTANTS.ARENA_WIDTH}
            height={SIM_CONSTANTS.ARENA_HEIGHT}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            style={{
              width: '100%',
              maxWidth: `${SIM_CONSTANTS.ARENA_WIDTH}px`,
              height: 'auto',
              aspectRatio: `${SIM_CONSTANTS.ARENA_WIDTH} / ${SIM_CONSTANTS.ARENA_HEIGHT}`,
            }}
            className={canvasInteractionClass}
          />
        </div>
      </div>
    </section>
  );
}

export default DualArenaRenderer;
