import {
  DEFAULT_INITIAL_SEED,
  classifyCheckpointStores,
  classifyTick,
  createCheckpointStore,
  createInitialState,
  stepSimulation,
  type BugFlags,
  type CheckpointStore,
  type InputFrame,
  type SimState,
  type TickClassification,
} from '../engine';

export type ChaosHazardKey = 'lag' | 'float' | 'rng' | 'order';

export interface ChaosHazards {
  lag: boolean;
  float: boolean;
  rng: boolean;
  order: boolean;
}

export interface ChaosHazardConfig {
  key: ChaosHazardKey;
  label: string;
  shortTag: string;
  severity: 'yellow' | 'red';
  description: string;
  activeCalloutTitle: string;
  activeCalloutBody: string;
}

export interface ChaosCallout {
  hazardKey: ChaosHazardKey | 'clear';
  severity: 'green' | 'yellow' | 'red';
  title: string;
  message: string;
}

export interface ChaosLevelInfo {
  activeCount: number;
  percent: number;
  level: 0 | 1 | 2 | 3 | 4;
  label: string;
  severity: 'green' | 'yellow' | 'red';
}

export const DEFAULT_CHAOS_HAZARDS: Readonly<ChaosHazards> = Object.freeze({
  lag: false,
  float: false,
  rng: false,
  order: false,
});

export const CHAOS_LAG_DELAY_TICKS = 10;
export const DEFAULT_CHAOS_BUFFER_FRAMES = 180;

export const CHAOS_HAZARD_CONFIGS: readonly ChaosHazardConfig[] = Object.freeze([
  {
    key: 'lag',
    label: 'Lag Spike (Yellow)',
    shortTag: 'YELLOW • SELF-HEALING',
    severity: 'yellow',
    description: 'Delays Server updates by 10 ticks. Client predicts ahead, then heals.',
    activeCalloutTitle: 'Lag Spike Active — Why the Timeline Turned Yellow',
    activeCalloutBody:
      'Server updates are delayed by 10 ticks (~166ms). Your Client predicts ahead locally (Yellow) and reconciles cleanly back to Green once delayed confirmations arrive — lag alone is NOT a Red desync.',
  },
  {
    key: 'float',
    label: 'Bad Rounding (Red)',
    shortTag: 'RED • FLOAT DRIFT',
    severity: 'red',
    description: 'Rounds bullets to 32-bit floats with drag so shots curve off course.',
    activeCalloutTitle: 'Bad Rounding Active — Why the Timeline Turned Red',
    activeCalloutBody:
      'Client rounds bullet motion with 32-bit Math.fround() and slight downward drift while the Server uses 64-bit math. Shots curve off course permanently, breaking same-tick sync (Red).',
  },
  {
    key: 'rng',
    label: 'Unseeded RNG (Red)',
    shortTag: 'RED • RNG DESYNC',
    severity: 'red',
    description: 'Uses Math.random() on Client so weapon spread diverges every shot.',
    activeCalloutTitle: 'Unseeded RNG Active — Why the Timeline Turned Red',
    activeCalloutBody:
      'Client switched from the shared Mulberry32 seed to unseeded Math.random(). Every shot picks a mismatched spread angle and leaves rngState out of sync (Red).',
  },
  {
    key: 'order',
    label: 'Wrong Order (Red)',
    shortTag: 'RED • ORDER BUG',
    severity: 'red',
    description: 'Checks collisions before moving bullets so hits register a tick off.',
    activeCalloutTitle: 'Wrong Order Active — Why the Timeline Turned Red',
    activeCalloutBody:
      'Client checks bullet collisions BEFORE moving bullets while the Server moves bullets first. Shots stay Green in flight, then turn Red at the exact tick of target impact.',
  },
]);

