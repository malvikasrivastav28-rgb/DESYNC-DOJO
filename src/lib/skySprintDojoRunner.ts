import {
  SKY_SPRINT_CONSTANTS,
  classifySkySprintTick,
  createInitialSkySprintState,
  stepSkySprint,
  type SkyRunnerState,
  type SkySprintInput,
  type SkySprintState,
} from '../engine/skySprint';
import type { SeededRng, TickClassification } from '../types/simulation';
import {
  DOJO_QUEST_TICK_COUNT,
  getDojoQuestById,
  type DojoQuestId,
} from './dojoQuests';

export interface SkySprintQuestMeta {
  id: DojoQuestId;
  number: 1 | 2 | 3;
  roman: 'I' | 'II' | 'III';
  title: string;
  shortTitle: string;
  artPath: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  xpReward: number;
  badgeTitle: string;
  functionName: string;
  faultyLineNumber: number; // 1-indexed line in starterCode highlighted subtly red
  senseiClue: string;
  hint: string;
  starterCode: string;
  solutionCode: string;
}

export const SKY_SPRINT_QUESTS: readonly SkySprintQuestMeta[] = Object.freeze([
  {
    id: 'quest-1-ghost-bullet',
    number: 1,
    roman: 'I',
    title: 'The Ghost Jump',
    shortTitle: 'Ghost Jump',
    artPath: '/art/mission1-rain-deck.webp',
    difficulty: 'Beginner',
    xpReward: 100,
    badgeTitle: 'First Fix',
    functionName: 'stepRunnerJump',
    faultyLineNumber: 2,
    senseiClue:
      'Your Client runner clears the Crimson Laser Gate, yet the Server kills you! Remove Math.fround() and the 0.90× gravity drift.',
    hint: 'Use exact 64-bit math matching the Server: `runner.vy += gravity;` and `runner.y += runner.vy;`.',
    starterCode: `function stepRunnerJump(runner, gravity) {
  runner.vy = Math.fround(runner.vy + gravity * 0.9);
  runner.y = Math.fround(runner.y + runner.vy);
}`,
    solutionCode: `function stepRunnerJump(runner, gravity) {
  runner.vy += gravity;
  runner.y += runner.vy;
}`,
  },
  {
    id: 'quest-2-unlucky-crit',
    number: 2,
    roman: 'II',
    title: 'The Unlucky Gust',
    shortTitle: 'Unlucky Gust',
    artPath: '/art/mission2-shrine.webp',
    difficulty: 'Intermediate',
    xpReward: 150,
    badgeTitle: 'RNG Tamer',
    functionName: 'computeWindOffset',
    faultyLineNumber: 2,
    senseiClue:
      'Every gust moves the laser gates to a different height on your Client. Replace Math.random() with the shared seeded rng.next().',
    hint: 'Never call `Math.random()` inside deterministic netcode. Call `rng.next()` so Server and Client roll the exact same gust.',
    starterCode: `function computeWindOffset(rng, maxOffset) {
  const sample = Math.random();
  return (sample - 0.5) * maxOffset;
}`,
    solutionCode: `function computeWindOffset(rng, maxOffset) {
  const sample = rng.next();
  return (sample - 0.5) * maxOffset;
}`,
  },
  {
    id: 'quest-3-teleporting-dash',
    number: 3,
    roman: 'III',
    title: 'The Late Dash',
    shortTitle: 'Late Dash',
    artPath: '/art/mission3-bridge.webp',
    difficulty: 'Advanced',
    xpReward: 200,
    badgeTitle: 'Sync Master',
    functionName: 'stepDashFrame',
    faultyLineNumber: 2,
    senseiClue:
      'You hit Shift right before the laser, yet Client still loses a heart! Apply Dash i-frames BEFORE checking laser collision.',
    hint: 'Swap the two lines so `applyDashIFrames()` executes first, granting invulnerability before `checkLaserCollision()`.',
    starterCode: `function stepDashFrame(applyDashIFrames, checkLaserCollision) {
  checkLaserCollision();
  applyDashIFrames();
}`,
    solutionCode: `function stepDashFrame(applyDashIFrames, checkLaserCollision) {
  applyDashIFrames();
  checkLaserCollision();
}`,
  },
]);

export function getSkySprintQuestMeta(questId: DojoQuestId): SkySprintQuestMeta {
  return (
    SKY_SPRINT_QUESTS.find((q) => q.id === questId) ?? SKY_SPRINT_QUESTS[0]
  );
}

export function getNextSkySprintQuest(
  questId: DojoQuestId,
): SkySprintQuestMeta | null {
  const idx = SKY_SPRINT_QUESTS.findIndex((q) => q.id === questId);
  if (idx === -1 || idx + 1 >= SKY_SPRINT_QUESTS.length) return null;
  return SKY_SPRINT_QUESTS[idx + 1];
}

