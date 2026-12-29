import type {
  FieldDiff,
  TickClassification,
  TickSyncStatus,
} from '../types/simulation';
import { areNumbersEqual, formatDiffNumberPair } from './classifier';
import { fnv1a32 } from './hasher';
import { createMulberry32 } from './rng';

export const PARRY_CONSTANTS = Object.freeze({
  WIDTH: 1120,
  HEIGHT: 440,
  DECK_Y: 368,
  TOP_BOUND: 46,
  BOTTOM_BOUND: 368,
  PLAYER_START_X: 225,
  PLAYER_MIN_X: 115,
  PLAYER_MAX_X: 430,
  PLAYER_MOVE_SPEED: 6.2,
  PLAYER_HIT_CENTER_OFFSET_Y: -78, // Torso height above DECK_Y
  PLAYER_PARRY_REACH_X: 108,
  PLAYER_PARRY_REACH_Y: 88,
  DASH_DURATION: 12,
  DASH_COOLDOWN: 50,
  DASH_SPEED: 14.5,
  DASH_INVULN_TICKS: 16,
  RIVAL_X: 915,
  RIVAL_BASE_Y: 205,
  RIVAL_HIT_RADIUS_X: 72,
  RIVAL_HIT_RADIUS_Y: 96,
  BOSS_MAX_HP: 120,
  BOSS_DAMAGE_PER_REFLECT: 15,
  ORB_RADIUS: 18,
  INITIAL_ORB_SPEED: 7.4,
  SPEED_STEP_PER_RALLY: 0.45,
  MAX_ORB_SPEED: 13.8,
  PARRY_ACTIVE_TICKS: 12,
  SLASH_VFX_TICKS: 10,
  PARRY_COOLDOWN_TICKS: 20,
  HITSTOP_TICKS: 3,
  ZOOM_PUNCH_TICKS: 10,
  SHAKE_TICKS: 8,
  WIN_PARRIES: 8, // 8 reflected hits * 15 dmg = 120 Boss HP!
  MAX_HEARTS: 3,
  LAG_DELAY_TICKS: 8,
  TRAIL_LENGTH: 16,
  PLAYER_GATE_X: 64,
  PLAYER_BLADE_X: 225,
  RIVAL_GATE_X: 1056,
  RIVAL_MIRROR_X: 915,
});

export type ParryEvent =
  | 'none'
  | 'parry'
  | 'rival_deflect'
  | 'wall'
  | 'goal_hit'
  | 'slash'
  | 'dash';

export interface ParryPoint {
  x: number;
  y: number;
}

export interface AetherParryPlayer {
  x: number;
  y: number; // aim/center Y for blade reach & vertical reticle
  parryTicks: number;
  slashVfxTicks: number;
  parryCooldown: number;
  dashTicks: number;
  dashCooldown: number;
  invulnTicks: number;
  dashDir: number;
  dashTrail: ParryPoint[];
  hearts: number;
  alive: boolean;
  hitFlashTicks: number;
  lastParryResult: 'none' | 'perfect' | 'missed';
}

export interface AetherParryRival {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  flashTicks: number;
  fireCooldown: number;
}

export interface AetherParryOrb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  reflected: boolean;
  trail: ParryPoint[];
  lastBounce: 'none' | 'player' | 'rival' | 'wall' | 'goal';
}

export interface AetherParryFx {
  ringX: number;
  ringY: number;
  ringTicks: number;
  sparkX: number;
  sparkY: number;
  sparkTicks: number;
  bannerText: string;
  bannerTicks: number;
}

export interface AetherParryInput {
  pointerY: number | null;
  pointerX?: number | null;
  left?: boolean;
  right?: boolean;
  up: boolean;
  down: boolean;
  slash: boolean;
  dash?: boolean;
}

export const EMPTY_PARRY_INPUT: AetherParryInput = Object.freeze({
  pointerY: null,
  pointerX: null,
  left: false,
  right: false,
  up: false,
  down: false,
  slash: false,
  dash: false,
});

export interface AetherParryHazards {
  lag: boolean;   // Yellow temporary lag ghost comet that reconciles cleanly
  float: boolean; // Math.fround() gravity/velocity drift peeling comets apart
  rng: boolean;   // Math.random() launch/bounce angle divergence
  order: boolean; // Parry collision checked BEFORE moving comet
}