export function computeChaosLevel(hazards: ChaosHazards): ChaosLevelInfo {
  const activeKeys = (['lag', 'float', 'rng', 'order'] as const).filter(
    (k) => hazards[k],
  );
  const activeCount = activeKeys.length as 0 | 1 | 2 | 3 | 4;
  const hasRed = hazards.float || hazards.rng || hazards.order;

  if (activeCount === 0) {
    return {
      activeCount: 0,
      percent: 0,
      level: 0,
      label: 'LEVEL 0 • LOCKSTEP NOMINAL',
      severity: 'green',
    };
  }

  if (!hasRed) {
    return {
      activeCount: 1,
      percent: 25,
      level: 1,
      label: 'LEVEL 1 • LATENCY JITTER',
      severity: 'yellow',
    };
  }

  if (activeCount === 1) {
    return {
      activeCount: 1,
      percent: 25,
      level: 1,
      label: 'LEVEL 1 • DETERMINISM FAULT',
      severity: 'red',
    };
  }

  if (activeCount === 2) {
    return {
      activeCount: 2,
      percent: 50,
      level: 2,
      label: 'LEVEL 2 • TIMELINE FRACTURE',
      severity: 'red',
    };
  }

  if (activeCount === 3) {
    return {
      activeCount: 3,
      percent: 75,
      level: 3,
      label: 'LEVEL 3 • SEVERE DESYNC',
      severity: 'red',
    };
  }

  return {
    activeCount: 4,
    percent: 100,
    level: 4,
    label: 'LEVEL 4 • TOTAL NETCODE MELTDOWN',
    severity: 'red',
  };
}

export function buildChaosCallout(
  toggledKey: ChaosHazardKey,
  nowEnabled: boolean,
  nextHazards: ChaosHazards,
): ChaosCallout {
  const cfg = CHAOS_HAZARD_CONFIGS.find((c) => c.key === toggledKey)!;

  if (nowEnabled) {
    return {
      hazardKey: toggledKey,
      severity: cfg.severity,
      title: cfg.activeCalloutTitle,
      message: cfg.activeCalloutBody,
    };
  }

  // Toggled OFF: if another hazard is still active, explain the highest-priority remaining hazard
  const remainingRed = (['float', 'rng', 'order'] as const).find(
    (k) => nextHazards[k],
  );
  if (remainingRed) {
    const remCfg = CHAOS_HAZARD_CONFIGS.find((c) => c.key === remainingRed)!;
    return {
      hazardKey: remainingRed,
      severity: 'red',
      title: remCfg.activeCalloutTitle,
      message: remCfg.activeCalloutBody,
    };
  }

  if (nextHazards.lag) {
    const lagCfg = CHAOS_HAZARD_CONFIGS[0];
    return {
      hazardKey: 'lag',
      severity: 'yellow',
      title: lagCfg.activeCalloutTitle,
      message: lagCfg.activeCalloutBody,
    };
  }

  return {
    hazardKey: 'clear',
    severity: 'green',
    title: '✓ All Chaos Injectors OFF — Deterministic Sync Restored',
    message:
      'New simulation steps use identical fixed-timestep math and shared Mulberry32 seeds. Click Reset Arena to clear prior drift back to 100% Green!',
  };
}

export interface ChaosTickSnapshot {
  tick: number;
  serverState: SimState;
  clientState: SimState;
  classification: TickClassification;
}

export interface ChaosSession {
  readonly serverStore: CheckpointStore;
  readonly clientStore: CheckpointStore;
  getHazards: () => ChaosHazards;
  setHazards: (next: ChaosHazards) => void;
  toggleHazard: (key: ChaosHazardKey) => {
    hazards: ChaosHazards;
    callout: ChaosCallout;
  };
  step: (userInput: InputFrame) => ChaosTickSnapshot;
  resetArena: (seed?: number) => ChaosTickSnapshot;
  getLatestTick: () => number;
  getConfirmedServerTick: () => number;
  getTimelineClassifications: () => TickClassification[];
  getSnapshotAtTick: (tick: number) => ChaosTickSnapshot;
}

/**
 * Stateful deterministic netcode sandbox session driving Chaos Sandbox (`PRD 3.3`).
 * Maintains paired Authoritative Server and Predicted Client `CheckpointStore` buffers,
 * simulating self-healing Yellow lag windows and Red math/RNG/order faults in real time.
 */
