import {
  classifyAetherParryTick,
  createInitialAetherParryState,
  stepAetherParry,
  type AetherParryInput,
  type AetherParryOrb,
  type AetherParryState,
} from '../engine/aetherParry';
import { createMulberry32 } from '../engine/rng';
import type { SeededRng, TickClassification } from '../types/simulation';
import {
  DOJO_QUEST_TICK_COUNT,
  getDojoQuestById,
  type DojoQuestId,
} from './dojoQuests';

export interface SpriteQuestMeta {
  id: DojoQuestId;
  number: 1 | 2 | 3;
  roman: 'I' | 'II' | 'III';
  title: string;
  artPath: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  xpReward: number;
  badgeTitle: string;
  functionName: string;
  faultyLineNumber: number;
  senseiClue: string;
  hint: string;
  starterCode: string;
  solutionCode: string;
}

export const SPRITE_DOJO_QUESTS: readonly SpriteQuestMeta[] = Object.freeze([
  {
    id: 'quest-1-ghost-bullet',
    number: 1,
    roman: 'I',
    title: 'The Ghost Comet',
    artPath: '/art/mission1-rain-deck.webp',
    difficulty: 'Beginner',
    xpReward: 100,
    badgeTitle: 'First Fix',
    functionName: 'stepCometFlight',
    faultyLineNumber: 2,
    senseiClue:
      'Your cyan comet splits away from the crimson Server Truth comet mid-flight! Remove Math.fround() and the extra gravity drop.',
    hint: 'Match the Authoritative Server using standard 64-bit math: `orb.x += orb.vx;` and `orb.y += orb.vy;`.',
    starterCode: `function stepCometFlight(orb) {
  orb.vy = Math.fround(orb.vy + 0.068);
  orb.x = Math.fround(orb.x + orb.vx);
  orb.y = Math.fround(orb.y + orb.vy);
}`,
    solutionCode: `function stepCometFlight(orb) {
  orb.x += orb.vx;
  orb.y += orb.vy;
}`,
  },
  {
    id: 'quest-2-unlucky-crit',
    number: 2,
    roman: 'II',
    title: 'The Unlucky Volley',
    artPath: '/art/mission2-shrine.webp',
    difficulty: 'Intermediate',
    xpReward: 150,
    badgeTitle: 'RNG Tamer',
    functionName: 'computeCometAngle',
    faultyLineNumber: 2,
    senseiClue:
      'The Kitsune Sentinel launches comets at wildly different angles on Client vs. Server! Replace Math.random() with rng.next().',
    hint: 'Never call `Math.random()` inside deterministic netcode. Call `rng.next()` so both timelines share one seed.',
    starterCode: `function computeCometAngle(rng, maxSpread) {
  const sample = Math.random();
  return (sample - 0.5) * maxSpread;
}`,
    solutionCode: `function computeCometAngle(rng, maxSpread) {
  const sample = rng.next();
  return (sample - 0.5) * maxSpread;
}`,
  },
  {
    id: 'quest-3-teleporting-dash',
    number: 3,
    roman: 'III',
    title: 'The Late Parry',
    artPath: '/art/mission3-bridge.webp',
    difficulty: 'Advanced',
    xpReward: 200,
    badgeTitle: 'Sync Master',
    functionName: 'stepParryFrame',
    faultyLineNumber: 2,
    senseiClue:
      'Your Katana Parry checks hits BEFORE advancing the comet, letting it slip past on Server! Swap the two calls.',
    hint: 'Call `moveComet()` first so the comet steps to its current frame position before `checkParryHit()` runs.',
    starterCode: `function stepParryFrame(moveComet, checkParryHit) {
  checkParryHit();
  moveComet();
}`,
    solutionCode: `function stepParryFrame(moveComet, checkParryHit) {
  moveComet();
  checkParryHit();
}`,
  },
]);

export function getSpriteQuestMeta(questId: DojoQuestId): SpriteQuestMeta {
  return (
    SPRITE_DOJO_QUESTS.find((q) => q.id === questId) ?? SPRITE_DOJO_QUESTS[0]
  );
}

