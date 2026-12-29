import {
  SIM_CONSTANTS,
  classifyTick,
  type BulletState,
  type EntityState,
  type FieldDiff,
  type SimState,
  type TickClassification,
} from '../engine';

export type ArenaPaneRole = 'server' | 'client';

export interface DivergedEntities {
  p1: boolean;
  p2: boolean;
  clientBulletIndices: Set<number>;
  missingServerBulletIndices: Set<number>;
  hasAnyDivergence: boolean;
}

export interface RenderArenaOptions {
  role: ArenaPaneRole;
  state: SimState;
  /** Authoritative server state (passed to Client canvas for Ghost Overlay & missing-bullet markers). */
  serverState?: SimState;
  /** Diverged entity flags (applied on Client canvas during Red desync ticks). */
  diverged?: DivergedEntities;
  /** True for Clean Wireframe Visuals (Pro Mode); false for Gamified Arcade Visuals (Dojo & Chaos). */
  isProMode: boolean;
  /** Enables 30%-opacity Server Ghost Overlay on Client canvas in Gamified modes. */
  showGhostOverlay?: boolean;
  /** Monotonic animation timestamp in ms for pulsing target-lock animation in Gamified modes. */
  animTimeMs?: number;
  /** Optional loaded painted/SVG anime background image (skipped in Pro Mode). */
  backgroundImage?: CanvasImageSource | null;
}

