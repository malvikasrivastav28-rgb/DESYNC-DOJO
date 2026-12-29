import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DesyncDojoShell } from '../../App';
import { AuthPortal } from '../AuthPortal';

describe('PRD 4.1 — Game Title Screen AuthPortal & Session-Aware Shell', () => {
  it('renders the real game title screen with full-bleed cover art, chunky PRESS START, and no inline form box', () => {
    const html = renderToStaticMarkup(<AuthPortal onAuthenticated={() => {}} />);

    expect(html).toContain('data-visual-mode="gamified"');
    expect(html).toContain('src="/art/login-night.webp"');
    expect(html).toContain('DESYNC DOJO');
    expect(html).toContain('Play the run. Catch the desync. Fix the code.');
    expect(html).toContain('Play Demo');
    expect(html).toContain('Sign In / Sign Up');
    expect(html).toContain('Pro Workstation');
    expect(html).not.toContain('underline');
    // Inline email/password form must NOT sit on the cover art by default
    expect(html).not.toContain('data-testid="auth-signin-modal"');
    expect(html).not.toContain('data-testid="auth-email-input"');
  });

  it('opens the centered frosted-glass Sign In / Sign Up modal when requested', () => {
    const html = renderToStaticMarkup(
      <AuthPortal onAuthenticated={() => {}} initialAuthModalOpen={true} />,
    );

    expect(html).toContain('data-testid="auth-signin-modal"');
    expect(html).toContain('Sign In');
    expect(html).toContain('Sign Up');
    expect(html).toContain('Email Address');
    expect(html).toContain('Password');
  });

  it('renders the clean zero-gamification Pro portal and inline errors', () => {
    const html = renderToStaticMarkup(
      <AuthPortal
        onAuthenticated={() => {}}
        initialPreferProMode={true}
        initialError="Invalid login credentials"
      />,
    );

    expect(html).toContain('data-visual-mode="pro"');
    expect(html).toContain('PRO WORKSPACE');
    expect(html).toContain('Play as Guest (Instant Demo)');
    expect(html).toContain('Invalid login credentials');
    expect(html).not.toContain('XP');
    expect(html).not.toContain('shadow-[0_0_');
  });

  it('shows session identity and Sign Out in the top nav for guest and authenticated sessions', () => {
    const guestHtml = renderToStaticMarkup(
      <DesyncDojoShell
        authSession={{
          kind: 'guest',
          userId: 'guest-demo',
          email: null,
          displayName: 'Guest Challenger',
        }}
        onSignOut={() => {}}
      />,
    );
    expect(guestHtml).toContain('data-testid="auth-sign-out-btn"');
    expect(guestHtml).toContain('Sign Out');

    const proHtml = renderToStaticMarkup(
      <DesyncDojoShell
        initialMode="pro"
        authSession={{
          kind: 'authenticated',
          userId: 'user-42',
          email: 'ninja@dojo.dev',
          displayName: 'ninja',
        }}
        onSignOut={() => {}}
      />,
    );
    expect(proHtml).toContain('ninja@dojo.dev');
    expect(proHtml).toContain('Sign Out');
    expect(proHtml).not.toContain('gamified-player-hud');
  });
});
