import {
  DEFAULT_INITIAL_SEED,
  EMPTY_INPUT,
  SIM_CONSTANTS,
  classifyTick,
  cloneSimState,
  createInitialState,
  stepSimulation,
  type BulletState,
  type EntityState,
  type InputFrame,
  type SimState,
  type TickClassification,
} from '../engine';
import { enrichFieldDiffs } from './diffPresenter';
import { findFirstRedTick, summarizeTimeline, type TimelineSummary } from './timelineController';

/**
 * Canonical per-tick JSON schema logged by external or internal game loops:
 * `{ tick, inputs, serverState, clientState }`
 */
export interface ProLogFrame {
  tick: number;
  inputs: Record<string, unknown> | InputFrame;
  serverState: Record<string, unknown> | SimState;
  clientState: Record<string, unknown> | SimState;
  lagActive?: boolean;
}

export interface ParsedProLog {
  title: string;
  frames: ProLogFrame[];
  arenaServerStates: SimState[];
  arenaClientStates: SimState[];
  classifications: TickClassification[];
  summary: TimelineSummary;
}

export type ParseProLogResult =
  | { ok: true; log: ParsedProLog }
  | { ok: false; error: string };

/**
 * 10-line drop-in logger snippet matching `{ tick, inputs, serverState, clientState }`.
 */
export const PRO_TEN_LINE_LOGGER_SNIPPET = `const netcodeTrace = [];
export function logNetcodeTick(tick, inputs, serverState, clientState) {
  netcodeTrace.push({
    tick,
    inputs: structuredClone(inputs),
    serverState: structuredClone(serverState),
    clientState: structuredClone(clientState),
  });
}
export const dumpNetcodeTrace = () => JSON.stringify(netcodeTrace, null, 2);`;

