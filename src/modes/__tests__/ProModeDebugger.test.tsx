import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parseProLogJson } from '../../lib/proModeLog';
import { ProModeDebugger } from '../ProModeDebugger';

describe('PRD 3.4 — ProModeDebugger Component', () => {
  it('Acceptance Criterion: loads valid JSON logs in clean Pro UI and automatically snaps to the exact first Red tick', () => {
    const customJson = JSON.stringify([
      {
        tick: 100,
        inputs: { right: true },
        serverState: {
          p1: { x: 80, y: 145, vx: 4, vy: 0, hp: 100, cooldown: 0 },
          p2: { x: 390, y: 145, vx: 0, vy: 2.5, hp: 100, cooldown: 0 },
          bullets: [],
          rngState: 12345,
        },
        clientState: {
          p1: { x: 80, y: 145, vx: 4, vy: 0, hp: 100, cooldown: 0 },
          p2: { x: 390, y: 145, vx: 0, vy: 2.5, hp: 100, cooldown: 0 },
          bullets: [],
          rngState: 12345,
        },
      },
      {
        tick: 101,
        inputs: { right: true, shoot: true },
        serverState: {
          p1: { x: 84, y: 145, vx: 4, vy: 0, hp: 100, cooldown: 10 },
          p2: { x: 390, y: 147.5, vx: 0, vy: 2.5, hp: 90, cooldown: 8 },
          bullets: [{ x: 102, y: 145, vx: 8, vy: 0 }],
          rngState: 98765,
        },
        clientState: {
          p1: { x: 84, y: 145, vx: 4, vy: 0, hp: 100, cooldown: 10 },
          p2: { x: 390, y: 147.5, vx: 0, vy: 2.5, hp: 100, cooldown: 0 },
          bullets: [{ x: 102, y: 146.25, vx: 7.98, vy: 0.045 }],
          rngState: 98765,
        },
      },
    ]);

    const parsed = parseProLogJson(customJson, 'match-repro.json');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const html = renderToStaticMarkup(
      <ProModeDebugger initialLog={parsed.log} />,
    );

    // Clean Pro UI controls & active trace metadata
    expect(html).toContain('match-repro.json');
    expect(html).toContain('Load Sample Pro Log');
    expect(html).toContain('Upload .json');
    expect(html).toContain('Paste JSON');
    expect(html).toContain('10-Line Logger Snippet');
    expect(html).toContain('Save Log to Dashboard');
    expect(html).toContain('Copy Bug Report');

    // Real interactive telemetry graph + compact metrics strip
    expect(html).toContain('data-testid="pro-telemetry-section"');
    expect(html).toContain('data-testid="pro-divergence-graph"');
    expect(html).toContain('SYNC');
    expect(html).toContain('LAG HEAL');
    expect(html).toContain('DESYNC');
    expect(html).toContain('MAX DRIFT');

    // Automatically snapped to First Red Tick #101 across canvases, profiler strip, and diff table
    expect(html).toContain('First Divergent Tick: #101');
    expect(html).toContain('Tick #101');
    expect(html).toContain('p2.hp');
    expect(html).toContain('bullets[0].y');

    // Zero gamification / neon glows
    expect(html).not.toContain('shadow-[0_0_');
    expect(html).not.toContain('Anomaly Scanner');
  });

  it('renders Paste JSON modal and 10-Line Logger Snippet modal with schema & copy controls', () => {
    const pasteModalHtml = renderToStaticMarkup(
      <ProModeDebugger initialModal="paste" />,
    );
    expect(pasteModalHtml).toContain('PASTE JSON TICK LOG');
    expect(pasteModalHtml).toContain('Load JSON Trace');

    const loggerModalHtml = renderToStaticMarkup(
      <ProModeDebugger initialModal="logger" />,
    );
    expect(loggerModalHtml).toContain('10-LINE LOGGER SNIPPET');
    expect(loggerModalHtml).toContain('Copy Snippet');
    expect(loggerModalHtml).toContain('logNetcodeTick');
  });
});
