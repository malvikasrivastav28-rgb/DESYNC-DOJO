import {
  SIM_CONSTANTS,
  classifyTick,
  createInitialState,
  stepSimulation,
  type BulletState,
  type CustomClientFn,
  type EntityState,
  type InputFrame,
  type SeededRng,
  type SimState,
  type TickClassification,
} from '../engine';
import { findFirstRedTick } from './timelineController';

export type DojoQuestId =
  | 'quest-1-ghost-bullet'
  | 'quest-2-unlucky-crit'
  | 'quest-3-teleporting-dash';

export type QuestDifficulty = 'Beginner' | 'Intermediate' | 'Advanced';

export interface QuestParameterDoc {
  name: string;
  description: string;
}

export interface DojoQuestDefinition {
  id: DojoQuestId;
  number: 1 | 2 | 3;
  title: string;
  caseTitle: string;
  chapterLabel: string;
  locationName: string;
  artPath: string;
  narrativeIntro: string;
  difficulty: QuestDifficulty;
  xpReward: number;
  badgeTitle: string;
  seed: number;
  shortSummary: string;
  whatBreaks: string;
  goal: string;
  parametersDoc: readonly QuestParameterDoc[];
  briefing: string;
  hint: string;
  functionName: 'moveBullet' | 'computeSpreadAngle' | 'stepProjectiles';
  starterCode: string;
  solutionCode: string;
}

export const DOJO_QUEST_TICK_COUNT = 150;

