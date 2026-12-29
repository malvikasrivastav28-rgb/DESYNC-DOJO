import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INITIAL_SEED,
  EMPTY_INPUT,
  createInitialState,
  stepSimulation,
} from '../../engine';
import { DualArenaRenderer } from '../DualArenaRenderer';

describe('PRD 2.1 — DualArenaRenderer Component', () => {
  it('renders dual 460x290 canvases, headers, Tick #N badges, and Ghost Overlay toggle in Gamified Mode', () => {
    const server = stepSimulation(
      createInitialState(DEFAULT_INITIAL_SEED),
      { ...EMPTY_INPUT, shoot: true },
      {},
    );
    const client = stepSimulation(
      createInitialState(DEFAULT_INITIAL_SEED),
      { ...EMPTY_INPUT, shoot: true },
      { float: true },
    );

    const html = renderToStaticMarkup(
      <DualArenaRenderer
        serverState={server}
        clientState={client}
        isProMode={false}
      />,
    );

    expect(html).toContain('data-visual-mode="gamified"');
    expect(html).toContain('SERVER (Authoritative Truth)');
    expect(html).toContain('CLIENT (Predicted)');
    expect(html).toContain('Tick #1');
    expect(html).toContain('width="460"');
    expect(html).toContain('height="290"');
    expect(html).toContain('Ghost Overlay: ON');
  });

  it('strips gamified chrome and Ghost Overlay toggle when switched to Clean Pro Mode', () => {
    let server = createInitialState(DEFAULT_INITIAL_SEED);
    let client = createInitialState(DEFAULT_INITIAL_SEED);

    for (let i = 0; i < 12; i += 1) {
      server = stepSimulation(server, { ...EMPTY_INPUT, shoot: i === 0 }, {});
      client = stepSimulation(client, { ...EMPTY_INPUT, shoot: i === 0 }, { float: true });
    }

    const proHtml = renderToStaticMarkup(
      <DualArenaRenderer
        serverState={server}
        clientState={client}
        isProMode={true}
      />,
    );

    expect(proHtml).toContain('data-visual-mode="pro"');
    expect(proHtml).toContain('SERVER (Authoritative Truth)');
    expect(proHtml).toContain('CLIENT (Predicted)');
    expect(proHtml).toContain('Tick #12');
    expect(proHtml).toContain('width="460"');
    expect(proHtml).toContain('height="290"');
    expect(proHtml).not.toContain('Ghost Overlay');
    expect(proHtml).not.toContain('shadow-[0_0_');
  });
});
