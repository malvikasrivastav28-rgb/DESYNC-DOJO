import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_INITIAL_SEED,
  EMPTY_INPUT,
  classifyCheckpointStores,
  classifyTick,
  cloneSimState,
  createCheckpointStore,
  createInitialState,
  diffStates,
  stepSimulation,
  type InputFrame,
} from '../index';

describe('PRD 1.3 — Same-Tick Classifier & Deep Variable Diff', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('classifies matching states as green and tolerates sub-1e-9 float noise', () => {
    const input: InputFrame = { ...EMPTY_INPUT, right: true, shoot: true };
    const server = stepSimulation(createInitialState(DEFAULT_INITIAL_SEED), input);
    const client = stepSimulation(createInitialState(DEFAULT_INITIAL_SEED), input);

    const exactResult = classifyTick(server, client, false);
    expect(exactResult.status).toBe('green');
    expect(exactResult.diffs).toEqual([]);
    expect(exactResult.tick).toBe(1);

    // Perturb by 5e-11 (< 1e-9 tolerance): hashes differ, but recursive diff treats as synced Green
    const noisyClient = cloneSimState(client);
    noisyClient.p1.x += 5e-11;
    noisyClient.bullets[0].y -= 2e-10;

    const noisyResult = classifyTick(server, noisyClient, false);
    expect(noisyResult.status).toBe('green');
    expect(noisyResult.diffs).toEqual([]);
  });

  it('produces Yellow ticks during lag-only prediction that recover cleanly to Green — never Red', () => {
    const LAG_TICKS = 8;
    const TOTAL_TICKS = 70;

    const serverStore = createCheckpointStore();
    const clientStore = createCheckpointStore();

    let serverState = createInitialState(0x77777777);
    let clientState = createInitialState(0x77777777);
    serverStore.record(serverState);
    clientStore.record(clientState);

    const authoritativeInputs: InputFrame[] = [];

    for (let t = 0; t < TOTAL_TICKS; t += 1) {
      const trueInput: InputFrame = {
        up: t >= 20 && t < 40,
        down: t >= 40 && t < 60,
        left: false,
        right: t < 35,
        shoot: t % 10 === 0,
      };
      authoritativeInputs.push(trueInput);

      // Authoritative server steps true input
      serverState = stepSimulation(serverState, trueInput, {});
      serverStore.record(serverState, trueInput);

      // During lag spike (ticks 15..45), pretend Client temporarily mispredicted remote/delayed input
      const clientPredictedInput: InputFrame =
        t >= 15 && t <= 45 ? { ...trueInput, up: !trueInput.up } : trueInput;

      clientState = stepSimulation(clientState, clientPredictedInput, {});
      clientStore.record(clientState, clientPredictedInput);

      // Delayed Server packet arrives for `confirmedTick = (t + 1) - LAG_TICKS`
      const currentTick = t + 1;
      const confirmedTick = Math.max(0, currentTick - LAG_TICKS);

      if (confirmedTick > 0) {
        // Reconcile confirmed tick and re-predict unconfirmed tail
        const reconciledFrom = confirmedTick - 1;
        const reconcileInputs = [
          authoritativeInputs[confirmedTick - 1],
          ...Array.from({ length: currentTick - confirmedTick }, (_, idx) => {
            const futureTickIdx = confirmedTick + idx;
            return futureTickIdx >= 15 && futureTickIdx <= 45
              ? {
                  ...authoritativeInputs[futureTickIdx],
                  up: !authoritativeInputs[futureTickIdx].up,
                }
              : authoritativeInputs[futureTickIdx];
          }),
        ];
        const updated = clientStore.resimulateFrom(reconciledFrom, reconcileInputs, {});
        clientState = cloneSimState(updated[updated.length - 1].state);
      }

      const timeline = classifyCheckpointStores(serverStore, clientStore, {
        confirmedServerTick: confirmedTick,
      });

      // Every single tick in a lag-only run must NEVER be classified as Red
      expect(timeline.some((entry) => entry.status === 'red')).toBe(false);

      // While currentTick > 0, ticks beyond confirmedTick must be Yellow
      const yellowEntries = timeline.filter((entry) => entry.status === 'yellow');
      expect(yellowEntries.length).toBe(currentTick - confirmedTick);

      // All confirmed ticks <= confirmedTick must have recovered to Green
      for (const entry of timeline) {
        if (entry.tick <= confirmedTick) {
          expect(entry.status).toBe('green');
          expect(entry.diffs).toEqual([]);
        } else {
          expect(entry.status).toBe('yellow');
        }
      }
    }

    // Drain remaining in-flight lag packets at end of burst and reconcile to current head
    clientStore.resimulateFrom(0, authoritativeInputs, {});
    const finalTimeline = classifyCheckpointStores(serverStore, clientStore, {
      confirmedServerTick: TOTAL_TICKS,
    });

    expect(finalTimeline.every((entry) => entry.status === 'green')).toBe(true);
    expect(finalTimeline.some((entry) => entry.status === 'red')).toBe(false);
  });

  it('flags float math bugs as Red and returns exact paths like bullets[0].y formatted to 4 decimals', () => {
    let server = createInitialState(0x11223344);
    let client = createInitialState(0x11223344);

    // Tick 1: Fire projectile
    const shootInput: InputFrame = { ...EMPTY_INPUT, shoot: true };
    server = stepSimulation(server, shootInput, {});
    client = stepSimulation(client, shootInput, { float: true });

    // Advance 3 more ticks so float drift accumulates
    for (let i = 0; i < 3; i += 1) {
      server = stepSimulation(server, EMPTY_INPUT, {});
      client = stepSimulation(client, EMPTY_INPUT, { float: true });
    }

    const result = classifyTick(server, client, false);
    expect(result.status).toBe('red');

    const paths = result.diffs.map((d) => d.path);
    expect(paths).toContain('bullets[0].y');
    expect(paths).toContain('bullets[0].x');

    const bulletYDiff = result.diffs.find((d) => d.path === 'bullets[0].y')!;
    expect(bulletYDiff.server).toMatch(/^-?\d+\.\d{4}$/);
    expect(bulletYDiff.client).toMatch(/^-?\d+\.\d{4}$/);
    expect(bulletYDiff.server).not.toBe(bulletYDiff.client);
  });

  it('flags order bugs as Red and returns exact paths such as p2.hp upon collision divergence', () => {
    let server = createInitialState(0x42424242);
    let client = createInitialState(0x42424242);

    let impactDiffFound = false;

    for (let t = 0; t < 150; t += 1) {
      const input: InputFrame = {
        up: t % 80 < 40,
        down: t % 80 >= 40,
        left: false,
        right: false,
        shoot: true,
      };

      server = stepSimulation(server, input, {});
      client = stepSimulation(client, input, { order: true });

      const classification = classifyTick(server, client, false);
      if (
        classification.status === 'red' &&
        classification.diffs.some((d) => d.path === 'p2.hp')
      ) {
        const hpDiff = classification.diffs.find((d) => d.path === 'p2.hp')!;
        // Integer HP values stay clean integer strings (e.g., "90" vs "100")
        expect(hpDiff.server).toMatch(/^\d+$/);
        expect(hpDiff.client).toMatch(/^\d+$/);
        expect(hpDiff.server).not.toBe(hpDiff.client);
        impactDiffFound = true;
        break;
      }
    }

    expect(impactDiffFound).toBe(true);
  });

  it('flags rng bugs as Red with rngState and bullet spread diffs, and safely catches NaN / custom nested objects', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.95);

    const initial = createInitialState(0xabcdef12);
    const server = stepSimulation(initial, { ...EMPTY_INPUT, shoot: true }, {});
    const client = stepSimulation(initial, { ...EMPTY_INPUT, shoot: true }, { rng: true });

    const rngClassification = classifyTick(server, client, false);
    expect(rngClassification.status).toBe('red');
    expect(rngClassification.diffs.map((d) => d.path)).toContain('rngState');
    expect(rngClassification.diffs.map((d) => d.path)).toContain('bullets[0].vy');

    // Verify NaN is caught and never swallowed by IEEE-754 NaN comparisons
    const nanClient = cloneSimState(server);
    nanClient.p1.x = Number.NaN;
    const nanClassification = classifyTick(server, nanClient, false);
    expect(nanClassification.status).toBe('red');
    expect(nanClassification.diffs).toContainEqual({
      path: 'p1.x',
      server: '70',
      client: 'NaN',
    });

    // Verify recursive diff works on arbitrary nested Pro Mode JSON objects
    const customDiffs = diffStates(
      { players: [{ pos: { x: 10.123456, y: 20 } }], round: 2 },
      { players: [{ pos: { x: 10.654321, y: 20 } }], round: 2 },
    );
    expect(customDiffs).toEqual([
      {
        path: 'players[0].pos.x',
        server: '10.1235',
        client: '10.6543',
      },
    ]);
  });
});