export const DOJO_QUESTS: readonly DojoQuestDefinition[] = Object.freeze([
  {
    id: 'quest-1-ghost-bullet',
    number: 1,
    title: 'The Ghost Jump',
    caseTitle: 'Case #01 — The Ghost Jump',
    chapterLabel: 'Chapter I',
    locationName: 'Rain-Slicked Rooftop Deck',
    artPath: '/art/mission1-rain-deck.webp',
    narrativeIntro:
      'Just after the sunset squall, a clean shot struck the automaton on the Server’s record—yet on the trainee’s visor it curved harmlessly past into the clouds. Find the quiet rounding drift hiding inside the projectile step.',
    difficulty: 'Beginner',
    xpReward: 100,
    badgeTitle: 'First Fix',
    seed: 0x1010cafe,
    shortSummary:
      'Fix 32-bit float rounding and drag that make Client bullets curve away from the Server.',
    whatBreaks:
      'Every time the player shoots, the Client bullet slowly drags and curves downward. It misses the Target Bot on the Client screen even though it hits on the Server.',
    goal:
      'Update moveBullet(bullet) to add vx and vy directly using standard 64-bit numbers—no Math.fround(), no 0.998 slowdown, and no + 0.045 downward drift.',
    parametersDoc: [
      {
        name: 'bullet.x / bullet.y',
        description: 'Current projectile position on the 460 × 290 arena.',
      },
      {
        name: 'bullet.vx / bullet.vy',
        description: 'Projectile velocity (pixels moved per tick).',
      },
    ],
    briefing:
      'Client projectiles curve downward and miss the Target Bot even when the Authoritative Server scores a direct hit! Eliminate the 32-bit Math.fround() rounding and velocity drift so Client bullets stay locked to Server truth.',
    hint: 'The Authoritative Server advances each bullet using standard 64-bit IEEE-754 addition: `bullet.x += bullet.vx;` and `bullet.y += bullet.vy;`. Remove `Math.fround(...)`, the `0.998` drag factor, and the `+ 0.045` vertical drift.',
    functionName: 'moveBullet',
    starterCode: `// Quest 1: Client Projectile Movement Step
// Fix the float precision & drift so all 150 ticks turn Green!
function moveBullet(bullet) {
  bullet.vx = Math.fround(bullet.vx * 0.998);
  bullet.vy = Math.fround(bullet.vy + 0.045);
  bullet.x = Math.fround(bullet.x + bullet.vx);
  bullet.y = Math.fround(bullet.y + bullet.vy);
}`,
    solutionCode: `// Quest 1: Client Projectile Movement Step
function moveBullet(bullet) {
  bullet.x += bullet.vx;
  bullet.y += bullet.vy;
}`,
  },
  {
    id: 'quest-2-unlucky-crit',
    number: 2,
    title: 'The Unlucky Gust',
    caseTitle: 'Case #02 — The Unlucky Gust',
    chapterLabel: 'Chapter II',
    locationName: 'Moonlit Cherry-Blossom Shrine',
    artPath: '/art/mission2-shrine.webp',
    narrativeIntro:
      'Beneath the drifting prisms of the upper observatory, two identical weapons refuse to agree on a single shot’s angle. When the Client ignores the academy’s shared seed, fate fractures on the very first frame.',
    difficulty: 'Intermediate',
    xpReward: 150,
    badgeTitle: 'RNG Tamer',
    seed: 0x2020beef,
    shortSummary:
      'Replace unseeded Math.random() with the shared Mulberry32 generator so bullet spread matches.',
    whatBreaks:
      'Each shot fires at a random angle on the Client that does not match the Server. Because the random generator state diverges on the very first shot, bullets split immediately.',
    goal:
      'Replace Math.random() with rng.next() inside computeSpreadAngle() so both Server and Client pull the exact same sequence of random numbers.',
    parametersDoc: [
      {
        name: 'rng',
        description: 'Shared seeded generator. Call rng.next() to get a repeatable number in [0, 1).',
      },
      {
        name: 'maxSpreadRad',
        description: 'Maximum total weapon spread angle in radians.',
      },
    ],
    briefing:
      'Every projectile fires at a wildly different spread angle on the Client than on the Server, desyncing critical hits and leaving `rngState` frozen! Replace unseeded randomness with the shared Mulberry32 PRNG.',
    hint: 'Never call `Math.random()` inside deterministic netcode! Call `rng.next()` instead so both Client and Server consume the exact same seeded random sequence.',
    functionName: 'computeSpreadAngle',
    starterCode: `// Quest 2: Client Weapon Spread Generator
// \`rng\` is the shared Mulberry32 seeded PRNG ({ next() })
function computeSpreadAngle(rng, maxSpreadRad) {
  const sample = Math.random();
  return (sample - 0.5) * maxSpreadRad;
}`,
    solutionCode: `// Quest 2: Client Weapon Spread Generator
function computeSpreadAngle(rng, maxSpreadRad) {
  const sample = rng.next();
  return (sample - 0.5) * maxSpreadRad;
}`,
  },
  {
    id: 'quest-3-teleporting-dash',
    number: 3,
    title: 'The Late Dash',
    caseTitle: 'Case #03 — The Late Dash',
    chapterLabel: 'Chapter III',
    locationName: 'Starlit Ocean Rail Bridge',
    artPath: '/art/mission3-bridge.webp',
    narrativeIntro:
      'Across the golden skybridge, every projectile glides in serene lockstep—until the instant it touches the oscillating sentinel. Restore the exact order of motion and impact so both timelines converge.',
    difficulty: 'Advanced',
    xpReward: 200,
    badgeTitle: 'Sync Master',
    seed: 0x42424242,
    shortSummary:
      'Fix the simulation step order so bullets move before hit detection runs against the Target Bot.',
    whatBreaks:
      'Bullets look synced while flying across empty space, then suddenly disagree on hit timing and Target Bot HP the exact tick a shot arrives.',
    goal:
      'Swap the two calls inside stepProjectiles() so moveBullets() runs before resolveCollisions().',
    parametersDoc: [
      {
        name: 'moveBullets()',
        description: 'Moves every active bullet forward by one tick and removes off-screen ones.',
      },
      {
        name: 'resolveCollisions()',
        description: 'Checks whether any bullet is overlapping the Target Bot and applies damage.',
      },
    ],
    briefing:
      'Projectiles travel in sync across empty space, yet the instant a fast shot strikes the oscillating Target Bot, hit registration and impact knockback fracture by a tick! Fix the physics execution order.',
    hint: 'In `stepProjectiles`, the Client checks `resolveCollisions()` BEFORE advancing bullets with `moveBullets()`. Call `moveBullets()` first, then `resolveCollisions()`!',
    functionName: 'stepProjectiles',
    starterCode: `// Quest 3: Client Projectile & Collision Pipeline
// Ensure bullets advance to their new positions BEFORE collision checks run!
function stepProjectiles(moveBullets, resolveCollisions) {
  resolveCollisions();
  moveBullets();
}`,
    solutionCode: `// Quest 3: Client Projectile & Collision Pipeline
function stepProjectiles(moveBullets, resolveCollisions) {
  moveBullets();
  resolveCollisions();
}`,
  },
]);