export function getNextSpriteQuest(questId: DojoQuestId): SpriteQuestMeta | null {
  const idx = SPRITE_DOJO_QUESTS.findIndex((q) => q.id === questId);
  if (idx === -1 || idx + 1 >= SPRITE_DOJO_QUESTS.length) return null;
  return SPRITE_DOJO_QUESTS[idx + 1];
}

function getQuestInput(questId: DojoQuestId, tick: number): AetherParryInput {
  if (questId === 'quest-1-ghost-bullet') {
    return {
      pointerX: null,
      pointerY: 270,
      left: false,
      right: false,
      up: false,
      down: false,
      slash: tick === 74,
      dash: false,
    };
  }
  if (questId === 'quest-2-unlucky-crit') {
    return {
      pointerX: null,
      pointerY: 250,
      left: false,
      right: false,
      up: false,
      down: false,
      slash: tick === 72 || tick === 120,
      dash: false,
    };
  }
  return {
    pointerX: null,
    pointerY: 272,
    left: false,
    right: false,
    up: false,
    down: false,
    slash: tick === 68,
    dash: false,
  };
}

function stepBaseQuestState(
  prev: AetherParryState,
  input: AetherParryInput,
  questId: DojoQuestId,
  mode: 'server' | 'client',
  extractedFn?: unknown,
): AetherParryState {
  if (questId === 'quest-1-ghost-bullet') {
    if (mode === 'server') {
      return stepAetherParry(prev, input, {});
    }
    const fn = extractedFn as (orb: AetherParryOrb) => void;
    const next = stepAetherParry(prev, input, {});
    // Re-apply user's orb step relative to previous orb position so drift is exact!
    if (prev.hitstopTicks <= 0 && prev.orb.lastBounce === 'none' && next.orb.lastBounce === 'none') {
      const testOrb: AetherParryOrb = {
        ...prev.orb,
        trail: [],
      };
      fn(testOrb);
      next.orb.x = testOrb.x;
      next.orb.y = testOrb.y;
      next.orb.vx = testOrb.vx;
      next.orb.vy = testOrb.vy;
    }
    return next;
  }

  if (questId === 'quest-2-unlucky-crit') {
    const base = stepAetherParry(prev, input, {});
    if (base.tick === 1) {
      const rng = createMulberry32(prev.rngState);
      const angle =
        mode === 'server'
          ? (rng.next() - 0.5) * 0.42
          : (extractedFn as (r: SeededRng, m: number) => number)(rng, 0.42);
      if (typeof angle !== 'number' || Number.isNaN(angle)) {
        throw new TypeError('computeCometAngle must return a valid number.');
      }
      base.orb.vx = -Math.cos(angle) * base.orb.speed;
      base.orb.vy = Math.sin(angle) * base.orb.speed;
      base.rngState = rng.getState();
    }
    return base;
  }

  // Case 03: Step order (moveComet vs checkParryHit)
  if (mode === 'server') {
    return stepAetherParry(prev, input, {});
  }
  const orderFn = extractedFn as (move: () => void, hit: () => void) => void;
  let orderWrong = false;
  let calledMove = false;
  orderFn(
    () => {
      calledMove = true;
    },
    () => {
      if (!calledMove) orderWrong = true;
    },
  );
  return stepAetherParry(prev, input, orderWrong ? { order: true } : {});
}

export interface SpriteQuestVerificationResult {
  ok: boolean;
  passed: boolean;
  elapsedMs: number;
  errorType?: 'syntax' | 'runtime';
  errorMessage?: string;
  serverFrames: AetherParryState[];
  clientFrames: AetherParryState[];
  classifications: TickClassification[];
  firstRedTick: number | null;
  peakVisualTick: number;
  greenTickCount: number;
}

const cachedServer = new Map<DojoQuestId, AetherParryState[]>();

function getServerFrames(questId: DojoQuestId): AetherParryState[] {
  const existing = cachedServer.get(questId);
  if (existing) return existing;
  const frames: AetherParryState[] = [];
  let s = createInitialAetherParryState(
    questId === 'quest-1-ghost-bullet'
      ? 0x11aa22
      : questId === 'quest-2-unlucky-crit'
        ? 0x22bb33
        : 0x33cc44,
  );
  frames.push(s);
  for (let t = 0; t < DOJO_QUEST_TICK_COUNT; t += 1) {
    s = stepBaseQuestState(s, getQuestInput(questId, t), questId, 'server');
    frames.push(s);
  }
  cachedServer.set(questId, frames);
  return frames;
}

