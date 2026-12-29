import type {
  FieldDiff,
  HashableState,
  SimState,
  TickClassification,
  TickSyncStatus,
} from '../types/simulation';
import type { CheckpointStore } from './checkpointStore';
import { fnv1a32, hashState, serializeCanonicalValue } from './hasher';

export const DIFF_EPSILON = 1e-9;

const PRIORITY_STATE_KEYS = ['p1', 'p2', 'bullets', 'rngState'] as const;
const ENTITY_KEYS = ['x', 'y', 'vx', 'vy', 'hp', 'cooldown'] as const;
const BULLET_KEYS = ['x', 'y', 'vx', 'vy'] as const;

/**
 * Compares two numbers using `1e-9` tolerance while safely rejecting `NaN` and `±Infinity` mismatches.
 */
export function areNumbersEqual(
  a: number,
  b: number,
  tolerance: number = DIFF_EPSILON,
): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return false;
  }
  return Math.abs(a - b) <= tolerance;
}

function normalizeZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

/**
 * Formats a mismatched pair of numbers:
 * - Integer pairs stay clean integer strings (e.g. `p2.hp`: `"90"` vs `"100"`).
 * - Floats format to 4 decimal places (`"145.0450"`), expanding precision only if
 *   a sub-`5e-5` diff (`> 1e-9`) would otherwise round to identical 4-decimal strings.
 */
export function formatDiffNumberPair(serverNum: number, clientNum: number): {
  server: string;
  client: string;
} {
  const sNorm = normalizeZero(serverNum);
  const cNorm = normalizeZero(clientNum);

  if (!Number.isFinite(sNorm) || !Number.isFinite(cNorm)) {
    return {
      server: Number.isFinite(sNorm)
        ? Number.isInteger(sNorm)
          ? String(sNorm)
          : sNorm.toFixed(4)
        : String(sNorm),
      client: Number.isFinite(cNorm)
        ? Number.isInteger(cNorm)
          ? String(cNorm)
          : cNorm.toFixed(4)
        : String(cNorm),
    };
  }

  if (Number.isInteger(sNorm) && Number.isInteger(cNorm)) {
    return {
      server: String(sNorm),
      client: String(cNorm),
    };
  }

  const sFixed4 = sNorm.toFixed(4);
  const cFixed4 = cNorm.toFixed(4);

  if (sFixed4 !== cFixed4) {
    return { server: sFixed4, client: cFixed4 };
  }

  return {
    server: sNorm.toFixed(8),
    client: cNorm.toFixed(8),
  };
}

