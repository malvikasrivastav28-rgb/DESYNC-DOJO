import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, RotateCcw, Waves } from 'lucide-react';
import {
  AetherParryCanvas,
  AnimeBackdrop,
  StateDiffInspector,
  TimelineScrubber,
} from '../components';
import {
  EMPTY_PARRY_INPUT,
  createAetherParrySession,
  type AetherParryHazards,
  type AetherParryOutcome,
  type AetherParrySession,
} from '../engine/aetherParry';
import { playArcadeSfx } from '../lib/arcadeSfx';

export interface ChaosSandboxModeProps {
  sfxMuted?: boolean;
  initialHazards?: Partial<AetherParryHazards>;
  initialLiveRunning?: boolean;
  prewarmTicks?: number;
  initialInspectedTick?: number;
  initialAutoDemoWave?: boolean;
}

const FAULT_ITEMS: ReadonlyArray<{
  key: keyof AetherParryHazards;
  label: string;
  tag: string;
  severity: 'yellow' | 'red';
  tip: string;
}> = [
  {
    key: 'lag',
    label: 'Lag Spike',
    tag: 'Yellow',
    severity: 'yellow',
    tip: 'Temporary yellow lag ghost orb that reconciles back to Green',
  },
  {
    key: 'float',
    label: 'Float Drift',
    tag: 'Red',
    severity: 'red',
    tip: 'Math.fround() curve peels Client orb away mid-flight',
  },
  {
    key: 'rng',
    label: 'Bad RNG',
    tag: 'Red',
    severity: 'red',
    tip: 'Math.random() bounce angle splits orbs on wall/rival bounce',
  },
  {
    key: 'order',
    label: 'Wrong Order',
    tag: 'Red',
    severity: 'red',
    tip: 'Parry checked BEFORE moving orb (ghosts through blade)',
  },
];

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function ChaosSandboxMode({
  sfxMuted = false,
  initialHazards,
  initialLiveRunning,
  prewarmTicks = 0,
  initialInspectedTick,
  initialAutoDemoWave = true,
}: ChaosSandboxModeProps) {
  const sessionRef = useRef<AetherParrySession | null>(null);
  if (!sessionRef.current) {
    const s = createAetherParrySession(0xae74e91, initialAutoDemoWave);
    if (initialHazards) {
      s.setHazards({
        lag: false,
        float: false,
        rng: false,
        order: false,
        ...initialHazards,
      });
    }
    for (let i = 0; i < prewarmTicks; i += 1) {
      s.step({ ...EMPTY_PARRY_INPUT, slash: i % 30 === 0 });
    }
    sessionRef.current = s;
  }
  const session = sessionRef.current;

  const keysRef = useRef<{
    left: boolean;
    right: boolean;
    up: boolean;
    down: boolean;
    slash: boolean;
    dash: boolean;
  }>({
    left: false,
    right: false,
    up: false,
    down: false,
    slash: false,
    dash: false,
  });
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const pendingSlashRef = useRef<boolean>(false);
  const autoPlayRef = useRef<boolean>(false);

  const [showStartOverlay, setShowStartOverlay] = useState<boolean>(
    initialLiveRunning === undefined && prewarmTicks === 0,
  );
  const [autoDemoWave, setAutoDemoWave] = useState<boolean>(() =>
    session.getAutoDemoWave(),
  );
  const [hazards, setHazards] = useState<AetherParryHazards>(() =>
    session.getHazards(),
  );
  const [splitView, setSplitView] = useState<boolean>(false);
  const [autoPlay, setAutoPlay] = useState<boolean>(false);
  const [isLiveRunning, setIsLiveRunning] = useState<boolean>(() =>
    initialLiveRunning !== undefined ? initialLiveRunning : prewarmTicks > 0,
  );
  const [inspectedTick, setInspectedTick] = useState<number>(() =>
    initialInspectedTick !== undefined ? initialInspectedTick : session.getLatestTick(),
  );
  const [outcome, setOutcome] = useState<AetherParryOutcome | null>(() =>
    session.getOutcome(),
  );
  const [showInspector, setShowInspector] = useState<boolean>(false);
  const [, setRev] = useState<number>(0);

  useEffect(() => {
    autoPlayRef.current = autoPlay;
  }, [autoPlay]);

  const handleStartDuel = useCallback(() => {
    setShowStartOverlay(false);
    setOutcome(null);
    setIsLiveRunning(true);
    playArcadeSfx('tab', { sfxMuted, isProMode: false });
  }, [sfxMuted]);

  // Keyboard controls: W/S / Up/Down Move Blade, Space Parry Slash (also dismisses Start Overlay)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const updateKey = (code: string, key: string, down: boolean): boolean => {
      const next = { ...keysRef.current };
      let matched = true;
      if (code === 'KeyA' || code === 'ArrowLeft') {
        next.left = down;
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        next.right = down;
      } else if (code === 'KeyW' || code === 'ArrowUp') {
        next.up = down;
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        next.down = down;
      } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
        next.dash = down;
      } else if (code === 'Space' || key === ' ') {
        next.slash = down;
        if (down && showStartOverlay) {
          setShowStartOverlay(false);
          setIsLiveRunning(true);
        }
      } else {
        matched = false;
      }

      if (matched) {
        if (down && autoPlayRef.current) {
          autoPlayRef.current = false;
          setAutoPlay(false);
        }
        keysRef.current = next;
      }
      return matched;
    };

    const onDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target)) return;
      const handled = updateKey(e.code, e.key, true);
      if (handled && (e.code === 'Space' || e.code.startsWith('Arrow'))) {
        e.preventDefault();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (isEditableElement(e.target)) return;
      const handled = updateKey(e.code, e.key, false);
      if (handled && e.code === 'Space') e.preventDefault();
    };
    const onBlur = () => {
      keysRef.current = {
        left: false,
        right: false,
        up: false,
        down: false,
        slash: false,
        dash: false,
      };
    };

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [showStartOverlay]);

  // Deterministic 60Hz Duel Loop
  useEffect(() => {
    if (!isLiveRunning || typeof window === 'undefined') return undefined;

    const timer = window.setInterval(() => {
      const s = sessionRef.current;
      if (!s) return;

      const latestClient = s.getSnapshotAtTick(s.getLatestTick()).clientState;
      let input;

      if (autoPlayRef.current) {
        const approaching =
          latestClient.orb.vx < 0 &&
          !latestClient.orb.reflected &&
          latestClient.orb.x - latestClient.player.x < 104 &&
          latestClient.orb.x > latestClient.player.x - 10;
        input = {
          pointerX: null,
          pointerY: latestClient.orb.y,
          left: false,
          right: false,
          up: false,
          down: false,
          slash: approaching && latestClient.player.parryCooldown <= 0,
          dash: false,
        };
      } else {
        input = {
          pointerX: pointerPosRef.current?.x ?? null,
          pointerY: pointerPosRef.current?.y ?? null,
          left: keysRef.current.left,
          right: keysRef.current.right,
          up: keysRef.current.up,
          down: keysRef.current.down,
          slash: keysRef.current.slash || pendingSlashRef.current,
          dash: keysRef.current.dash,
        };
        pendingSlashRef.current = false;
      }

      const snap = s.step(input);
      setInspectedTick(snap.tick);
      setHazards(s.getHazards());
      setRev((r) => r + 1);

      // Rising-pitch Web Audio parry chime & clash boom on miss
      if (snap.clientState.lastEvent === 'parry') {
        playArcadeSfx('parry', {
          sfxMuted,
          isProMode: false,
          combo: snap.clientState.combo,
        });
      } else if (snap.clientState.lastEvent === 'goal_hit') {
        playArcadeSfx('clash', { sfxMuted, isProMode: false });
      } else if (snap.clientState.lastEvent === 'rival_deflect') {
        playArcadeSfx('tab', { sfxMuted, isProMode: false });
      }

      const nextOutcome = s.getOutcome();
      if (nextOutcome) {
        setOutcome(nextOutcome);
        setIsLiveRunning(false);
        playArcadeSfx(
          nextOutcome.kind === 'victory' ? 'celebration' : 'clash',
          { sfxMuted, isProMode: false },
        );
      }
    }, 16);

    return () => window.clearInterval(timer);
  }, [isLiveRunning, sfxMuted]);

  const handleToggleAutoDemo = useCallback(() => {
    const next = !session.getAutoDemoWave();
    session.setAutoDemoWave(next);
    setAutoDemoWave(next);
    playArcadeSfx('tab', { sfxMuted, isProMode: false });
  }, [session, sfxMuted]);

  const handleToggleHazard = useCallback(
    (key: keyof AetherParryHazards) => {
      const next = session.toggleHazard(key);
      setHazards(next);
      playArcadeSfx(next[key] && key !== 'lag' ? 'clash' : 'tab', {
        sfxMuted,
        isProMode: false,
      });
    },
    [session, sfxMuted],
  );

  const handleReset = useCallback(() => {
    const snap = session.reset();
    setShowStartOverlay(false);
    setOutcome(null);
    setHazards(session.getHazards());
    setInspectedTick(snap.tick);
    setShowInspector(false);
    setIsLiveRunning(true);
    setRev((r) => r + 1);
    playArcadeSfx('tab', { sfxMuted, isProMode: false });
  }, [session, sfxMuted]);

  const handleRewindSplit = useCallback(
    (fatalTick: number) => {
      setOutcome(null);
      setIsLiveRunning(false);
      setShowInspector(true);
      setInspectedTick(fatalTick);
      playArcadeSfx('clash', { sfxMuted, isProMode: false });
    },
    [sfxMuted],
  );

  const handleSelectTick = useCallback((tick: number) => {
    setShowStartOverlay(false);
    setIsLiveRunning(false);
    setShowInspector(true);
    setInspectedTick(tick);
  }, []);

  const handlePlayChange = useCallback(
    (playing: boolean) => {
      if (playing) {
        setShowStartOverlay(false);
        setOutcome(null);
        setInspectedTick(session.getLatestTick());
        setIsLiveRunning(true);
      } else {
        setIsLiveRunning(false);
      }
    },
    [session],
  );

  const handleSlashClick = useCallback(() => {
    if (showStartOverlay) {
      handleStartDuel();
      return;
    }
    if (!isLiveRunning) return;
    pendingSlashRef.current = true;
    setTimeout(() => {
      pendingSlashRef.current = false;
    }, 45);
  }, [isLiveRunning, showStartOverlay, handleStartDuel]);

  const activeSnap = session.getSnapshotAtTick(inspectedTick);
  const timeline = session.getTimeline();
  const confirmedTick = session.getConfirmedServerTick();
  const showLagDelay = isLiveRunning && hazards.lag && activeSnap.tick > confirmedTick;
  const lagBehindTicks = showLagDelay
    ? Math.max(0, activeSnap.tick - confirmedTick)
    : 0;

  const diffServer = useMemo(
    () => ({
      tick: activeSnap.tick,
      orb: {
        x: activeSnap.serverState.orb.x,
        y: activeSnap.serverState.orb.y,
        vx: activeSnap.serverState.orb.vx,
        vy: activeSnap.serverState.orb.vy,
      },
      parries: activeSnap.serverState.parries,
      player: { hearts: activeSnap.serverState.player.hearts },
      rngState: activeSnap.serverState.rngState,
    }),
    [activeSnap],
  );

  const diffClient = useMemo(
    () => ({
      tick: activeSnap.tick,
      orb: {
        x: activeSnap.clientState.orb.x,
        y: activeSnap.clientState.orb.y,
        vx: activeSnap.clientState.orb.vx,
        vy: activeSnap.clientState.orb.vy,
      },
      parries: activeSnap.clientState.parries,
      player: { hearts: activeSnap.clientState.player.hearts },
      rngState: activeSnap.clientState.rngState,
    }),
    [activeSnap],
  );

  return (
    <div data-testid="chaos-arena-banner" className="relative flex w-full flex-col">
      <AnimeBackdrop imageSrc="/art/arena-sky.webp" variant="arena" />

      {/* 1. FULL-BLEED AETHER PARRY DUEL */}
      <AetherParryCanvas
        serverState={activeSnap.serverState}
        clientState={activeSnap.clientState}
        classification={activeSnap.classification}
        backdropSrc="/art/arena-sky.webp"
        splitView={splitView}
        onToggleSplitView={() => setSplitView((v) => !v)}
        demoBanner={activeSnap.demoBanner}
        orbDeltaPx={activeSnap.orbDeltaPx}
        lagBehindTicks={lagBehindTicks}
        showStartOverlay={showStartOverlay}
        onStartDuel={handleStartDuel}
        outcome={outcome}
        onRetry={handleReset}
        onRewindSplit={handleRewindSplit}
        onPointerMoveLogical={(pos) => {
          pointerPosRef.current = pos;
        }}
        onSlashClick={handleSlashClick}
      />

      {/* 2. COMPACT BORDERLESS FROSTED-GLASS FAULT STRIP */}
      <div
        data-testid="chaos-hazard-switches"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8EEF7]/12 bg-[#0A1424]/78 px-4 py-2.5 backdrop-blur-md"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              handleToggleAutoDemo();
            }}
            aria-pressed={autoDemoWave}
            data-testid="parry-autodemo-toggle"
            title="Automatically escalates Green → Lag Spike → Float Drift"
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-semibold transition-colors ${
              autoDemoWave
                ? 'bg-[#5CD8EC]/20 text-[#5CD8EC] ring-1 ring-[#5CD8EC]/60'
                : 'bg-[#13233D]/65 text-[#7FA3C8] hover:text-[#E8EEF7]'
            }`}
          >
            <Waves className="h-3 w-3" />
            <span>Auto-Demo Wave</span>
          </button>

          <span className="mx-1 h-4 w-px bg-[#E8EEF7]/14" aria-hidden="true" />

          {FAULT_ITEMS.map((item) => {
            const on = hazards[item.key];
            const isYellow = item.severity === 'yellow';
            return (
              <button
                key={item.key}
                type="button"
                role="switch"
                aria-checked={on}
                data-testid={`chaos-switch-${item.key}`}
                title={item.tip}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleToggleHazard(item.key);
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-semibold transition-colors ${
                  on
                    ? isYellow
                      ? 'bg-[#F0C66A]/22 text-[#F0C66A] ring-1 ring-[#F0C66A]/70'
                      : 'bg-[#E56F76]/22 text-[#E56F76] ring-1 ring-[#E56F76]/70'
                    : 'bg-[#13233D]/65 text-[#E8EEF7]/80 hover:bg-[#1F3558]/80'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    on
                      ? isYellow
                        ? 'bg-[#F0C66A]'
                        : 'bg-[#E56F76]'
                      : 'bg-[#E8EEF7]/30'
                  }`}
                />
                <span>{item.label}</span>
                <span className="text-[9px] opacity-65">[{item.tag}]</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              if (showStartOverlay) handleStartDuel();
              setAutoPlay((v) => !v);
            }}
            aria-pressed={autoPlay}
            data-testid="parry-autoplay-toggle"
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-3 py-1 font-mono text-[10px] font-semibold transition-colors ${
              autoPlay
                ? 'bg-[#65C99A]/22 text-[#65C99A] ring-1 ring-[#65C99A]/60'
                : 'bg-[#13233D]/65 text-[#7FA3C8] hover:text-[#E8EEF7]'
            }`}
          >
            <Bot className="h-3 w-3" />
            <span>Auto-Play</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              handleReset();
            }}
            data-testid="chaos-reset-arena-btn"
            className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#1F3558]/80 px-3 py-1 font-mono text-[10px] font-semibold text-[#E8EEF7] hover:bg-[#2A4673]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* 3. FRAMELESS 3-COLOR TIMELINE */}
      <TimelineScrubber
        frames={timeline}
        currentTick={activeSnap.tick}
        isPlaying={isLiveRunning}
        onSelectTick={handleSelectTick}
        onPlayStateChange={handlePlayChange}
        onJumpToFirstRedTick={() => {
          setShowInspector(true);
          playArcadeSfx('clash', { sfxMuted, isProMode: false });
        }}
        isProMode={false}
        frameless={true}
      />

      {/* 4. STATE DIFF INSPECTOR (opened on scrub, Split View, or Rewind to Split) */}
      {!showStartOverlay && (showInspector || splitView || !isLiveRunning) && (
        <div className="border-t border-[#E8EEF7]/12 px-4 py-3">
          <StateDiffInspector
            serverState={diffServer}
            clientState={diffClient}
            classification={activeSnap.classification}
            isProMode={false}
          />
        </div>
      )}
    </div>
  );
}

export default ChaosSandboxMode;