export function getDojoQuestById(questId: DojoQuestId): DojoQuestDefinition {
  const found = DOJO_QUESTS.find((q) => q.id === questId);
  if (!found) {
    throw new Error(`Unknown Dojo quest ID: ${questId}`);
  }
  return found;
}

export function getNextDojoQuest(
  currentQuestId: DojoQuestId,
): DojoQuestDefinition | null {
  const idx = DOJO_QUESTS.findIndex((q) => q.id === currentQuestId);
  if (idx === -1 || idx + 1 >= DOJO_QUESTS.length) {
    return null;
  }
  return DOJO_QUESTS[idx + 1];
}

/**
 * Deterministic 150-tick input schedule designed to sweep vertically and fire bursts
 * so projectile motion, PRNG spread, and bullet-vs-bot collisions are thoroughly exercised.
 */
export function getQuestInputForTick(tick: number): InputFrame {
  return {
    up: tick % 80 < 40,
    down: tick % 80 >= 40,
    left: tick >= 90 && tick < 115,
    right: tick < 25,
    shoot: tick % 10 === 0 || (tick >= 35 && tick <= 85 && tick % 4 === 0),
  };
}

// ============================================================================
// STANDARD ENGINE SUBSYSTEM HELPERS FOR SANDBOXED `customClientFn` PIPELINES
// ============================================================================

function clamp(val: number, min: number, max: number): number {
  if (val < min) return min;
  if (val > max) return max;
  return val;
}

function stepPlayerStandard(p1: EntityState, input: InputFrame): void {
  if (p1.cooldown > 0) p1.cooldown -= 1;

  let moveX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let moveY = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (moveX !== 0 && moveY !== 0) {
    moveX *= Math.SQRT1_2;
    moveY *= Math.SQRT1_2;
  }

  p1.vx = moveX * SIM_CONSTANTS.PLAYER_SPEED;
  p1.vy = moveY * SIM_CONSTANTS.PLAYER_SPEED;
  p1.x += p1.vx;
  p1.y += p1.vy;

  const minX = SIM_CONSTANTS.PLAYER_RADIUS;
  const maxX = SIM_CONSTANTS.ARENA_WIDTH - SIM_CONSTANTS.PLAYER_RADIUS;
  const minY = SIM_CONSTANTS.PLAYER_RADIUS;
  const maxY = SIM_CONSTANTS.ARENA_HEIGHT - SIM_CONSTANTS.PLAYER_RADIUS;

  if (p1.x < minX) {
    p1.x = minX;
    p1.vx = 0;
  } else if (p1.x > maxX) {
    p1.x = maxX;
    p1.vx = 0;
  }

  if (p1.y < minY) {
    p1.y = minY;
    p1.vy = 0;
  } else if (p1.y > maxY) {
    p1.y = maxY;
    p1.vy = 0;
  }
}

function stepTargetBotStandard(p2: EntityState): void {
  if (p2.cooldown > 0) {
    p2.cooldown -= 1;
    if (p2.cooldown === 0 && p2.hp <= 0) {
      p2.hp = SIM_CONSTANTS.INITIAL_HP;
    }
  }
  if (p2.vy === 0) {
    p2.vy = SIM_CONSTANTS.BOT_SPEED;
  }

  const minX = SIM_CONSTANTS.BOT_RADIUS;
  const maxX = SIM_CONSTANTS.ARENA_WIDTH - SIM_CONSTANTS.BOT_RADIUS;
  const minY = SIM_CONSTANTS.BOT_RADIUS;
  const maxY = SIM_CONSTANTS.ARENA_HEIGHT - SIM_CONSTANTS.BOT_RADIUS;

  p2.x = clamp(p2.x + p2.vx, minX, maxX);
  p2.y += p2.vy;

  if (p2.y <= minY) {
    p2.y = minY;
    p2.vy = Math.abs(p2.vy);
  } else if (p2.y >= maxY) {
    p2.y = maxY;
    p2.vy = -Math.abs(p2.vy);
  }
}