function parseBulletIndexFromPath(path: string): number | null {
  if (!path.startsWith('bullets[')) return null;
  const closeIdx = path.indexOf(']', 8);
  if (closeIdx === -1) return null;
  const parsed = Number.parseInt(path.slice(8, closeIdx), 10);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Maps PRD 1.3 same-tick classification diffs onto concrete arena entities (`p1`, `p2`, `bullets[i]`)
 * so Red ticks visually highlight every diverged entity on the Client canvas.
 */
export function detectDivergedEntities(
  serverState: SimState,
  clientState: SimState,
  classification?: TickClassification,
): DivergedEntities {
  const resolved = classification ?? classifyTick(serverState, clientState, false);

  const empty: DivergedEntities = {
    p1: false,
    p2: false,
    clientBulletIndices: new Set<number>(),
    missingServerBulletIndices: new Set<number>(),
    hasAnyDivergence: false,
  };

  // Same-Tick Rule: Only highlight Red true determinism breaks as desynced entities
  if (resolved.status !== 'red') {
    return empty;
  }

  let p1 = false;
  let p2 = false;
  const clientBulletIndices = new Set<number>();
  const missingServerBulletIndices = new Set<number>();

  const diffs: FieldDiff[] = resolved.diffs;
  for (let i = 0; i < diffs.length; i += 1) {
    const { path } = diffs[i];
    if (path === 'p1' || path.startsWith('p1.')) {
      p1 = true;
    } else if (path === 'p2' || path.startsWith('p2.')) {
      p2 = true;
    } else if (path.startsWith('bullets[')) {
      const idx = parseBulletIndexFromPath(path);
      if (idx !== null) {
        if (idx < clientState.bullets.length) {
          clientBulletIndices.add(idx);
        } else if (idx < serverState.bullets.length) {
          missingServerBulletIndices.add(idx);
        }
      }
    }
  }

  const hasAnyDivergence =
    p1 ||
    p2 ||
    clientBulletIndices.size > 0 ||
    missingServerBulletIndices.size > 0;

  return {
    p1,
    p2,
    clientBulletIndices,
    missingServerBulletIndices,
    hasAnyDivergence,
  };
}

// ============================================================================
// GAMIFIED ARCADE RENDERER (Dojo & Chaos Modes)
// ============================================================================

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  targetW: number,
  targetH: number,
): void {
  const source = img as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number };
  const iw = source.naturalWidth || source.width || targetW;
  const ih = source.naturalHeight || source.height || targetH;
  if (iw <= 0 || ih <= 0) {
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return;
  }
  const scale = Math.max(targetW / iw, targetH / ih);
  const drawW = iw * scale;
  const drawH = ih * scale;
  const dx = (targetW - drawW) / 2;
  const dy = (targetH - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

function drawGamifiedBackground(
  ctx: CanvasRenderingContext2D,
  backgroundImage?: CanvasImageSource | null,
  _animTimeMs: number = 0,
): void {
  const { ARENA_WIDTH: W, ARENA_HEIGHT: H } = SIM_CONSTANTS;

  ctx.save();
  ctx.shadowBlur = 0;

  // Solid night-navy base while real WebP art finishes loading (zero fake CSS/canvas scenery)
  ctx.fillStyle = '#0A1424';
  ctx.fillRect(0, 0, W, H);

  if (backgroundImage && typeof ctx.drawImage === 'function') {
    try {
      drawCoverImage(ctx, backgroundImage, W, H);
    } catch {
      // Keep clean night-navy base if image isn't decoded yet
    }
  }

  // Exact 28% dark-navy tint so bullets, hitboxes, Ghost Overlay & red rings pop clearly
  ctx.fillStyle = 'rgba(10, 20, 36, 0.28)';
  ctx.fillRect(0, 0, W, H);

  // Crisp subtle framing border
  ctx.strokeStyle = 'rgba(127, 163, 200, 0.28)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);

  // Subtle corner legend
  ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(232, 238, 247, 0.78)';
  ctx.fillText('P1 (YOU)', 8, 7);
  ctx.fillText('SENTINEL', W - 52, 7);

  ctx.restore();
}

function drawGroundReflections(
  ctx: CanvasRenderingContext2D,
  state: SimState,
): void {
  const { ARENA_HEIGHT: H } = SIM_CONSTANTS;
  const floorY = Math.round(H * 0.78);

  const drawReflectBlob = (x: number, y: number, r: number, color: string) => {
    const dist = Math.max(0, floorY - y);
    const alpha = Math.max(0.05, 0.24 - dist / 900);
    const ry = floorY + 8 + Math.min(34, dist * 0.18);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, ry, Math.max(2, r * 0.78), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawReflectBlob(state.p1.x, state.p1.y, SIM_CONSTANTS.PLAYER_RADIUS, '#7FA3C8');
  drawReflectBlob(state.p2.x, state.p2.y, SIM_CONSTANTS.BOT_RADIUS, '#9C8FD1');
  for (let i = 0; i < state.bullets.length; i += 1) {
    drawReflectBlob(state.bullets[i].x, state.bullets[i].y, SIM_CONSTANTS.BULLET_RADIUS, '#F2C27B');
  }
}

function drawGamifiedMotionTrail(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  vx: number,
  vy: number,
  radius: number,
  rgbColor: string,
  segments: number,
): void {
  const speedSq = vx * vx + vy * vy;
  if (speedSq < 0.01) return;

  ctx.save();
  ctx.shadowBlur = 0;
  for (let step = segments; step >= 1; step -= 1) {
    const trailX = x - vx * step * 0.55;
    const trailY = y - vy * step * 0.55;
    const ratio = 1 - step / (segments + 1);
    const alpha = (0.32 * ratio).toFixed(3);
    ctx.fillStyle = `rgba(${rgbColor}, ${alpha})`;
    ctx.beginPath();
    ctx.arc(trailX, trailY, Math.max(1.2, radius * ratio * 0.85), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawGamifiedHitParticles(
  ctx: CanvasRenderingContext2D,
  p1: EntityState,
  p2: EntityState,
  tick: number,
): void {
  // Target bot hit-spark burst driven deterministically by `p2.cooldown`
  if (p2.cooldown > 0) {
    const maxCd =
      p2.hp <= 0 ? SIM_CONSTANTS.BOT_RESPAWN_COOLDOWN : SIM_CONSTANTS.BOT_HIT_COOLDOWN;
    const elapsed = Math.max(1, maxCd - p2.cooldown + 1);
    if (elapsed <= 10) {
      const progress = elapsed / 10;
      const sparkCount = 8;
      ctx.save();
      ctx.shadowColor = '#f472b6';
      ctx.shadowBlur = 8;
      for (let i = 0; i < sparkCount; i += 1) {
        const angle = (Math.PI * 2 * i) / sparkCount + (tick % 7) * 0.15;
        const dist = SIM_CONSTANTS.BOT_RADIUS + progress * 22;
        const sx = p2.x + Math.cos(angle) * dist;
        const sy = p2.y + Math.sin(angle) * dist;
        const alpha = Math.max(0.1, 1 - progress);
        ctx.fillStyle = `rgba(251, 191, 36, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1.2, 2.8 * (1 - progress * 0.6)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Player muzzle-flash sparks immediately after shooting
  const sinceShot = SIM_CONSTANTS.SHOOT_COOLDOWN - p1.cooldown;
  if (p1.cooldown > 0 && sinceShot >= 0 && sinceShot <= 3) {
    const muzzleX = p1.x + SIM_CONSTANTS.PLAYER_RADIUS + 4;
    const progress = (sinceShot + 1) / 4;
    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 6;
    for (let i = -1; i <= 1; i += 1) {
      const angle = i * 0.45;
      const dist = progress * 10;
      ctx.fillStyle = `rgba(125, 211, 252, ${(1 - progress * 0.7).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(
        muzzleX + Math.cos(angle) * dist,
        p1.y + Math.sin(angle) * dist,
        1.8,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawGamifiedCharacter(
  ctx: CanvasRenderingContext2D,
  entity: EntityState,
  radius: number,
  isPlayer: boolean,
  isGhost: boolean,
): void {
  const isHit = !isPlayer && entity.cooldown > 0 && entity.hp > 0;

  if (!isGhost) {
    // Flowing cel-shaded anime scarf/ribbon trail behind player or lavender wake behind sentinel
    drawGamifiedMotionTrail(
      ctx,
      entity.x,
      entity.y,
      entity.vx,
      entity.vy,
      radius * 0.62,
      isPlayer ? '128, 184, 216' : '166, 155, 203',
      3,
    );
  }

  ctx.save();
  ctx.shadowBlur = 0;

  if (isPlayer) {
    const ink = isGhost ? '#94a3b8' : '#101C32';
    const litFill = isGhost ? 'rgba(243, 241, 233, 0.35)' : '#80B8D8';
    const shadowFill = isGhost ? 'rgba(148, 163, 184, 0.25)' : '#263F60';

    // Flowing wind-scarf ribbon behind player
    if (!isGhost) {
      ctx.fillStyle = '#F5D36B';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(entity.x - 4, entity.y - 2);
      ctx.lineTo(entity.x - radius - 12 - entity.vx * 1.4, entity.y - 5 - entity.vy * 1.1);
      ctx.lineTo(entity.x - radius - 8 - entity.vx * 1.2, entity.y + 4 - entity.vy * 1.1);
      ctx.lineTo(entity.x - 2, entity.y + 4);
      ctx.fill();
      ctx.stroke();
    }

    // Two-tone cel-shaded player hull (shadow base + lit upper crescent)
    ctx.fillStyle = shadowFill;
    ctx.strokeStyle = ink;
    ctx.lineWidth = isGhost ? 1.4 : 1.8;
    ctx.beginPath();
    ctx.arc(entity.x, entity.y, radius, 0, Math.PI * 2);
    ctx.fill();

    // Lit cel-shaded upper half
    ctx.fillStyle = litFill;
    ctx.beginPath();
    ctx.arc(entity.x, entity.y, radius - 1, -Math.PI * 0.9, Math.PI * 0.15);
    ctx.fill();

    // Thin dark-navy ink outline
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.arc(entity.x, entity.y, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Warm sunset rim-light arc on lit edge
    if (!isGhost) {
      ctx.strokeStyle = '#F5D36B';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(entity.x, entity.y, radius - 0.5, -Math.PI * 0.65, -Math.PI * 0.08);
      ctx.stroke();
    }

    // Forward chevron visor + energy emitter barrel
    ctx.fillStyle = isGhost ? '#cbd5e1' : '#F3F1E9';
    ctx.beginPath();
    ctx.moveTo(entity.x + 8, entity.y);
    ctx.lineTo(entity.x - 3, entity.y - 5);
    ctx.lineTo(entity.x - 1, entity.y);
    ctx.lineTo(entity.x - 3, entity.y + 5);
    ctx.lineTo(entity.x + 8, entity.y);
    ctx.fill();

    ctx.strokeStyle = isGhost ? '#94a3b8' : '#101C32';
    ctx.lineWidth = isGhost ? 1.4 : 2.6;
    ctx.beginPath();
    ctx.moveTo(entity.x + 6, entity.y);
    ctx.lineTo(entity.x + radius + 6, entity.y);
    ctx.stroke();
  } else {
    // Cel-shaded hexagonal shrine-automaton (porcelain white lit + lavender shadow)
    const ink = isGhost ? '#94a3b8' : '#101C32';
    const litFacet = isGhost
      ? 'rgba(243, 241, 233, 0.35)'
      : isHit
        ? '#F5D36B'
        : '#F3F1E9';
    const shadowFacet = isGhost
      ? 'rgba(148, 163, 184, 0.25)'
      : isHit
        ? '#F0C66A'
        : '#A69BCB';

    // Shadow base hexagon
    ctx.fillStyle = shadowFacet;
    ctx.strokeStyle = ink;
    ctx.lineWidth = isGhost ? 1.4 : 1.8;
    ctx.beginPath();
    const sides = 6;
    for (let i = 0; i <= sides; i += 1) {
      const angle = (Math.PI * 2 * (i % sides)) / sides - Math.PI / 6;
      const vx = entity.x + Math.cos(angle) * radius;
      const vy = entity.y + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.fill();

    // Lit upper-right cel facet
    ctx.fillStyle = litFacet;
    ctx.beginPath();
    ctx.moveTo(entity.x, entity.y);
    for (let i = 0; i <= 3; i += 1) {
      const angle = (Math.PI * 2 * (i % sides)) / sides - Math.PI * 2 / 3;
      ctx.lineTo(entity.x + Math.cos(angle) * (radius - 0.5), entity.y + Math.sin(angle) * (radius - 0.5));
    }
    ctx.lineTo(entity.x, entity.y);
    ctx.fill();

    // Crisp outer ink outline
    ctx.strokeStyle = ink;
    ctx.beginPath();
    for (let i = 0; i <= sides; i += 1) {
      const angle = (Math.PI * 2 * (i % sides)) / sides - Math.PI / 6;
      const vx = entity.x + Math.cos(angle) * radius;
      const vy = entity.y + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.stroke();

    // Inner core diamond
    ctx.fillStyle = isGhost ? '#cbd5e1' : isHit ? '#E56F76' : '#263F60';
    ctx.beginPath();
    ctx.moveTo(entity.x, entity.y - 5);
    ctx.lineTo(entity.x + 5, entity.y);
    ctx.lineTo(entity.x, entity.y + 5);
    ctx.lineTo(entity.x - 5, entity.y);
    ctx.lineTo(entity.x, entity.y - 5);
    ctx.fill();
  }

  // Crisp HP bar, numeric HP for sentinel, and micro-label below (hidden on ghost overlay)
  if (!isGhost) {
    const barW = 32;
    const barH = 4;
    const barX = entity.x - barW / 2;
    const barY = entity.y - radius - 10;
    const hpRatio = Math.max(0, Math.min(1, entity.hp / SIM_CONSTANTS.INITIAL_HP));

    ctx.fillStyle = '#101C32';
    ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
    ctx.fillStyle = isPlayer
      ? '#65C99A'
      : hpRatio > 0.35
        ? '#A69BCB'
        : '#E56F76';
    ctx.fillRect(barX, barY, barW * hpRatio, barH);

    ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'bottom';
    if (!isPlayer) {
      ctx.fillStyle = '#F3F1E9';
      const hpStr = `${Math.max(0, Math.round(entity.hp))}`;
      ctx.fillText(hpStr, entity.x - hpStr.length * 2.7, barY - 2);
    }

    ctx.textBaseline = 'top';
    ctx.fillStyle = isPlayer ? '#F3F1E9' : '#F3F1E9';
    const tag = isPlayer ? 'P1' : 'BOT';
    ctx.fillText(tag, entity.x - tag.length * 2.7, entity.y + radius + 4);
  }

  ctx.restore();
}

function drawDiscrepancyLine(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  cx: number,
  cy: number,
): void {
  const dx = cx - sx;
  const dy = cy - sy;
  if (dx * dx + dy * dy < 0.25) return;

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(cx, cy);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawGamifiedBullet(
  ctx: CanvasRenderingContext2D,
  bullet: BulletState,
  isGhost: boolean,
): void {
  const r = SIM_CONSTANTS.BULLET_RADIUS;

  if (!isGhost) {
    drawGamifiedMotionTrail(
      ctx,
      bullet.x,
      bullet.y,
      bullet.vx,
      bullet.vy,
      r,
      '245, 211, 107',
      5,
    );
  }

  ctx.save();
  if (!isGhost) {
    ctx.shadowColor = '#F5D36B';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#F3F1E9';
    ctx.strokeStyle = '#80B8D8';
  } else {
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#94a3b8';
  }

  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(bullet.x, bullet.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawGamifiedTargetLock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  baseRadius: number,
  animTimeMs: number,
): void {
  const pulse = 0.5 + 0.5 * Math.sin(animTimeMs * 0.009);
  const lockRadius = baseRadius + 6 + pulse * 3.5;
  const bracketHalf = lockRadius + 2;
  const cornerLen = Math.max(4, Math.min(8, bracketHalf * 0.45));

  ctx.save();
  ctx.shadowColor = '#ef4444';
  ctx.shadowBlur = 12 + pulse * 6;
  ctx.strokeStyle = '#ff2a5f';
  ctx.lineWidth = 1.8;

  // Pulsing outer target ring
  ctx.beginPath();
  ctx.arc(x, y, lockRadius, 0, Math.PI * 2);
  ctx.stroke();

  // 4 corner target-lock brackets
  const corners: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (let i = 0; i < corners.length; i += 1) {
    const [sx, sy] = corners[i];
    const cx = x + sx * bracketHalf;
    const cy = y + sy * bracketHalf;
    ctx.beginPath();
    ctx.moveTo(cx - sx * cornerLen, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy - sy * cornerLen);
    ctx.stroke();
  }

  ctx.restore();
}

function renderGamifiedArena(
  ctx: CanvasRenderingContext2D,
  options: RenderArenaOptions,
): void {
  const {
    role,
    state,
    serverState,
    diverged,
    showGhostOverlay = true,
    animTimeMs = 0,
    backgroundImage = null,
  } = options;

  drawGamifiedBackground(ctx, backgroundImage, animTimeMs);
  drawGroundReflections(ctx, state);

  // Ghost Overlay on Client canvas: draw Server entities at 30% opacity beneath Client entities
  if (role === 'client' && showGhostOverlay && serverState) {
    ctx.save();
    ctx.globalAlpha = 0.3;
    drawGamifiedCharacter(ctx, serverState.p1, SIM_CONSTANTS.PLAYER_RADIUS, true, true);
    drawGamifiedCharacter(ctx, serverState.p2, SIM_CONSTANTS.BOT_RADIUS, false, true);
    for (let i = 0; i < serverState.bullets.length; i += 1) {
      drawGamifiedBullet(ctx, serverState.bullets[i], true);
    }
    ctx.restore();
  }

  // Primary entities
  drawGamifiedCharacter(ctx, state.p1, SIM_CONSTANTS.PLAYER_RADIUS, true, false);
  drawGamifiedCharacter(ctx, state.p2, SIM_CONSTANTS.BOT_RADIUS, false, false);
  for (let i = 0; i < state.bullets.length; i += 1) {
    drawGamifiedBullet(ctx, state.bullets[i], false);
  }

  // Hit-spark & muzzle particles
  drawGamifiedHitParticles(ctx, state.p1, state.p2, state.tick);

  // Animated pulsing red target locks + dashed discrepancy lines on diverged Client entities
  if (role === 'client' && diverged?.hasAnyDivergence) {
    if (diverged.p1) {
      if (showGhostOverlay && serverState) {
        drawDiscrepancyLine(ctx, serverState.p1.x, serverState.p1.y, state.p1.x, state.p1.y);
      }
      drawGamifiedTargetLock(
        ctx,
        state.p1.x,
        state.p1.y,
        SIM_CONSTANTS.PLAYER_RADIUS,
        animTimeMs,
      );
    }
    if (diverged.p2) {
      if (showGhostOverlay && serverState) {
        drawDiscrepancyLine(ctx, serverState.p2.x, serverState.p2.y, state.p2.x, state.p2.y);
      }
      drawGamifiedTargetLock(
        ctx,
        state.p2.x,
        state.p2.y,
        SIM_CONSTANTS.BOT_RADIUS,
        animTimeMs,
      );
    }
    diverged.clientBulletIndices.forEach((idx) => {
      const b = state.bullets[idx];
      if (b) {
        if (showGhostOverlay && serverState && serverState.bullets[idx]) {
          drawDiscrepancyLine(
            ctx,
            serverState.bullets[idx].x,
            serverState.bullets[idx].y,
            b.x,
            b.y,
          );
        }
        drawGamifiedTargetLock(ctx, b.x, b.y, SIM_CONSTANTS.BULLET_RADIUS + 2, animTimeMs);
      }
    });
    if (serverState) {
      diverged.missingServerBulletIndices.forEach((idx) => {
        const sb = serverState.bullets[idx];
        if (sb) {
          drawGamifiedTargetLock(
            ctx,
            sb.x,
            sb.y,
            SIM_CONSTANTS.BULLET_RADIUS + 2,
            animTimeMs,
          );
        }
      });
    }
  }
}

// ============================================================================
// CLEAN WIREFRAME / BLUEPRINT RENDERER (Pro Mode — Zero Glow / Zero Particles)
// ============================================================================

function drawProBackground(ctx: CanvasRenderingContext2D): void {
  const { ARENA_WIDTH: W, ARENA_HEIGHT: H } = SIM_CONSTANTS;

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#0A1424';
  ctx.fillRect(0, 0, W, H);

  const gridStep = 20;
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(31, 53, 88, 0.65)';

  for (let x = 0; x <= W; x += gridStep) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }

  for (let y = 0; y <= H; y += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Crisp blueprint center axes
  ctx.strokeStyle = '#1F3558';
  ctx.beginPath();
  ctx.moveTo(W / 2, 0);
  ctx.lineTo(W / 2, H);
  ctx.moveTo(0, H / 2);
  ctx.lineTo(W, H / 2);
  ctx.stroke();

  ctx.strokeStyle = '#7FA3C8';
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  ctx.restore();
}

interface ProCoordLabelItem {
  label: string;
  anchorX: number;
  anchorY: number;
  offsetRadius: number;
  isDiverged: boolean;
}

function layoutAndDrawProCoordLabels(
  ctx: CanvasRenderingContext2D,
  items: readonly ProCoordLabelItem[],
): void {
  const { ARENA_WIDTH: W, ARENA_HEIGHT: H } = SIM_CONSTANTS;
  const approxCharWidth = 6.1;
  const labelHeight = 13;
  const placed: Array<{ x: number; y: number; w: number; h: number }> = [];

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const w = item.label.length * approxCharWidth;
    const placeLeft = item.anchorX + item.offsetRadius + 6 + w > W - 4;
    const x = placeLeft
      ? Math.max(4, item.anchorX - item.offsetRadius - 6 - w)
      : item.anchorX + item.offsetRadius + 6;
    const baseY = Math.max(10, Math.min(H - 10, item.anchorY));

    let y = baseY;
    const overlaps = (candY: number) =>
      placed.some(
        (b) =>
          x < b.x + b.w + 4 &&
          x + w + 4 > b.x &&
          Math.abs(candY - b.y) < labelHeight,
      );

    if (overlaps(y)) {
      const candidates = [
        baseY - item.offsetRadius - 10,
        baseY + item.offsetRadius + 10,
        baseY - labelHeight,
        baseY + labelHeight,
        baseY - labelHeight * 2,
        baseY + labelHeight * 2,
      ];
      for (let c = 0; c < candidates.length; c += 1) {
        const clampedY = Math.max(10, Math.min(H - 10, candidates[c]));
        if (!overlaps(clampedY)) {
          y = clampedY;
          break;
        }
      }
    }

    placed.push({ x, y, w, h: labelHeight });

    // Subtle dark backing plate so gridlines never obscure monospace coordinates
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fillRect(x - 2, y - 6, w + 4, 12);

    ctx.fillStyle = item.isDiverged ? '#fca5a5' : '#94a3b8';
    ctx.fillText(item.label, x, y);
  }

  ctx.restore();
}

function drawProRedBoundingBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
): void {
  const pad = 4;
  const half = radius + pad;

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 1.5;
  ctx.fillRect(x - half, y - half, half * 2, half * 2);
  ctx.strokeRect(x - half, y - half, half * 2, half * 2);
  ctx.restore();
}

function drawProWireframeEntity(
  ctx: CanvasRenderingContext2D,
  name: string,
  entity: EntityState,
  radius: number,
  strokeColor: string,
  isDiverged: boolean,
  labels: ProCoordLabelItem[],
): void {
  if (isDiverged) {
    drawProRedBoundingBox(ctx, entity.x, entity.y, radius);
  }

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = isDiverged ? '#ef4444' : strokeColor;
  ctx.lineWidth = 1.25;

  // Wireframe collision circle
  ctx.beginPath();
  ctx.arc(entity.x, entity.y, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Geometric AABB wireframe outline (when not already highlighted in red)
  if (!isDiverged) {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(entity.x - radius, entity.y - radius, radius * 2, radius * 2);
  }

  // Center crosshair vertex
  ctx.strokeStyle = isDiverged ? '#ef4444' : strokeColor;
  ctx.beginPath();
  ctx.moveTo(entity.x - 4, entity.y);
  ctx.lineTo(entity.x + 4, entity.y);
  ctx.moveTo(entity.x, entity.y - 4);
  ctx.lineTo(entity.x, entity.y + 4);
  ctx.stroke();

  // Velocity vector tick
  if (entity.vx !== 0 || entity.vy !== 0) {
    ctx.beginPath();
    ctx.moveTo(entity.x, entity.y);
    ctx.lineTo(entity.x + entity.vx * 3.5, entity.y + entity.vy * 3.5);
    ctx.stroke();
  }

  ctx.restore();

  labels.push({
    label: `${name} (${entity.x.toFixed(1)}, ${entity.y.toFixed(1)})`,
    anchorX: entity.x,
    anchorY: entity.y,
    offsetRadius: radius,
    isDiverged,
  });
}

function drawProWireframeBullet(
  ctx: CanvasRenderingContext2D,
  index: number,
  bullet: BulletState,
  isDiverged: boolean,
  labels: ProCoordLabelItem[],
): void {
  const r = SIM_CONSTANTS.BULLET_RADIUS;

  if (isDiverged) {
    drawProRedBoundingBox(ctx, bullet.x, bullet.y, r + 1);
  }

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = isDiverged ? '#ef4444' : '#e2e8f0';
  ctx.lineWidth = 1.25;

  ctx.beginPath();
  ctx.arc(bullet.x, bullet.y, r, 0, Math.PI * 2);
  ctx.stroke();

  // Velocity direction segment
  ctx.beginPath();
  ctx.moveTo(bullet.x, bullet.y);
  ctx.lineTo(bullet.x + bullet.vx * 1.4, bullet.y + bullet.vy * 1.4);
  ctx.stroke();
  ctx.restore();

  labels.push({
    label: `b${index} (${bullet.x.toFixed(1)}, ${bullet.y.toFixed(1)})`,
    anchorX: bullet.x,
    anchorY: bullet.y,
    offsetRadius: r + 2,
    isDiverged,
  });
}

function renderProWireframeArena(
  ctx: CanvasRenderingContext2D,
  options: RenderArenaOptions,
): void {
  const { role, state, serverState, diverged } = options;
  const isClient = role === 'client';
  const labels: ProCoordLabelItem[] = [];

  // Enforce zero glow globally before drawing Pro Mode wireframe
  ctx.shadowBlur = 0;

  drawProBackground(ctx);

  drawProWireframeEntity(
    ctx,
    'p1',
    state.p1,
    SIM_CONSTANTS.PLAYER_RADIUS,
    '#38bdf8',
    Boolean(isClient && diverged?.p1),
    labels,
  );

  drawProWireframeEntity(
    ctx,
    'p2',
    state.p2,
    SIM_CONSTANTS.BOT_RADIUS,
    '#cbd5e1',
    Boolean(isClient && diverged?.p2),
    labels,
  );

  for (let i = 0; i < state.bullets.length; i += 1) {
    const bulletDiverged = Boolean(isClient && diverged?.clientBulletIndices.has(i));
    drawProWireframeBullet(ctx, i, state.bullets[i], bulletDiverged, labels);
  }

  // If a Server bullet is completely missing on Client at a Red tick, show a crisp red bounding box
  if (isClient && serverState && diverged?.missingServerBulletIndices.size) {
    diverged.missingServerBulletIndices.forEach((idx) => {
      const missingBullet = serverState.bullets[idx];
      if (missingBullet) {
        drawProRedBoundingBox(
          ctx,
          missingBullet.x,
          missingBullet.y,
          SIM_CONSTANTS.BULLET_RADIUS + 1,
        );
        labels.push({
          label: `b${idx} missing (${missingBullet.x.toFixed(1)}, ${missingBullet.y.toFixed(1)})`,
          anchorX: missingBullet.x,
          anchorY: missingBullet.y,
          offsetRadius: SIM_CONSTANTS.BULLET_RADIUS + 3,
          isDiverged: true,
        });
      }
    });
  }

  layoutAndDrawProCoordLabels(ctx, labels);
}

/**
 * Top-level 2D canvas drawing entry point for a single `460x290` arena pane (`server` or `client`).
 * Automatically switches between Gamified Arcade visuals and Clean Pro Mode wireframes.
 */
export function renderArenaCanvas(
  ctx: CanvasRenderingContext2D,
  options: RenderArenaOptions,
): void {
  if (options.isProMode) {
    renderProWireframeArena(ctx, options);
  } else {
    renderGamifiedArena(ctx, options);
  }
}