export interface AetherParryState {
  tick: number;
  rngState: number;
  hitstopTicks: number;
  zoomPunchTicks: number;
  shakeTicks: number;
  rallyCount: number;
  parries: number;
  combo: number;
  prevSlashHeld: boolean;
  prevDashHeld: boolean;
  player: AetherParryPlayer;
  rival: AetherParryRival;
  orb: AetherParryOrb;
  fx: AetherParryFx;
  lastEvent: ParryEvent;
}

export interface AetherParryOutcome {
  kind: 'victory' | 'defeat' | 'desync_robbery';
  headline: string;
  detail: string;
  clientVerdict: string;
  serverVerdict: string;
  fatalTick: number | null;
  clientParries: number;
  serverParries: number;
}

export interface AetherParrySnapshot {
  tick: number;
  serverState: AetherParryState;
  clientState: AetherParryState;
  classification: TickClassification;
  orbDeltaPx: number;
  demoBanner: string | null;
}

function clamp(v: number, min: number, max: number): number {
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

function roninTorsoY(player: AetherParryPlayer): number {
  return clamp(
    player.y,
    PARRY_CONSTANTS.TOP_BOUND + 72,
    PARRY_CONSTANTS.DECK_Y - 62,
  );
}

export function createInitialAetherParryState(
  seed = 0xae74e91,
): AetherParryState {
  const C = PARRY_CONSTANTS;
  const startTorsoY = C.DECK_Y + C.PLAYER_HIT_CENTER_OFFSET_Y;
  const speed = C.INITIAL_ORB_SPEED;

  return {
    tick: 0,
    rngState: seed >>> 0,
    hitstopTicks: 0,
    zoomPunchTicks: 0,
    shakeTicks: 0,
    rallyCount: 0,
    parries: 0,
    combo: 0,
    prevSlashHeld: false,
    prevDashHeld: false,
    player: {
      x: C.PLAYER_START_X,
      y: startTorsoY,
      parryTicks: 0,
      slashVfxTicks: 0,
      parryCooldown: 0,
      dashTicks: 0,
      dashCooldown: 0,
      invulnTicks: 0,
      dashDir: 1,
      dashTrail: [],
      hearts: C.MAX_HEARTS,
      alive: true,
      hitFlashTicks: 0,
      lastParryResult: 'none',
    },
    rival: {
      x: C.RIVAL_X,
      y: C.RIVAL_BASE_Y,
      hp: C.BOSS_MAX_HP,
      maxHp: C.BOSS_MAX_HP,
      flashTicks: 0,
      fireCooldown: 0,
    },
    orb: {
      x: C.RIVAL_X - 115,
      y: startTorsoY - 22,
      vx: -speed * 0.985,
      vy: speed * 0.14,
      speed,
      reflected: false,
      trail: [],
      lastBounce: 'none',
    },
    fx: {
      ringX: C.PLAYER_START_X + 60,
      ringY: startTorsoY,
      ringTicks: 0,
      sparkX: C.PLAYER_START_X + 60,
      sparkY: startTorsoY,
      sparkTicks: 0,
      bannerText: '',
      bannerTicks: 0,
    },
    lastEvent: 'none',
  };
}

export function cloneAetherParryState(s: AetherParryState): AetherParryState {
  return {
    tick: s.tick,
    rngState: s.rngState,
    hitstopTicks: s.hitstopTicks,
    zoomPunchTicks: s.zoomPunchTicks,
    shakeTicks: s.shakeTicks,
    rallyCount: s.rallyCount,
    parries: s.parries,
    combo: s.combo,
    prevSlashHeld: s.prevSlashHeld,
    prevDashHeld: s.prevDashHeld,
    player: {
      ...s.player,
      dashTrail: s.player.dashTrail.map((pt) => ({ x: pt.x, y: pt.y })),
    },
    rival: { ...s.rival },
    orb: {
      ...s.orb,
      trail: s.orb.trail.map((pt) => ({ x: pt.x, y: pt.y })),
    },
    fx: { ...s.fx },
    lastEvent: s.lastEvent,
  };
}

function fireCometFromSentinel(
  s: AetherParryState,
  rng: ReturnType<typeof createMulberry32>,
  useBadRng: boolean,
): void {
  const C = PARRY_CONSTANTS;
  const sample = useBadRng ? Math.random() : rng.next();
  const speed = Math.min(
    C.MAX_ORB_SPEED,
    C.INITIAL_ORB_SPEED + s.rallyCount * C.SPEED_STEP_PER_RALLY,
  );
  const targetY = clamp(
    C.DECK_Y + C.PLAYER_HIT_CENTER_OFFSET_Y + (sample - 0.5) * 90,
    C.TOP_BOUND + 84,
    C.DECK_Y - 56,
  );
  const originX = s.rival.x - 86;
  const originY = s.rival.y + 8;
  const dx = s.player.x - originX;
  const dy = targetY - originY;
  const len = Math.max(1, Math.hypot(dx, dy));
  const jitterAngle = useBadRng ? (sample - 0.5) * 0.42 : (sample - 0.5) * 0.08;
  const baseAngle = Math.atan2(dy / len, dx / len) + jitterAngle;

  s.orb.x = originX;
  s.orb.y = originY;
  s.orb.speed = speed;
  s.orb.vx = Math.cos(baseAngle) * speed;
  s.orb.vy = Math.sin(baseAngle) * speed;
  s.orb.reflected = false;
  s.orb.trail = [];
  s.rival.flashTicks = 10;
}

export function stepAetherParry(
  prev: AetherParryState,
  input: AetherParryInput,
  hazards: Partial<AetherParryHazards> = {},
): AetherParryState {
  const s = cloneAetherParryState(prev);
  const rng = createMulberry32(s.rngState);
  const C = PARRY_CONSTANTS;
  const p = s.player;
  const o = s.orb;

  s.tick += 1;
  s.lastEvent = 'none';
  o.lastBounce = 'none';
  p.lastParryResult = 'none';

  if (s.shakeTicks > 0) s.shakeTicks -= 1;
  if (s.zoomPunchTicks > 0) s.zoomPunchTicks -= 1;
  if (s.fx.ringTicks > 0) s.fx.ringTicks -= 1;
  if (s.fx.sparkTicks > 0) s.fx.sparkTicks -= 1;
  if (s.fx.bannerTicks > 0) s.fx.bannerTicks -= 1;
  if (s.rival.flashTicks > 0) s.rival.flashTicks -= 1;
  if (p.hitFlashTicks > 0) p.hitFlashTicks -= 1;
  if (p.slashVfxTicks > 0) p.slashVfxTicks -= 1;
  if (p.invulnTicks > 0) p.invulnTicks -= 1;

  // Deterministic 3-frame hitstop freeze on impact
  if (s.hitstopTicks > 0) {
    s.hitstopTicks -= 1;
    s.rngState = rng.getState();
    return s;
  }

  // Kitsune Sentinel gentle levitation
  s.rival.y = C.RIVAL_BASE_Y + Math.sin(s.tick * 0.08) * 10;

  // Ronin movement along wet-stone deck (A/D, Left/Right, Mouse X/Y)
  const moveX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const slashEdge = input.slash && !s.prevSlashHeld;
  const dashEdge = Boolean(input.dash) && !s.prevDashHeld;
  s.prevSlashHeld = input.slash;
  s.prevDashHeld = Boolean(input.dash);

  if (p.parryCooldown > 0) p.parryCooldown -= 1;
  if (p.parryTicks > 0) p.parryTicks -= 1;
  if (p.dashCooldown > 0) p.dashCooldown -= 1;

  if (dashEdge && p.dashCooldown <= 0) {
    p.dashTicks = C.DASH_DURATION;
    p.dashCooldown = C.DASH_COOLDOWN;
    p.invulnTicks = Math.max(p.invulnTicks, C.DASH_INVULN_TICKS);
    p.dashDir = moveX !== 0 ? moveX : 1;
    s.lastEvent = 'dash';
  }

  if (p.dashTicks > 0) {
    p.dashTrail.push({ x: p.x, y: p.y });
    if (p.dashTrail.length > 4) p.dashTrail.shift();
    p.x = clamp(p.x + p.dashDir * C.DASH_SPEED, C.PLAYER_MIN_X, C.PLAYER_MAX_X);
    p.dashTicks -= 1;
  } else {
    if (p.dashTrail.length > 0) p.dashTrail.shift();
    if (input.pointerX !== undefined && input.pointerX !== null && Number.isFinite(input.pointerX)) {
      const targetX = clamp(input.pointerX, C.PLAYER_MIN_X, C.PLAYER_MAX_X);
      p.x = clamp(p.x + clamp(targetX - p.x, -C.PLAYER_MOVE_SPEED * 1.4, C.PLAYER_MOVE_SPEED * 1.4), C.PLAYER_MIN_X, C.PLAYER_MAX_X);
    } else if (moveX !== 0) {
      p.x = clamp(p.x + moveX * C.PLAYER_MOVE_SPEED, C.PLAYER_MIN_X, C.PLAYER_MAX_X);
    }
  }

  if (input.pointerY !== null && Number.isFinite(input.pointerY)) {
    const targetY = clamp(input.pointerY, C.TOP_BOUND + 72, C.DECK_Y - 56);
    p.y += clamp(targetY - p.y, -18, 18);
  } else {
    const moveY = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    p.y = clamp(p.y + moveY * C.PLAYER_MOVE_SPEED, C.TOP_BOUND + 72, C.DECK_Y - 56);
  }

  if (slashEdge && p.parryCooldown <= 0) {
    p.parryTicks = C.PARRY_ACTIVE_TICKS;
    p.slashVfxTicks = C.SLASH_VFX_TICKS;
    p.parryCooldown = C.PARRY_COOLDOWN_TICKS;
    s.lastEvent = 'slash';
  }

  const moveOrb = () => {
    o.trail.push({ x: o.x, y: o.y });
    if (o.trail.length > C.TRAIL_LENGTH) o.trail.shift();

    if (hazards.float) {
      // INTENTIONAL BUG: Math.fround() gravity/velocity drift peels Client comet away mid-flight!
      const drift = Math.fround(0.068);
      o.vy = Math.fround(o.vy + drift);
      o.vx = Math.fround(o.vx * Math.fround(0.9988));
      o.x = Math.fround(o.x + o.vx);
      o.y = Math.fround(o.y + o.vy);
    } else {
      o.x += o.vx;
      o.y += o.vy;
    }

    // Top sky bound bounce
    if (o.y - C.ORB_RADIUS <= C.TOP_BOUND) {
      o.y = C.TOP_BOUND + C.ORB_RADIUS;
      const sample = hazards.rng ? Math.random() : rng.next();
      const jitter = hazards.rng ? (sample - 0.5) * 2.1 : (sample - 0.5) * 0.14;
      o.vy = Math.abs(o.vy) + jitter * 0.4;
      o.lastBounce = 'wall';
      if (s.lastEvent === 'none') s.lastEvent = 'wall';
    } else if (o.y + C.ORB_RADIUS >= C.DECK_Y) {
      o.y = C.DECK_Y - C.ORB_RADIUS;
      const sample = hazards.rng ? Math.random() : rng.next();
      const jitter = hazards.rng ? (sample - 0.5) * 2.1 : (sample - 0.5) * 0.14;
      o.vy = -Math.abs(o.vy) + jitter * 0.4;
      o.lastBounce = 'wall';
      if (s.lastEvent === 'none') s.lastEvent = 'wall';
    }
  };

  const resolveCollisions = () => {
    const torsoY = roninTorsoY(p);

    // 1. Ronin Katana Parry Slash check (reflects comet straight back at Kitsune Sentinel!)
    if (
      o.vx < 0 &&
      !o.reflected &&
      p.parryTicks > 0 &&
      o.x - C.ORB_RADIUS <= p.x + C.PLAYER_PARRY_REACH_X &&
      o.x + C.ORB_RADIUS >= p.x - 16 &&
      Math.abs(o.y - torsoY) <= C.PLAYER_PARRY_REACH_Y
    ) {
      const dx = s.rival.x - o.x;
      const dy = s.rival.y - o.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nextSpeed = Math.min(C.MAX_ORB_SPEED, Math.max(C.INITIAL_ORB_SPEED + 2, o.speed + 0.8));

      o.speed = nextSpeed;
      o.vx = (dx / len) * nextSpeed;
      o.vy = (dy / len) * nextSpeed;
      o.reflected = true;
      o.lastBounce = 'player';

      s.rallyCount += 1;
      s.parries += 1;
      s.combo += 1;
      p.lastParryResult = 'perfect';
      s.hitstopTicks = C.HITSTOP_TICKS;
      s.zoomPunchTicks = C.ZOOM_PUNCH_TICKS;
      s.shakeTicks = C.SHAKE_TICKS;
      s.fx.ringX = p.x + 64;
      s.fx.ringY = o.y;
      s.fx.ringTicks = 18;
      s.fx.sparkX = p.x + 64;
      s.fx.sparkY = o.y;
      s.fx.sparkTicks = 16;
      s.fx.bannerText = 'PERFECT PARRY!';
      s.fx.bannerTicks = 30;
      s.lastEvent = 'parry';
      return;
    }

    // 2. Deflected comet slams into Kitsune Sentinel Boss!
    if (
      o.vx > 0 &&
      o.reflected &&
      Math.abs(o.x - s.rival.x) <= C.RIVAL_HIT_RADIUS_X &&
      Math.abs(o.y - s.rival.y) <= C.RIVAL_HIT_RADIUS_Y
    ) {
      s.rival.hp = Math.max(0, s.rival.hp - C.BOSS_DAMAGE_PER_REFLECT);
      s.rival.flashTicks = 16;
      s.shakeTicks = C.SHAKE_TICKS;
      s.fx.sparkX = s.rival.x - 42;
      s.fx.sparkY = o.y;
      s.fx.sparkTicks = 16;
      o.lastBounce = 'rival';
      s.lastEvent = 'rival_deflect';
      if (s.rival.hp > 0) {
        fireCometFromSentinel(s, rng, Boolean(hazards.rng));
      }
      return;
    }

    // 3. Incoming comet hits Ronin (unless Shadow Dash i-frames active)
    if (
      o.vx < 0 &&
      !o.reflected &&
      p.invulnTicks <= 0 &&
      p.dashTicks <= 0 &&
      o.x - C.ORB_RADIUS <= p.x + 28 &&
      o.x + C.ORB_RADIUS >= p.x - 32 &&
      Math.abs(o.y - torsoY) <= 68
    ) {
      p.hearts = Math.max(0, p.hearts - 1);
      p.hitFlashTicks = 16;
      p.invulnTicks = 28;
      p.lastParryResult = 'missed';
      s.combo = 0;
      s.shakeTicks = C.SHAKE_TICKS + 4;
      s.fx.sparkX = p.x;
      s.fx.sparkY = o.y;
      s.fx.sparkTicks = 18;
      o.lastBounce = 'goal';
      s.lastEvent = 'goal_hit';
      if (p.hearts <= 0) {
        p.alive = false;
      } else {
        fireCometFromSentinel(s, rng, Boolean(hazards.rng));
      }
      return;
    }

    // 4. Passed past left edge of deck -> Gate Hit!
    if (o.x - C.ORB_RADIUS <= C.PLAYER_GATE_X) {
      p.hearts = Math.max(0, p.hearts - 1);
      p.hitFlashTicks = 14;
      p.lastParryResult = 'missed';
      s.combo = 0;
      s.shakeTicks = C.SHAKE_TICKS + 4;
      o.lastBounce = 'goal';
      s.lastEvent = 'goal_hit';
      if (p.hearts <= 0) {
        p.alive = false;
      } else {
        fireCometFromSentinel(s, rng, Boolean(hazards.rng));
      }
      return;
    }

    // Right edge safety bounce
    if (o.x + C.ORB_RADIUS >= C.RIVAL_GATE_X) {
      fireCometFromSentinel(s, rng, Boolean(hazards.rng));
    }
  };

  if (hazards.order) {
    // INTENTIONAL BUG: Wrong execution order — check parry BEFORE advancing comet!
    resolveCollisions();
    moveOrb();
  } else {
    moveOrb();
    resolveCollisions();
  }

  s.rngState = rng.getState();
  return s;
}

export function hashAetherParryState(s: AetherParryState): string {
  const payload = JSON.stringify({
    t: s.tick,
    r: s.rngState,
    p: s.parries,
    bhp: s.rival.hp,
    h: s.player.hearts,
    px: Math.round(s.player.x * 100),
    py: Math.round(s.player.y * 100),
    ox: Math.round(s.orb.x * 100),
    oy: Math.round(s.orb.y * 100),
    ovx: Math.round(s.orb.vx * 100),
    ovy: Math.round(s.orb.vy * 100),
  });
  return fnv1a32(payload);
}

export function diffAetherParryStates(
  server: AetherParryState,
  client: AetherParryState,
): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  const cmp = (path: string, sVal: number, cVal: number) => {
    if (!areNumbersEqual(sVal, cVal)) {
      const pair = formatDiffNumberPair(sVal, cVal);
      diffs.push({ path, server: pair.server, client: pair.client });
    }
  };

  cmp('orb.x', server.orb.x, client.orb.x);
  cmp('orb.y', server.orb.y, client.orb.y);
  cmp('orb.vx', server.orb.vx, client.orb.vx);
  cmp('orb.vy', server.orb.vy, client.orb.vy);
  cmp('parries', server.parries, client.parries);
  cmp('player.hearts', server.player.hearts, client.player.hearts);
  cmp('player.x', server.player.x, client.player.x);
  cmp('rival.hp', server.rival.hp, client.rival.hp);
  cmp('rngState', server.rngState, client.rngState);

  return diffs;
}