function formatCompactValue(value: unknown): string {
  if (value === undefined) {
    return '(missing)';
  }
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'number') {
    const norm = normalizeZero(value);
    if (!Number.isFinite(norm)) return String(norm);
    return Number.isInteger(norm) ? String(norm) : norm.toFixed(4);
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => formatCompactValue(item)).join(', ')}]`;
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec);
    const parts: string[] = [];
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (rec[k] !== undefined) {
        parts.push(`${k}: ${formatCompactValue(rec[k])}`);
      }
    }
    return `{${parts.join(', ')}}`;
  }
  return String(value);
}

function getOrderedObjectKeys(
  serverObj: Record<string, unknown>,
  clientObj: Record<string, unknown>,
  path: string,
): string[] {
  const keySet = new Set<string>([
    ...Object.keys(serverObj),
    ...Object.keys(clientObj),
  ]);

  const ordered: string[] = [];

  if (path === '') {
    // Ignore top-level `tick` metadata because Same-Tick Rule compares states at the same tick
    keySet.delete('tick');
    for (const key of PRIORITY_STATE_KEYS) {
      if (keySet.has(key)) {
        ordered.push(key);
        keySet.delete(key);
      }
    }
  } else if (path === 'p1' || path === 'p2') {
    for (const key of ENTITY_KEYS) {
      if (keySet.has(key)) {
        ordered.push(key);
        keySet.delete(key);
      }
    }
  } else if (path.startsWith('bullets[')) {
    for (const key of BULLET_KEYS) {
      if (keySet.has(key)) {
        ordered.push(key);
        keySet.delete(key);
      }
    }
  }

  if (keySet.size > 0) {
    const remaining = Array.from(keySet).sort();
    for (let i = 0; i < remaining.length; i += 1) {
      ordered.push(remaining[i]);
    }
  }

  return ordered;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function walkRecursiveDiff(
  serverVal: unknown,
  clientVal: unknown,
  path: string,
  diffs: FieldDiff[],
  tolerance: number,
): void {
  if (typeof serverVal === 'number' && typeof clientVal === 'number') {
    if (!areNumbersEqual(serverVal, clientVal, tolerance)) {
      const formatted = formatDiffNumberPair(serverVal, clientVal);
      diffs.push({
        path,
        server: formatted.server,
        client: formatted.client,
      });
    }
    return;
  }

  if (Array.isArray(serverVal) && Array.isArray(clientVal)) {
    const maxLen = Math.max(serverVal.length, clientVal.length);
    for (let i = 0; i < maxLen; i += 1) {
      const itemPath = path ? `${path}[${i}]` : `[${i}]`;
      if (i >= serverVal.length) {
        diffs.push({
          path: itemPath,
          server: '(missing)',
          client: formatCompactValue(clientVal[i]),
        });
      } else if (i >= clientVal.length) {
        diffs.push({
          path: itemPath,
          server: formatCompactValue(serverVal[i]),
          client: '(missing)',
        });
      } else {
        walkRecursiveDiff(serverVal[i], clientVal[i], itemPath, diffs, tolerance);
      }
    }
    return;
  }

  if (isPlainRecord(serverVal) && isPlainRecord(clientVal)) {
    const keys = getOrderedObjectKeys(serverVal, clientVal, path);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const childPath = path ? `${path}.${key}` : key;
      const sField = serverVal[key];
      const cField = clientVal[key];

      if (sField === undefined && cField === undefined) {
        continue;
      }
      if (sField === undefined || cField === undefined) {
        diffs.push({
          path: childPath,
          server: formatCompactValue(sField),
          client: formatCompactValue(cField),
        });
      } else {
        walkRecursiveDiff(sField, cField, childPath, diffs, tolerance);
      }
    }
    return;
  }

  if (!Object.is(serverVal, clientVal)) {
    diffs.push({
      path,
      server: formatCompactValue(serverVal),
      client: formatCompactValue(clientVal),
    });
  }
}

function isStandardHashableState(value: unknown): value is HashableState {
  if (!isPlainRecord(value)) return false;
  return (
    isPlainRecord(value.p1) &&
    isPlainRecord(value.p2) &&
    Array.isArray(value.bullets) &&
    typeof value.rngState === 'number'
  );
}

function computeAnyStateHash(state: HashableState | Record<string, unknown>): string {
  if (isStandardHashableState(state)) {
    // Check if there are extra non-standard top-level keys (beyond tick, p1, p2, bullets, rngState)
    const keys = Object.keys(state);
    const hasCustomTopKeys = keys.some(
      (k) =>
        k !== 'tick' &&
        k !== 'p1' &&
        k !== 'p2' &&
        k !== 'bullets' &&
        k !== 'rngState',
    );
    if (!hasCustomTopKeys) {
      return hashState(state);
    }
  }

  if (isPlainRecord(state) && 'tick' in state) {
    const { tick: _ignoredTick, ...rest } = state;
    return hashStateFromCanonical(rest);
  }
  return hashStateFromCanonical(state);
}

function hashStateFromCanonical(value: unknown): string {
  return fnv1a32(serializeCanonicalValue(value));
}

/**
 * Recursively walks `p1`, `p2`, `bullets`, and `rngState` (plus any custom fields),
 * comparing numeric values with `1e-9` tolerance and formatting floats to 4 decimal places.
 */
export function diffStates(
  serverState: SimState | HashableState | Record<string, unknown>,
  clientState: SimState | HashableState | Record<string, unknown>,
  tolerance: number = DIFF_EPSILON,
): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  walkRecursiveDiff(serverState, clientState, '', diffs, tolerance);
  return diffs;
}

/**
 * Same-Tick 3-Color Classifier (PRD 1.3):
 * Compares Server and Client at the exact same tick number and returns `"green" | "yellow" | "red"` + `diffs`.
 *
 * - `"green"`: `serverHash === clientHash` (or all fields equal within `1e-9`) and `!lagActive`.
 * - `"yellow"`: `lagActive === true` while Client temporarily predicts ahead before reconciling back to Green.
 * - `"red"`: `diffs.length > 0` at the same tick when not in an unconfirmed lag window (true determinism break).
 */
export function classifyTick(
  serverState: SimState | HashableState | Record<string, unknown>,
  clientState: SimState | HashableState | Record<string, unknown>,
  lagActive: boolean = false,
): TickClassification {
  const serverHash = computeAnyStateHash(
    serverState as HashableState | Record<string, unknown>,
  );
  const clientHash = computeAnyStateHash(
    clientState as HashableState | Record<string, unknown>,
  );

  const tick =
    isPlainRecord(clientState) && typeof clientState.tick === 'number'
      ? clientState.tick
      : isPlainRecord(serverState) && typeof serverState.tick === 'number'
        ? serverState.tick
        : 0;

  // Fast path: identical FNV-1a state hashes guarantee zero variable diffs
  const diffs =
    serverHash === clientHash ? [] : diffStates(serverState, clientState, DIFF_EPSILON);

  let status: TickSyncStatus;
  if (lagActive) {
    // Same-Tick Rule: Never flag active network lag / un-reconciled prediction ahead as Red
    status = 'yellow';
  } else if (diffs.length === 0) {
    status = 'green';
  } else {
    status = 'red';
  }

  return {
    tick,
    status,
    diffs,
    serverHash,
    clientHash,
  };
}

export interface TimelineClassifyOptions {
  /**
   * Highest tick confirmed/reconciled by the Server so far.
   * Any client frame with `tick > confirmedServerTick` is currently predicting ahead under lag (`Yellow`).
   */
  confirmedServerTick?: number;
}

/**
 * Classifies an entire history of Server & Client `CheckpointStore` frames strictly by matching `tick` numbers.
 * Ticks where Client has predicted ahead of `confirmedServerTick` (or ahead of available Server frames)
 * are classified as `"yellow"` (never `"red"`), recovering to `"green"` once confirmed & reconciled.
 */
export function classifyCheckpointStores(
  serverStore: CheckpointStore,
  clientStore: CheckpointStore,
  options: TimelineClassifyOptions = {},
): TickClassification[] {
  const results: TickClassification[] = [];
  const clientFrames = clientStore.frames;
  const lastServerFrame = serverStore.frames[serverStore.frames.length - 1];
  const confirmedCutoff =
    options.confirmedServerTick !== undefined
      ? options.confirmedServerTick
      : lastServerFrame
        ? lastServerFrame.tick
        : -1;

  for (let i = 0; i < clientFrames.length; i += 1) {
    const cFrame = clientFrames[i];
    const sFrame = serverStore.getFrame(cFrame.tick);
    const isLagWindow = cFrame.tick > confirmedCutoff || sFrame === undefined;

    if (sFrame === undefined) {
      // Client has predicted ahead of the latest arrived Server tick
      results.push({
        tick: cFrame.tick,
        status: 'yellow',
        diffs: [],
        serverHash: cFrame.hash,
        clientHash: cFrame.hash,
      });
    } else if (isLagWindow) {
      results.push(classifyTick(sFrame.state, cFrame.state, true));
    } else if (sFrame.hash === cFrame.hash) {
      results.push({
        tick: cFrame.tick,
        status: 'green',
        diffs: [],
        serverHash: sFrame.hash,
        clientHash: cFrame.hash,
      });
    } else {
      results.push(classifyTick(sFrame.state, cFrame.state, false));
    }
  }

  return results;
}
