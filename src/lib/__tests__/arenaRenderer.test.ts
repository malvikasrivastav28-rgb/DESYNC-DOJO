import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INITIAL_SEED,
  EMPTY_INPUT,
  classifyTick,
  cloneSimState,
  createInitialState,
  stepSimulation,
} from '../../engine';
import {
  detectDivergedEntities,
  renderArenaCanvas,
} from '../arenaRenderer';

interface RecordedDrawOp {
  op:
    | 'fillRect'
    | 'strokeRect'
    | 'arc'
    | 'fillText'
    | 'stroke'
    | 'fill';
  strokeStyle: string;
  fillStyle: string;
  shadowBlur: number;
  shadowColor: string;
  globalAlpha: number;
  text?: string;
  radius?: number;
}

function createMockCanvasContext() {
  const ops: RecordedDrawOp[] = [];

  interface StateFrame {
    strokeStyle: string;
    fillStyle: string;
    shadowBlur: number;
    shadowColor: string;
    globalAlpha: number;
    lineWidth: number;
    font: string;
    textBaseline: CanvasTextBaseline;
  }

  const stack: StateFrame[] = [];
  let current: StateFrame = {
    strokeStyle: '#000000',
    fillStyle: '#000000',
    shadowBlur: 0,
    shadowColor: 'transparent',
    globalAlpha: 1,
    lineWidth: 1,
    font: '10px sans-serif',
    textBaseline: 'alphabetic',
  };

  let lastArcRadius: number | undefined;

  const record = (op: RecordedDrawOp['op'], extra: Partial<RecordedDrawOp> = {}) => {
    ops.push({
      op,
      strokeStyle: String(current.strokeStyle),
      fillStyle: String(current.fillStyle),
      shadowBlur: current.shadowBlur,
      shadowColor: current.shadowColor,
      globalAlpha: current.globalAlpha,
      ...extra,
    });
  };

  const ctx = {
    get strokeStyle() {
      return current.strokeStyle;
    },
    set strokeStyle(v: string) {
      current.strokeStyle = v;
    },
    get fillStyle() {
      return current.fillStyle;
    },
    set fillStyle(v: string) {
      current.fillStyle = v;
    },
    get shadowBlur() {
      return current.shadowBlur;
    },
    set shadowBlur(v: number) {
      current.shadowBlur = v;
    },
    get shadowColor() {
      return current.shadowColor;
    },
    set shadowColor(v: string) {
      current.shadowColor = v;
    },
    get globalAlpha() {
      return current.globalAlpha;
    },
    set globalAlpha(v: number) {
      current.globalAlpha = v;
    },
    get lineWidth() {
      return current.lineWidth;
    },
    set lineWidth(v: number) {
      current.lineWidth = v;
    },
    get font() {
      return current.font;
    },
    set font(v: string) {
      current.font = v;
    },
    get textBaseline() {
      return current.textBaseline;
    },
    set textBaseline(v: CanvasTextBaseline) {
      current.textBaseline = v;
    },
    save() {
      stack.push({ ...current });
    },
    restore() {
      const popped = stack.pop();
      if (popped) current = popped;
    },
    setTransform() {},
    beginPath() {
      lastArcRadius = undefined;
    },
    moveTo() {},
    lineTo() {},
    setLineDash() {},
    arc(_x: number, _y: number, radius: number) {
      lastArcRadius = radius;
      record('arc', { radius });
    },
    stroke() {
      record('stroke', { radius: lastArcRadius });
    },
    fill() {
      record('fill', { radius: lastArcRadius });
    },
    fillRect() {
      record('fillRect');
    },
    strokeRect() {
      record('strokeRect');
    },
    fillText(text: string) {
      record('fillText', { text });
    },
  } as unknown as CanvasRenderingContext2D;

  return { ctx, ops };
}