function computePeakTick(
  serverFrames: readonly AetherParryState[],
  clientFrames: readonly AetherParryState[],
  firstRedTick: number | null,
): number {
  if (firstRedTick === null) return 45;
  let bestTick = Math.min(serverFrames.length - 1, Math.max(firstRedTick, 36));
  let bestDelta = -1;
  const maxScan = Math.min(serverFrames.length - 1, 95);
  for (let i = Math.max(1, firstRedTick); i <= maxScan; i += 1) {
    const s = serverFrames[i].orb;
    const c = clientFrames[i].orb;
    const d = Math.hypot(s.x - c.x, s.y - c.y);
    if (d > bestDelta && d < 260) {
      bestDelta = d;
      bestTick = i;
    }
  }
  return bestTick;
}

export function runSpriteQuestVerification(
  questId: DojoQuestId,
  userCode: string,
): SpriteQuestVerificationResult {
  const meta = getSpriteQuestMeta(questId);
  getDojoQuestById(questId);
  const serverFrames = getServerFrames(questId);
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  let extractedFn: unknown;
  try {
    const factory = new Function(
      'window',
      'document',
      'globalThis',
      'fetch',
      'XMLHttpRequest',
      `"use strict";\n${userCode}\nreturn typeof ${meta.functionName} === "function" ? ${meta.functionName} : null;`,
    );
    extractedFn = factory(undefined, undefined, undefined, undefined, undefined);
    if (typeof extractedFn !== 'function') {
      throw new TypeError(`Define function ${meta.functionName}() in your code.`);
    }
  } catch (err) {
    const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    return {
      ok: false,
      passed: false,
      elapsedMs,
      errorType: 'syntax',
      errorMessage: err instanceof Error ? err.message : String(err),
      serverFrames: [serverFrames[0]],
      clientFrames: [serverFrames[0]],
      classifications: [classifyAetherParryTick(serverFrames[0], serverFrames[0], false)],
      firstRedTick: null,
      peakVisualTick: 0,
      greenTickCount: 0,
    };
  }

  const clientFrames: AetherParryState[] = new Array(DOJO_QUEST_TICK_COUNT + 1);
  const classifications: TickClassification[] = new Array(DOJO_QUEST_TICK_COUNT + 1);

  let c = createInitialAetherParryState(
    questId === 'quest-1-ghost-bullet'
      ? 0x11aa22
      : questId === 'quest-2-unlucky-crit'
        ? 0x22bb33
        : 0x33cc44,
  );
  clientFrames[0] = c;
  classifications[0] = classifyAetherParryTick(serverFrames[0], c, false);

  let greenCount = 0;
  let firstRedTick: number | null = null;

  for (let t = 0; t < DOJO_QUEST_TICK_COUNT; t += 1) {
    const tickNum = t + 1;
    try {
      c = stepBaseQuestState(c, getQuestInput(questId, t), questId, 'client', extractedFn);
    } catch (err) {
      const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      return {
        ok: false,
        passed: false,
        elapsedMs,
        errorType: 'runtime',
        errorMessage: `Tick #${tickNum}: ${err instanceof Error ? err.message : String(err)}`,
        serverFrames: serverFrames.slice(0, tickNum),
        clientFrames: clientFrames.slice(0, tickNum),
        classifications: classifications.slice(0, tickNum),
        firstRedTick,
        peakVisualTick: firstRedTick ?? 0,
        greenTickCount: greenCount,
      };
    }

    clientFrames[tickNum] = c;
    const cls = classifyAetherParryTick(serverFrames[tickNum], c, false);
    classifications[tickNum] = cls;
    if (cls.status === 'green') greenCount += 1;
    else if (cls.status === 'red' && firstRedTick === null) firstRedTick = tickNum;
  }

  const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  const peakVisualTick = computePeakTick(serverFrames, clientFrames, firstRedTick);
  return {
    ok: true,
    passed: greenCount === DOJO_QUEST_TICK_COUNT && firstRedTick === null,
    elapsedMs,
    serverFrames,
    clientFrames,
    classifications,
    firstRedTick,
    peakVisualTick,
    greenTickCount: greenCount,
  };
}
