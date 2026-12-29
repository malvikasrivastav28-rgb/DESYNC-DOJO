import type {
  FieldDiff,
  SeededRng,
  TickClassification,
  TickSyncStatus,
} from '../types/simulation';
import { areNumbersEqual, formatDiffNumberPair } from './classifier';
import { fnv1a32 } from './hasher';
import { createMulberry32 } from './rng';

export const SKY_SPRINT_CONSTANTS = Object.freeze({
  WIDTH: 1120,
  HEIGHT: 420,
  GROUND_Y: 352,
  PLAYER_X: 210,
  PLAYER_RADIUS: 16,
  GRAVITY: 0.68,
  JUMP_VY: -12.8,
  DOUBLE_JUMP_VY: -11.4,
  DASH_DURATION: 14,
  DASH_COOLDOWN: 62,
  DASH_SPEED_BONUS: 2.2,
  INVULN_DURATION: 56,
  BASE_SPEED: 5.4,
  MAX_SPEED: 9.4,
  SPEED_RAMP_PER_TICK: 0.0014,
  MAX_HEARTS: 3,
  WIN_TICKS: 2700, // 45 seconds at 60Hz
  WIN_SCORE: 1000,
  LAG_DELAY_TICKS: 12,
  ORB_RADIUS: 11,
  ORB_BASE_POINTS: 25,
  GATE_CLEAR_POINTS: 10,
});

export type SkySprintEvent =
  | 'none'
  | 'jump'
  | 'double_jump'
  | 'dash'
  | 'orb'
  | 'hit'
  | 'land';

export type SkyObstacleKind = 'laser' | 'crystal_low' | 'crystal_high';

export interface SkyObstacle {
  id: number;
  kind: SkyObstacleKind;
  x: number;
  y: number; // top Y
  w: number;
  h: number;
  cleared: boolean;
  hit: boolean;
}

export interface SkyOrb {
  id: number;
  x: number;
  y: number;
  collected: boolean;
}

export interface SkyRunnerState {
  x: number;
  y: number; // center Y
  vy: number;
  grounded: boolean;
  jumpsLeft: number;
  jumpRippleTicks: number;
  jumpRippleY: number;
  squashX: number;
  squashY: number;
  dashTicks: number;
  dashCooldown: number;
  invulnTicks: number;
  hearts: number;
  alive: boolean;
  hitFlash: number;
  comboCount: number;
  comboMultiplier: 1 | 2 | 4 | 8;
  comboTimer: number;
  score: number;
  lastEvent: SkySprintEvent;
}

export interface SkySprintInput {
  jump: boolean; // press/hold jump (rising edge triggers jump/double-jump)
  dash: boolean; // press/hold dash (rising edge triggers Aether Dash)
}

export const EMPTY_SKY_INPUT: SkySprintInput = Object.freeze({
  jump: false,
  dash: false,
});

export interface SkySprintHazards {
  lag: boolean;   // 12-tick Server confirmation delay (Yellow, self-healing)
  float: boolean; // Math.fround() gravity drift (Red)
  rng: boolean;   // Math.random() obstacle/orb/wind offset (Red)
  order: boolean; // Collision checked BEFORE dash i-frames & movement (Red)
}

export interface SkySprintState {
  tick: number;
  scrollX: number;
  speed: number;
  rngState: number;
  nextEntityId: number;
  spawnCooldown: number;
  prevJumpHeld: boolean;
  prevDashHeld: boolean;
  runner: SkyRunnerState;
  obstacles: SkyObstacle[];
  orbs: SkyOrb[];
}

export interface SkySprintStepHelpers {
  moveRunner: () => void;
  applyDashIFrames: () => void;
  advanceWorld: () => void;
  checkCollisions: () => void;
  spawnNextIfReady: (customOffsetFn?: (rng: SeededRng, maxOffset: number) => number) => void;
}

export type SkySprintCustomHook = (
  state: SkySprintState,
  input: SkySprintInput,
  helpers: SkySprintStepHelpers,
  rng: SeededRng,
) => void;

export interface SkySprintOutcome {
  kind: 'cleared' | 'run_over' | 'desync_robbery';
  headline: string;
  detail: string;
  fatalTick: number | null;
  serverScore: number;
  clientScore: number;
  serverHearts: number;
  clientHearts: number;
}

export interface SkySprintSnapshot {
  tick: number;
  serverState: SkySprintState;
  clientState: SkySprintState;
  classification: TickClassification;
}

