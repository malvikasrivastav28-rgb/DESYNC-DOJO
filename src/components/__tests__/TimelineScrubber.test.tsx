import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INITIAL_SEED,
  EMPTY_INPUT,
  classifyTick,
  createInitialState,
  stepSimulation,
  type SimState,
  type TickClassification,
} from '../../engine';
import { applyJumpToFirstRed } from '../../lib/timelineController';
import { DualArenaRenderer } from '../DualArenaRenderer';
import { TimelineScrubber } from '../TimelineScrubber';

function buildSimulatedSession() {
  const serverStates: SimState[] = [];
  const clientStates: SimState[] = [];
  const classifications: TickClassification[] = [];

  let server = createInitialState(DEFAULT_INITIAL_SEED);
  let client = createInitialState(DEFAULT_INITIAL_SEED);

  serverStates.push(server);
  clientStates.push(client);
  classifications.push(classifyTick(server, client, false));

  for (let t = 0; t < 25; t += 1) {
    const input = {
      ...EMPTY_INPUT,
      right: t < 10,
      shoot: t === 12,
    };
    const isLag = t >= 4 && t < 8;
    const injectFloat = t >= 12;

    server = stepSimulation(server, input, {});
    client = stepSimulation(client, input, injectFloat ? { float: true } : {});

    serverStates.push(server);
    clientStates.push(client);
    classifications.push(classifyTick(server, client, isLag));
  }

  return { serverStates, clientStates, classifications };
}

describe('PRD 2.2 — TimelineScrubber Component & 1-Click Jump Synchronization', () => {
  it('renders 3-color cells, controls, and animated first-Red pulse in Gamified Arcade Mode', () => {
    const { classifications } = buildSimulatedSession();

    const html = renderToStaticMarkup(
      <TimelineScrubber
        frames={classifications}
        currentTick={5}
        isPlaying={true}
        onSelectTick={() => {}}
        onPlayStateChange={() => {}}
        isProMode={false}
      />,
    );

    expect(html).toContain('data-visual-mode="gamified"');
    expect(html).toContain('Pause');
    expect(html).toContain('-1 Tick');
    expect(html).toContain('+1 Tick');
    expect(html).toContain('Jump to First Red Tick');

    // Verify all 3 status cell colors & pulsing first-red marker exist
    expect(html).toContain('data-status="green"');
    expect(html).toContain('data-status="yellow"');
    expect(html).toContain('data-status="red"');
    expect(html).toContain('data-first-red-pulse="true"');
    expect(html).toContain('data-tick="5" data-status="yellow" data-active="true"');
  });

  it('switches to a compact flat DevTools profiler strip with exact tick & hash readout in Pro Mode', () => {
    const { classifications } = buildSimulatedSession();
    const targetFrame = classifications[14];

    const proHtml = renderToStaticMarkup(
      <TimelineScrubber
        frames={classifications}
        currentTick={14}
        isPlaying={false}
        onSelectTick={() => {}}
        onPlayStateChange={() => {}}
        isProMode={true}
      />,
    );

    expect(proHtml).toContain('data-visual-mode="pro"');
    expect(proHtml).toContain('Tick <strong class="text-slate-100">#14</strong> / 25');
    expect(proHtml).toContain(targetFrame.serverHash);
    expect(proHtml).toContain(targetFrame.clientHash);
    expect(proHtml).toContain('DESYNC');

    // Zero arcade pulse or neon glow shadows in Pro Mode
    expect(proHtml).not.toContain('data-first-red-pulse="true"');
    expect(proHtml).not.toContain('shadow-[0_0_');
  });

  it('Acceptance Criterion: Jump to First Red Tick pauses playback and updates canvases + diff state to exact first Red frame', () => {
    const { serverStates, clientStates, classifications } = buildSimulatedSession();

    // Start actively playing on early Green tick #2
    const initialPlayback = { currentTick: 2, isPlaying: true };
    const jumped = applyJumpToFirstRed(initialPlayback, classifications);

    // Tick 13 (index 13, when t=12 fires with float bug) is the earliest Red frame
    expect(jumped.jumped).toBe(true);
    expect(jumped.isPlaying).toBe(false);
    expect(classifications[jumped.currentTick].status).toBe('red');
    expect(
      classifications
        .slice(0, jumped.currentTick)
        .every((f) => f.status !== 'red'),
    ).toBe(true);

    const activeClassification = classifications[jumped.currentTick];

    // Both DualArenaRenderer canvases & TimelineScrubber render the exact first Red tick in paused state
    const syncedMarkup = renderToStaticMarkup(
      <div>
        <DualArenaRenderer
          serverState={serverStates[jumped.currentTick]}
          clientState={clientStates[jumped.currentTick]}
          classification={activeClassification}
        />
        <TimelineScrubber
          frames={classifications}
          currentTick={jumped.currentTick}
          isPlaying={jumped.isPlaying}
          onSelectTick={() => {}}
          onPlayStateChange={() => {}}
        />
      </div>,
    );

    expect(syncedMarkup).toContain(`Tick #${jumped.currentTick}`);
    expect(syncedMarkup).toContain('<span>Play</span>'); // Playback paused
    expect(activeClassification.diffs.length).toBeGreaterThan(0);
    expect(activeClassification.diffs.some((d) => d.path.startsWith('bullets[0].'))).toBe(
      true,
    );
  });
});