function cullBulletsInBounds(bullets: BulletState[]): BulletState[] {
  const kept: BulletState[] = [];
  for (let i = 0; i < bullets.length; i += 1) {
    const b = bullets[i];
    if (
      b.x >= 0 &&
      b.x <= SIM_CONSTANTS.ARENA_WIDTH &&
      b.y >= 0 &&
      b.y <= SIM_CONSTANTS.ARENA_HEIGHT
    ) {
      kept.push(b);
    }
  }
  return kept;
}

function resolveBulletCollisionsStandard(
  bullets: BulletState[],
  p2: EntityState,
): BulletState[] {
  const surviving: BulletState[] = [];
  const hitRadius = SIM_CONSTANTS.BOT_RADIUS + SIM_CONSTANTS.BULLET_RADIUS;
  const hitRadiusSq = hitRadius * hitRadius;
  const botMinY = SIM_CONSTANTS.BOT_RADIUS;
  const botMaxY = SIM_CONSTANTS.ARENA_HEIGHT - SIM_CONSTANTS.BOT_RADIUS;

  for (let i = 0; i < bullets.length; i += 1) {
    const bullet = bullets[i];
    const dx = bullet.x - p2.x;
    const dy = bullet.y - p2.y;
    if (dx * dx + dy * dy <= hitRadiusSq) {
      const wasAlive = p2.hp > 0;
      p2.hp = Math.max(0, p2.hp - SIM_CONSTANTS.BULLET_DAMAGE);
      const impactOffsetY = p2.y - bullet.y;
      p2.y = clamp(p2.y + impactOffsetY * 0.15, botMinY, botMaxY);
      if (wasAlive && p2.hp === 0) {
        p2.cooldown = SIM_CONSTANTS.BOT_RESPAWN_COOLDOWN;
      } else if (p2.hp > 0) {
        p2.cooldown = SIM_CONSTANTS.BOT_HIT_COOLDOWN;
      }
    } else {
      surviving.push(bullet);
    }
  }

  return surviving;
}

// Pre-cached 150-tick Authoritative Server truth per quest seed so verification runs in ~1-2ms!
const cachedServerTrajectories = new Map<DojoQuestId, SimState[]>();

function getAuthoritativeServerFrames(quest: DojoQuestDefinition): SimState[] {
  const existing = cachedServerTrajectories.get(quest.id);
  if (existing) return existing;

  const frames: SimState[] = [];
  let current = createInitialState(quest.seed);
  frames.push(current);

  for (let t = 0; t < DOJO_QUEST_TICK_COUNT; t += 1) {
    current = stepSimulation(current, getQuestInputForTick(t), {});
    frames.push(current);
  }

  cachedServerTrajectories.set(quest.id, frames);
  return frames;
}

/**
 * Compiles user-edited JavaScript snippet safely via `new Function(...)` with global shadowing
 * and wraps it into a PRD 1.1 `CustomClientFn`.
 */