function getComboMultiplier(count: number): 1 | 2 | 4 | 8 {
  if (count >= 10) return 8;
  if (count >= 6) return 4;
  if (count >= 3) return 2;
  return 1;
}

export function createInitialSkySprintState(
  seed = 0x51a5cafe,
  overrides?: Partial<{
    hearts: number;
    score: number;
    obstacles: SkyObstacle[];
    orbs: SkyOrb[];
    spawnCooldown: number;
    speed: number;
  }>,
): SkySprintState {
  const groundCenterY =
    SKY_SPRINT_CONSTANTS.GROUND_Y - SKY_SPRINT_CONSTANTS.PLAYER_RADIUS;

  return {
    tick: 0,
    scrollX: 0,
    speed: overrides?.speed ?? SKY_SPRINT_CONSTANTS.BASE_SPEED,
    rngState: seed >>> 0,
    nextEntityId: 100,
    spawnCooldown: overrides?.spawnCooldown ?? 42,
    prevJumpHeld: false,
    prevDashHeld: false,
    runner: {
      x: SKY_SPRINT_CONSTANTS.PLAYER_X,
      y: groundCenterY,
      vy: 0,
      grounded: true,
      jumpsLeft: 2,
      jumpRippleTicks: 0,
      jumpRippleY: groundCenterY,
      squashX: 1,
      squashY: 1,
      dashTicks: 0,
      dashCooldown: 0,
      invulnTicks: 0,
      hearts: overrides?.hearts ?? SKY_SPRINT_CONSTANTS.MAX_HEARTS,
      alive: true,
      hitFlash: 0,
      comboCount: 0,
      comboMultiplier: 1,
      comboTimer: 0,
      score: overrides?.score ?? 0,
      lastEvent: 'none',
    },
    obstacles: overrides?.obstacles
      ? overrides.obstacles.map((o) => ({ ...o }))
      : [],
    orbs: overrides?.orbs ? overrides.orbs.map((o) => ({ ...o })) : [],
  };
}

