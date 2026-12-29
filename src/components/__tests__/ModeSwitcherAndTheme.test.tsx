import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DesyncDojoShell } from '../../App';

describe('PRD 3.1 — Mode Switcher & Dual-Theme Website UI Transformation', () => {
  it('renders single slim top nav, compact Codédex XP/Rank pill, and celebration overlay in Quests / Sky Sprint modes', () => {
    const dojoHtml = renderToStaticMarkup(
      <DesyncDojoShell
        initialMode="dojo"
        initialPlayerStats={{
          xp: 150,
          starsEarned: 2,
          maxStars: 3,
          badges: ['First Fix'],
          sfxMuted: false,
        }}
        initialCelebration={{
          id: 'test-clear',
          headline: 'QUEST CLEARED!',
          xpAwarded: 100,
          badgeTitle: 'First Fix',
        }}
      />,
    );

    expect(dojoHtml).toContain('World Map');
    expect(dojoHtml).toContain('Quests');
    expect(dojoHtml).toContain('Aether Duel');
    expect(dojoHtml).toContain('Pro Mode');

    expect(dojoHtml).toContain('data-testid="gamified-player-hud"');
    expect(dojoHtml).toContain('Bug Hunter');
    expect(dojoHtml).toContain('150 / 300 XP');
    expect(dojoHtml).toContain('data-testid="player-mission-stars"');
    expect(dojoHtml).toContain('SFX');

    expect(dojoHtml).toContain('data-testid="dojo-quest-banner"');
    expect(dojoHtml).toContain('QUEST CLEARED! +100 XP');
    expect(dojoHtml).toContain('Badge Unlocked: First Fix');

    const chaosHtml = renderToStaticMarkup(
      <DesyncDojoShell initialMode="chaos" />,
    );
    expect(chaosHtml).toContain('data-app-mode="chaos"');
    expect(chaosHtml).toContain('data-testid="aether-parry-viewport"');
    expect(chaosHtml).toContain('Cadet');
  });

  it('Acceptance Criterion: flipping into Pro Mode removes 100% of gamification across the entire website', () => {
    const proHtml = renderToStaticMarkup(
      <DesyncDojoShell
        initialMode="pro"
        initialPlayerStats={{
          xp: 350,
          starsEarned: 3,
          maxStars: 3,
          badges: ['First Fix', 'RNG Tamer'],
          sfxMuted: false,
        }}
        initialCelebration={{
          id: 'should-be-hidden',
          headline: 'QUEST CLEARED!',
          xpAwarded: 100,
          badgeTitle: 'First Fix',
        }}
      />,
    );

    expect(proHtml).toContain('data-app-mode="pro"');
    expect(proHtml).toContain('bg-[#0A1424]');
    expect(proHtml).toContain('DEVTOOLS WORKSPACE');
    expect(proHtml).toContain('data-testid="pro-devtools-toolbar"');
    expect(proHtml).toContain('Exit Pro Mode');

    // ZERO Gamification anywhere in the rendered website DOM:
    expect(proHtml).not.toContain('data-testid="gamified-player-hud"');
    expect(proHtml).not.toContain('Sync Sensei');
    expect(proHtml).not.toContain('Bug Hunter');
    expect(proHtml).not.toContain('Cadet');
    expect(proHtml).not.toContain('XP');
    expect(proHtml).not.toContain('★');
    expect(proHtml).not.toContain('SFX');
    expect(proHtml).not.toContain('QUEST CLEARED!');
    expect(proHtml).not.toContain('Badge Unlocked');
    expect(proHtml).not.toContain('dojo-quest-banner');
    expect(proHtml).not.toContain('chaos-arena-banner');
    expect(proHtml).not.toContain('Ghost Overlay');
    expect(proHtml).not.toContain('Anomaly Scanner');
    expect(proHtml).not.toContain('shadow-[0_0_');
  });
});
