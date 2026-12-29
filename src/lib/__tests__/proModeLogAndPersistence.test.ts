import { describe, expect, it } from 'vitest';
import {
  buildSampleProLog,
  generateMarkdownBugReport,
  parseProLogJson,
  PRO_TEN_LINE_LOGGER_SNIPPET,
} from '../proModeLog';
import {
  saveProLogToDashboard,
  type SavedLogRow,
  type SupabaseSavedLogsAdapter,
} from '../proLogPersistence';

describe('PRD 3.4 — Pro Mode JSON Parser, 10-Line Logger, Markdown Report & saved_logs', () => {
  it('builds a 120-tick Sample Pro Log with Green, Yellow, and Red frames and generates an honest Markdown bug report', () => {
    const sample = buildSampleProLog();

    expect(sample.summary.totalFrames).toBe(120);
    expect(sample.summary.greenCount).toBe(30);
    expect(sample.summary.yellowCount).toBe(8);
    expect(sample.summary.redCount).toBeGreaterThan(50);
    expect(sample.summary.firstRedTick).toBe(38);

    // 10-line logger snippet check
    const snippetLines = PRO_TEN_LINE_LOGGER_SNIPPET.trim().split('\n');
    expect(snippetLines).toHaveLength(10);
    expect(PRO_TEN_LINE_LOGGER_SNIPPET).toContain('serverState');
    expect(PRO_TEN_LINE_LOGGER_SNIPPET).toContain('clientState');

    // Markdown Bug Report check
    const md = generateMarkdownBugReport(sample);
    expect(md).toContain('## Netcode Desync Report — `sample-match-120t.json`');
    expect(md).toContain('- **First Divergent Tick:** `Tick #38`');
    expect(md).toContain('| Variable Path | Server (Truth) | Client (Predicted) | Delta (Δ) |');
    expect(md).toContain('`bullets[0].x`');
    expect(md).toContain('`bullets[0].y`');
    expect(md).toContain('without assuming external engine source-line mappings');
  });

  it('parses custom external game JSON logs, isolates the exact first Red tick, and rejects malformed schemas', () => {
    const customExternalJson = JSON.stringify({
      title: 'arena-fighter-netplay.json',
      frames: [
        {
          tick: 500,
          inputs: { dash: false },
          serverState: { player: { x: 100, y: 140, stamina: 80 }, enemies: [{ hp: 50 }] },
          clientState: { player: { x: 100, y: 140, stamina: 80 }, enemies: [{ hp: 50 }] },
        },
        {
          tick: 501,
          inputs: { dash: true },
          lagActive: true,
          serverState: { player: { x: 112, y: 140, stamina: 60 }, enemies: [{ hp: 50 }] },
          clientState: { player: { x: 112, y: 140, stamina: 60 }, enemies: [{ hp: 50 }] },
        },
        {
          tick: 502,
          inputs: { dash: false },
          serverState: { player: { x: 124, y: 140, stamina: 60 }, enemies: [{ hp: 40 }] },
          clientState: { player: { x: 124.75, y: 140, stamina: 55 }, enemies: [{ hp: 50 }] },
        },
      ],
    });

    const parsed = parseProLogJson(customExternalJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.log.title).toBe('arena-fighter-netplay.json');
    expect(parsed.log.summary.firstRedTick).toBe(502);
    expect(parsed.log.classifications[0].status).toBe('green');
    expect(parsed.log.classifications[1].status).toBe('yellow');
    expect(parsed.log.classifications[2].status).toBe('red');

    const redPaths = parsed.log.classifications[2].diffs.map((d) => d.path);
    expect(redPaths).toContain('player.x');
    expect(redPaths).toContain('player.stamina');
    expect(redPaths).toContain('enemies[0].hp');

    // Invalid inputs
    expect(parseProLogJson('').ok).toBe(false);
    expect(parseProLogJson('{ bad json').ok).toBe(false);
    expect(parseProLogJson('[]').ok).toBe(false);
    expect(
      parseProLogJson(JSON.stringify([{ tick: 'nope', serverState: {}, clientState: {} }]))
        .ok,
    ).toBe(false);
  });

  it('persists imported logs to Supabase saved_logs for Dashboard review', async () => {
    const insertedRows: Array<Partial<SavedLogRow>> = [];

    const mockSupabase: SupabaseSavedLogsAdapter = {
      auth: {
        getUser: async () => ({
          data: { user: { id: 'user-pro-99' } },
          error: null,
        }),
      },
      from: () => ({
        insert: async (values) => {
          insertedRows.push(values);
          return { error: null };
        },
        select: () => ({
          eq: async () => ({ data: [], error: null }),
        }),
        delete: () => ({
          eq: async () => ({ error: null }),
        }),
      }),
    };

    const sample = buildSampleProLog();
    const res = await saveProLogToDashboard(sample, {
      clientOverride: mockSupabase,
    });

    expect(res.savedToSupabase).toBe(true);
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]).toMatchObject({
      user_id: 'user-pro-99',
      title: 'sample-match-120t.json',
      first_red_tick: 38,
    });
    // PRD 4.2 schema: full trace stored in `log_json`
    expect(insertedRows[0].log_json).toHaveLength(120);
  });
});
