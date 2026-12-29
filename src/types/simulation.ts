export interface EntityState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  cooldown: number;
}

export interface BulletState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface SimState {
  tick: number;
  rngState: number;
  p1: EntityState;
  p2: EntityState;
  bullets: BulletState[];
}

export interface HashableState {
  p1: EntityState;
  p2: EntityState;
  bullets: BulletState[];
  rngState: number;
}

export interface TickCheckpoint {
  tick: number;
  hash: string;
  state: SimState;
  input?: InputFrame;
}

export type TickSyncStatus = 'green' | 'yellow' | 'red';

export interface FieldDiff {
  path: string;
  server: string;
  client: string;
}

export interface TickClassification {
  tick: number;
  status: TickSyncStatus;
  diffs: FieldDiff[];
  serverHash: string;
  clientHash: string;
}

export interface InputFrame {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  shoot: boolean;
}

export interface BugFlags {
  float?: boolean;
  rng?: boolean;
  order?: boolean;
}

export interface SeededRng {
  /** Returns a deterministic float in [0, 1) and advances internal 32-bit state. */
  next(): number;
  /** Returns a deterministic float in [min, max) and advances internal 32-bit state. */
  nextRange(min: number, max: number): number;
  /** Returns the current unsigned 32-bit integer PRNG state. */
  getState(): number;
}

export interface SimulationConstants {
  readonly ARENA_WIDTH: number;
  readonly ARENA_HEIGHT: number;
  readonly PLAYER_RADIUS: number;
  readonly BOT_RADIUS: number;
  readonly BULLET_RADIUS: number;
  readonly PLAYER_SPEED: number;
  readonly BOT_SPEED: number;
  readonly BULLET_SPEED: number;
  readonly SHOOT_COOLDOWN: number;
  readonly BULLET_DAMAGE: number;
  readonly BULLET_SPREAD_RAD: number;
  readonly INITIAL_HP: number;
  readonly BOT_HIT_COOLDOWN: number;
  readonly BOT_RESPAWN_COOLDOWN: number;
}

export interface StepHelpers {
  rng: SeededRng;
  constants: SimulationConstants;
  cloneState: (state: SimState) => SimState;
}

export type CustomClientFn = (
  prevState: SimState,
  input: InputFrame,
  helpers: StepHelpers,
) => SimState;
