import type {
  BugFlags,
  BulletState,
  CustomClientFn,
  EntityState,
  InputFrame,
  SimState,
  SimulationConstants,
} from '../types/simulation';
import { createMulberry32, DEFAULT_INITIAL_SEED } from './rng';

export const SIM_CONSTANTS: SimulationConstants = Object.freeze({
  ARENA_WIDTH: 460,
  ARENA_HEIGHT: 290,
  PLAYER_RADIUS: 14,
  BOT_RADIUS: 14,
  BULLET_RADIUS: 4,
  PLAYER_SPEED: 4,
  BOT_SPEED: 2.5,
  BULLET_SPEED: 8,
  SHOOT_COOLDOWN: 10,
  BULLET_DAMAGE: 10,
  BULLET_SPREAD_RAD: 0.12,
  INITIAL_HP: 100,
  BOT_HIT_COOLDOWN: 8,
  BOT_RESPAWN_COOLDOWN: 45,
});

export const EMPTY_INPUT: Readonly<InputFrame> = Object.freeze({
  up: false,
  down: false,
  left: false,
  right: false,
  shoot: false,
});

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Fast explicit deep-clone of a simulation state so `stepSimulation` remains 100% pure
 * without mutating caller state or sharing nested object/array references.
 */
export function cloneSimState(state: SimState): SimState {
  return {
    tick: state.tick,
    rngState: state.rngState,
    p1: {
      x: state.p1.x,
      y: state.p1.y,
      vx: state.p1.vx,
      vy: state.p1.vy,
      hp: state.p1.hp,
      cooldown: state.p1.cooldown,
    },
    p2: {
      x: state.p2.x,
      y: state.p2.y,
      vx: state.p2.vx,
      vy: state.p2.vy,
      hp: state.p2.hp,
      cooldown: state.p2.cooldown,
    },
    bullets: state.bullets.map((b) => ({
      x: b.x,
      y: b.y,
      vx: b.vx,
      vy: b.vy,
    })),
  };
}

/**
 * Creates the canonical tick-0 arena state for both Authoritative Server and Predicted Client.
 */
export function createInitialState(seed: number = DEFAULT_INITIAL_SEED): SimState {
  return {
    tick: 0,
    rngState: seed >>> 0,
    p1: {
      x: 70,
      y: SIM_CONSTANTS.ARENA_HEIGHT / 2,
      vx: 0,
      vy: 0,
      hp: SIM_CONSTANTS.INITIAL_HP,
      cooldown: 0,
    },
    p2: {
      x: SIM_CONSTANTS.ARENA_WIDTH - 70,
      y: SIM_CONSTANTS.ARENA_HEIGHT / 2,
      vx: 0,
      vy: SIM_CONSTANTS.BOT_SPEED,
      hp: SIM_CONSTANTS.INITIAL_HP,
      cooldown: 0,
    },
    bullets: [],
  };
}

