import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Eye,
  Lightbulb,
  Play,
  RotateCcw,
} from 'lucide-react';
import { AetherParryCanvas, TimelineScrubber } from '../components';
import { playArcadeSfx } from '../lib/arcadeSfx';
import {
  DOJO_QUEST_TICK_COUNT,
  getDojoQuestById,
  type DojoQuestDefinition,
  type DojoQuestId,
} from '../lib/dojoQuests';
import {
  SPRITE_DOJO_QUESTS,
  getNextSpriteQuest,
  getSpriteQuestMeta,
  runSpriteQuestVerification,
  type SpriteQuestVerificationResult,
} from '../lib/dojoSpriteRunner';

export interface QuestClearedEvent {
  quest: DojoQuestDefinition;
  submittedCode: string;
  elapsedMs: number;
}

export interface DojoMissionsModeProps {
  solvedQuestIds: readonly string[];
  onQuestCleared?: (event: QuestClearedEvent) => void;
  sfxMuted?: boolean;
  initialQuestId?: DojoQuestId;
  initialCodeOverride?: string;
}

export function DojoMissionsMode({
  solvedQuestIds,
  onQuestCleared,
  sfxMuted = false,
  initialQuestId = 'quest-1-ghost-bullet',
  initialCodeOverride,
}: DojoMissionsModeProps) {
  const [activeQuestId, setActiveQuestId] = useState<DojoQuestId>(initialQuestId);
  const [codeByQuest, setCodeByQuest] = useState<Record<DojoQuestId, string>>(() => ({
    'quest-1-ghost-bullet':
      initialQuestId === 'quest-1-ghost-bullet' && initialCodeOverride !== undefined
        ? initialCodeOverride
        : SPRITE_DOJO_QUESTS[0].starterCode,
    'quest-2-unlucky-crit':
      initialQuestId === 'quest-2-unlucky-crit' && initialCodeOverride !== undefined
        ? initialCodeOverride
        : SPRITE_DOJO_QUESTS[1].starterCode,
    'quest-3-teleporting-dash':
      initialQuestId === 'quest-3-teleporting-dash' && initialCodeOverride !== undefined
        ? initialCodeOverride
        : SPRITE_DOJO_QUESTS[2].starterCode,
  }));

  const [hintOpen, setHintOpen] = useState(false);
  const [solutionOpen, setSolutionOpen] = useState(false);
  const [splitView, setSplitView] = useState(false);
  const [syncSweepActive, setSyncSweepActive] = useState(false);

  const [result, setResult] = useState<SpriteQuestVerificationResult>(() =>
    runSpriteQuestVerification(
      initialQuestId,
      initialCodeOverride !== undefined
        ? initialCodeOverride
        : getSpriteQuestMeta(initialQuestId).starterCode,
    ),
  );

  // Auto-open directly on the dramatic dual-comet split tick!
  const [currentTick, setCurrentTick] = useState<number>(() =>
    result.passed ? 42 : result.peakVisualTick,
  );
  const [isPlaying, setIsPlaying] = useState(false);

  const meta = useMemo(() => getSpriteQuestMeta(activeQuestId), [activeQuestId]);
  const nextMeta = useMemo(
    () => getNextSpriteQuest(activeQuestId),
    [activeQuestId],
  );
  const currentCode = codeByQuest[activeQuestId];

  useEffect(() => {
    setSyncSweepActive(false);
  }, [activeQuestId]);

  useEffect(() => {
    if (!syncSweepActive || typeof window === 'undefined') return undefined;
    const t = window.setTimeout(() => setSyncSweepActive(false), 1100);
    return () => window.clearTimeout(t);
  }, [syncSweepActive]);

  useEffect(() => {
    if (!isPlaying || typeof window === 'undefined') return undefined;
    const maxTick = result.classifications[result.classifications.length - 1]?.tick ?? 0;
    const timer = window.setInterval(() => {
      setCurrentTick((prev) => (prev >= maxTick ? 0 : prev + 1));
    }, 32);
    return () => window.clearInterval(timer);
  }, [isPlaying, result.classifications]);

  const handleSelectQuest = useCallback(
    (questId: DojoQuestId) => {
      if (questId === activeQuestId) return;
      setHintOpen(false);
      setSolutionOpen(false);
      setSyncSweepActive(false);
      setActiveQuestId(questId);
      const nextRes = runSpriteQuestVerification(questId, codeByQuest[questId]);
      setResult(nextRes);
      setCurrentTick(nextRes.passed ? 42 : nextRes.peakVisualTick);
      setIsPlaying(false);
      playArcadeSfx('tab', { sfxMuted, isProMode: false });
    },
    [activeQuestId, codeByQuest, sfxMuted],
  );

  const handleCodeChange = (nextCode: string) => {
    setCodeByQuest((prev) => ({ ...prev, [activeQuestId]: nextCode }));
  };

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      handleCodeChange(currentCode.slice(0, start) + '  ' + currentCode.slice(end));
      requestAnimationFrame(() => {
        target.selectionStart = start + 2;
        target.selectionEnd = start + 2;
      });
    }
  };

  const handleRunAndFix = useCallback(() => {
    const nextRes = runSpriteQuestVerification(activeQuestId, currentCode);
    setResult(nextRes);

    if (!nextRes.ok) {
      setIsPlaying(false);
      playArcadeSfx('clash', { sfxMuted, isProMode: false });
      return;
    }

    if (nextRes.passed) {
      setSyncSweepActive(true);
      setCurrentTick(0);
      setIsPlaying(true);
      playArcadeSfx('celebration', { sfxMuted, isProMode: false });
      const questDef = getDojoQuestById(activeQuestId);
      onQuestCleared?.({
        quest: {
          ...questDef,
          title: meta.title,
          caseTitle: `Case #0${meta.number} — ${meta.title}`,
        },
        submittedCode: currentCode,
        elapsedMs: nextRes.elapsedMs,
      });
    } else {
      setIsPlaying(false);
      setCurrentTick(nextRes.peakVisualTick);
      playArcadeSfx('clash', { sfxMuted, isProMode: false });
    }
  }, [activeQuestId, currentCode, meta, onQuestCleared, sfxMuted]);

  const handleReset = useCallback(() => {
    const starter = meta.starterCode;
    setCodeByQuest((prev) => ({ ...prev, [activeQuestId]: starter }));
    const nextRes = runSpriteQuestVerification(activeQuestId, starter);
    setResult(nextRes);
    setSyncSweepActive(false);
    setCurrentTick(nextRes.peakVisualTick);
    setIsPlaying(false);
  }, [activeQuestId, meta]);

  const safeIdx = Math.max(0, Math.min(result.classifications.length - 1, currentTick));
  const activeServer = result.serverFrames[safeIdx] ?? result.serverFrames[0];
  const activeClient = result.clientFrames[safeIdx] ?? result.clientFrames[0];
  const activeCls = result.classifications[safeIdx] ?? result.classifications[0];

  const orbDeltaPx = Math.hypot(
    activeServer.orb.x - activeClient.orb.x,
    activeServer.orb.y - activeClient.orb.y,
  );

  const lines = currentCode.split('\n');
  const lineCount = Math.max(6, lines.length);
  const topDiffs = activeCls.diffs.slice(0, 2);

  return (
    <div
      data-testid="dojo-quest-split-screen"
      className="relative grid min-h-[calc(100vh-56px)] w-full grid-cols-1 overflow-hidden bg-[#0A1424] lg:h-[calc(100vh-56px)] lg:grid-cols-12"
    >
      {/* Subtle darkened full-bleed mission artwork */}
      <img
        src={meta.artPath}
        alt=""
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 h-full w-full object-cover object-center opacity-28 blur-[2px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-[#0A1424]/72 via-[#0A1424]/76 to-[#0A1424]/92"
      />

      {/* LEFT COLUMN (~58%): Real Anime Sprite Crime Scene + Dual Comet Split */}
      <div className="relative z-10 flex flex-col justify-between overflow-y-auto lg:col-span-7">
        <div
          data-testid="dojo-quest-selector"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8EEF7]/12 bg-[#0A1424]/62 px-4 py-2.5 backdrop-blur-md"
        >
          <nav aria-label="Dojo Quest Levels" className="flex flex-wrap items-center gap-1">
            {SPRITE_DOJO_QUESTS.map((q) => {
              const active = q.id === activeQuestId;
              const solved = solvedQuestIds.includes(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  data-testid={`quest-card-${q.number}`}
                  onClick={() => handleSelectQuest(q.id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#F2C27B]/18 text-[#F2C27B] ring-1 ring-[#F2C27B]/45'
                      : 'text-[#7FA3C8] hover:bg-[#13233D]/55 hover:text-[#E8EEF7]'
                  }`}
                >
                  <span className="font-mono text-[10px] font-bold">{q.roman}</span>
                  <span>{q.title}</span>
                  <span className="font-mono text-[10px] opacity-80">
                    +{q.xpReward} XP
                  </span>
                  <span className="sr-only">{q.difficulty}</span>
                  {solved && <CheckCircle2 className="h-3.5 w-3.5 text-[#65C99A]" />}
                </button>
              );
            })}
          </nav>

          <span
            data-testid="dojo-verify-timing"
            className={`font-mono text-[11px] font-bold ${
              result.passed ? 'text-[#65C99A]' : 'text-[#E56F76]'
            }`}
          >
            {result.greenTickCount}/{DOJO_QUEST_TICK_COUNT} Green
          </span>
        </div>

        {/* Real Ronin vs Kitsune Sentinel + Dual Cyan/Crimson Spirit Comets */}
        <div className="flex min-h-0 flex-1 items-center bg-[#0A1424]/40">
          <AetherParryCanvas
            serverState={activeServer}
            clientState={activeClient}
            classification={activeCls}
            backdropSrc={meta.artPath}
            splitView={splitView}
            onToggleSplitView={() => setSplitView((v) => !v)}
            orbDeltaPx={orbDeltaPx}
            compact={true}
          />
        </div>

        <div className="border-t border-[#E8EEF7]/12">
          <TimelineScrubber
            frames={result.classifications}
            currentTick={activeCls.tick}
            isPlaying={isPlaying}
            onSelectTick={setCurrentTick}
            onPlayStateChange={setIsPlaying}
            onJumpToFirstRedTick={() =>
              playArcadeSfx('clash', { sfxMuted, isProMode: false })
            }
            syncSweepActive={syncSweepActive}
            isProMode={false}
            frameless={true}
          />
        </div>

        <div
          data-testid="dojo-diff-strip"
          className={`flex min-h-[46px] flex-col justify-center border-t px-4 py-2 font-mono text-[11px] backdrop-blur-md ${
            activeCls.status === 'red'
              ? 'border-[#E56F76]/35 bg-[#2a0c14]/72 text-[#E8EEF7]'
              : 'border-[#65C99A]/30 bg-[#0d261f]/65 text-[#65C99A]'
          }`}
        >
          {activeCls.status === 'red' && topDiffs.length > 0 ? (
            topDiffs.map((d) => (
              <div key={d.path} className="truncate">
                <span className="font-bold text-[#E56F76]">{d.path}</span>
                <span className="text-[#7FA3C8]"> · SRV </span>
                <span className="text-[#65C99A]">{d.server}</span>
                <span className="text-[#7FA3C8]"> vs CLI </span>
                <span className="text-[#F2C27B]">{d.client}</span>
              </div>
            ))
          ) : (
            <div>
              ✓ Tick #{activeCls.tick} — Server &amp; Client match (0 diffs)
            </div>
          )}
        </div>
      </div>

      {/* RIGHT COLUMN (~42%): Sensei Clue + Code Editor + ▶ RUN & FIX */}
      <div className="relative z-10 flex flex-col justify-between border-t border-[#E8EEF7]/12 bg-[#0A1424]/72 backdrop-blur-md lg:col-span-5 lg:border-t-0 lg:border-l">
        {result.passed ? (
          <section
            role="status"
            data-testid="dojo-quest-victory-card"
            className="dd-dawn-reveal relative overflow-hidden border-b border-[#F2C27B]/50 bg-[#0A1424] px-5 py-4"
          >
            <img
              src="/art/success-dawn.webp"
              alt=""
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[50%_62%] opacity-65"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0A1424]/88 via-[#0A1424]/45 to-[#0A1424]/75" />
            <div className="relative space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-editorial text-xl font-bold text-[#E8EEF7]">
                  <CheckCircle2 className="h-5 w-5 text-[#65C99A]" />
                  QUEST CLEARED! +{meta.xpReward} XP
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#0A1424]/75 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#F2C27B] ring-1 ring-[#F2C27B]/50">
                  <Award className="h-3 w-3" />
                  {meta.badgeTitle}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[#65C99A]">
                  {DOJO_QUEST_TICK_COUNT}/{DOJO_QUEST_TICK_COUNT} Green · {result.elapsedMs.toFixed(1)}ms
                </span>
                {nextMeta && (
                  <button
                    type="button"
                    onClick={() => handleSelectQuest(nextMeta.id)}
                    data-testid="dojo-next-quest-btn"
                    className="dd-btn-gold inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold"
                  >
                    <span>Next: {nextMeta.title}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </section>
        ) : (
          <section
            data-testid="dojo-quest-banner"
            className="border-b border-[#E8EEF7]/12 px-5 py-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h1 className="font-editorial text-lg font-bold text-[#E8EEF7]">
                Case #0{meta.number} — {meta.title}
              </h1>
              <span className="font-mono text-[10px] font-bold text-[#F2C27B]">
                +{meta.xpReward} XP
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#E8EEF7]/85">
              {meta.senseiClue}
            </p>

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setHintOpen((v) => !v)}
                data-testid="dojo-hint-toggle"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#F0C66A]/14 px-3 py-1 text-[11px] font-semibold text-[#F0C66A] transition-colors hover:bg-[#F0C66A]/24"
              >
                <Lightbulb className="h-3 w-3" />
                <span>Hint</span>
              </button>
              <button
                type="button"
                onClick={() => setSolutionOpen((v) => !v)}
                data-testid="dojo-solution-toggle"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#13233D]/70 px-3 py-1 text-[11px] font-medium text-[#7FA3C8] transition-colors hover:text-[#E8EEF7]"
              >
                <Eye className="h-3 w-3" />
                <span>Solution</span>
              </button>
            </div>

            {hintOpen && (
              <p
                data-testid="dojo-hint-content"
                className="mt-2.5 border-l-2 border-[#F0C66A] pl-3 text-[11px] text-[#E8EEF7]/90"
              >
                {meta.hint}
              </p>
            )}

            {solutionOpen && (
              <div
                data-testid="dojo-solution-content"
                className="mt-2.5 flex items-start justify-between gap-2 bg-[#0A1424]/85 p-2.5"
              >
                <pre className="overflow-x-auto font-mono text-[11px] text-[#65C99A]">
                  <code>{meta.solutionCode}</code>
                </pre>
                <button
                  type="button"
                  onClick={() => handleCodeChange(meta.solutionCode)}
                  data-testid="dojo-apply-solution-btn"
                  className="shrink-0 cursor-pointer rounded bg-[#65C99A]/18 px-2.5 py-1 text-[10px] font-semibold text-[#65C99A] hover:bg-[#65C99A]/28"
                >
                  Apply
                </button>
              </div>
            )}
          </section>
        )}

        <section
          data-testid="dojo-code-editor-panel"
          className="flex min-h-[210px] flex-1 flex-col overflow-hidden bg-[#08101E]/85"
        >
          <div className="flex items-center justify-between border-b border-[#E8EEF7]/10 px-5 py-2 font-mono text-[11px]">
            <span className="font-semibold text-[#E8EEF7]">
              {meta.functionName}()
            </span>
            <span className="text-[10px] text-[#7FA3C8]">
              {result.passed ? 'Synchronized' : `Check line ${meta.faultyLineNumber}`}
            </span>
          </div>

          <div className="relative flex flex-1 overflow-auto font-mono text-xs leading-7 [color-scheme:dark]">
            <div
              aria-hidden="true"
              className="select-none border-r border-[#E8EEF7]/10 px-3.5 py-3 text-right text-[#7FA3C8]/45"
            >
              {Array.from({ length: lineCount }, (_, idx) => {
                const lineNo = idx + 1;
                const isBugLine = !result.passed && lineNo === meta.faultyLineNumber;
                return (
                  <div
                    key={lineNo}
                    className={isBugLine ? 'font-bold text-[#E56F76]' : ''}
                  >
                    {lineNo}
                  </div>
                );
              })}
            </div>

            <div className="relative flex-1">
              {!result.passed && (
                <div
                  aria-hidden="true"
                  style={{
                    top: `${12 + (meta.faultyLineNumber - 1) * 28}px`,
                    height: '28px',
                  }}
                  className="pointer-events-none absolute right-0 left-0 border-l-2 border-[#E56F76] bg-[#E56F76]/14"
                />
              )}
              <textarea
                id="dojo-code-editor"
                name="dojo-code-editor"
                aria-label="Client Simulation Code Editor"
                data-testid="dojo-code-textarea"
                spellCheck={false}
                rows={Math.max(8, lineCount)}
                value={currentCode}
                onChange={(e) => handleCodeChange(e.target.value)}
                onKeyDown={handleEditorKeyDown}
                className="relative z-10 h-full w-full resize-none bg-transparent p-3 font-mono text-xs leading-7 text-[#E8EEF7] focus:outline-none"
              />
            </div>
          </div>

          {!result.ok && result.errorMessage && (
            <div
              role="alert"
              data-testid="dojo-code-error"
              className="flex items-center gap-2 border-t border-[#E56F76]/45 bg-[#E56F76]/15 px-4 py-2 font-mono text-[11px] text-[#E8EEF7]"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#E56F76]" />
              <span className="truncate">
                <strong className="uppercase text-[#E56F76]">
                  {result.errorType === 'syntax' ? 'Syntax' : 'Runtime'} Error:
                </strong>{' '}
                {result.errorMessage}
              </span>
            </div>
          )}
        </section>

        <div className="flex items-center justify-between gap-3 border-t border-[#E8EEF7]/12 bg-[#0A1424]/82 px-5 py-3">
          <button
            type="button"
            onClick={handleReset}
            data-testid="dojo-reset-code-btn"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#13233D]/70 px-3.5 py-2 text-xs font-semibold text-[#7FA3C8] hover:text-[#E8EEF7]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={handleRunAndFix}
            data-testid="dojo-run-verify-btn"
            className="dd-btn-emerald inline-flex cursor-pointer items-center gap-2 rounded-lg px-6 py-2.5 text-xs font-extrabold tracking-wider uppercase active:translate-y-0.5"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>RUN &amp; FIX</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default DojoMissionsMode;