describe('PRD 2.1 — Arena 2D Renderer & Diverged Entity Highlighting', () => {
  it('identifies diverged entities on Red ticks and suppresses Red markers during Green or Yellow ticks', () => {
    let server = createInitialState(DEFAULT_INITIAL_SEED);
    let client = createInitialState(DEFAULT_INITIAL_SEED);

    // Green sync tick
    server = stepSimulation(server, { ...EMPTY_INPUT, shoot: true, right: true }, {});
    client = stepSimulation(client, { ...EMPTY_INPUT, shoot: true, right: true }, {});
    expect(detectDivergedEntities(server, client).hasAnyDivergence).toBe(false);

    // Advance with float bug -> Red tick on bullets[0]
    for (let i = 0; i < 4; i += 1) {
      server = stepSimulation(server, EMPTY_INPUT, {});
      client = stepSimulation(client, EMPTY_INPUT, { float: true });
    }

    const yellowLagClass = classifyTick(server, client, true);
    expect(yellowLagClass.status).toBe('yellow');
    expect(detectDivergedEntities(server, client, yellowLagClass).hasAnyDivergence).toBe(
      false,
    );

    const redClass = classifyTick(server, client, false);
    expect(redClass.status).toBe('red');
    const diverged = detectDivergedEntities(server, client, redClass);
    expect(diverged.hasAnyDivergence).toBe(true);
    expect(diverged.clientBulletIndices.has(0)).toBe(true);
    expect(diverged.p1).toBe(false);
  });

  it('renders Gamified Arcade visuals with neon glow, 30% Ghost Overlay, hit sparks, and pulsing red target lock', () => {
    let server = createInitialState(0x12345678);
    let client = createInitialState(0x12345678);

    server = stepSimulation(server, { ...EMPTY_INPUT, shoot: true, right: true }, {});
    client = stepSimulation(client, { ...EMPTY_INPUT, shoot: true, right: true }, { float: true });
    for (let i = 0; i < 5; i += 1) {
      server = stepSimulation(server, { ...EMPTY_INPUT, right: true }, {});
      client = stepSimulation(client, { ...EMPTY_INPUT, right: true }, { float: true });
    }
    // Trigger target bot hit-spark cooldown state
    client = cloneSimState(client);
    client.p2.cooldown = 7;

    const diverged = detectDivergedEntities(server, client);
    expect(diverged.hasAnyDivergence).toBe(true);

    const frameA = createMockCanvasContext();
    renderArenaCanvas(frameA.ctx, {
      role: 'client',
      state: client,
      serverState: server,
      diverged,
      isProMode: false,
      showGhostOverlay: true,
      animTimeMs: 0,
    });

    // 1. Neon glow active (`shadowBlur > 0`)
    expect(frameA.ops.some((o) => o.shadowBlur > 0)).toBe(true);

    // 2. Ghost Overlay rendered at 30% opacity (`globalAlpha === 0.3`)
    expect(frameA.ops.some((o) => Math.abs(o.globalAlpha - 0.3) < 1e-6)).toBe(true);

    // 3. Hit-spark particles rendered (`shadowColor === '#f472b6'`)
    expect(frameA.ops.some((o) => o.shadowColor === '#f472b6')).toBe(true);

    // 4. Pulsing neon-red target lock drawn around diverged bullet (`strokeStyle === '#ff2a5f'`)
    const lockOpA = frameA.ops.find(
      (o) => o.op === 'arc' && o.strokeStyle === '#ff2a5f',
    );
    expect(lockOpA).toBeDefined();

    // Verify target-lock radius pulses across animation frames (`animTimeMs = 180`) + Ghost Overlay OFF check
    const frameB = createMockCanvasContext();
    renderArenaCanvas(frameB.ctx, {
      role: 'client',
      state: client,
      serverState: server,
      diverged,
      isProMode: false,
      showGhostOverlay: false,
      animTimeMs: 180,
    });

    expect(frameB.ops.some((o) => Math.abs(o.globalAlpha - 0.3) < 1e-6)).toBe(false);
    const lockOpB = frameB.ops.find(
      (o) => o.op === 'arc' && o.strokeStyle === '#ff2a5f',
    );
    expect(lockOpB).toBeDefined();
    expect(lockOpB!.radius).not.toBe(lockOpA!.radius);
  });

  it('instantly disables all glow/particles/trails in Pro Mode and draws crisp wireframes, (x, y) coords, and red bounding boxes', () => {
    let server = createInitialState(0x99887766);
    let client = createInitialState(0x99887766);

    server = stepSimulation(server, { ...EMPTY_INPUT, shoot: true, down: true }, {});
    client = stepSimulation(client, { ...EMPTY_INPUT, shoot: true, down: true }, { float: true });
    for (let i = 0; i < 4; i += 1) {
      server = stepSimulation(server, EMPTY_INPUT, {});
      client = stepSimulation(client, EMPTY_INPUT, { float: true });
    }
    // Even if p2.cooldown > 0 (which spawns sparks in Gamified mode), Pro Mode must emit ZERO particles/glow
    client.p2.cooldown = 6;
    client.p1.x += 5; // Also diverge p1 to verify player red bounding box

    const diverged = detectDivergedEntities(server, client);
    expect(diverged.p1).toBe(true);
    expect(diverged.clientBulletIndices.has(0)).toBe(true);

    const proServer = createMockCanvasContext();
    renderArenaCanvas(proServer.ctx, {
      role: 'server',
      state: server,
      isProMode: true,
    });

    const proClient = createMockCanvasContext();
    renderArenaCanvas(proClient.ctx, {
      role: 'client',
      state: client,
      serverState: server,
      diverged,
      isProMode: true,
      showGhostOverlay: true,
    });

    // Acceptance Criterion 2: Zero glow, zero 30% ghost pass, zero particles on BOTH canvases in Pro Mode
    expect(proServer.ops.every((o) => o.shadowBlur === 0)).toBe(true);
    expect(proClient.ops.every((o) => o.shadowBlur === 0)).toBe(true);
    expect(proClient.ops.some((o) => Math.abs(o.globalAlpha - 0.3) < 1e-6)).toBe(false);
    expect(proClient.ops.some((o) => o.strokeStyle === '#ff2a5f')).toBe(false);

    // Exact (x, y) coordinate labels next to p1, p2, and bullets[0]
    const labels = proClient.ops
      .filter((o) => o.op === 'fillText')
      .map((o) => o.text ?? '');

    expect(labels.some((t) => t.startsWith('p1 ('))).toBe(true);
    expect(labels.some((t) => t.startsWith('p2 ('))).toBe(true);
    expect(labels.some((t) => t.startsWith('b0 ('))).toBe(true);

    // Acceptance Criterion 1: Clean red bounding boxes (`#ef4444` strokeRect) on diverged Client entities
    const redBoundingBoxes = proClient.ops.filter(
      (o) => o.op === 'strokeRect' && o.strokeStyle === '#ef4444',
    );
    expect(redBoundingBoxes.length).toBeGreaterThanOrEqual(2);
  });
});