function compileQuestCustomClientFn(
  quest: DojoQuestDefinition,
  userCode: string,
): CustomClientFn {
  // Shadow browser globals inside the sandboxed function body
  const factory = new Function(
    'window',
    'document',
    'globalThis',
    'fetch',
    'XMLHttpRequest',
    `"use strict";\n${userCode}\nreturn typeof ${quest.functionName} === "function" ? ${quest.functionName} : null;`,
  );

  const extractedFn = factory(undefined, undefined, undefined, undefined, undefined);
  if (typeof extractedFn !== 'function') {
    throw new TypeError(
      `Expected function \`${quest.functionName}\` to be defined in your snippet.`,
    );
  }

  if (quest.id === 'quest-1-ghost-bullet') {
    const userMoveBullet = extractedFn as (bullet: BulletState) => void;
    return (state, input, { rng }) => {
      state.tick += 1;
      stepPlayerStandard(state.p1, input);
      stepTargetBotStandard(state.p2);

      if (input.shoot && state.p1.cooldown <= 0) {
        state.p1.cooldown = SIM_CONSTANTS.SHOOT_COOLDOWN;
        const spread = (rng.next() - 0.5) * SIM_CONSTANTS.BULLET_SPREAD_RAD;
        const muzzleX = clamp(
          state.p1.x + SIM_CONSTANTS.PLAYER_RADIUS + SIM_CONSTANTS.BULLET_RADIUS,
          0,
          SIM_CONSTANTS.ARENA_WIDTH,
        );
        state.bullets.push({
          x: muzzleX,
          y: state.p1.y,
          vx: Math.cos(spread) * SIM_CONSTANTS.BULLET_SPEED,
          vy: Math.sin(spread) * SIM_CONSTANTS.BULLET_SPEED,
        });
      }

      for (let i = 0; i < state.bullets.length; i += 1) {
        userMoveBullet(state.bullets[i]);
      }
      state.bullets = cullBulletsInBounds(state.bullets);
      state.bullets = resolveBulletCollisionsStandard(state.bullets, state.p2);
      state.rngState = rng.getState();
      return state;
    };
  }

  if (quest.id === 'quest-2-unlucky-crit') {
    const userSpreadFn = extractedFn as (
      rng: SeededRng,
      maxSpreadRad: number,
    ) => number;

    return (state, input, { rng }) => {
      state.tick += 1;
      stepPlayerStandard(state.p1, input);
      stepTargetBotStandard(state.p2);

      if (input.shoot && state.p1.cooldown <= 0) {
        state.p1.cooldown = SIM_CONSTANTS.SHOOT_COOLDOWN;
        const spread = userSpreadFn(rng, SIM_CONSTANTS.BULLET_SPREAD_RAD);
        if (typeof spread !== 'number' || Number.isNaN(spread)) {
          throw new TypeError(
            'computeSpreadAngle(rng, maxSpreadRad) must return a valid number.',
          );
        }
        const muzzleX = clamp(
          state.p1.x + SIM_CONSTANTS.PLAYER_RADIUS + SIM_CONSTANTS.BULLET_RADIUS,
          0,
          SIM_CONSTANTS.ARENA_WIDTH,
        );
        state.bullets.push({
          x: muzzleX,
          y: state.p1.y,
          vx: Math.cos(spread) * SIM_CONSTANTS.BULLET_SPEED,
          vy: Math.sin(spread) * SIM_CONSTANTS.BULLET_SPEED,
        });
      }

      for (let i = 0; i < state.bullets.length; i += 1) {
        state.bullets[i].x += state.bullets[i].vx;
        state.bullets[i].y += state.bullets[i].vy;
      }
      state.bullets = cullBulletsInBounds(state.bullets);
      state.bullets = resolveBulletCollisionsStandard(state.bullets, state.p2);
      state.rngState = rng.getState();
      return state;
    };
  }

  // Quest 3: `stepProjectiles(moveBullets, resolveCollisions)`
  const userOrderFn = extractedFn as (
    moveBullets: () => void,
    resolveCollisions: () => void,
  ) => void;

  return (state, input, { rng }) => {
    state.tick += 1;
    stepPlayerStandard(state.p1, input);
    stepTargetBotStandard(state.p2);

    if (input.shoot && state.p1.cooldown <= 0) {
      state.p1.cooldown = SIM_CONSTANTS.SHOOT_COOLDOWN;
      const spread = (rng.next() - 0.5) * SIM_CONSTANTS.BULLET_SPREAD_RAD;
      const muzzleX = clamp(
        state.p1.x + SIM_CONSTANTS.PLAYER_RADIUS + SIM_CONSTANTS.BULLET_RADIUS,
        0,
        SIM_CONSTANTS.ARENA_WIDTH,
      );
      state.bullets.push({
        x: muzzleX,
        y: state.p1.y,
        vx: Math.cos(spread) * SIM_CONSTANTS.BULLET_SPEED,
        vy: Math.sin(spread) * SIM_CONSTANTS.BULLET_SPEED,
      });
    }

    const moveBullets = () => {
      for (let i = 0; i < state.bullets.length; i += 1) {
        state.bullets[i].x += state.bullets[i].vx;
        state.bullets[i].y += state.bullets[i].vy;
      }
      state.bullets = cullBulletsInBounds(state.bullets);
    };

    const resolveCollisions = () => {
      state.bullets = resolveBulletCollisionsStandard(state.bullets, state.p2);
    };

    userOrderFn(moveBullets, resolveCollisions);
    state.rngState = rng.getState();
    return state;
  };
}

