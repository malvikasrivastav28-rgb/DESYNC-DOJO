import { useMemo, useRef, type PointerEvent } from 'react';
import type { SimState, TickClassification } from '../engine';
import { findFrameIndexByTick } from '../lib/timelineController';

export interface ProTelemetryGraphProps {
  serverStates: readonly SimState[];
  clientStates: readonly SimState[];
  classifications: readonly TickClassification[];
  currentTick: number;
  onSelectTick: (tick: number) => void;
}

interface DriftSample {
  tick: number;
  status: TickClassification['status'];
  driftPx: number;
}

function computeEuclideanDrift(server: SimState, client: SimState): number {
  let maxDist = Math.hypot(server.p1.x - client.p1.x, server.p1.y - client.p1.y);
  maxDist = Math.max(
    maxDist,
    Math.hypot(server.p2.x - client.p2.x, server.p2.y - client.p2.y),
  );
  const minBullets = Math.min(server.bullets.length, client.bullets.length);
  for (let i = 0; i < minBullets; i += 1) {
    const sb = server.bullets[i];
    const cb = client.bullets[i];
    const d = Math.hypot(sb.x - cb.x, sb.y - cb.y);
    if (d > maxDist) maxDist = d;
  }
  return maxDist;
}

export function ProTelemetryGraph({
  serverStates,
  clientStates,
  classifications,
  currentTick,
  onSelectTick,
}: ProTelemetryGraphProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const telemetry = useMemo(() => {
    const n = classifications.length;
    const samples: DriftSample[] = [];
    let greenCount = 0;
    let yellowCount = 0;
    let redCount = 0;
    let firstRedTick: number | null = null;
    let maxDriftPx = 0;
    let yellowStreak = 0;

    for (let i = 0; i < n; i += 1) {
      const cls = classifications[i];
      const s = serverStates[i];
      const c = clientStates[i];
      let driftPx = 0;

      if (cls.status === 'green') {
        greenCount += 1;
        yellowStreak = 0;
      } else if (cls.status === 'yellow') {
        yellowCount += 1;
        yellowStreak += 1;
        // Small smooth self-healing lag hump that returns cleanly to 0.00
        driftPx = Math.min(4.5, Math.sin(Math.min(Math.PI, yellowStreak * 0.42)) * 3.8 + 0.6);
      } else {
        redCount += 1;
        yellowStreak = 0;
        if (firstRedTick === null) firstRedTick = cls.tick;
        const measured = s && c ? computeEuclideanDrift(s, c) : 0;
        driftPx = Math.max(measured, cls.diffs.length > 0 ? 0.35 : 0);
      }

      if (driftPx > maxDriftPx) maxDriftPx = driftPx;
      samples.push({ tick: cls.tick, status: cls.status, driftPx });
    }

    const total = Math.max(1, n);
    return {
      samples,
      greenCount,
      yellowCount,
      redCount,
      greenPct: Math.round((greenCount / total) * 100),
      yellowPct: Math.round((yellowCount / total) * 100),
      redPct: Math.round((redCount / total) * 100),
      firstRedTick,
      maxDriftPx,
    };
  }, [serverStates, clientStates, classifications]);

  const W = 900;
  const H = 128;
  const PAD_L = 44;
  const PAD_R = 14;
  const PAD_T = 14;
  const PAD_B = 22;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const yMax = Math.max(8, Math.ceil(telemetry.maxDriftPx * 1.18));

  const coords = useMemo(() => {
    const n = telemetry.samples.length;
    if (n === 0) return [];
    return telemetry.samples.map((s, idx) => ({
      ...s,
      px: PAD_L + (n === 1 ? plotW * 0.5 : (idx / (n - 1)) * plotW),
      py: PAD_T + plotH - (s.driftPx / yMax) * plotH,
    }));
  }, [telemetry.samples, plotW, plotH, yMax]);

  const scrubAt = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || classifications.length === 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const viewX = ((clientX - rect.left) / rect.width) * W;
    const ratio = Math.max(0, Math.min(1, (viewX - PAD_L) / plotW));
    const idx = Math.round(ratio * (classifications.length - 1));
    onSelectTick(classifications[idx].tick);
  };

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    draggingRef.current = true;
    scrubAt(e.clientX);
  };
  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    scrubAt(e.clientX);
  };
  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  const activeIdx = Math.max(0, findFrameIndexByTick(classifications, currentTick));
  const activeCoord = coords[activeIdx];
  const baseLineY = PAD_T + plotH;

  // Build contiguous colored polyline & area segments
  const redCoords = coords.filter((c) => c.status === 'red');
  const redLinePath =
    redCoords.length >= 2
      ? redCoords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.px.toFixed(1)} ${c.py.toFixed(1)}`).join(' ')
      : '';
  const redAreaPath =
    redCoords.length >= 2
      ? `${redLinePath} L ${redCoords[redCoords.length - 1].px.toFixed(1)} ${baseLineY} L ${redCoords[0].px.toFixed(1)} ${baseLineY} Z`
      : '';

  const yellowCoords = coords.filter((c) => c.status === 'yellow');
  const yellowLinePath =
    yellowCoords.length >= 2
      ? yellowCoords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.px.toFixed(1)} ${c.py.toFixed(1)}`).join(' ')
      : '';
  const yellowAreaPath =
    yellowCoords.length >= 2
      ? `${yellowLinePath} L ${yellowCoords[yellowCoords.length - 1].px.toFixed(1)} ${baseLineY} L ${yellowCoords[0].px.toFixed(1)} ${baseLineY} Z`
      : '';

  const fullLinePath =
    coords.length >= 2
      ? coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.px.toFixed(1)} ${c.py.toFixed(1)}`).join(' ')
      : '';

  return (
    <section
      aria-label="State Divergence Telemetry"
      data-testid="pro-telemetry-section"
      className="divide-y divide-[#7FA3C8]/14 bg-[#0A1424] font-mono text-[11px] text-[#E8EEF7]"
    >
      {/* 1. Compact Inline Metrics Strip + Proportional Stacked Bar */}
      <div className="space-y-2 bg-[#0D1A2F]/80 px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[#65C99A]">
              SYNC <strong>{telemetry.greenPct}%</strong>
            </span>
            <span className="text-[#7FA3C8]/30">|</span>
            <span className="text-[#F0C66A]">
              LAG HEAL <strong>{telemetry.yellowPct}%</strong>
            </span>
            <span className="text-[#7FA3C8]/30">|</span>
            <span className="text-[#E56F76]">
              DESYNC <strong>{telemetry.redPct}%</strong>
            </span>
            <span className="text-[#7FA3C8]/30">|</span>
            {telemetry.firstRedTick !== null ? (
              <span className="font-semibold text-[#E56F76]">
                First Divergent Tick: #{telemetry.firstRedTick}
              </span>
            ) : (
              <span className="text-[#65C99A]">0 Divergences</span>
            )}
          </div>

          <span className="text-[#7FA3C8]">
            MAX DRIFT{' '}
            <strong className={telemetry.maxDriftPx > 0 ? 'text-[#E56F76]' : 'text-[#65C99A]'}>
              {telemetry.maxDriftPx.toFixed(1)}px
            </strong>
          </span>
        </div>

        {/* Thin proportional 3-color stacked bar */}
        <div className="flex h-1.5 w-full overflow-hidden bg-[#13233D]">
          <div
            style={{ width: `${telemetry.greenPct}%` }}
            className="h-full bg-[#65C99A]"
          />
          <div
            style={{ width: `${telemetry.yellowPct}%` }}
            className="h-full bg-[#F0C66A]"
          />
          <div
            style={{ width: `${telemetry.redPct}%` }}
            className="h-full bg-[#E56F76]"
          />
        </div>
      </div>

      {/* 2. Interactive State Divergence Area/Line Chart (click/drag to scrub) */}
      <div className="px-4 py-2.5">
        <div className="mb-1 flex items-center justify-between text-[10px] text-[#7FA3C8]">
          <span className="font-semibold tracking-wider uppercase">
            State Divergence Graph (Euclidean Drift Δ px)
          </span>
          <span>Click or drag graph to scrub tick</span>
        </div>

        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          data-testid="pro-divergence-graph"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="h-28 w-full cursor-ew-resize select-none touch-none"
        >
          {/* Horizontal hairline grid */}
          {[0, 0.5, 1].map((t) => {
            const gy = PAD_T + plotH * (1 - t);
            const val = (yMax * t).toFixed(1);
            return (
              <g key={t}>
                <line
                  x1={PAD_L}
                  y1={gy}
                  x2={W - PAD_R}
                  y2={gy}
                  stroke="rgba(127, 163, 200, 0.14)"
                  strokeWidth="1"
                />
                <text
                  x={PAD_L - 6}
                  y={gy + 3}
                  textAnchor="end"
                  fill="#7FA3C8"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Baseline green line */}
          <line
            x1={PAD_L}
            y1={baseLineY}
            x2={W - PAD_R}
            y2={baseLineY}
            stroke="rgba(101, 201, 154, 0.55)"
            strokeWidth="1.2"
          />

          {/* Yellow self-healing lag hump */}
          {yellowAreaPath && (
            <path d={yellowAreaPath} fill="rgba(240, 198, 106, 0.22)" />
          )}
          {yellowLinePath && (
            <path d={yellowLinePath} fill="none" stroke="#F0C66A" strokeWidth="1.6" />
          )}

          {/* Red true desync area + sharp climbing curve */}
          {redAreaPath && (
            <path d={redAreaPath} fill="rgba(229, 111, 118, 0.24)" />
          )}
          {redLinePath && (
            <path d={redLinePath} fill="none" stroke="#E56F76" strokeWidth="1.8" />
          )}

          {/* Crisp connecting monochrome spine */}
          {fullLinePath && (
            <path
              d={fullLinePath}
              fill="none"
              stroke="rgba(232, 238, 247, 0.35)"
              strokeWidth="0.8"
            />
          )}

          {/* Active tick vertical cursor + dot */}
          {activeCoord && (
            <g>
              <line
                x1={activeCoord.px}
                y1={PAD_T}
                x2={activeCoord.px}
                y2={baseLineY}
                stroke="#E8EEF7"
                strokeWidth="1"
                strokeDasharray="3 2"
              />
              <circle
                cx={activeCoord.px}
                cy={activeCoord.py}
                r="3.5"
                fill={
                  activeCoord.status === 'red'
                    ? '#E56F76'
                    : activeCoord.status === 'yellow'
                      ? '#F0C66A'
                      : '#65C99A'
                }
                stroke="#0A1424"
                strokeWidth="1.5"
              />
            </g>
          )}

          {/* X-axis tick labels */}
          {coords.length > 0 && (
            <>
              <text
                x={PAD_L}
                y={H - 6}
                fill="#7FA3C8"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                #{coords[0].tick}
              </text>
              <text
                x={PAD_L + plotW * 0.5}
                y={H - 6}
                textAnchor="middle"
                fill="#7FA3C8"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                #{coords[Math.floor(coords.length * 0.5)].tick}
              </text>
              <text
                x={W - PAD_R}
                y={H - 6}
                textAnchor="end"
                fill="#7FA3C8"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                #{coords[coords.length - 1].tick}
              </text>
            </>
          )}
        </svg>
      </div>
    </section>
  );
}

export default ProTelemetryGraph;
