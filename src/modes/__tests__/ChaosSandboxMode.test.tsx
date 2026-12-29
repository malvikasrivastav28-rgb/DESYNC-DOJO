import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChaosSandboxMode } from '../ChaosSandboxMode';

describe('ChaosSandboxMode — Aether Duel (Ronin vs. Kitsune Sentinel)', () => {
  it('renders Aether Duel viewport, Boss HP bar, Start Duel overlay, and all 4 fault switches', () => {
    const html = renderToStaticMarkup(<ChaosSandboxMode />);

    expect(html).toContain('data-testid="aether-parry-viewport"');
    expect(html).toContain('data-testid="aether-parry-start-overlay"');
    expect(html).toContain('AETHER DUEL');
    expect(html).toContain('Kitsune Sentinel');
    expect(html).toContain('Start Duel');
    expect(html).toContain('Shadow Dash');
    expect(html).toContain('Parry Slash');
    expect(html).toContain('Auto-Demo Wave');
    expect(html).toContain('Auto-Play');
    expect(html).toContain('Lag Spike');
    expect(html).toContain('Float Drift');
    expect(html).toContain('Bad RNG');
    expect(html).toContain('Wrong Order');
  });

  it('renders inspectable comet diffs when prewarmed with Float Drift and frozen', () => {
    const html = renderToStaticMarkup(
      <ChaosSandboxMode
        initialAutoDemoWave={false}
        initialHazards={{ float: true }}
        initialLiveRunning={false}
        prewarmTicks={24}
        initialInspectedTick={18}
      />,
    );

    expect(html).toContain('orb.x');
    expect(html).toContain('orb.y');
  });
});
