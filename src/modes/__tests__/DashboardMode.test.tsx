import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesyncDojoShell } from '../../App';
import { getInitials, getRankTitle, MAX_TOTAL_XP } from '../../lib/gamification';
import {
  deleteSavedProLog,
  fetchSavedProLogs,
  saveProLogToDashboard,
  savedLogRowToParsedLog,
  type SavedLogRow,
} from '../../lib/proLogPersistence';
import { buildSampleProLog } from '../../lib/proModeLog';
import { DashboardMode } from '../DashboardMode';

const guestSession = {
  kind: 'guest' as const,
  userId: 'guest-demo',
  email: null,
  displayName: 'Guest Challenger',
};

const sampleRow: SavedLogRow = {
  id: 'log-1',
  user_id: 'user-A',
  title: 'sample-match-120t.json',
  first_red_tick: 38,
  log_json: buildSampleProLog().frames,
  created_at: '2026-12-26T10:00:00.000Z',
};

const noop = () => {};

describe('PRD 4.3 — Valley Quest Map Dashboard & Pro Log Hub', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };
  });

  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('keeps rank/initials helpers accurate and renders 3 landmark pins + single floating quest card with zero duplicate HUD', () => {
    expect(MAX_TOTAL_XP).toBe(450);
    expect(getRankTitle('Cadet')).toBe('Netcode Cadet');
    expect(getRankTitle('Bug Hunter')).toBe('Bug Hunter');
    expect(getInitials('ninja.dev@studio.io')).toBe('ND');
    expect(getInitials(null)).toBe('DD');

    const html = renderToStaticMarkup(
      <DashboardMode
        authSession={guestSession}
        playerStats={{ xp: 0, starsEarned: 0, maxStars: 3, badges: [], sfxMuted: false }}
        solvedQuestIds={[]}
        onPlayQuest={noop}
        onLaunchMode={noop}
        onOpenSavedLog={noop}
        initialSavedLogs={[]}
      />,
    );

    // 4 crisp circular RPG map nodes + glowing dashed trail + bottom-center quest bar
    expect(html).toContain('src="/art/dashboard-valley-night.webp"');
    expect(html).toContain('stroke-dasharray');
    expect(html).toContain('data-testid="dashboard-quest-1"');
    expect(html).toContain('data-testid="dashboard-quest-2"');
    expect(html).toContain('data-testid="dashboard-quest-3"');
    expect(html).toContain('data-testid="dashboard-node-arcade"');
    expect(html).toContain('data-testid="node-tooltip-arcade"');
    expect(html).toContain('Parry the Kitsune Sentinel');
    expect(html).toContain('data-testid="active-quest-card"');
    expect(html).toContain('The Ghost Comet');
    expect(html).toContain('PLAY');
    expect(html).toContain('+100 XP');

    // Duplicate secondary profile/mode box removed from Dashboard body
    expect(html).not.toContain('data-testid="dashboard-profile-banner"');
  });

  it('shows REPLAY state when Quest 1 is solved and opens Saved Pro Logs drawer cleanly', () => {
    const html = renderToStaticMarkup(
      <DashboardMode
        authSession={{ ...guestSession, kind: 'authenticated', userId: 'user-A', email: 'a@dojo.dev' }}
        playerStats={{ xp: 100, starsEarned: 1, maxStars: 3, badges: ['First Fix'], sfxMuted: false }}
        solvedQuestIds={['quest-1-ghost-bullet']}
        onPlayQuest={noop}
        onLaunchMode={noop}
        onOpenSavedLog={noop}
        initialSavedLogs={[sampleRow]}
      />,
    );

    expect(html).toContain('data-testid="dashboard-quest-1" data-solved="true"');
    expect(html).toContain('REPLAY');
    expect(html).toContain('sample-match-120t.json');
    expect(html).toContain('#38');
    expect(html).toContain('Open');
  });

  it('Acceptance: Open in Pro Mode restores the saved log and lands on its first Red tick in the clean Pro UI', () => {
    const parsed = savedLogRowToParsedLog(sampleRow);
    expect(parsed.summary.firstRedTick).toBe(38);

    const proHtml = renderToStaticMarkup(
      <DesyncDojoShell
        initialMode="pro"
        initialProLog={parsed}
        authSession={{ ...guestSession, kind: 'authenticated', userId: 'user-A', email: 'a@dojo.dev' }}
        onSignOut={noop}
      />,
    );

    expect(proHtml).toContain('data-visual-mode="pro"');
    expect(proHtml).toContain('First Divergent Tick: #38');
    expect(proHtml).toContain('sample-match-120t.json');
    expect(proHtml).not.toContain('dashboard-mode');
    expect(proHtml).not.toContain('gamified-player-hud');
    expect(proHtml).not.toContain('XP');
  });

  it('Acceptance: the shell hosts the single Rank + XP HUD in the top bar and hides it in Pro Mode', () => {
    const dashHtml = renderToStaticMarkup(
      <DesyncDojoShell
        authSession={guestSession}
        initialPlayerStats={{
          xp: 250,
          starsEarned: 2,
          maxStars: 3,
          badges: ['First Fix', 'RNG Tamer'],
          sfxMuted: false,
        }}
        onSignOut={noop}
      />,
    );
    expect(dashHtml).toContain('data-app-mode="dashboard"');
    expect(dashHtml).toContain('data-testid="dashboard-mode"');
    expect(dashHtml).toContain('250 / 300 XP');
    expect(dashHtml).toContain('Bug Hunter');
    expect(dashHtml).toContain('data-testid="nav-home-btn"');

    const proHtml = renderToStaticMarkup(
      <DesyncDojoShell initialMode="pro" authSession={guestSession} onSignOut={noop} />,
    );
    expect(proHtml).not.toContain('data-testid="dashboard-mode"');
  });

  it('saves, lists, and deletes logs per user, including guest local-only storage', async () => {
    const sample = buildSampleProLog();
    await saveProLogToDashboard(sample, { userId: 'guest-demo', clientOverride: null });
    await saveProLogToDashboard(sample, { userId: 'guest-demo', clientOverride: null });

    const listed = await fetchSavedProLogs('guest-demo');
    expect(listed).toHaveLength(2);

    const res = await deleteSavedProLog(listed[0].id, 'guest-demo');
    expect(res.deletedLocally).toBe(true);
    expect(res.deletedFromSupabase).toBe(false);
    expect(await fetchSavedProLogs('guest-demo')).toHaveLength(1);
  });
});
