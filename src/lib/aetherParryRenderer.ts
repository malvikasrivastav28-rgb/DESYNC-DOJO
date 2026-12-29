import {
  PARRY_CONSTANTS,
  type AetherParryOrb,
  type AetherParryState,
} from '../engine/aetherParry';
import type { GameSpriteSet } from './spriteLoader';
import type { TickClassification } from '../types/simulation';

export interface AetherParryRenderOptions {
  serverState: AetherParryState;
  clientState: AetherParryState;
  classification: TickClassification;
  backdropImage?: HTMLImageElement | null;
  sprites: GameSpriteSet;
  splitView: boolean;
  lagBehindTicks?: number;
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null | undefined,
  w: number,
  h: number,
) {
  ctx.fillStyle = '#0A1424';
  ctx.fillRect(0, 0, w, h);

  if (img && img.complete && img.naturalWidth > 0) {
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const dx = (w - dw) * 0.5;
    const dy = (h - dh) * 0.48;
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  // Soft nocturnal framing gradient so additive sprites & flames blaze brilliantly
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(8, 16, 30, 0.36)');
  grad.addColorStop(0.6, 'rgba(8, 16, 30, 0.14)');
  grad.addColorStop(1, 'rgba(6, 12, 24, 0.72)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

function drawWetDeck(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
) {
  const dy = PARRY_CONSTANTS.DECK_Y;
  const deckGrad = ctx.createLinearGradient(0, dy, 0, h);
  deckGrad.addColorStop(0, 'rgba(13, 25, 46, 0.78)');
  deckGrad.addColorStop(1, 'rgba(5, 10, 20, 0.96)');
  ctx.fillStyle = deckGrad;
  ctx.fillRect(0, dy, w, h - dy);

  // Crisp rain-slicked deck horizon gleam
  ctx.strokeStyle = 'rgba(128, 184, 216, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, dy);
  ctx.lineTo(w, dy);
  ctx.stroke();
}

function drawRoninSprite(
  ctx: CanvasRenderingContext2D,
  state: AetherParryState,
  sprites: GameSpriteSet,
  ghostMode: 'none' | 'crimson' = 'none',
) {
  const img = sprites.ronin;
  if (!img || !img.complete || img.naturalWidth <= 0) return;

  const p = state.player;
  const deckY = PARRY_CONSTANTS.DECK_Y;
  const targetH = 178;
  const targetW = (img.naturalWidth / img.naturalHeight) * targetH;

  const isParrying = p.parryTicks > 0;
  const lungeX = isParrying ? 18 : 0;
  const tilt = isParrying ? 0.07 : p.dashTicks > 0 ? 0.09 * p.dashDir : 0;
  const breathe = 1 + Math.sin(state.tick * 0.09) * 0.014;
  const drawX = p.x + lungeX;

  // Cyan afterimage trails during Shift Shadow Dash
  if (ghostMode === 'none' && p.dashTrail.length > 0) {
    for (let i = 0; i < p.dashTrail.length; i += 1) {
      const pt = p.dashTrail[i];
      const alpha = ((i + 1) / (p.dashTrail.length + 1)) * 0.34;
      ctx.save();
      ctx.translate(pt.x, deckY);
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(img, -targetW * 0.5, -targetH, targetW, targetH);
      ctx.restore();
    }
  }

  // Inverted wet-floor reflection planted directly underneath Ronin
  if (ghostMode === 'none') {
    ctx.save();
    ctx.translate(drawX, deckY + 2);
    ctx.scale(1, -0.35);
    ctx.globalAlpha = 0.22;
    ctx.drawImage(img, -targetW * 0.5, -targetH, targetW, targetH);
    ctx.restore();
  }

  // Main Ronin sprite
  ctx.save();
  ctx.translate(drawX, deckY + 4);
  ctx.rotate(tilt);
  ctx.scale(breathe, breathe);

  if (ghostMode === 'crimson') {
    ctx.globalAlpha = 0.38;
    ctx.drawImage(img, -targetW * 0.5, -targetH, targetW, targetH);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = 'rgba(229, 92, 105, 0.72)';
    ctx.fillRect(-targetW * 0.5, -targetH, targetW, targetH);
  } else {
    if (p.invulnTicks > 0 && p.dashTicks <= 0 && Math.floor(state.tick / 4) % 2 === 0) {
      ctx.globalAlpha = 0.72;
    }
    ctx.drawImage(img, -targetW * 0.5, -targetH, targetW, targetH);

    // Brief crimson hit flash on taking comet damage
    if (p.hitFlashTicks > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (p.hitFlashTicks / 16) * 0.55;
      ctx.drawImage(img, -targetW * 0.5, -targetH, targetW, targetH);
    }
  }

  ctx.restore();

  // Katana Slash VFX fading out over 10 ticks with additive 'lighter' blend!
  if (ghostMode === 'none' && p.slashVfxTicks > 0 && sprites.slash && sprites.slash.complete) {
    const progress = 1 - p.slashVfxTicks / PARRY_CONSTANTS.SLASH_VFX_TICKS;
    const scale = 0.68 + progress * 0.58;
    const alpha = Math.max(0, 1 - progress * 1.05);
    const sw = 185 * scale;
    const sh = (sprites.slash.naturalHeight / Math.max(1, sprites.slash.naturalWidth)) * sw;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.translate(drawX + 64, p.y);
    ctx.rotate(-0.18 + progress * 0.24);
    ctx.drawImage(sprites.slash, -sw * 0.38, -sh * 0.5, sw, sh);
    ctx.restore();
  }
}

function drawSentinelSprite(
  ctx: CanvasRenderingContext2D,
  state: AetherParryState,
  sprites: GameSpriteSet,
) {
  const img = sprites.sentinel;
  if (!img || !img.complete || img.naturalWidth <= 0) return;

  const r = state.rival;
  const deckY = PARRY_CONSTANTS.DECK_Y;
  const targetH = 196;
  const targetW = (img.naturalWidth / img.naturalHeight) * targetH;

  // Faint inverted water reflection below levitating Kitsune Sentinel
  ctx.save();
  ctx.translate(r.x, deckY + 6);
  ctx.scale(1, -0.32);
  ctx.globalAlpha = 0.16;
  ctx.drawImage(img, -targetW * 0.5, -targetH * 1.25, targetW, targetH);
  ctx.restore();

  // Floating Sentinel boss sprite
  ctx.save();
  ctx.translate(r.x, r.y);
  ctx.drawImage(img, -targetW * 0.5, -targetH * 0.5, targetW, targetH);

  // Brief additive flash when hit by deflected comet or firing
  if (r.flashTicks > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(0.85, (r.flashTicks / 16) * 0.9);
    ctx.drawImage(img, -targetW * 0.5, -targetH * 0.5, targetW, targetH);
  }
  ctx.restore();
}

function drawCometSprite(
  ctx: CanvasRenderingContext2D,
  orb: AetherParryOrb,
  img: HTMLImageElement | null,
  alpha = 1,
  label?: string,
  labelColor?: string,
  labelSide: 'above' | 'below' = 'above',
) {
  if (!img || !img.complete || img.naturalWidth <= 0) return;

  const angle = Math.atan2(orb.vy, orb.vx) + Math.PI;
  const targetW = 148;
  const targetH = (img.naturalHeight / img.naturalWidth) * targetW;

  // Faint wet-floor reflection beneath comet
  const dist = Math.max(0, PARRY_CONSTANTS.DECK_Y - orb.y);
  if (alpha >= 0.7 && dist < 300) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.max(0.05, 0.24 - dist * 0.0007) * alpha;
    ctx.translate(orb.x, PARRY_CONSTANTS.DECK_Y + 12);
    ctx.scale(0.8, -0.22);
    ctx.drawImage(img, -targetW * 0.16, -targetH * 0.5, targetW, targetH);
    ctx.restore();
  }

  // Blazing Spirit Comet rotated precisely to (vx, vy) with additive 'lighter' blend!
  ctx.save();
  ctx.translate(orb.x, orb.y);
  ctx.rotate(angle);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, -targetW * 0.16, -targetH * 0.5, targetW, targetH);
  ctx.restore();

  if (label) {
    ctx.save();
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    const tw = Math.ceil(ctx.measureText(label).width);
    const px = Math.max(10, Math.min(PARRY_CONSTANTS.WIDTH - tw - 18, orb.x - tw * 0.5 - 6));
    const py =
      labelSide === 'below'
        ? Math.min(PARRY_CONSTANTS.HEIGHT - 24, orb.y + 28)
        : orb.y < 86
          ? orb.y + 30
          : orb.y - 42;
    ctx.fillStyle = 'rgba(10, 20, 36, 0.88)';
    ctx.fillRect(px, py, tw + 12, 19);
    ctx.strokeStyle = labelColor ?? '#5CD8EC';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(px, py, tw + 12, 19);
    ctx.fillStyle = '#F3F7FF';
    ctx.fillText(label, px + 6, py + 13);
    ctx.restore();
  }
}

function drawDeltaMeasureLine(
  ctx: CanvasRenderingContext2D,
  serverOrb: AetherParryOrb,
  clientOrb: AetherParryOrb,
  deltaPx: number,
) {
  ctx.save();
  ctx.strokeStyle = '#E55C69';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(serverOrb.x, serverOrb.y);
  ctx.lineTo(clientOrb.x, clientOrb.y);
  ctx.stroke();
  ctx.setLineDash([]);

  const mx = (serverOrb.x + clientOrb.x) * 0.5;
  const my = (serverOrb.y + clientOrb.y) * 0.5;
  const text = `Δ ${Math.round(deltaPx)}px`;
  ctx.font = 'bold 11px "JetBrains Mono", monospace';
  const tw = Math.ceil(ctx.measureText(text).width);
  const pw = tw + 14;
  const ph = 20;
  ctx.fillStyle = 'rgba(42, 10, 18, 0.92)';
  ctx.fillRect(mx - pw * 0.5, my - ph * 0.5, pw, ph);
  ctx.strokeStyle = '#E55C69';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(mx - pw * 0.5, my - ph * 0.5, pw, ph);
  ctx.fillStyle = '#FFE4E6';
  ctx.fillText(text, mx - tw * 0.5, my + 4);
  ctx.restore();
}

function drawImpactBanner(ctx: CanvasRenderingContext2D, state: AetherParryState) {
  const fx = state.fx;
  if (fx.bannerTicks <= 0 || !fx.bannerText) return;

  const progress = 1 - fx.bannerTicks / 30;
  ctx.save();
  ctx.globalAlpha = Math.min(1, (1 - progress) * 1.4);
  ctx.font = '800 22px "Fraunces", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0A1424';
  ctx.fillText(fx.bannerText, fx.ringX + 52, Math.max(82, fx.ringY - 48 - progress * 18) + 2);
  ctx.fillStyle = '#E8FCFF';
  ctx.fillText(fx.bannerText, fx.ringX + 50, Math.max(82, fx.ringY - 48 - progress * 18));
  ctx.textAlign = 'left';
  ctx.restore();
}

export function renderAetherParryCanvas(
  ctx: CanvasRenderingContext2D,
  options: AetherParryRenderOptions,
) {
  const C = PARRY_CONSTANTS;
  const {
    serverState,
    clientState,
    classification,
    backdropImage,
    sprites,
    splitView,
    lagBehindTicks = 0,
  } = options;

  ctx.clearRect(0, 0, C.WIDTH, C.HEIGHT);

  // Brief 1.05× camera zoom punch & subtle shake on PERFECT PARRY
  const zoom =
    clientState.zoomPunchTicks > 0
      ? 1 + 0.05 * (clientState.zoomPunchTicks / C.ZOOM_PUNCH_TICKS)
      : 1;
  const shakeX =
    clientState.shakeTicks > 0
      ? Math.sin(clientState.tick * 2.9) * 4.5 * (clientState.shakeTicks / C.SHAKE_TICKS)
      : 0;
  const shakeY =
    clientState.shakeTicks > 0
      ? Math.cos(clientState.tick * 3.3) * 3.5 * (clientState.shakeTicks / C.SHAKE_TICKS)
      : 0;

  if (!splitView) {
    ctx.save();
    ctx.translate(C.WIDTH * 0.5 + shakeX, C.HEIGHT * 0.5 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-C.WIDTH * 0.5, -C.HEIGHT * 0.5);

    drawBackdrop(ctx, backdropImage, C.WIDTH, C.HEIGHT);
    drawWetDeck(ctx, C.WIDTH, C.HEIGHT);

    // Optional faint crimson silhouette ghost of Ronin if positions diverged
    if (Math.abs(serverState.player.x - clientState.player.x) > 3) {
      drawRoninSprite(ctx, serverState, sprites, 'crimson');
    }

    drawRoninSprite(ctx, clientState, sprites, 'none');
    drawSentinelSprite(ctx, clientState, sprites);

    const deltaPx = Math.hypot(
      serverState.orb.x - clientState.orb.x,
      serverState.orb.y - clientState.orb.y,
    );

    if (classification.status === 'red' && deltaPx > 3) {
      // SIGNATURE DUAL-COMET VISUAL SPLIT: Cyan (YOUR SCREEN) + Crimson (SERVER TRUTH)!
      drawDeltaMeasureLine(ctx, serverState.orb, clientState.orb, deltaPx);
      const serverAbove = serverState.orb.y <= clientState.orb.y;
      drawCometSprite(
        ctx,
        serverState.orb,
        sprites.orbCrimson,
        0.96,
        'SERVER TRUTH',
        '#E55C69',
        serverAbove ? 'above' : 'below',
      );
      drawCometSprite(
        ctx,
        clientState.orb,
        sprites.orbCyan,
        1,
        'YOUR SCREEN',
        '#5CD8EC',
        serverAbove ? 'below' : 'above',
      );
    } else if (classification.status === 'yellow' && lagBehindTicks > 0) {
      // Temporary faint ghost comet trailing behind during self-healing lag spike
      const ghostOrb: AetherParryOrb = {
        ...clientState.orb,
        x: clientState.orb.x - clientState.orb.vx * 3.6,
        y: clientState.orb.y - clientState.orb.vy * 3.6,
      };
      drawCometSprite(ctx, ghostOrb, sprites.orbCyan, 0.38, 'LAG GHOST', '#F0C66A');
      drawCometSprite(ctx, clientState.orb, sprites.orbCyan, 1);
    } else {
      drawCometSprite(ctx, clientState.orb, sprites.orbCyan, 1);
    }

    drawImpactBanner(ctx, clientState);
    ctx.restore();
    return;
  }

  // Optional Stacked Split View (full-width crop, zero horizontal dark margins)
  const halfH = C.HEIGHT * 0.5;
  const s = 0.72;
  const drawLane = (
    laneY: number,
    state: AetherParryState,
    label: string,
    color: string,
    orbImg: HTMLImageElement | null,
  ) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, laneY, C.WIDTH, halfH);
    ctx.clip();
    ctx.translate(0, laneY);
    ctx.scale(C.WIDTH / (C.WIDTH / s), halfH / C.HEIGHT);
    const virtualW = C.WIDTH / s;
    drawBackdrop(ctx, backdropImage, virtualW, C.HEIGHT);
    drawWetDeck(ctx, virtualW, C.HEIGHT);
    drawRoninSprite(ctx, state, sprites, 'none');
    drawSentinelSprite(ctx, state, sprites);
    drawCometSprite(ctx, state.orb, orbImg, 1);
    ctx.restore();

    ctx.save();
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    const tw = Math.ceil(ctx.measureText(label).width);
    ctx.fillStyle = 'rgba(10, 20, 36, 0.88)';
    ctx.fillRect(14, laneY + halfH - 30, tw + 16, 20);
    ctx.fillStyle = color;
    ctx.fillText(label, 22, laneY + halfH - 16);
    ctx.restore();
  };

  drawLane(0, serverState, 'SERVER TRUTH', '#E55C69', sprites.orbCrimson);
  drawLane(halfH, clientState, 'YOUR SCREEN', '#5CD8EC', sprites.orbCyan);

  ctx.strokeStyle =
    classification.status === 'red' ? '#E56F76' : 'rgba(232, 238, 247, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, halfH);
  ctx.lineTo(C.WIDTH, halfH);
  ctx.stroke();
}
