import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DesyncDojoShell } from '../App';
import { AuthPortal } from '../components';
import { EMPTY_INPUT } from '../engine';
import { renderArenaCanvas } from '../lib/arenaRenderer';
import { startGuestDemoSession } from '../lib/authService';
import { createChaosSession, computeChaosLevel } from '../lib/chaosEngine';
import {
  DOJO_QUEST_TICK_COUNT,
  DOJO_QUESTS,
  runDojoQuestVerification,
} from '../lib/dojoQuests';
import { isModePro, syncBodyModeClass } from '../lib/dualTheme';
import { computeRankProgress } from '../lib/gamification';
import {
  buildSampleProLog,
  generateMarkdownBugReport,
} from '../lib/proModeLog';
import { ChaosSandboxMode } from '../modes';

function createMockCanvasContext() {
  const ops: Array<{ type: string; value?: unknown }> = [];
  const ctx = {
    shadowBlur: 0,
    shadowColor: '',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: 'alphabetic',
    save: () => ops.push({ type: 'save' }),
    restore: () => ops.push({ type: 'restore' }),
    beginPath: () => ops.push({ type: 'beginPath' }),
    arc: () => ops.push({ type: 'arc' }),
    fill: () => ops.push({ type: 'fill' }),
    stroke: () => ops.push({ type: 'stroke' }),
    fillRect: () => ops.push({ type: 'fillRect' }),
    strokeRect: () => ops.push({ type: 'strokeRect' }),
    moveTo: () => ops.push({ type: 'moveTo' }),
    lineTo: () => ops.push({ type: 'lineTo' }),
    setLineDash: () => ops.push({ type: 'setLineDash' }),
    fillText: () => ops.push({ type: 'fillText' }),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, ops };
}