export interface DojoVerificationResult {
  ok: boolean;
  passed: boolean;
  elapsedMs: number;
  errorType?: 'syntax' | 'runtime';
  errorMessage?: string;
  serverFrames: SimState[];
  clientFrames: SimState[];
  classifications: TickClassification[];
  firstRedTick: number | null;
  greenTickCount: number;
}

/**
 * Compiles `userCode` via `new Function(...)` and runs 150 fixed-timestep ticks against
 * Authoritative Server truth, classifying every tick synchronously.
 */
export function runDojoQuestVerification(
  questId: DojoQuestId,
  userCode: string,
): DojoVerificationResult {
  const quest = getDojoQuestById(questId);
  const serverFrames = getAuthoritativeServerFrames(quest);

  const startMs =
    typeof performance !== 'undefined' ? performance.now() : Date.now();

  let customClientFn: CustomClientFn;
  try {
    customClientFn = compileQuestCustomClientFn(quest, userCode);
  } catch (compileErr) {
    const elapsedMs =
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
      startMs;
    return {
      ok: false,
      passed: false,
      elapsedMs,
      errorType: 'syntax',
      errorMessage:
        compileErr instanceof Error ? compileErr.message : String(compileErr),
      serverFrames: [serverFrames[0]],
      clientFrames: [serverFrames[0]],
      classifications: [classifyTick(serverFrames[0], serverFrames[0], false)],
      firstRedTick: null,
      greenTickCount: 0,
    };
  }

  const clientFrames: SimState[] = new Array<SimState>(DOJO_QUEST_TICK_COUNT + 1);
  const classifications: TickClassification[] = new Array<TickClassification>(
    DOJO_QUEST_TICK_COUNT + 1,
  );

  let clientCurrent = createInitialState(quest.seed);
  clientFrames[0] = clientCurrent;
  classifications[0] = classifyTick(serverFrames[0], clientCurrent, false);

  let greenTickCount = 0;

  for (let t = 0; t < DOJO_QUEST_TICK_COUNT; t += 1) {
    const tickNum = t + 1;
    try {
      clientCurrent = stepSimulation(
        clientCurrent,
        getQuestInputForTick(t),
        {},
        customClientFn,
      );
    } catch (runtimeErr) {
      const elapsedMs =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
        startMs;
      const partialClient = clientFrames.slice(0, tickNum);
      const partialServer = serverFrames.slice(0, tickNum);
      const partialClass = classifications.slice(0, tickNum);
      return {
        ok: false,
        passed: false,
        elapsedMs,
        errorType: 'runtime',
        errorMessage: `Runtime error at Tick #${tickNum}: ${
          runtimeErr instanceof Error ? runtimeErr.message : String(runtimeErr)
        }`,
        serverFrames: partialServer,
        clientFrames: partialClient,
        classifications: partialClass,
        firstRedTick: findFirstRedTick(partialClass),
        greenTickCount,
      };
    }

    clientFrames[tickNum] = clientCurrent;
    const cls = classifyTick(serverFrames[tickNum], clientCurrent, false);
    classifications[tickNum] = cls;
    if (cls.status === 'green') {
      greenTickCount += 1;
    }
  }

  const elapsedMs =
    (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
    startMs;

  const firstRedTick = findFirstRedTick(classifications);
  const passed = greenTickCount === DOJO_QUEST_TICK_COUNT && firstRedTick === null;

  return {
    ok: true,
    passed,
    elapsedMs,
    serverFrames,
    clientFrames,
    classifications,
    firstRedTick,
    greenTickCount,
  };
}