function getQuestStartState(questId: DojoQuestId): SkySprintState {
  const C = SKY_SPRINT_CONSTANTS;
  if (questId === 'quest-1-ghost-bullet') {
    // Positioned so Server clips the tall laser pillar mid-jump while Client's 0.9× gravity drift clears it!
    return createInitialSkySprintState(0x1010cafe, {
      hearts: 1,
      spawnCooldown: 999,
      obstacles: [
        {
          id: 1,
          kind: 'laser',
          x: C.PLAYER_X + 278,
          y: C.GROUND_Y - 96,
          w: 18,
          h: 96,
          cleared: false,
          hit: false,
        },
        {
          id: 2,
          kind: 'laser',
          x: C.PLAYER_X + 640,
          y: C.GROUND_Y - 76,
          w: 18,
          h: 76,
          cleared: false,
          hit: false,
        },
      ],
      orbs: [
        { id: 10, x: C.PLAYER_X + 287, y: C.GROUND_Y - 146, collected: false },
        { id: 11, x: C.PLAYER_X + 649, y: C.GROUND_Y - 124, collected: false },
      ],
    });
  }
  if (questId === 'quest-2-unlucky-crit') {
    return createInitialSkySprintState(0x2020beef, {
      hearts: 2,
      spawnCooldown: 8,
    });
  }
  // Case 03: Laser gate directly at dash window
  return createInitialSkySprintState(0x42424242, {
    hearts: 1,
    spawnCooldown: 999,
    obstacles: [
      {
        id: 1,
        kind: 'laser',
        x: C.PLAYER_X + 128,
        y: C.GROUND_Y - 98,
        w: 18,
        h: 98,
        cleared: false,
        hit: false,
      },
      {
        id: 2,
        kind: 'laser',
        x: C.PLAYER_X + 520,
        y: C.GROUND_Y - 78,
        w: 18,
        h: 78,
        cleared: false,
        hit: false,
      },
    ],
    orbs: [
      { id: 10, x: C.PLAYER_X + 137, y: C.GROUND_Y - 40, collected: false },
    ],
  });
}

function getQuestInput(questId: DojoQuestId, tick: number): SkySprintInput {
  if (questId === 'quest-1-ghost-bullet') {
    return {
      jump: tick === 26 || tick === 92,
      dash: false,
    };
  }
  if (questId === 'quest-2-unlucky-crit') {
    return {
      jump: tick === 42 || tick === 96,
      dash: false,
    };
  }
  // Case 03: Dash right as laser touches runner hitbox!
  return {
    jump: false,
    dash: tick === 21 || tick === 92,
  };
}

export interface SkySprintQuestResult {
  ok: boolean;
  passed: boolean;
  elapsedMs: number;
  errorType?: 'syntax' | 'runtime';
  errorMessage?: string;
  serverFrames: SkySprintState[];
  clientFrames: SkySprintState[];
  classifications: TickClassification[];
  firstRedTick: number | null;
  peakVisualTick: number;
  greenTickCount: number;
}

/**
 * Builds screen-space dotted jump-arc points leading into `currentIdx`,
 * shifting older samples left by camera scroll delta so the parabola matches the laser position.
 */
export function buildRunnerArcTrail(
  frames: readonly SkySprintState[],
  currentIdx: number,
  lookback = 38,
): Array<{ x: number; y: number }> {
  const cur = frames[currentIdx];
  if (!cur) return [];
  const startIdx = Math.max(0, currentIdx - lookback);
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = startIdx; i <= currentIdx; i += 1) {
    const f = frames[i];
    if (!f) continue;
    const dx = cur.scrollX - f.scrollX;
    pts.push({
      x: f.runner.x - dx,
      y: f.runner.y,
    });
  }
  return pts;
}

function computePeakVisualTick(
  serverFrames: readonly SkySprintState[],
  clientFrames: readonly SkySprintState[],
  classifications: readonly TickClassification[],
  firstRedTick: number | null,
): number {
  if (firstRedTick === null) return 0;

  // Prefer the exact dramatic crash tick where one runner dies / takes a hit and the other doesn't!
  for (let i = 1; i < Math.min(serverFrames.length, clientFrames.length); i += 1) {
    const s = serverFrames[i].runner;
    const c = clientFrames[i].runner;
    if (s.alive !== c.alive || s.hearts !== c.hearts) {
      return i;
    }
  }

  // Otherwise pick the tick within the visible window with maximum Y/height separation
  let bestTick = firstRedTick;
  let bestScore = -1;
  const maxScan = Math.min(classifications.length - 1, Math.max(firstRedTick + 28, 90));
  for (let i = firstRedTick; i <= maxScan; i += 1) {
    const s = serverFrames[i];
    const c = clientFrames[i];
    const dy = Math.abs(s.runner.y - c.runner.y);
    const obsDiff =
      s.obstacles[0] && c.obstacles[0]
        ? Math.abs(s.obstacles[0].h - c.obstacles[0].h)
        : 0;
    const score = dy * 2 + obsDiff;
    if (score > bestScore) {
      bestScore = score;
      bestTick = i;
    }
  }

  return bestTick;
}

const serverFrameCache = new Map<DojoQuestId, SkySprintState[]>();