export function createChaosSession(
  initialSeed: number = DEFAULT_INITIAL_SEED,
  maxFrames: number = DEFAULT_CHAOS_BUFFER_FRAMES,
): ChaosSession {
  const serverStore = createCheckpointStore(maxFrames);
  const clientStore = createCheckpointStore(maxFrames);

  let hazards: ChaosHazards = { ...DEFAULT_CHAOS_HAZARDS };
  let serverHead = createInitialState(initialSeed);
  let clientHead = createInitialState(initialSeed);
  let pendingAutoTracerShot = false;

  serverStore.record(serverHead);
  clientStore.record(clientHead);

  const getConfirmedServerTick = (): number => {
    const latestTick = serverHead.tick;
    if (!hazards.lag) {
      return latestTick;
    }
    return Math.max(0, latestTick - CHAOS_LAG_DELAY_TICKS);
  };

  const getBugFlags = (): BugFlags => ({
    float: hazards.float,
    rng: hazards.rng,
    order: hazards.order,
  });

  const getTimelineClassifications = (): TickClassification[] => {
    return classifyCheckpointStores(serverStore, clientStore, {
      confirmedServerTick: getConfirmedServerTick(),
    });
  };

  const getSnapshotAtTick = (targetTick: number): ChaosTickSnapshot => {
    const sFrame =
      serverStore.getFrame(targetTick) ??
      serverStore.frames[serverStore.frames.length - 1];
    const cFrame =
      clientStore.getFrame(targetTick) ??
      clientStore.frames[clientStore.frames.length - 1];

    const resolvedTick = cFrame ? cFrame.tick : 0;
    const sState = sFrame ? sFrame.state : serverHead;
    const cState = cFrame ? cFrame.state : clientHead;
    const isLagUnconfirmed = resolvedTick > getConfirmedServerTick();

    return {
      tick: resolvedTick,
      serverState: sState,
      clientState: cState,
      classification: classifyTick(sState, cState, isLagUnconfirmed),
    };
  };

  const step = (userInput: InputFrame): ChaosTickSnapshot => {
    const effectiveInput: InputFrame = pendingAutoTracerShot
      ? { ...userInput, shoot: true }
      : userInput;

    // Only consume the diagnostic tracer shot once p1 is off shoot cooldown so a projectile actually spawns
    if (pendingAutoTracerShot && serverHead.p1.cooldown <= 0) {
      pendingAutoTracerShot = false;
    }

    serverHead = stepSimulation(serverHead, effectiveInput, {});
    clientHead = stepSimulation(clientHead, effectiveInput, getBugFlags());

    serverStore.record(serverHead, effectiveInput);
    clientStore.record(clientHead, effectiveInput);

    return getSnapshotAtTick(serverHead.tick);
  };

  const setHazards = (next: ChaosHazards): void => {
    const enabledNewRed =
      (!hazards.float && next.float) ||
      (!hazards.rng && next.rng) ||
      (!hazards.order && next.order);
    hazards = { ...next };
    if (enabledNewRed) {
      pendingAutoTracerShot = true;
    } else if (!next.float && !next.rng && !next.order) {
      pendingAutoTracerShot = false;
    }
  };

  const toggleHazard = (
    key: ChaosHazardKey,
  ): { hazards: ChaosHazards; callout: ChaosCallout } => {
    const nowEnabled = !hazards[key];
    const next: ChaosHazards = {
      ...hazards,
      [key]: nowEnabled,
    };
    setHazards(next);
    const callout = buildChaosCallout(key, nowEnabled, next);
    return { hazards: next, callout };
  };

  const resetArena = (seed: number = initialSeed): ChaosTickSnapshot => {
    serverStore.clear();
    clientStore.clear();
    serverHead = createInitialState(seed);
    clientHead = createInitialState(seed);
    pendingAutoTracerShot = hazards.float || hazards.rng || hazards.order;
    serverStore.record(serverHead);
    clientStore.record(clientHead);
    return getSnapshotAtTick(0);
  };

  return {
    serverStore,
    clientStore,
    getHazards: () => ({ ...hazards }),
    setHazards,
    toggleHazard,
    step,
    resetArena,
    getLatestTick: () => serverHead.tick,
    getConfirmedServerTick,
    getTimelineClassifications,
    getSnapshotAtTick,
  };
}
