import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SPRITE_DOJO_QUESTS } from '../../lib/dojoSpriteRunner';
import { DojoMissionsMode } from '../DojoMissionsMode';

describe('PRD 3.2 — Sprite DojoMissionsMode (Ronin vs. Kitsune Sentinel)', () => {
  it('renders all 3 real-sprite Dojo quests, Sensei clue, code editor, and RUN & FIX button', () => {
    const html = renderToStaticMarkup(
      <DojoMissionsMode solvedQuestIds={[]} />,
    );

    expect(html).toContain('data-testid="dojo-quest-split-screen"');
    expect(html).toContain('The Ghost Comet');
    expect(html).toContain('+100 XP');
    expect(html).toContain('Beginner');

    expect(html).toContain('The Unlucky Volley');
    expect(html).toContain('+150 XP');
    expect(html).toContain('Intermediate');

    expect(html).toContain('The Late Parry');
    expect(html).toContain('+200 XP');
    expect(html).toContain('Advanced');

    expect(html).toContain('data-testid="aether-parry-viewport"');
    expect(html).toContain('data-testid="dojo-diff-strip"');
    expect(html).toContain('stepCometFlight()');
    expect(html).toContain('Case #01 — The Ghost Comet');
    expect(html).toContain('Hint');
    expect(html).toContain('Math.fround');
    expect(html).toContain('RUN &amp; FIX');
    expect(html).toContain('Reset');
    expect(html).toContain('Solution');
  });

  it('displays QUEST CLEARED! +100 XP dawn card and Next Quest button when solution passes 150/150 Green', () => {
    const solvedHtml = renderToStaticMarkup(
      <DojoMissionsMode
        solvedQuestIds={['quest-1-ghost-bullet']}
        initialQuestId="quest-1-ghost-bullet"
        initialCodeOverride={SPRITE_DOJO_QUESTS[0].solutionCode}
      />,
    );

    expect(solvedHtml).toContain('150/150 Green');
    expect(solvedHtml).toContain('QUEST CLEARED! +100 XP');
    expect(solvedHtml).toContain('First Fix');
    expect(solvedHtml).toContain('/art/success-dawn.webp');
    expect(solvedHtml).toContain('Next: The Unlucky Volley');
  });

  it('renders inline syntax error diagnostics without crashing', () => {
    const errorHtml = renderToStaticMarkup(
      <DojoMissionsMode
        solvedQuestIds={[]}
        initialQuestId="quest-2-unlucky-crit"
        initialCodeOverride="function computeCometAngle( {"
      />,
    );

    expect(errorHtml).toContain('data-testid="dojo-code-error"');
    expect(errorHtml).toContain('Syntax Error:');
  });
});