describe('PRD 5.1 — Dual-Visual Polish & Hackathon Demo QA', () => {
  it('runs the complete 3-minute live pitch flow end-to-end with zero console errors', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      // 1. Login / Guest Portal (Game Title Screen + Pro Mode toggle)
      const portalHtml = renderToStaticMarkup(<AuthPortal onAuthenticated={() => {}} />);
      expect(portalHtml).toContain('data-visual-mode="gamified"');
      expect(portalHtml).toContain('Play Demo');
      expect(portalHtml).toContain('Sign In / Sign Up');
      expect(portalHtml).toContain('Pro Workstation');

      const guestSession = startGuestDemoSession({
        preferredMode: 'dashboard',
        storageOverride: null,
      });
      expect(guestSession.kind).toBe('guest');

      // 2. Clean Valley Quest Map Dashboard (single Rank/XP HUD in top bar, 3 landmark pins)
      const initialDashboardHtml = renderToStaticMarkup(
        <DesyncDojoShell
          initialMode="dashboard"
          authSession={guestSession}
          initialPlayerStats={{
            xp: 0,
            starsEarned: 0,
            maxStars: 3,
            badges: [],
            sfxMuted: false,
          }}
        />,
      );
      expect(initialDashboardHtml).toContain('data-visual-mode="gamified"');
      expect(initialDashboardHtml).toContain('data-testid="player-xp-bar"');
      expect(initialDashboardHtml).toContain('dd-quest-unlock');
      expect(initialDashboardHtml).toContain('Cadet');
      expect(initialDashboardHtml).toContain('0 / 100 XP');
      expect(initialDashboardHtml).toContain('data-testid="dashboard-quest-1"');
      expect(initialDashboardHtml).toContain('data-testid="dashboard-quest-2"');
      expect(initialDashboardHtml).toContain('data-testid="dashboard-quest-3"');

      // 3. Solve Quest 1 -> 150/150 Green -> +100 XP, Rank Up to Bug Hunter, Badge Toast
      const quest1 = DOJO_QUESTS[0];
      const verifyStarter = runDojoQuestVerification(quest1.id, quest1.starterCode);
      expect(verifyStarter.passed).toBe(false);
      expect(verifyStarter.firstRedTick).not.toBeNull();

      const verifySolution = runDojoQuestVerification(quest1.id, quest1.solutionCode);
      expect(verifySolution.ok).toBe(true);
      expect(verifySolution.passed).toBe(true);
      expect(verifySolution.greenTickCount).toBe(DOJO_QUEST_TICK_COUNT);
      expect(verifySolution.firstRedTick).toBeNull();

      const postSolveRank = computeRankProgress(quest1.xpReward);
      expect(postSolveRank.rank).toBe('Bug Hunter');

      const clearedHtml = renderToStaticMarkup(
        <DesyncDojoShell
          initialMode="dojo"
          authSession={guestSession}
          initialPlayerStats={{
            xp: quest1.xpReward,
            starsEarned: 1,
            maxStars: 3,
            badges: [quest1.badgeTitle],
            sfxMuted: false,
          }}
          initialCelebration={{
            id: 'demo-quest-1-clear',
            headline: 'QUEST CLEARED!',
            xpAwarded: quest1.xpReward,
            badgeTitle: quest1.badgeTitle,
          }}
        />,
      );
      expect(clearedHtml).toContain('QUEST CLEARED! +100 XP');
      expect(clearedHtml).toContain(`Badge Unlocked: ${quest1.badgeTitle}`);
      expect(clearedHtml).toContain('Bug Hunter');
      expect(clearedHtml).toContain('100 / 300 XP');
      expect(clearedHtml).toContain('data-testid="aether-parry-viewport"');

      // 4. Chaos Sandbox: Lag Spike (Yellow self-healing) vs. Bad Rounding (Red drift)
      const lagSession = createChaosSession();
      lagSession.toggleHazard('lag');
      for (let i = 0; i < 16; i += 1) {
        lagSession.step({ ...EMPTY_INPUT, right: true, shoot: i === 2 });
      }
      const lagTimeline = lagSession.getTimelineClassifications();
      expect(computeChaosLevel(lagSession.getHazards()).severity).toBe('yellow');
      expect(lagTimeline.some((f) => f.status === 'yellow')).toBe(true);
      expect(lagTimeline.some((f) => f.status === 'red')).toBe(false);

      const roundSession = createChaosSession();
      roundSession.toggleHazard('float');
      for (let i = 0; i < 16; i += 1) {
        roundSession.step({ ...EMPTY_INPUT, shoot: i === 0 });
      }
      const roundTimeline = roundSession.getTimelineClassifications();
      expect(computeChaosLevel(roundSession.getHazards()).severity).toBe('red');
      expect(roundTimeline.some((f) => f.status === 'red')).toBe(true);

      const chaosHtml = renderToStaticMarkup(
        <ChaosSandboxMode
          initialHazards={{ lag: true, float: true }}
          initialLiveRunning={false}
          prewarmTicks={18}
          initialInspectedTick={6}
        />,
      );
      expect(chaosHtml).toContain('data-visual-mode="gamified"');
      expect(chaosHtml).toContain('data-testid="aether-parry-viewport"');
      expect(chaosHtml).toContain('Anomaly Scanner');
      expect(chaosHtml).toContain('Float Drift');

      // 5. Switch to Pro Mode -> 100% clean dark-slate DevTools + Sample Log + Bug Report
      const sampleLog = buildSampleProLog();
      expect(sampleLog.summary.greenCount).toBeGreaterThan(0);
      expect(sampleLog.summary.yellowCount).toBeGreaterThan(0);
      expect(sampleLog.summary.redCount).toBeGreaterThan(0);
      expect(sampleLog.summary.firstRedTick).not.toBeNull();

      const proHtml = renderToStaticMarkup(
        <DesyncDojoShell
          initialMode="pro"
          authSession={guestSession}
          initialProLog={sampleLog}
          initialPlayerStats={{
            xp: 100,
            starsEarned: 1,
            maxStars: 3,
            badges: [quest1.badgeTitle],
            sfxMuted: false,
          }}
          initialCelebration={{
            id: 'must-vanish-in-pro',
            headline: 'QUEST CLEARED!',
            xpAwarded: 100,
            badgeTitle: quest1.badgeTitle,
          }}
        />,
      );

      expect(proHtml).toContain('data-visual-mode="pro"');
      expect(proHtml).toContain('bg-[#0A1424]');
      expect(proHtml).toContain('bg-[#13233D]');
      expect(proHtml).toContain('DEVTOOLS WORKSPACE');
      expect(proHtml).toContain('sample-match-120t.json');
      expect(proHtml).toContain('Copy Bug Report');
      expect(proHtml).toContain('Exit Pro Mode');
      expect(proHtml).toContain(`First Divergent Tick: #${sampleLog.summary.firstRedTick}`);

      // Verify Pro Mode tab labels contain zero playful arcade emojis
      expect(proHtml).not.toContain('🎮');
      expect(proHtml).not.toContain('💥');
      expect(proHtml).not.toContain('🛠️');

      // Verify 100% of gamified UI elements vanished
      expect(proHtml).not.toContain('data-testid="gamified-player-hud"');
      expect(proHtml).not.toContain('dd-xp-shimmer');
      expect(proHtml).not.toContain('dd-quest-unlock');
      expect(proHtml).not.toContain('Bug Hunter');
      expect(proHtml).not.toContain('Cadet');
      expect(proHtml).not.toContain('XP');
      expect(proHtml).not.toContain('★');
      expect(proHtml).not.toContain('SFX');
      expect(proHtml).not.toContain('QUEST CLEARED!');
      expect(proHtml).not.toContain('Badge Unlocked');
      expect(proHtml).not.toContain('First Fix');
      expect(proHtml).not.toContain('Ghost Overlay');
      expect(proHtml).not.toContain('Anomaly Scanner');
      expect(proHtml).not.toContain('shadow-[0_0_');

      // Copy Bug Report produces valid Markdown pinpointing the exact divergent tick
      const report = generateMarkdownBugReport(sampleLog);
      expect(report).toContain('## Netcode Desync Report');
      expect(report).toContain(`Tick #${sampleLog.summary.firstRedTick}`);
      expect(report).toContain('FNV-1a State Hashes');
      expect(report).toContain('| Variable Path | Server (Truth) | Client (Predicted) | Delta (Δ) |');

      // Responsive tablet/desktop canvas preservation (aspect-ratio safe, no horizontal distortion)
      expect(proHtml).toContain('aspect-ratio:460 / 290');
      expect(proHtml).toContain('max-width:460px');

      // Zero console errors throughout the entire flow
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it('toggles body.mode-pro / body.mode-gamified cleanly and strips canvas glows + ghost overlay in Pro Mode', () => {
    const classSet = new Set<string>();
    const dataset: Record<string, string | undefined> = {};
    const bodyTarget = {
      classList: {
        add: (...tokens: string[]) => tokens.forEach((t) => classSet.add(t)),
        remove: (...tokens: string[]) => tokens.forEach((t) => classSet.delete(t)),
        contains: (token: string) => classSet.has(token),
      },
      dataset,
    };

    expect(isModePro('dashboard')).toBe(false);
    syncBodyModeClass(false, bodyTarget);
    expect(classSet.has('mode-gamified')).toBe(true);
    expect(classSet.has('mode-pro')).toBe(false);
    expect(dataset.themeMode).toBe('gamified');

    expect(isModePro('pro')).toBe(true);
    syncBodyModeClass(true, bodyTarget);
    expect(classSet.has('mode-pro')).toBe(true);
    expect(classSet.has('mode-gamified')).toBe(false);
    expect(dataset.themeMode).toBe('pro');

    // Canvas check: Pro Mode enforces shadowBlur=0 and skips Ghost Overlay even when flag is true
    const sample = buildSampleProLog();
    const firstRedIdx = sample.classifications.findIndex(
      (c) => c.tick === sample.summary.firstRedTick,
    );
    const serverState = sample.arenaServerStates[firstRedIdx];
    const clientState = sample.arenaClientStates[firstRedIdx];

    const proCanvas = createMockCanvasContext();
    renderArenaCanvas(proCanvas.ctx, {
      role: 'client',
      state: clientState,
      serverState,
      isProMode: true,
      showGhostOverlay: true,
    });
    expect(proCanvas.ctx.shadowBlur).toBe(0);
    expect(proCanvas.ctx.globalAlpha).toBe(1);
  });
});
