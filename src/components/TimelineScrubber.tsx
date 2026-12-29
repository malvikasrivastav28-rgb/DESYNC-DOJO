import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  AlertTriangle,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { TickClassification, TickSyncStatus } from '../engine';
import {
  findFrameIndexByTick,
  pointerOffsetToTick,
  stepTimelineTick,
  summarizeTimeline,
} from '../lib/timelineController';

export interface TimelineScrubberProps {
  /** Ordered per-tick classification frames from PRD 1.3 (`classifyTick` / `classifyCheckpointStores`). */
  frames: readonly TickClassification[];
  /** Currently active tick displayed on both 2D canvases and the diff inspector. */
  currentTick: number;
  /** Whether timeline playback is currently running. */
  isPlaying: boolean;
  /** Updates the active tick when scrubbing, stepping, or jumping to first Red tick. */
  onSelectTick: (tick: number) => void;
  /** Updates playback state (`true` = playing, `false` = paused). */
  onPlayStateChange: (playing: boolean) => void;
  /** Optional explicit callback fired when "Jump to First Red Tick" is clicked. */
  onJumpToFirstRedTick?: (firstRedTick: number) => void;
  /** Clean Pro Mode flat DevTools profiler strip (`true`) vs. Cinematic timeline (`false`). */
  isProMode?: boolean;
  /** Render as a sleek borderless frosted-glass strip without rounded box chrome. */
  frameless?: boolean;
  /** Triggers an elegant green synchronization sweep animation across the timeline. */
  syncSweepActive?: boolean;
}

function getCellColorClass(
  status: TickSyncStatus,
  isProMode: boolean,
  isActive: boolean,
): string {
  if (isProMode) {
    if (status === 'red') {
      return isActive ? 'bg-[#E56F76]' : 'bg-[#E56F76]/85 hover:bg-[#E56F76]';
    }
    if (status === 'yellow') {
      return isActive ? 'bg-[#F0C66A]' : 'bg-[#F0C66A]/85 hover:bg-[#F0C66A]';
    }
    return isActive ? 'bg-[#65C99A]' : 'bg-[#65C99A]/80 hover:bg-[#65C99A]';
  }

  if (status === 'red') {
    return isActive ? 'bg-[#E56F76]' : 'bg-[#E56F76]/85 hover:bg-[#E56F76]';
  }
  if (status === 'yellow') {
    return isActive ? 'bg-[#F0C66A]' : 'bg-[#F0C66A]/85 hover:bg-[#F0C66A]';
  }
  return isActive ? 'bg-[#65C99A]' : 'bg-[#65C99A]/80 hover:bg-[#65C99A]';
}

