import {
  SKY_SPRINT_CONSTANTS,
  type SkyObstacle,
  type SkyOrb,
  type SkyRunnerState,
  type SkySprintState,
} from '../engine/skySprint';
import type { TickClassification } from '../types/simulation';

export interface ArcPoint {
  x: number;
  y: number;
}

export interface SkySprintRenderOptions {
  serverState: SkySprintState;
  clientState: SkySprintState;
  classification: TickClassification;
  backdropImage?: HTMLImageElement | null;
  splitView: boolean;
  showServerGhost: boolean;
  labelLeft?: string;
  labelRight?: string;
  serverArc?: readonly ArcPoint[];
  clientArc?: readonly ArcPoint[];
  desyncCallout?: string | null;
}

function drawParallaxBackdrop(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null | undefined,
  scrollX: number,
  w: number,
  h: number,
) {
  ctx.fillStyle = '#0A1424';
  ctx.fillRect(0, 0, w, h);

  if (img && img.complete && img.naturalWidth > 0) {
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const drawY = (h - drawH) * 0.45;
    const offset = ((scrollX * 0.16) % drawW + drawW) % drawW;

    // Seamless mirrored tile scrolling
    const tileIndex = Math.floor((scrollX * 0.16) / drawW);
    for (let i = -1; i <= 1; i += 1) {
      const tx = -offset + i * drawW;
      if (tx + drawW < 0 || tx > w) continue;
      ctx.save();
      const flip = ((tileIndex + i) % 2 + 2) % 2 === 1;
      if (flip) {
        ctx.translate(tx + drawW, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(img, 0, drawY, drawW, drawH);
      } else {
        ctx.drawImage(img, tx, drawY, drawW, drawH);
      }
      ctx.restore();
    }
  }

  // Subtle blue-hour atmospheric scrim so glowing runner, lasers, and orbs pop clearly
  const tint = ctx.createLinearGradient(0, 0, 0, h);
  tint.addColorStop(0, 'rgba(10, 20, 36, 0.24)');
  tint.addColorStop(0.65, 'rgba(10, 20, 36, 0.18)');
  tint.addColorStop(1, 'rgba(10, 20, 36, 0.62)');
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, w, h);
}

function drawWetStoneTrack(
  ctx: CanvasRenderingContext2D,
  scrollX: number,
  w: number,
  h: number,
) {
  const gy = SKY_SPRINT_CONSTANTS.GROUND_Y;

  const groundGrad = ctx.createLinearGradient(0, gy, 0, h);
  groundGrad.addColorStop(0, 'rgba(14, 28, 50, 0.92)');
  groundGrad.addColorStop(1, 'rgba(6, 13, 25, 0.98)');
  ctx.fillStyle = groundGrad;
  ctx.fillRect(0, gy, w, h - gy);

  ctx.strokeStyle = 'rgba(128, 184, 216, 0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, gy);
  ctx.lineTo(w, gy);
  ctx.stroke();

  const stride = 82;
  const shift = ((scrollX % stride) + stride) % stride;
  ctx.strokeStyle = 'rgba(128, 184, 216, 0.15)';
  ctx.lineWidth = 1.5;
  for (let x = -shift; x < w + stride; x += stride) {
    ctx.beginPath();
    ctx.moveTo(x, gy + 1);
    ctx.lineTo(x - 32, h);
    ctx.stroke();

    ctx.fillStyle = 'rgba(242, 194, 123, 0.2)';
    ctx.fillRect(x, gy + 2, 20, 2);
  }
}