function updatePlayer(p1: EntityState, input: InputFrame): void {
  if (p1.cooldown > 0) {
    p1.cooldown -= 1;
  }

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

function updateTargetBot(p2: EntityState): void {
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

function moveAndCullBullets(bullets: BulletState[], injectFloatBug: boolean): BulletState[] {
  const active: BulletState[] = [];

  for (let i = 0; i < bullets.length; i += 1) {
    const bullet = bullets[i];

    if (injectFloatBug) {
      // Bug hook `float`: Math.fround() 32-bit rounding + minor per-tick velocity drift
      bullet.vx = Math.fround(bullet.vx * 0.998);
      bullet.vy = Math.fround(bullet.vy + 0.045);
      bullet.x = Math.fround(bullet.x + bullet.vx);
      bullet.y = Math.fround(bullet.y + bullet.vy);
    } else {
      bullet.x += bullet.vx;
      bullet.y += bullet.vy;
    }

    if (
      bullet.x >= 0 &&
      bullet.x <= SIM_CONSTANTS.ARENA_WIDTH &&
      bullet.y >= 0 &&
      bullet.y <= SIM_CONSTANTS.ARENA_HEIGHT
    ) {
      active.push(bullet);
    }
  }

  return active;
}

function resolveBulletCollisions(bullets: BulletState[], p2: EntityState): BulletState[] {
  const surviving: BulletState[] = [];
  const hitRadius = SIM_CONSTANTS.BOT_RADIUS + SIM_CONSTANTS.BULLET_RADIUS;
  const hitRadiusSq = hitRadius * hitRadius;
  const botMinY = SIM_CONSTANTS.BOT_RADIUS;
  const botMaxY = SIM_CONSTANTS.ARENA_HEIGHT - SIM_CONSTANTS.BOT_RADIUS;

  for (let i = 0; i < bullets.length; i += 1) {
    const bullet = bullets[i];
    const dx = bullet.x - p2.x;
    const dy = bullet.y - p2.y;
    const distSq = dx * dx + dy * dy;

    if (distSq <= hitRadiusSq) {
      const wasAlive = p2.hp > 0;
      p2.hp = Math.max(0, p2.hp - SIM_CONSTANTS.BULLET_DAMAGE);

      // Deterministic vertical impact impulse based on contact offset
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

/**
 * Pure, fixed-timestep deterministic 2D simulation step shared by Authoritative Server and Predicted Client.
 * Advances simulation by exactly 1 tick with zero wall-clock (`Date.now()` / `performance.now()`) dependency.
 */
export function stepSimulation(
  prevState: SimState,
  input: InputFrame,
  bugFlags: BugFlags = {},
  customClientFn?: CustomClientFn,
): SimState {
  const nextState = cloneSimState(prevState);
  const rng = createMulberry32(nextState.rngState);

  if (customClientFn) {
    const safeInput: InputFrame = {
      up: Boolean(input.up),
      down: Boolean(input.down),
      left: Boolean(input.left),
      right: Boolean(input.right),
      shoot: Boolean(input.shoot),
    };
    const customNext = cloneSimState(
      customClientFn(nextState, safeInput, {
        rng,
        constants: SIM_CONSTANTS,
        cloneState: cloneSimState,
      }),
    );
    if (customNext.tick === prevState.tick) {
      customNext.tick = prevState.tick + 1;
    }
    if (
      customNext.rngState === (prevState.rngState >>> 0) &&
      rng.getState() !== (prevState.rngState >>> 0)
    ) {
      customNext.rngState = rng.getState();
    }
    return customNext;
  }

  nextState.tick = prevState.tick + 1;

  // 1. Update player movement & clamping inside 460x290 arena
  updatePlayer(nextState.p1, input);

  // 2. Update target bot vertical oscillation & cooldowns
  updateTargetBot(nextState.p2);

  // 3. Spawn projectile on shoot if off cooldown (`rng` bug injection hook)
  if (input.shoot && nextState.p1.cooldown <= 0) {
    nextState.p1.cooldown = SIM_CONSTANTS.SHOOT_COOLDOWN;

    // Bug hook `rng`: unseeded Math.random() instead of seeded Mulberry32 rng.next()
    const sample = bugFlags.rng ? Math.random() : rng.next();
    const spreadAngle = (sample - 0.5) * SIM_CONSTANTS.BULLET_SPREAD_RAD;

    const muzzleX = clamp(
      nextState.p1.x + SIM_CONSTANTS.PLAYER_RADIUS + SIM_CONSTANTS.BULLET_RADIUS,
      0,
      SIM_CONSTANTS.ARENA_WIDTH,
    );

    nextState.bullets.push({
      x: muzzleX,
      y: nextState.p1.y,
      vx: Math.cos(spreadAngle) * SIM_CONSTANTS.BULLET_SPEED,
      vy: Math.sin(spreadAngle) * SIM_CONSTANTS.BULLET_SPEED,
    });
  }

  // 4. Advance bullets & resolve collisions (`order` and `float` bug injection hooks)
  const injectFloat = Boolean(bugFlags.float);
  if (bugFlags.order) {
    // Bug hook `order`: run collision detection BEFORE moving bullets
    nextState.bullets = resolveBulletCollisions(nextState.bullets, nextState.p2);
    nextState.bullets = moveAndCullBullets(nextState.bullets, injectFloat);
  } else {
    nextState.bullets = moveAndCullBullets(nextState.bullets, injectFloat);
    nextState.bullets = resolveBulletCollisions(nextState.bullets, nextState.p2);
  }

  // 5. Persist updated Mulberry32 PRNG seed
  nextState.rngState = rng.getState();

  return nextState;
}