export function TimelineScrubber({
  frames,
  currentTick,
  isPlaying,
  onSelectTick,
  onPlayStateChange,
  onJumpToFirstRedTick,
  isProMode = false,
  frameless = false,
  syncSweepActive = false,
}: TimelineScrubberProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const [hoveredTick, setHoveredTick] = useState<number | null>(null);
  const [jumpValue, setJumpValue] = useState<string>('');

  const summary = useMemo(() => summarizeTimeline(frames), [frames]);
  const activeIndex = useMemo(
    () => findFrameIndexByTick(frames, currentTick),
    [frames, currentTick],
  );
  const activeFrame = activeIndex >= 0 ? frames[activeIndex] : undefined;

  const hoveredFrame = useMemo(() => {
    if (hoveredTick === null) return undefined;
    const idx = findFrameIndexByTick(frames, hoveredTick);
    return idx >= 0 ? frames[idx] : undefined;
  }, [frames, hoveredTick]);

  const canStepBack = activeIndex > 0;
  const canStepForward = activeIndex >= 0 && activeIndex < frames.length - 1;
  const hasRedTick = summary.firstRedTick !== null;

  const scrubFromClientX = useCallback(
    (clientX: number) => {
      const trackEl = trackRef.current;
      if (!trackEl || frames.length === 0) return;
      const rect = trackEl.getBoundingClientRect();
      const nextTick = pointerOffsetToTick(frames, clientX, rect.left, rect.width);
      onPlayStateChange(false);
      onSelectTick(nextTick);
    },
    [frames, onPlayStateChange, onSelectTick],
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (frames.length === 0) return;
    isDraggingRef.current = true;
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore pointer capture errors in synthetic test environments
      }
    }
    scrubFromClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const trackEl = trackRef.current;
    if (trackEl && frames.length > 0) {
      const rect = trackEl.getBoundingClientRect();
      setHoveredTick(pointerOffsetToTick(frames, e.clientX, rect.left, rect.width));
    }
    if (!isDraggingRef.current) return;
    scrubFromClientX(e.clientX);
  };

  const handlePointerLeave = () => {
    setHoveredTick(null);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (typeof e.currentTarget.releasePointerCapture === 'function') {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }
  };

  const handleStep = (delta: -1 | 1) => {
    if (frames.length === 0) return;
    const nextTick = stepTimelineTick(frames, currentTick, delta);
    onPlayStateChange(false);
    onSelectTick(nextTick);
  };

  const handleTogglePlay = () => {
    if (frames.length === 0) return;
    if (!isPlaying && activeIndex === frames.length - 1 && frames.length > 1) {
      onSelectTick(frames[0].tick);
    }
    onPlayStateChange(!isPlaying);
  };

  const handleJumpToFirstRed = () => {
    if (summary.firstRedTick === null) return;
    onPlayStateChange(false);
    onSelectTick(summary.firstRedTick);
    onJumpToFirstRedTick?.(summary.firstRedTick);
  };

  const handleJumpSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = Number.parseInt(jumpValue.trim(), 10);
    if (!Number.isFinite(parsed) || frames.length === 0) return;
    const clamped = Math.max(summary.minTick, Math.min(summary.maxTick, parsed));
    onPlayStateChange(false);
    onSelectTick(clamped);
    setJumpValue('');
  };

  const handleTrackKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      handleStep(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      handleStep(1);
    } else if (e.key === ' ') {
      e.preventDefault();
      handleTogglePlay();
    }
  };

  const cursorPercent =
    frames.length > 0 && activeIndex >= 0
      ? ((activeIndex + 0.5) / frames.length) * 100
      : 0;

  const previewFrame = hoveredFrame ?? activeFrame;

  // ==========================================================================
  // PRO MODE: Compact, flat DevTools frame-profiler strip + exact hash readout
  // ==========================================================================
  if (isProMode) {
    const midTick =
      frames.length > 0 ? frames[Math.floor((frames.length - 1) / 2)].tick : 0;

    return (
      <section
        aria-label="Time-Travel Frame Profiler"
        data-visual-mode="pro"
        className={
          frameless
            ? 'bg-[#0D1A2F]/90 px-4 py-2.5 font-mono text-xs text-[#E8EEF7]'
            : 'rounded-md border border-[#1F3558] bg-[#13233D] px-3 py-2.5 font-mono text-xs text-[#E8EEF7]'
        }
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={frames.length === 0}
              data-testid="timeline-play-toggle"
              className="cursor-pointer rounded border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isPlaying ? 'Pause' : 'Play'}
            </button>

            <button
              type="button"
              onClick={() => handleStep(-1)}
              disabled={!canStepBack}
              data-testid="timeline-step-prev"
              className="cursor-pointer rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              &#9664; -1 Tick
            </button>

            <button
              type="button"
              onClick={() => handleStep(1)}
              disabled={!canStepForward}
              data-testid="timeline-step-next"
              className="cursor-pointer rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              +1 Tick &#9654;
            </button>

            <button
              type="button"
              onClick={handleJumpToFirstRed}
              disabled={!hasRedTick}
              data-testid="jump-first-red-btn"
              className="cursor-pointer rounded border border-[#E56F76]/60 bg-red-950/50 px-2.5 py-1 text-xs font-medium text-red-200 hover:bg-red-900/60 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-slate-800/50 disabled:text-slate-500"
            >
              Jump to First Red Tick
              {hasRedTick ? ` (#${summary.firstRedTick})` : ''}
            </button>

            <form onSubmit={handleJumpSubmit} className="flex items-center gap-1">
              <input
                id="pro-timeline-jump-input"
                name="pro-timeline-jump-input"
                type="number"
                min={summary.minTick}
                max={summary.maxTick}
                value={jumpValue}
                onChange={(e) => setJumpValue(e.target.value)}
                placeholder="Tick"
                aria-label="Jump to tick number"
                data-testid="timeline-jump-input"
                className="w-20 rounded border border-[#1F3558] bg-[#0A1424] px-2 py-1 text-[11px] text-[#E8EEF7] placeholder:text-[#7FA3C8]/60 focus:border-[#7FA3C8] focus:outline-none"
              />
              <button
                type="submit"
                className="cursor-pointer rounded border border-[#2a2f3a] bg-[#111317] px-2 py-1 text-[11px] text-slate-300 hover:bg-[#1f242d]"
              >
                Go
              </button>
            </form>
          </div>

          <div
            data-testid="pro-hash-readout"
            className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300"
          >
            <span>
              Tick{' '}
              <strong className="text-slate-100">
                #{activeFrame ? activeFrame.tick : currentTick}
              </strong>{' '}
              / {summary.maxTick}
            </span>
            <span className="text-slate-500">|</span>
            <span>
              SRV:{' '}
              <code className="text-sky-300">
                {activeFrame ? activeFrame.serverHash : '--------'}
              </code>
            </span>
            <span>
              CLI:{' '}
              <code
                className={
                  activeFrame?.status === 'red'
                    ? 'text-red-300'
                    : activeFrame?.status === 'yellow'
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                }
              >
                {activeFrame ? activeFrame.clientHash : '--------'}
              </code>
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                activeFrame?.status === 'red'
                  ? 'border border-[#E56F76]/50 bg-red-950/80 text-red-200'
                  : activeFrame?.status === 'yellow'
                    ? 'border border-[#F0C66A]/50 bg-amber-950/80 text-amber-200'
                    : 'border border-[#65C99A]/40 bg-emerald-950/70 text-emerald-200'
              }`}
            >
              {activeFrame?.status === 'red'
                ? 'DESYNC'
                : activeFrame?.status === 'yellow'
                  ? 'LAG'
                  : 'SYNC'}
            </span>
          </div>
        </div>

        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label="Frame Scrubber"
          aria-valuemin={summary.minTick}
          aria-valuemax={summary.maxTick}
          aria-valuenow={activeFrame ? activeFrame.tick : currentTick}
          onKeyDown={handleTrackKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          data-testid="timeline-track"
          className="relative flex h-6 w-full cursor-ew-resize touch-none select-none items-stretch overflow-hidden rounded-xs border border-[#1F3558] bg-[#0A1424]"
        >
          {frames.map((frame) => {
            const isActive = frame.tick === (activeFrame?.tick ?? currentTick);
            return (
              <div
                key={frame.tick}
                data-tick={frame.tick}
                data-status={frame.status}
                data-active={isActive ? 'true' : undefined}
                title={`Tick #${frame.tick} (${frame.status.toUpperCase()})`}
                className={`h-full flex-1 border-r border-slate-950/40 ${getCellColorClass(
                  frame.status,
                  true,
                  isActive,
                )}`}
              />
            );
          })}

          {frames.length > 0 && (
            <div
              data-testid="timeline-cursor"
              style={{ left: `${cursorPercent}%` }}
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-white"
            />
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
          <span>#{summary.minTick}</span>
          <span>
            {hoveredFrame
              ? `Hover Tick #${hoveredFrame.tick}: ${hoveredFrame.status.toUpperCase()}${
                  hoveredFrame.diffs[0]
                    ? ` · ${hoveredFrame.diffs[0].path}`
                    : ' · matched'
                }`
              : `#${midTick}`}
          </span>
          <span>
            G:{summary.greenCount} Y:{summary.yellowCount} R:{summary.redCount}
          </span>
          <span>#{summary.maxTick}</span>
        </div>
      </section>
    );
  }

  // ==========================================================================
  // CINEMATIC ANIME MODE: Signature Three-Color Timeline + Hover Preview
  // ==========================================================================
  return (
    <section
      aria-label="Time-Travel Timeline Scrubber"
      data-visual-mode="gamified"
      className={
        frameless
          ? 'bg-[#0A1424]/72 px-4 py-2.5 backdrop-blur-md'
          : 'dd-glass rounded-xl p-4'
      }
    >
      {/* Controls & Legend Row */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={frames.length === 0}
            data-testid="timeline-play-toggle"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#80B8D8]/45 bg-[#263F60]/70 px-3 py-1.5 text-xs font-semibold text-[#F3F1E9] transition-colors hover:bg-[#263F60] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleStep(-1)}
            disabled={!canStepBack}
            data-testid="timeline-step-prev"
            className="flex cursor-pointer items-center gap-1 rounded-lg border border-[#F3F1E9]/15 bg-[#101C32]/70 px-2.5 py-1.5 text-xs font-medium text-[#F3F1E9]/85 transition-colors hover:border-[#80B8D8]/40 hover:text-[#F3F1E9] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <SkipBack className="h-3 w-3" />
            <span>-1 Tick</span>
          </button>

          <button
            type="button"
            onClick={() => handleStep(1)}
            disabled={!canStepForward}
            data-testid="timeline-step-next"
            className="flex cursor-pointer items-center gap-1 rounded-lg border border-[#F3F1E9]/15 bg-[#101C32]/70 px-2.5 py-1.5 text-xs font-medium text-[#F3F1E9]/85 transition-colors hover:border-[#80B8D8]/40 hover:text-[#F3F1E9] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span>+1 Tick</span>
            <SkipForward className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={handleJumpToFirstRed}
            disabled={!hasRedTick}
            data-testid="jump-first-red-btn"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#E56F76]/55 bg-[#E56F76]/15 px-3 py-1.5 text-xs font-semibold text-[#F3F1E9] transition-colors hover:bg-[#E56F76]/28 disabled:cursor-not-allowed disabled:border-[#F3F1E9]/10 disabled:bg-[#101C32]/40 disabled:text-[#F3F1E9]/35"
          >
            <AlertTriangle className="h-3.5 w-3.5 text-[#E56F76]" />
            <span>
              Jump to First Red Tick
              {hasRedTick ? ` (#${summary.firstRedTick})` : ''}
            </span>
          </button>

          <form onSubmit={handleJumpSubmit} className="flex items-center gap-1">
            <input
              id="studio-timeline-jump-input"
              name="studio-timeline-jump-input"
              type="number"
              min={summary.minTick}
              max={summary.maxTick}
              value={jumpValue}
              onChange={(e) => setJumpValue(e.target.value)}
              placeholder="Tick"
              aria-label="Jump to tick number"
              data-testid="timeline-jump-input"
              className="w-20 rounded-lg border border-[#F3F1E9]/15 bg-[#101C32]/80 px-2 py-1.5 font-mono text-[11px] text-[#F3F1E9] placeholder:text-[#F3F1E9]/40 focus:border-[#F5D36B]/60 focus:outline-none"
            />
            <button
              type="submit"
              className="cursor-pointer rounded-lg border border-[#F3F1E9]/15 bg-[#101C32]/70 px-2 py-1.5 text-[11px] font-medium text-[#F3F1E9]/85 hover:border-[#80B8D8]/40"
            >
              Go
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <span
            title="Both simulations are synchronized at this tick"
            className="flex items-center gap-1.5 text-[#65C99A]"
          >
            <span className="inline-block h-2 w-2 rounded-full bg-[#65C99A]" />
            In Sync ({summary.greenCount})
          </span>
          <span
            title="Temporary lag prediction that heals itself"
            className="flex items-center gap-1.5 text-[#F0C66A]"
          >
            <span className="inline-block h-2 w-2 rounded-full bg-[#F0C66A]" />
            Lag Heal ({summary.yellowCount})
          </span>
          <span
            title="Actual mathematical desynchronization at the same tick"
            className="flex items-center gap-1.5 text-[#E56F76]"
          >
            <span className="inline-block h-2 w-2 rounded-full bg-[#E56F76]" />
            Desync ({summary.redCount})
          </span>
          <span className="rounded-md border border-[#80B8D8]/30 bg-[#101C32]/80 px-2 py-0.5 font-mono text-[11px] font-medium text-[#F3F1E9]">
            Tick #{activeFrame ? activeFrame.tick : currentTick} / {summary.maxTick}
          </span>
        </div>
      </div>

      {/* Interactive Three-Color Track */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Time-Travel Timeline Scrubber"
        aria-valuemin={summary.minTick}
        aria-valuemax={summary.maxTick}
        aria-valuenow={activeFrame ? activeFrame.tick : currentTick}
        onKeyDown={handleTrackKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        data-testid="timeline-track"
        className="relative flex h-8 w-full cursor-ew-resize touch-none select-none items-stretch overflow-hidden rounded-lg border border-[#F3F1E9]/18 bg-[#101C32]/90 p-0.5"
      >
        <div className="relative flex h-full w-full items-stretch overflow-hidden rounded-md">
          {frames.map((frame) => {
            const isActive = frame.tick === (activeFrame?.tick ?? currentTick);
            const isFirstRed =
              summary.firstRedTick !== null && frame.tick === summary.firstRedTick;

            return (
              <div
                key={frame.tick}
                data-tick={frame.tick}
                data-status={frame.status}
                data-active={isActive ? 'true' : undefined}
                data-first-red-pulse={isFirstRed ? 'true' : undefined}
                title={`Tick #${frame.tick} — ${frame.status.toUpperCase()}`}
                className={`relative h-full flex-1 border-r border-[#101C32]/45 transition-colors ${getCellColorClass(
                  frame.status,
                  false,
                  isActive,
                )}`}
              >
                {isFirstRed && (
                  <span className="pointer-events-none absolute inset-0 animate-pulse bg-[#F3F1E9]/45" />
                )}
              </div>
            );
          })}
        </div>

        {/* Elegant green synchronization sweep wave when a mission is fixed */}
        {syncSweepActive && (
          <div
            aria-hidden="true"
            className="dd-sync-sweep pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-[#F5D36B]/55 to-[#65C99A]/45"
          />
        )}

        {frames.length > 0 && (
          <div
            data-testid="timeline-cursor"
            style={{ left: `${cursorPercent}%` }}
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-[#F3F1E9]"
          />
        )}
      </div>

      {/* Live Hover / Active Tick Preview Bar */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#F3F1E9]/65">
        <span>Tick #{summary.minTick}</span>
        <span className="font-mono">
          {previewFrame ? (
            <>
              <strong className="text-[#F3F1E9]">
                {hoveredFrame ? 'Preview' : 'Inspecting'} Tick #{previewFrame.tick}
              </strong>{' '}
              ·{' '}
              <span
                className={
                  previewFrame.status === 'red'
                    ? 'text-[#E56F76]'
                    : previewFrame.status === 'yellow'
                      ? 'text-[#F0C66A]'
                      : 'text-[#65C99A]'
                }
              >
                {previewFrame.status === 'red'
                  ? 'True Desync'
                  : previewFrame.status === 'yellow'
                    ? 'Temporary Lag'
                    : 'In Sync'}
              </span>{' '}
              · SRV <span className="text-[#80B8D8]">{previewFrame.serverHash.slice(0, 8)}</span> / CLI{' '}
              <span className="text-[#F5D36B]">{previewFrame.clientHash.slice(0, 8)}</span>
              {previewFrame.diffs[0]
                ? ` · ${previewFrame.diffs[0].path}`
                : ' · All variables match'}
            </>
          ) : (
            'Hover or drag to preview any tick'
          )}
        </span>
        <span>Tick #{summary.maxTick}</span>
      </div>
    </section>
  );
}

export default TimelineScrubber;