function drawSingleLaserBeam(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  isHit: boolean,
  ghost: boolean,
) {
  const gy = SKY_SPRINT_CONSTANTS.GROUND_Y;

  // Outer crimson aura
  const glow = ctx.createLinearGradient(x - 12, 0, x + w + 12, 0);
  glow.addColorStop(0, 'rgba(229, 111, 118, 0)');
  glow.addColorStop(0.5, 'rgba(229, 111, 118, 0.4)');
  glow.addColorStop(1, 'rgba(229, 111, 118, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 12, y, w + 24, h);

  // Main pillar body
  ctx.fillStyle = isHit ? '#7FA3C8' : '#E55C69';
  ctx.fillRect(x + 2, y, Math.max(4, w - 4), h);

  // Hot luminous core
  ctx.fillStyle = '#FFF0F2';
  ctx.fillRect(x + w * 0.5 - 1.5, y + 4, 3, Math.max(0, h - 8));

  // Grounded stone emitter pedestal anchored cleanly onto wet-stone track
  ctx.fillStyle = '#192B47';
  ctx.fillRect(x - 5, gy - 6, w + 10, 8);
  ctx.strokeStyle = 'rgba(128, 184, 216, 0.5)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x - 5, gy - 6, w + 10, 8);

  // Top emitter cap with tiny warning dot
  ctx.fillStyle = '#243B5E';
  ctx.fillRect(x - 3, y - 5, w + 6, 7);
  ctx.fillStyle = isHit ? '#7FA3C8' : '#FF8E99';
  ctx.fillRect(x + w * 0.5 - 2, y - 3, 4, 3);

  // Crisp wet-stone ground reflection
  if (!ghost) {
    const refGrad = ctx.createLinearGradient(0, gy + 2, 0, gy + 48);
    refGrad.addColorStop(0, 'rgba(229, 92, 105, 0.34)');
    refGrad.addColorStop(1, 'rgba(229, 92, 105, 0)');
    ctx.fillStyle = refGrad;
    ctx.fillRect(x - 6, gy + 2, w + 12, 46);
  }
}

function drawObstacle(ctx: CanvasRenderingContext2D, o: SkyObstacle, ghost = false) {
  ctx.save();
  ctx.globalAlpha = ghost ? 0.25 : 1;

  // All obstacle kinds render as crisp, grounded Crimson Laser Pillars anchored to GROUND_Y
  const gy = SKY_SPRINT_CONSTANTS.GROUND_Y;
  const anchoredH = Math.max(24, gy - o.y);

  if (o.kind === 'crystal_high' && o.w >= 30) {
    // Dual-Beam Grounded Laser Gate with horizontal plasma bridge at top
    drawSingleLaserBeam(ctx, o.x, o.y, 12, anchoredH, o.hit, ghost);
    drawSingleLaserBeam(ctx, o.x + o.w - 12, o.y, 12, anchoredH, o.hit, ghost);

    ctx.fillStyle = o.hit ? '#7FA3C8' : '#E55C69';
    ctx.fillRect(o.x + 8, o.y + 4, o.w - 16, 4);
    ctx.fillStyle = '#FFF0F2';
    ctx.fillRect(o.x + 8, o.y + 5, o.w - 16, 1.5);
  } else {
    drawSingleLaserBeam(ctx, o.x, o.y, o.w, anchoredH, o.hit, ghost);
  }

  ctx.restore();
}

function drawOrb(ctx: CanvasRenderingContext2D, orb: SkyOrb, tick: number) {
  if (orb.collected) return;
  const bob = Math.sin(tick * 0.12 + orb.id) * 3.5;
  const cy = orb.y + bob;

  ctx.save();
  const rad = ctx.createRadialGradient(orb.x, cy, 2, orb.x, cy, 22);
  rad.addColorStop(0, 'rgba(242, 194, 123, 0.96)');
  rad.addColorStop(0.5, 'rgba(242, 194, 123, 0.34)');
  rad.addColorStop(1, 'rgba(242, 194, 123, 0)');
  ctx.fillStyle = rad;
  ctx.beginPath();
  ctx.arc(orb.x, cy, 22, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFF0C2';
  ctx.strokeStyle = '#F2C27B';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(orb.x, cy, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawJumpArcTrail(
  ctx: CanvasRenderingContext2D,
  arc: readonly ArcPoint[] | undefined,
  color: string,
  dashed: boolean,
  lineWidth = 2.6,
) {
  if (!arc || arc.length < 2) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dashed) {
    ctx.setLineDash([6, 6]);
  }
  ctx.beginPath();
  ctx.moveTo(arc[0].x, arc[0].y);
  for (let i = 1; i < arc.length; i += 1) {
    ctx.lineTo(arc[i].x, arc[i].y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Bright breadcrumb dots along the trajectory
  for (let i = 0; i < arc.length; i += 4) {
    const p = arc[i];
    const alpha = 0.25 + (i / arc.length) * 0.7;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawImpactSparks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tick: number,
) {
  ctx.save();
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2 + tick * 0.08;
    const dist = 16 + (i % 3) * 10;
    const sx = x + Math.cos(angle) * dist;
    const sy = y + Math.sin(angle) * dist;
    ctx.strokeStyle = i % 2 === 0 ? '#FF8E99' : '#E55C69';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(angle) * 8, y + Math.sin(angle) * 8);
    ctx.lineTo(sx, sy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawRunner(
  ctx: CanvasRenderingContext2D,
  runner: SkyRunnerState,
  tick: number,
  isGhost: boolean,
) {
  const gy = SKY_SPRINT_CONSTANTS.GROUND_Y;
  const r = SKY_SPRINT_CONSTANTS.PLAYER_RADIUS;

  ctx.save();

  if (!isGhost && runner.invulnTicks > 0 && runner.dashTicks <= 0 && Math.floor(tick / 4) % 2 === 0) {
    ctx.globalAlpha = 0.65;
  } else if (isGhost) {
    ctx.globalAlpha = 0.44;
  }

  // Ground reflection
  const distFromGround = Math.max(0, gy - (runner.y + r));
  const refAlpha = Math.max(0.06, (isGhost ? 0.14 : 0.28) - distFromGround * 0.0016);
  ctx.fillStyle = isGhost
    ? `rgba(128, 184, 216, ${refAlpha})`
    : `rgba(101, 224, 240, ${refAlpha})`;
  ctx.beginPath();
  ctx.ellipse(runner.x, gy + 10, r * (1.05 - Math.min(0.45, distFromGround * 0.002)), 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Mid-air Double-Jump Ring Ripple
  if (!isGhost && runner.jumpRippleTicks > 0) {
    const progress = 1 - runner.jumpRippleTicks / 18;
    ctx.save();
    ctx.strokeStyle = `rgba(101, 224, 240, ${0.85 * (1 - progress)})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(runner.x, runner.jumpRippleY, 12 + progress * 28, 5 + progress * 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Footstep sparks when grounded
  if (!isGhost && runner.grounded && runner.alive) {
    for (let s = 0; s < 3; s += 1) {
      const phase = ((tick * 0.9 + s * 7) % 16) / 16;
      const sx = runner.x - 10 - phase * 26;
      const sy = gy - 2 - Math.sin(phase * Math.PI) * (5 + s * 2);
      ctx.fillStyle = `rgba(101, 224, 240, ${(1 - phase) * 0.8})`;
      ctx.fillRect(sx, sy, 3.5, 2);
    }
  }

  // Aether Dash afterimage trail
  if (runner.dashTicks > 0) {
    for (let i = 1; i <= 3; i += 1) {
      ctx.save();
      ctx.translate(runner.x - i * 16, runner.y);
      ctx.globalAlpha = (isGhost ? 0.14 : 0.34) / i;
      ctx.fillStyle = isGhost ? '#7FA3C8' : '#65E0F0';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.72);
      ctx.lineTo(r * 1.25, 0);
      ctx.lineTo(0, r * 0.72);
      ctx.lineTo(-r * 1.1, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // 10-segment flowing golden ribbon scarf
  const segments = 10;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = isGhost ? 'rgba(127, 163, 200, 0.7)' : '#F2C27B';
  for (let i = 0; i < segments; i += 1) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const x0 = runner.x - 4 - t0 * 64;
    const y0 =
      runner.y -
      2 +
      Math.sin(tick * 0.28 - t0 * 5.2) * (4 + t0 * 7) -
      runner.vy * t0 * 1.4;
    const x1 = runner.x - 4 - t1 * 64;
    const y1 =
      runner.y -
      2 +
      Math.sin(tick * 0.28 - t1 * 5.2) * (4 + t1 * 7) -
      runner.vy * t1 * 1.4;
    ctx.lineWidth = Math.max(1.4, (1 - t0) * (isGhost ? 4 : 6.5));
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  ctx.restore();

  // Cel-shaded Aether Diamond / Spirit Runner
  ctx.save();
  ctx.translate(runner.x, runner.y);
  ctx.scale(runner.squashX, runner.squashY);
  const tilt = Math.max(-0.28, Math.min(0.28, runner.vy * 0.025));
  ctx.rotate(tilt);

  if (!isGhost) {
    const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, r * 2.1);
    halo.addColorStop(
      0,
      runner.hitFlash > 0 || !runner.alive
        ? 'rgba(229, 92, 105, 0.85)'
        : 'rgba(101, 224, 240, 0.58)',
    );
    halo.addColorStop(1, 'rgba(101, 224, 240, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.1, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = isGhost
    ? '#5C8FC2'
    : runner.hitFlash > 0 || !runner.alive
      ? '#E55C69'
      : runner.dashTicks > 0
        ? '#B8FAFF'
        : '#5CD8EC';
  ctx.strokeStyle = isGhost ? '#9EC5EB' : '#E8F9FF';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.15);
  ctx.lineTo(r * 0.96, 0);
  ctx.lineTo(0, r * 1.05);
  ctx.lineTo(-r * 0.88, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isGhost ? 'rgba(210, 232, 255, 0.25)' : 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.05);
  ctx.lineTo(r * 0.82, 0);
  ctx.lineTo(0, 0);
  ctx.lineTo(-r * 0.2, -r * 0.1);
  ctx.closePath();
  ctx.fill();

  if (!isGhost) {
    ctx.fillStyle = '#0A1424';
    ctx.fillRect(2, -3, 6, 3);
    ctx.fillStyle = '#F2C27B';
    ctx.fillRect(4, -2.5, 3, 2);
  }

  ctx.restore();

  // Crisp red impact sparks on collision/death
  if (!isGhost && (runner.hitFlash > 0 || !runner.alive)) {
    drawImpactSparks(ctx, runner.x, runner.y, tick);
  }

  ctx.restore();
}

function drawCalloutPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
) {
  ctx.save();
  ctx.font = 'bold 12px "JetBrains Mono", monospace';
  const tw = Math.ceil(ctx.measureText(text).width);
  const pw = tw + 20;
  const ph = 26;
  const px = Math.max(12, Math.min(SKY_SPRINT_CONSTANTS.WIDTH - pw - 12, cx - pw * 0.5));
  const py = Math.max(12, y - ph);

  ctx.fillStyle = 'rgba(46, 11, 18, 0.92)';
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = '#E56F76';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(px, py, pw, ph);

  ctx.fillStyle = '#FFE4E6';
  ctx.fillText(text, px + 10, py + 17);
  ctx.restore();
}

function drawSingleScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  primary: SkySprintState,
  ghostState: SkySprintState | null,
  status: TickClassification['status'],
  img: HTMLImageElement | null | undefined,
  primaryArc?: readonly ArcPoint[],
  ghostArc?: readonly ArcPoint[],
  callout?: string | null,
) {
  ctx.save();
  drawParallaxBackdrop(ctx, img, primary.scrollX, w, h);
  drawWetStoneTrack(ctx, primary.scrollX, w, h);

  if (ghostState && status === 'red') {
    for (let i = 0; i < ghostState.obstacles.length; i += 1) {
      drawObstacle(ctx, ghostState.obstacles[i], true);
    }
  }

  for (let i = 0; i < primary.obstacles.length; i += 1) {
    drawObstacle(ctx, primary.obstacles[i], false);
  }
  for (let i = 0; i < primary.orbs.length; i += 1) {
    drawOrb(ctx, primary.orbs[i], primary.tick);
  }

  // Draw crimson dotted Server ghost arc on Client view when desynced
  if (ghostArc && status === 'red') {
    drawJumpArcTrail(ctx, ghostArc, 'rgba(229, 92, 105, 0.9)', true, 2.8);
  }

  // Draw bright dotted jump-arc trail behind the active runner
  if (primaryArc && primaryArc.length > 1) {
    const arcColor =
      primary.runner.alive ? 'rgba(92, 216, 236, 0.88)' : 'rgba(229, 92, 105, 0.85)';
    drawJumpArcTrail(ctx, primaryArc, arcColor, true, 2.6);
  }

  if (ghostState) {
    drawRunner(ctx, ghostState.runner, ghostState.tick, true);

    if (status === 'red') {
      ctx.save();
      ctx.strokeStyle = '#E56F76';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(ghostState.runner.x, ghostState.runner.y);
      ctx.lineTo(primary.runner.x, primary.runner.y);
      ctx.stroke();
      ctx.setLineDash([]);

      const pulse = 24 + Math.sin(primary.tick * 0.35) * 4;
      ctx.beginPath();
      ctx.arc(primary.runner.x, primary.runner.y, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawRunner(ctx, primary.runner, primary.tick, false);

  if (callout) {
    drawCalloutPill(ctx, callout, primary.runner.x + 88, Math.min(primary.runner.y - 26, 210));
  }

  ctx.restore();
}

export function renderSkySprintCanvas(
  ctx: CanvasRenderingContext2D,
  options: SkySprintRenderOptions,
) {
  const { WIDTH, HEIGHT } = SKY_SPRINT_CONSTANTS;
  const {
    serverState,
    clientState,
    classification,
    backdropImage,
    splitView,
    showServerGhost,
    labelLeft = 'SERVER (TRUTH)',
    labelRight = 'CLIENT (YOU)',
    serverArc,
    clientArc,
    desyncCallout,
  } = options;

  ctx.clearRect(0, 0, WIDTH, HEIGHT);

  if (!splitView) {
    drawSingleScene(
      ctx,
      WIDTH,
      HEIGHT,
      clientState,
      showServerGhost ? serverState : null,
      classification.status,
      backdropImage,
      clientArc,
      classification.status === 'red' ? serverArc : undefined,
      classification.status === 'red' ? desyncCallout : null,
    );
    return;
  }

  // Undistorted stacked Split View with full horizontal sightline
  const halfH = HEIGHT * 0.5;
  const s = 0.72;
  const cropW = WIDTH / s;
  const offsetY = -104;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, WIDTH, halfH);
  ctx.clip();
  ctx.scale(s, s);
  ctx.translate(0, offsetY);
  drawSingleScene(
    ctx,
    cropW,
    HEIGHT,
    serverState,
    null,
    'green',
    backdropImage,
    serverArc,
    undefined,
    !serverState.runner.alive || serverState.runner.hitFlash > 0
      ? 'SERVER HIT!'
      : null,
  );
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, halfH, WIDTH, halfH);
  ctx.clip();
  ctx.translate(0, halfH);
  ctx.scale(s, s);
  ctx.translate(0, offsetY);
  drawSingleScene(
    ctx,
    cropW,
    HEIGHT,
    clientState,
    null,
    classification.status,
    backdropImage,
    clientArc,
    classification.status === 'red' ? serverArc : undefined,
    classification.status === 'red' ? desyncCallout : null,
  );
  ctx.restore();

  // Crisp undistorted lane labels in bottom-left safe zone
  ctx.save();
  ctx.font = 'bold 11px "JetBrains Mono", monospace';
  const leftW = Math.max(128, Math.ceil(ctx.measureText(labelLeft).width) + 18);
  const rightW = Math.max(128, Math.ceil(ctx.measureText(labelRight).width) + 18);

  ctx.fillStyle = 'rgba(10, 20, 36, 0.88)';
  ctx.fillRect(14, halfH - 32, leftW, 20);
  ctx.fillStyle = '#65C99A';
  ctx.fillText(labelLeft, 23, halfH - 18);

  ctx.fillStyle = 'rgba(10, 20, 36, 0.88)';
  ctx.fillRect(14, HEIGHT - 34, rightW, 20);
  ctx.fillStyle = classification.status === 'red' ? '#E56F76' : '#F2C27B';
  ctx.fillText(labelRight, 23, HEIGHT - 20);
  ctx.restore();

  ctx.strokeStyle =
    classification.status === 'red' ? '#E56F76' : 'rgba(232, 238, 247, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, halfH);
  ctx.lineTo(WIDTH, halfH);
  ctx.stroke();
}