function getCachedServerFrames(questId: DojoQuestId): SkySprintState[] {
  const cached = serverFrameCache.get(questId);
  if (cached) return cached;

  const frames: SkySprintState[] = [];
  let s = getQuestStartState(questId);
  frames.push(s);

  for (let t = 0; t < DOJO_QUEST_TICK_COUNT; t += 1) {
    if (questId === 'quest-2-unlucky-crit') {
      // Server uses the exact same seeded `rng.next()` wind-offset contract as the solution!
      s = stepSkySprint(s, getQuestInput(questId, t), {}, (_state, _inp, helpers) => {
        helpers.applyDashIFrames();
        helpers.moveRunner();
        helpers.advanceWorld();
        helpers.checkCollisions();
        helpers.spawnNextIfReady((rng, maxOffset) => (rng.next() - 0.5) * maxOffset);
      });
    } else {
      s = stepSkySprint(s, getQuestInput(questId, t), {});
    }
    frames.push(s);
  }
  serverFrameCache.set(questId, frames);
  return frames;
}

/**
 * Compiles the player's snippet safely with browser globals shadowed and runs
 * 150 fixed-timestep Sky Sprint ticks against cached Authoritative Server truth (< 15ms).
 */
export function runSkySprintQuestVerification(
  questId: DojoQuestId,
  userCode: string,
): SkySprintQuestResult {
  const meta = getSkySprintQuestMeta(questId);
  // Keep dojoQuests lookup warm so IDs stay strictly aligned
  getDojoQuestById(questId);

  const serverFrames = getCachedServerFrames(questId);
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
      classifications: [classifySkySprintTick(serverFrames[0], serverFrames[0], false)],
      firstRedTick: null,
      peakVisualTick: 0,
      greenTickCount: 0,
    };
  }

  const clientFrames: SkySprintState[] = new Array(DOJO_QUEST_TICK_COUNT + 1);
  const classifications: TickClassification[] = new Array(DOJO_QUEST_TICK_COUNT + 1);

  let c = getQuestStartState(questId);
  clientFrames[0] = c;
  classifications[0] = classifySkySprintTick(serverFrames[0], c, false);

  let greenCount = 0;
  let firstRedTick: number | null = null;
  const C = SKY_SPRINT_CONSTANTS;
  const groundCenterY = C.GROUND_Y - C.PLAYER_RADIUS;

  for (let t = 0; t < DOJO_QUEST_TICK_COUNT; t += 1) {
    const tickNum = t + 1;
    const input = getQuestInput(questId, t);

    try {
      c = stepSkySprint(c, input, {}, (state, inp, helpers) => {
        if (questId === 'quest-1-ghost-bullet') {
          const userJumpStep = extractedFn as (r: SkyRunnerState, gravity: number) => void;
          helpers.applyDashIFrames();
          // Replicate jump takeoff cleanly then run player's gravity integration
          const r = state.runner;
          const jumpEdge = (inp.jump && tickNum === 27) || (inp.jump && tickNum === 93);
          if (jumpEdge && r.jumpsLeft > 0) {
            r.vy = r.grounded ? C.JUMP_VY : C.DOUBLE_JUMP_VY;
            r.grounded = false;
            r.jumpsLeft -= 1;
            r.squashX = 0.76;
            r.squashY = 1.28;
          }
          userJumpStep(r, C.GRAVITY);
          if (r.y >= groundCenterY) {
            if (!r.grounded && r.vy > 3.5) {
              r.squashX = 1.28;
              r.squashY = 0.74;
            }
            r.y = groundCenterY;
            r.vy = 0;
            r.grounded = true;
            r.jumpsLeft = 2;
          } else {
            r.grounded = false;
          }
          helpers.advanceWorld();
          helpers.checkCollisions();
        } else if (questId === 'quest-2-unlucky-crit') {
          const userWindFn = extractedFn as (rng: SeededRng, maxOffset: number) => number;
          helpers.applyDashIFrames();
          helpers.moveRunner();
          helpers.advanceWorld();
          helpers.checkCollisions();
          helpers.spawnNextIfReady((rng, maxOffset) => {
            const val = userWindFn(rng, maxOffset);
            if (typeof val !== 'number' || Number.isNaN(val)) {
              throw new TypeError('computeWindOffset must return a valid number.');
            }
            return val;
          });
        } else {
          const userDashOrder = extractedFn as (
            applyIFrames: () => void,
            checkLaser: () => void,
          ) => void;
          userDashOrder(
            () => {
              helpers.applyDashIFrames();
              helpers.moveRunner();
              helpers.advanceWorld();
            },
            helpers.checkCollisions,
          );
        }
      });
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
    const cls = classifySkySprintTick(serverFrames[tickNum], c, false);
    classifications[tickNum] = cls;
    if (cls.status === 'green') greenCount += 1;
    else if (cls.status === 'red' && firstRedTick === null) firstRedTick = tickNum;
  }

  const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  const peakVisualTick = computePeakVisualTick(
    serverFrames,
    clientFrames,
    classifications,
    firstRedTick,
  );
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