export function cloneSkySprintState(s: SkySprintState): SkySprintState {
  return {
    tick: s.tick,
    scrollX: s.scrollX,
    speed: s.speed,
    rngState: s.rngState,
    nextEntityId: s.nextEntityId,
    spawnCooldown: s.spawnCooldown,
    prevJumpHeld: s.prevJumpHeld,
    prevDashHeld: s.prevDashHeld,
    runner: { ...s.runner },
    obstacles: s.obstacles.map((o) => ({ ...o })),
    orbs: s.orbs.map((o) => ({ ...o })),
  };
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

export function stepSkySprint(
  prev: SkySprintState,
  input: SkySprintInput,
  hazards: Partial<SkySprintHazards> = {},
  customHook?: SkySprintCustomHook,
): SkySprintState {
  const s = cloneSkySprintState(prev);
  const rng = createMulberry32(s.rngState);
  const r = s.runner;
  const C = SKY_SPRINT_CONSTANTS;
  const groundCenterY = C.GROUND_Y - C.PLAYER_RADIUS;

  s.tick += 1;
  r.lastEvent = 'none';

  // Gently recover squash & stretch back to (1, 1)
  r.squashX += (1 - r.squashX) * 0.22;
  r.squashY += (1 - r.squashY) * 0.22;

  if (r.jumpRippleTicks > 0) r.jumpRippleTicks -= 1;
  if (r.dashCooldown > 0) r.dashCooldown -= 1;
  if (r.invulnTicks > 0) r.invulnTicks -= 1;
  if (r.hitFlash > 0) r.hitFlash -= 1;
  if (r.comboTimer > 0) {
    r.comboTimer -= 1;
    if (r.comboTimer === 0) {
      r.comboCount = 0;
      r.comboMultiplier = 1;
    }
  }

  const jumpEdge = input.jump && !s.prevJumpHeld;
  const dashEdge = input.dash && !s.prevDashHeld;
  s.prevJumpHeld = input.jump;
  s.prevDashHeld = input.dash;

  if (!r.alive) {
    s.rngState = rng.getState();
    return s;
  }

  // Ramp speed smoothly as run progresses
  s.speed = Math.min(C.MAX_SPEED, s.speed + C.SPEED_RAMP_PER_TICK);
  const effectiveSpeed = r.dashTicks > 0 ? s.speed + C.DASH_SPEED_BONUS : s.speed;

  const applyDashIFrames = () => {
    if (dashEdge && r.dashCooldown <= 0) {
      r.dashTicks = C.DASH_DURATION;
      r.dashCooldown = C.DASH_COOLDOWN;
      r.invulnTicks = Math.max(r.invulnTicks, C.DASH_DURATION + 4);
      r.vy = Math.min(r.vy, 0.25); // brief mid-air hover during dash
      r.squashX = 1.32;
      r.squashY = 0.72;
      r.lastEvent = 'dash';
    } else if (r.dashTicks > 0) {
      r.dashTicks -= 1;
      r.invulnTicks = Math.max(r.invulnTicks, 2);
    }
  };

  const moveRunner = () => {
    if (jumpEdge && r.jumpsLeft > 0) {
      const isDouble = !r.grounded;
      r.vy = isDouble ? C.DOUBLE_JUMP_VY : C.JUMP_VY;
      r.grounded = false;
      r.jumpsLeft -= 1;
      r.squashX = 0.76;
      r.squashY = 1.28;
      if (isDouble) {
        r.jumpRippleTicks = 18;
        r.jumpRippleY = r.y + C.PLAYER_RADIUS * 0.5;
        r.lastEvent = 'double_jump';
      } else {
        r.lastEvent = 'jump';
      }
    }

    if (r.dashTicks > 0 && !jumpEdge) {
      // Hover smoothly across laser gaps during Aether Dash
      r.vy *= 0.65;
    } else if (hazards.float) {
      // INTENTIONAL BUG: 32-bit Math.fround() gravity/position drift
      const g = Math.fround(C.GRAVITY * 0.9);
      r.vy = Math.fround(r.vy + g);
      r.y = Math.fround(r.y + Math.fround(r.vy * 1.04));
    } else {
      r.vy += C.GRAVITY;
      r.y += r.vy;
    }

    if (r.y >= groundCenterY) {
      if (!r.grounded && r.vy > 3.5) {
        r.squashX = 1.28;
        r.squashY = 0.74;
        if (r.lastEvent === 'none') r.lastEvent = 'land';
      }
      r.y = groundCenterY;
      r.vy = 0;
      r.grounded = true;
      r.jumpsLeft = 2;
    } else {
      r.grounded = false;
    }

    const ceilingY = 36;
    if (r.y < ceilingY) {
      r.y = ceilingY;
      r.vy = Math.max(0, r.vy);
    }
  };

  const advanceWorld = () => {
    s.scrollX += effectiveSpeed;
    const keptObs: SkyObstacle[] = [];
    for (let i = 0; i < s.obstacles.length; i += 1) {
      const o = s.obstacles[i];
      o.x -= effectiveSpeed;
      if (!o.cleared && o.x + o.w < r.x - C.PLAYER_RADIUS) {
        o.cleared = true;
        if (!o.hit) {
          r.score += C.GATE_CLEAR_POINTS;
        }
      }
      if (o.x + o.w > -40) keptObs.push(o);
    }
    s.obstacles = keptObs;

    const keptOrbs: SkyOrb[] = [];
    for (let i = 0; i < s.orbs.length; i += 1) {
      const orb = s.orbs[i];
      orb.x -= effectiveSpeed;
      if (!orb.collected && orb.x > -30) keptOrbs.push(orb);
    }
    s.orbs = keptOrbs;
  };

  const checkCollisions = () => {
    // Player hitbox slightly forgiving for crisp game feel
    const pHalf = C.PLAYER_RADIUS - 4;
    const px = r.x - pHalf;
    const py = r.y - pHalf;
    const pw = pHalf * 2;
    const ph = pHalf * 2;

    // Collect Golden Spirit Orbs
    for (let i = 0; i < s.orbs.length; i += 1) {
      const orb = s.orbs[i];
      if (orb.collected) continue;
      const dx = orb.x - r.x;
      const dy = orb.y - r.y;
      const hitR = C.PLAYER_RADIUS + C.ORB_RADIUS + 4;
      if (dx * dx + dy * dy <= hitR * hitR) {
        orb.collected = true;
        r.comboCount += 1;
        r.comboMultiplier = getComboMultiplier(r.comboCount);
        r.comboTimer = 170;
        r.score += C.ORB_BASE_POINTS * r.comboMultiplier;
        r.lastEvent = 'orb';
      }
    }

    // Check Crimson Laser Gates & Barrier Crystals
    if (r.invulnTicks > 0 || r.dashTicks > 0) return;

    for (let i = 0; i < s.obstacles.length; i += 1) {
      const o = s.obstacles[i];
      if (o.hit) continue;
      if (rectsOverlap(px, py, pw, ph, o.x, o.y, o.w, o.h)) {
        o.hit = true;
        r.hearts = Math.max(0, r.hearts - 1);
        r.invulnTicks = C.INVULN_DURATION;
        r.hitFlash = 14;
        r.comboCount = 0;
        r.comboMultiplier = 1;
        r.comboTimer = 0;
        r.lastEvent = 'hit';
        if (r.hearts <= 0) {
          r.alive = false;
        }
        break;
      }
    }
  };

  const spawnNextIfReady = (
    customOffsetFn?: (g: SeededRng, maxOffset: number) => number,
  ) => {
    s.spawnCooldown -= 1;
    if (s.spawnCooldown > 0) return;

    const sample = hazards.rng ? Math.random() : rng.next();
    const spawnX = C.WIDTH + 40;
    const id = s.nextEntityId++;

    const gustOffset = customOffsetFn
      ? customOffsetFn(rng, 44)
      : (sample - 0.5) * 44;

    if (sample < 0.36) {
      // Single Grounded Crimson Laser Pillar
      const h = 62 + Math.round(gustOffset * 0.45);
      s.obstacles.push({
        id,
        kind: 'laser',
        x: spawnX,
        y: C.GROUND_Y - h,
        w: 16,
        h,
        cleared: false,
        hit: false,
      });
      // Arc of 3 Golden Spirit Orbs inviting a clean jump path over the pillar
      for (let k = -1; k <= 1; k += 1) {
        s.orbs.push({
          id: s.nextEntityId++,
          x: spawnX + 8 + k * 42,
          y: C.GROUND_Y - h - 46 + Math.abs(k) * 20,
          collected: false,
        });
      }
    } else if (sample < 0.72) {
      // Tall Grounded Crimson Laser Pillar (great for double-jump or dash!)
      const h = 88 + Math.round(Math.abs(gustOffset) * 0.45);
      s.obstacles.push({
        id,
        kind: 'crystal_low',
        x: spawnX,
        y: C.GROUND_Y - h,
        w: 20,
        h,
        cleared: false,
        hit: false,
      });
      for (let k = -1; k <= 1; k += 1) {
        s.orbs.push({
          id: s.nextEntityId++,
          x: spawnX + 10 + k * 48,
          y: C.GROUND_Y - h - 42 + Math.abs(k) * 24,
          collected: false,
        });
      }
    } else {
      // Dual-Beam Grounded Laser Gate (grounded pedestal + crisp side-by-side beams)
      const h = 68 + Math.round(gustOffset * 0.4);
      s.obstacles.push({
        id,
        kind: 'crystal_high',
        x: spawnX,
        y: C.GROUND_Y - h,
        w: 38,
        h,
        cleared: false,
        hit: false,
      });
      for (let k = -1; k <= 1; k += 1) {
        s.orbs.push({
          id: s.nextEntityId++,
          x: spawnX + 19 + k * 44,
          y: C.GROUND_Y - h - 44 + Math.abs(k) * 18,
          collected: false,
        });
      }
    }

    const pace = Math.max(46, Math.round(82 - (s.speed - C.BASE_SPEED) * 6));
    const jitter = Math.round(((hazards.rng ? Math.random() : rng.next()) - 0.5) * 18);
    s.spawnCooldown = Math.max(40, pace + jitter);
  };

  if (customHook) {
    customHook(
      s,
      input,
      {
        moveRunner,
        applyDashIFrames,
        advanceWorld,
        checkCollisions,
        spawnNextIfReady,
      },
      rng,
    );
  } else if (hazards.order) {
    // INTENTIONAL BUG: Wrong execution order — check collisions BEFORE dash i-frames & movement!
    checkCollisions();
    applyDashIFrames();
    moveRunner();
    advanceWorld();
    spawnNextIfReady();
  } else {
    applyDashIFrames();
    moveRunner();
    advanceWorld();
    checkCollisions();
    spawnNextIfReady();
  }

  s.rngState = rng.getState();
  return s;
}

export function hashSkySprintState(s: SkySprintState): string {
  const payload = JSON.stringify({
    t: s.tick,
    sc: Math.round(s.scrollX * 1000),
    r: s.rngState,
    y: Math.round(s.runner.y * 1000),
    vy: Math.round(s.runner.vy * 1000),
    h: s.runner.hearts,
    a: s.runner.alive ? 1 : 0,
    d: s.runner.dashTicks,
    p: s.runner.score,
    c: s.runner.comboCount,
    o: s.obstacles.map((o) => [
      o.id,
      Math.round(o.x * 100),
      Math.round(o.y * 100),
      o.h,
      o.hit ? 1 : 0,
    ]),
    g: s.orbs.map((g) => [g.id, Math.round(g.x * 100), Math.round(g.y * 100), g.collected ? 1 : 0]),
  });
  return fnv1a32(payload);
}

export function diffSkySprintStates(
  server: SkySprintState,
  client: SkySprintState,
): FieldDiff[] {
  const diffs: FieldDiff[] = [];

  const cmp = (path: string, sVal: number, cVal: number) => {
    if (!areNumbersEqual(sVal, cVal)) {
      const pair = formatDiffNumberPair(sVal, cVal);
      diffs.push({ path, server: pair.server, client: pair.client });
    }
  };

  cmp('runner.y', server.runner.y, client.runner.y);
  cmp('runner.vy', server.runner.vy, client.runner.vy);
  cmp('runner.hearts', server.runner.hearts, client.runner.hearts);
  cmp('runner.dashTicks', server.runner.dashTicks, client.runner.dashTicks);
  cmp('runner.score', server.runner.score, client.runner.score);
  cmp('runner.comboCount', server.runner.comboCount, client.runner.comboCount);
  cmp('rngState', server.rngState, client.rngState);

  const maxObs = Math.max(server.obstacles.length, client.obstacles.length);
  for (let i = 0; i < Math.min(maxObs, 4); i += 1) {
    const so = server.obstacles[i];
    const co = client.obstacles[i];
    if (!so || !co) {
      diffs.push({
        path: `obstacles[${i}]`,
        server: so ? `${so.kind}@${so.x.toFixed(1)}` : '(none)',
        client: co ? `${co.kind}@${co.x.toFixed(1)}` : '(none)',
      });
      continue;
    }
    cmp(`obstacles[${i}].x`, so.x, co.x);
    cmp(`obstacles[${i}].y`, so.y, co.y);
    cmp(`obstacles[${i}].h`, so.h, co.h);
    if (so.hit !== co.hit) {
      diffs.push({
        path: `obstacles[${i}].hit`,
        server: String(so.hit),
        client: String(co.hit),
      });
    }
  }

  return diffs;
}

export function classifySkySprintTick(
  server: SkySprintState,
  client: SkySprintState,
  lagActive: boolean,
): TickClassification {
  const serverHash = hashSkySprintState(server);
  const clientHash = hashSkySprintState(client);
  const diffs = diffSkySprintStates(server, client);

  let status: TickSyncStatus = 'green';
  if (diffs.length > 0 || serverHash !== clientHash) {
    status = 'red';
  } else if (lagActive) {
    status = 'yellow';
  }

  return {
    tick: server.tick,
    status,
    serverHash,
    clientHash,
    diffs,
  };
}

export function evaluateSkySprintOutcome(
  server: SkySprintState,
  client: SkySprintState,
  timeline: readonly TickClassification[],
): SkySprintOutcome | null {
  const firstRed = timeline.find((f) => f.status === 'red')?.tick ?? null;

  const sDead = !server.runner.alive || server.runner.hearts <= 0;
  const cDead = !client.runner.alive || client.runner.hearts <= 0;
  const sWin =
    !sDead &&
    (server.tick >= SKY_SPRINT_CONSTANTS.WIN_TICKS ||
      server.runner.score >= SKY_SPRINT_CONSTANTS.WIN_SCORE);
  const cWin =
    !cDead &&
    (client.tick >= SKY_SPRINT_CONSTANTS.WIN_TICKS ||
      client.runner.score >= SKY_SPRINT_CONSTANTS.WIN_SCORE);

  // Signature moment: DESYNC ROBBERY when Client and Server disagree on survival or outcome!
  if (sDead && !cDead) {
    return {
      kind: 'desync_robbery',
      headline: 'DESYNC ROBBERY!',
      detail: `You cleared it on Client — Server killed you at Tick #${firstRed ?? server.tick}`,
      fatalTick: firstRed ?? server.tick,
      serverScore: server.runner.score,
      clientScore: client.runner.score,
      serverHearts: server.runner.hearts,
      clientHearts: client.runner.hearts,
    };
  }

  if (cDead && !sDead) {
    return {
      kind: 'desync_robbery',
      headline: 'DESYNC ROBBERY!',
      detail: `Server kept you alive — Client killed you at Tick #${firstRed ?? client.tick}`,
      fatalTick: firstRed ?? client.tick,
      serverScore: server.runner.score,
      clientScore: client.runner.score,
      serverHearts: server.runner.hearts,
      clientHearts: client.runner.hearts,
    };
  }

  if (sDead && cDead) {
    return {
      kind: 'run_over',
      headline: 'RUN OVER',
      detail: 'Both Server and Client hit 0 hearts.',
      fatalTick: firstRed,
      serverScore: server.runner.score,
      clientScore: client.runner.score,
      serverHearts: 0,
      clientHearts: 0,
    };
  }

  if (sWin || cWin) {
    if (firstRed !== null && (sWin !== cWin || Math.abs(server.runner.score - client.runner.score) >= 50)) {
      return {
        kind: 'desync_robbery',
        headline: 'DESYNC ROBBERY!',
        detail: `Score split at Tick #${firstRed} — Client ${client.runner.score} vs Server ${server.runner.score}`,
        fatalTick: firstRed,
        serverScore: server.runner.score,
        clientScore: client.runner.score,
        serverHearts: server.runner.hearts,
        clientHearts: client.runner.hearts,
      };
    }

    return {
      kind: 'cleared',
      headline: 'RUN CLEARED — PERFECT SYNC!',
      detail: 'Survived the sky track in lockstep with the Server.',
      fatalTick: null,
      serverScore: server.runner.score,
      clientScore: client.runner.score,
      serverHearts: server.runner.hearts,
      clientHearts: client.runner.hearts,
    };
  }

  return null;
}

export interface SkySprintSession {
  step: (input: SkySprintInput) => SkySprintSnapshot;
  getHazards: () => SkySprintHazards;
  setHazards: (next: SkySprintHazards) => void;
  toggleHazard: (key: keyof SkySprintHazards) => SkySprintHazards;
  getSnapshotAtTick: (tick: number) => SkySprintSnapshot;
  getTimeline: () => TickClassification[];
  getLatestTick: () => number;
  getConfirmedServerTick: () => number;
  getOutcome: () => SkySprintOutcome | null;
  reset: (seed?: number) => SkySprintSnapshot;
}

export function createSkySprintSession(
  initialSeed = 0x51a5cafe,
): SkySprintSession {
  let seed = initialSeed >>> 0;
  let hazards: SkySprintHazards = {
    lag: false,
    float: false,
    rng: false,
    order: false,
  };
  let snapshots: SkySprintSnapshot[] = [];

  const init = () => {
    const start = createInitialSkySprintState(seed);
    snapshots = [
      {
        tick: 0,
        serverState: start,
        clientState: cloneSkySprintState(start),
        classification: classifySkySprintTick(start, start, false),
      },
    ];
  };

  init();

  const step = (input: SkySprintInput): SkySprintSnapshot => {
    const prev = snapshots[snapshots.length - 1];
    // Server always runs deterministically with zero faults!
    const nextServer = stepSkySprint(prev.serverState, input, {});
    // Client runs with active chaos hazards
    const nextClient = stepSkySprint(prev.clientState, input, hazards);
    const cls = classifySkySprintTick(nextServer, nextClient, hazards.lag);

    const snap: SkySprintSnapshot = {
      tick: nextServer.tick,
      serverState: nextServer,
      clientState: nextClient,
      classification: cls,
    };
    snapshots.push(snap);
    return snap;
  };

  return {
    step,
    getHazards: () => ({ ...hazards }),
    setHazards: (next) => {
      hazards = { ...next };
    },
    toggleHazard: (key) => {
      hazards = { ...hazards, [key]: !hazards[key] };
      return { ...hazards };
    },
    getSnapshotAtTick: (tick) => {
      const idx = Math.max(0, Math.min(snapshots.length - 1, Math.round(tick)));
      return snapshots[idx];
    },
    getTimeline: () => snapshots.map((s) => s.classification),
    getLatestTick: () => snapshots[snapshots.length - 1].tick,
    getConfirmedServerTick: () => {
      const latest = snapshots[snapshots.length - 1].tick;
      return hazards.lag
        ? Math.max(0, latest - SKY_SPRINT_CONSTANTS.LAG_DELAY_TICKS)
        : latest;
    },
    getOutcome: () => {
      const last = snapshots[snapshots.length - 1];
      return evaluateSkySprintOutcome(
        last.serverState,
        last.clientState,
        snapshots.map((s) => s.classification),
      );
    },
    reset: (nextSeed) => {
      if (nextSeed !== undefined) seed = nextSeed >>> 0;
      init();
      return snapshots[0];
    },
  };
}