export function classifyAetherParryTick(
  server: AetherParryState,
  client: AetherParryState,
  lagActive: boolean,
): TickClassification {
  const serverHash = hashAetherParryState(server);
  const clientHash = hashAetherParryState(client);
  const diffs = diffAetherParryStates(server, client);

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

export function evaluateAetherParryOutcome(
  server: AetherParryState,
  client: AetherParryState,
  timeline: readonly TickClassification[],
): AetherParryOutcome | null {
  const firstRed = timeline.find((f) => f.status === 'red')?.tick ?? null;

  const clientGoalHit =
    client.orb.lastBounce === 'goal' || client.player.hearts < server.player.hearts;
  const serverGoalHit =
    server.orb.lastBounce === 'goal' || server.player.hearts < client.player.hearts;

  // Dramatic DESYNC ROBBERY when Client parried while Server hit the Ronin (or vice versa)
  if (serverGoalHit && !clientGoalHit && firstRed !== null) {
    return {
      kind: 'desync_robbery',
      headline: 'DESYNC ROBBERY!',
      detail: `Comets split at Tick #${firstRed}. Your Katana Parry deflected locally, but the crimson Server comet hit you.`,
      clientVerdict: 'PARRIED ✓',
      serverVerdict: 'HIT ✗',
      fatalTick: firstRed,
      clientParries: client.parries,
      serverParries: server.parries,
    };
  }

  if (clientGoalHit && !serverGoalHit && firstRed !== null) {
    return {
      kind: 'desync_robbery',
      headline: 'DESYNC ROBBERY!',
      detail: `Comets split at Tick #${firstRed}. Server accepted the deflect, but your screen showed a hit.`,
      clientVerdict: 'HIT ✗',
      serverVerdict: 'PARRIED ✓',
      fatalTick: firstRed,
      clientParries: client.parries,
      serverParries: server.parries,
    };
  }

  if (client.rival.hp <= 0 && server.rival.hp <= 0) {
    return {
      kind: 'victory',
      headline: 'SYNCHRONIZED VICTORY!',
      detail: 'Kitsune Sentinel defeated in 100% deterministic lockstep!',
      clientVerdict: `${client.parries} PARRIES`,
      serverVerdict: `${server.parries} PARRIES`,
      fatalTick: null,
      clientParries: client.parries,
      serverParries: server.parries,
    };
  }

  if (!client.player.alive && !server.player.alive) {
    return {
      kind: 'defeat',
      headline: 'DUEL LOST',
      detail: 'Both Server and Client lost all 3 Ronin hearts.',
      clientVerdict: '0 HEARTS',
      serverVerdict: '0 HEARTS',
      fatalTick: firstRed,
      clientParries: client.parries,
      serverParries: server.parries,
    };
  }

  return null;
}

export interface AetherParrySession {
  step: (input: AetherParryInput) => AetherParrySnapshot;
  getHazards: () => AetherParryHazards;
  setHazards: (next: AetherParryHazards) => void;
  toggleHazard: (key: keyof AetherParryHazards) => AetherParryHazards;
  getAutoDemoWave: () => boolean;
  setAutoDemoWave: (enabled: boolean) => void;
  getSnapshotAtTick: (tick: number) => AetherParrySnapshot;
  getTimeline: () => TickClassification[];
  getLatestTick: () => number;
  getConfirmedServerTick: () => number;
  getOutcome: () => AetherParryOutcome | null;
  reset: (seed?: number) => AetherParrySnapshot;
}

export function createAetherParrySession(
  initialSeed = 0xae74e91,
  initialAutoDemoWave = true,
): AetherParrySession {
  let seed = initialSeed >>> 0;
  let autoDemoWave = initialAutoDemoWave;
  let manualOverride = false;
  let hazards: AetherParryHazards = {
    lag: false,
    float: false,
    rng: false,
    order: false,
  };
  let demoBanner: string | null = null;
  let snapshots: AetherParrySnapshot[] = [];

  const init = () => {
    const start = createInitialAetherParryState(seed);
    demoBanner = null;
    manualOverride = false;
    if (autoDemoWave) {
      hazards = { lag: false, float: false, rng: false, order: false };
    }
    snapshots = [
      {
        tick: 0,
        serverState: start,
        clientState: cloneAetherParryState(start),
        classification: classifyAetherParryTick(start, start, false),
        orbDeltaPx: 0,
        demoBanner: null,
      },
    ];
  };

  init();

  // Auto-Escalating 3-Wave Duel:
  // Wave 1 (Rallies 0-1): GREEN | Wave 2 (Rally 2): YELLOW LAG SPIKE | Wave 3 (Rally 3+): RED FLOAT DRIFT
  const applyAutoDemoWave = (rallyCount: number) => {
    if (!autoDemoWave || manualOverride) return;
    if (rallyCount <= 1) {
      hazards = { lag: false, float: false, rng: false, order: false };
      demoBanner = null;
    } else if (rallyCount === 2) {
      hazards = { lag: true, float: false, rng: false, order: false };
      demoBanner = '⚠ 120ms LAG SPIKE — Self-Healing';
    } else {
      hazards = { lag: false, float: true, rng: false, order: false };
      demoBanner = '🚨 FLOAT DRIFT INJECTED';
    }
  };

  const step = (input: AetherParryInput): AetherParrySnapshot => {
    const prev = snapshots[snapshots.length - 1];
    applyAutoDemoWave(prev.clientState.rallyCount);

    const nextServer = stepAetherParry(prev.serverState, input, {});
    const nextClient = stepAetherParry(prev.clientState, input, hazards);
    const cls = classifyAetherParryTick(nextServer, nextClient, hazards.lag);
    const orbDeltaPx = Math.hypot(
      nextServer.orb.x - nextClient.orb.x,
      nextServer.orb.y - nextClient.orb.y,
    );

    const snap: AetherParrySnapshot = {
      tick: nextServer.tick,
      serverState: nextServer,
      clientState: nextClient,
      classification: cls,
      orbDeltaPx,
      demoBanner,
    };
    snapshots.push(snap);
    return snap;
  };

  return {
    step,
    getHazards: () => ({ ...hazards }),
    setHazards: (next) => {
      manualOverride = true;
      hazards = { ...next };
      demoBanner = next.float
        ? '🚨 FLOAT DRIFT INJECTED'
        : next.rng
          ? '🚨 BAD RNG INJECTED'
          : next.order
            ? '🚨 WRONG ORDER INJECTED'
            : next.lag
              ? '⚠ 120ms LAG SPIKE — Self-Healing'
              : null;
    },
    toggleHazard: (key) => {
      manualOverride = true;
      hazards = { ...hazards, [key]: !hazards[key] };
      if (hazards[key]) {
        demoBanner =
          key === 'lag'
            ? '⚠ 120ms LAG SPIKE — Self-Healing'
            : key === 'float'
              ? '🚨 FLOAT DRIFT INJECTED'
              : key === 'rng'
                ? '🚨 BAD RNG INJECTED'
                : '🚨 WRONG ORDER INJECTED';
      } else if (!hazards.lag && !hazards.float && !hazards.rng && !hazards.order) {
        demoBanner = null;
      }
      return { ...hazards };
    },
    getAutoDemoWave: () => autoDemoWave,
    setAutoDemoWave: (enabled) => {
      autoDemoWave = enabled;
      if (enabled) manualOverride = false;
      else demoBanner = null;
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
        ? Math.max(0, latest - PARRY_CONSTANTS.LAG_DELAY_TICKS)
        : latest;
    },
    getOutcome: () => {
      const last = snapshots[snapshots.length - 1];
      return evaluateAetherParryOutcome(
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