export const PRO_LOG_SCHEMA_EXAMPLE = `[
  {
    "tick": 42,
    "inputs": { "up": false, "down": false, "left": false, "right": true, "shoot": true },
    "serverState": { "p1": { "x": 110, "y": 145, "vx": 4, "vy": 0, "hp": 100, "cooldown": 10 }, ... },
    "clientState": { "p1": { "x": 110, "y": 145, "vx": 4, "vy": 0, "hp": 100, "cooldown": 10 }, ... }
  }
]`;

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function toFiniteNumber(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function extractEntity(
  raw: unknown,
  fallbackX: number,
  fallbackY: number,
): EntityState {
  if (!isPlainObject(raw)) {
    return {
      x: fallbackX,
      y: fallbackY,
      vx: 0,
      vy: 0,
      hp: SIM_CONSTANTS.INITIAL_HP,
      cooldown: 0,
    };
  }
  return {
    x: toFiniteNumber(raw.x, fallbackX),
    y: toFiniteNumber(raw.y, fallbackY),
    vx: toFiniteNumber(raw.vx, 0),
    vy: toFiniteNumber(raw.vy, 0),
    hp: toFiniteNumber(raw.hp, SIM_CONSTANTS.INITIAL_HP),
    cooldown: toFiniteNumber(raw.cooldown, 0),
  };
}

function extractBullets(raw: unknown): BulletState[] {
  if (!Array.isArray(raw)) return [];
  const list: BulletState[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (isPlainObject(item)) {
      list.push({
        x: toFiniteNumber(item.x, SIM_CONSTANTS.ARENA_WIDTH / 2),
        y: toFiniteNumber(item.y, SIM_CONSTANTS.ARENA_HEIGHT / 2),
        vx: toFiniteNumber(item.vx, 0),
        vy: toFiniteNumber(item.vy, 0),
      });
    }
  }
  return list;
}

/**
 * Projects any JSON state snapshot onto `SimState` for 2D wireframe canvas visualization.
 * Standard `{ p1, p2, bullets, rngState }` states preserve exact coordinates; arbitrary external
 * game schemas degrade gracefully without crashing the renderer.
 */
export function projectExternalStateToArena(
  rawState: Record<string, unknown> | SimState,
  tick: number,
): SimState {
  const rec = rawState as Record<string, unknown>;
  const p1Source = rec.p1 ?? rec.player ?? rec.localPlayer;
  const p2Source = rec.p2 ?? rec.target ?? rec.bot ?? rec.enemy;
  const bulletsSource = rec.bullets ?? rec.projectiles ?? [];

  return {
    tick,
    rngState: toFiniteNumber(rec.rngState ?? rec.seed, 0),
    p1: extractEntity(p1Source, 70, SIM_CONSTANTS.ARENA_HEIGHT / 2),
    p2: extractEntity(
      p2Source,
      SIM_CONSTANTS.ARENA_WIDTH - 70,
      SIM_CONSTANTS.ARENA_HEIGHT / 2,
    ),
    bullets: extractBullets(bulletsSource),
  };
}

/**
 * Builds a structured `ParsedProLog` from validated `ProLogFrame[]`.
 */
export function buildParsedProLog(
  rawFrames: readonly ProLogFrame[],
  title: string = 'Imported Trace Log',
): ParsedProLog {
  const sorted = [...rawFrames].sort((a, b) => a.tick - b.tick);

  const arenaServerStates: SimState[] = new Array<SimState>(sorted.length);
  const arenaClientStates: SimState[] = new Array<SimState>(sorted.length);
  const classifications: TickClassification[] = new Array<TickClassification>(
    sorted.length,
  );

  for (let i = 0; i < sorted.length; i += 1) {
    const frame = sorted[i];
    const cls = classifyTick(
      frame.serverState,
      frame.clientState,
      Boolean(frame.lagActive),
    );
    // Ensure classification carries the explicit frame tick
    const normalizedCls: TickClassification = {
      ...cls,
      tick: frame.tick,
    };

    const sArena = projectExternalStateToArena(frame.serverState, frame.tick);
    const cArena = projectExternalStateToArena(frame.clientState, frame.tick);

    // If an external non-spatial schema diverged Red without p1/p2/bullets coords, offset client p1 slightly
    // so the 2D wireframe canvas also displays a clear red bounding box indicator
    if (
      normalizedCls.status === 'red' &&
      !('p1' in frame.serverState) &&
      sArena.p1.x === cArena.p1.x &&
      sArena.p1.y === cArena.p1.y
    ) {
      cArena.p1.x += 6;
    }

    arenaServerStates[i] = sArena;
    arenaClientStates[i] = cArena;
    classifications[i] = normalizedCls;
  }

  return {
    title,
    frames: sorted,
    arenaServerStates,
    arenaClientStates,
    classifications,
    summary: summarizeTimeline(classifications),
  };
}

/**
 * Parses and validates raw JSON text conforming to `{ tick, inputs, serverState, clientState }[]`
 * (or `{ title?: string, frames: [...] }`).
 */
export function parseProLogJson(
  rawJsonText: string,
  fallbackTitle: string = 'Custom JSON Log',
): ParseProLogResult {
  const trimmed = rawJsonText.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'JSON input is empty. Paste or upload an array of { tick, inputs, serverState, clientState } frames.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  let resolvedTitle = fallbackTitle;
  let candidateFrames: unknown;

  if (Array.isArray(parsed)) {
    candidateFrames = parsed;
  } else if (isPlainObject(parsed) && Array.isArray(parsed.frames)) {
    candidateFrames = parsed.frames;
    if (typeof parsed.title === 'string' && parsed.title.trim()) {
      resolvedTitle = parsed.title.trim();
    }
  } else {
    return {
      ok: false,
      error:
        'Expected a JSON array of frames `[ { tick, inputs, serverState, clientState }, ... ]` or `{ frames: [...] }`.',
    };
  }

  const arr = candidateFrames as unknown[];
  if (arr.length === 0) {
    return {
      ok: false,
      error: 'JSON trace contains 0 frames. Provide at least 1 tick entry.',
    };
  }

  const validated: ProLogFrame[] = [];
  for (let i = 0; i < arr.length; i += 1) {
    const entry = arr[i];
    if (!isPlainObject(entry)) {
      return {
        ok: false,
        error: `Frame at index ${i} must be a JSON object.`,
      };
    }
    if (typeof entry.tick !== 'number' || !Number.isFinite(entry.tick)) {
      return {
        ok: false,
        error: `Frame at index ${i} is missing a valid numeric \`tick\`.`,
      };
    }
    if (!isPlainObject(entry.serverState)) {
      return {
        ok: false,
        error: `Frame at tick #${entry.tick} is missing object \`serverState\`.`,
      };
    }
    if (!isPlainObject(entry.clientState)) {
      return {
        ok: false,
        error: `Frame at tick #${entry.tick} is missing object \`clientState\`.`,
      };
    }

    validated.push({
      tick: Math.trunc(entry.tick),
      inputs: isPlainObject(entry.inputs) ? entry.inputs : {},
      serverState: entry.serverState,
      clientState: entry.clientState,
      ...(typeof entry.lagActive === 'boolean'
        ? { lagActive: entry.lagActive }
        : {}),
    });
  }

  return {
    ok: true,
    log: buildParsedProLog(validated, resolvedTitle),
  };
}

/**
 * Generates the built-in 120-tick Sample Pro Log (`ticks 0..119`) containing:
 * - Synced deterministic frames (Green)
 * - A self-healing lag window at ticks 16..23 (Yellow -> Green)
 * - A true float/collision determinism break beginning at Tick #38 (Red)
 */
export function buildSampleProLog(): ParsedProLog {
  const frames: ProLogFrame[] = [];
  let server = createInitialState(DEFAULT_INITIAL_SEED);
  let client = createInitialState(DEFAULT_INITIAL_SEED);

  frames.push({
    tick: 0,
    inputs: { ...EMPTY_INPUT },
    serverState: cloneSimState(server),
    clientState: cloneSimState(client),
  });

  for (let t = 0; t < 119; t += 1) {
    const input: InputFrame = {
      up: t >= 18 && t < 52,
      down: t >= 52 && t < 90,
      left: t >= 75 && t < 95,
      right: t < 32,
      shoot: t === 37 || t === 54 || t === 78,
    };

    const lagActive = t >= 15 && t < 23;
    const injectFloat = t >= 37;

    server = stepSimulation(server, input, {});
    client = stepSimulation(client, input, injectFloat ? { float: true } : {});

    frames.push({
      tick: server.tick,
      inputs: { ...input },
      serverState: cloneSimState(server),
      clientState: cloneSimState(client),
      ...(lagActive ? { lagActive: true } : {}),
    });
  }

  return buildParsedProLog(frames, 'sample-match-120t.json');
}

/**
 * Formats a clean, honest Markdown bug report pinpointing the exact first divergent tick
 * and variable diff table (never claiming automatic source-line detection for external logs),
 * ready to paste into GitHub Issues or Jira.
 */
export function generateMarkdownBugReport(
  log: ParsedProLog,
  focusedTick?: number,
): string {
  const firstRedTick = findFirstRedTick(log.classifications);
  const targetTick =
    firstRedTick !== null
      ? firstRedTick
      : focusedTick !== undefined
        ? focusedTick
        : log.frames[0]?.tick ?? 0;

  const frameIdx = log.classifications.findIndex((c) => c.tick === targetTick);
  const resolvedIdx = frameIdx >= 0 ? frameIdx : 0;
  const cls = log.classifications[resolvedIdx];
  const rawFrame = log.frames[resolvedIdx];

  const lines: string[] = [
    `## Netcode Desync Report — \`${log.title}\``,
    '',
    `- **Trace Span:** ${log.summary.totalFrames} ticks (\`#${log.summary.minTick}\` – \`#${log.summary.maxTick}\`)`,
    `- **First Divergent Tick:** ${
      firstRedTick !== null ? `\`Tick #${firstRedTick}\`` : 'None (100% deterministic sync)'
    }`,
    `- **Frame Breakdown:** ${log.summary.greenCount} Green (Sync) | ${log.summary.yellowCount} Yellow (Self-Healing Lag) | ${log.summary.redCount} Red (True Desync)`,
  ];

  if (cls) {
    lines.push(
      `- **FNV-1a State Hashes at Tick #${cls.tick}:** Server \`${cls.serverHash}\` vs Client \`${cls.clientHash}\``,
    );
  }

  if (rawFrame) {
    lines.push(
      `- **Inputs at Tick #${rawFrame.tick}:** \`${JSON.stringify(rawFrame.inputs)}\``,
    );
  }

  lines.push('');

  if (!cls || cls.diffs.length === 0) {
    lines.push(
      '### Variable Diffs',
      '',
      '_No state variable mismatches detected on the inspected tick._',
    );
  } else {
    const enriched = enrichFieldDiffs(cls.diffs);
    lines.push(
      `### Diverged State Variables at Tick #${cls.tick} (${enriched.length})`,
      '',
      '| Variable Path | Server (Truth) | Client (Predicted) | Delta (Δ) |',
      '| :--- | :--- | :--- | :--- |',
    );

    for (let i = 0; i < enriched.length; i += 1) {
      const d = enriched[i];
      lines.push(
        `| \`${d.path}\` | \`${d.server}\` | \`${d.client}\` | ${
          d.delta !== null ? `\`${d.delta}\`` : '—'
        } |`,
      );
    }
  }

  lines.push(
    '',
    '> _Note: Generated by Desync Dojo Pro Mode. Pinpoints exact tick and state-variable divergence from deterministic snapshots without assuming external engine source-line mappings._',
  );

  return lines.join('\n');
}
