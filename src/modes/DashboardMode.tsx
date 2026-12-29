import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileCode2,
  Play,
  RotateCcw,
  Star,
} from 'lucide-react';
import { DOJO_QUESTS, type QuestDifficulty } from '../lib/dojoQuests';
import {
  deleteSavedProLog,
  fetchSavedProLogs,
  type SavedLogRow,
} from '../lib/proLogPersistence';
import type { DojoAuthSession } from '../types/auth';
import type { AppMode, PlayerHudStats } from '../types/modes';

export interface DashboardModeProps {
  authSession: DojoAuthSession | null;
  playerStats: PlayerHudStats;
  solvedQuestIds: readonly string[];
  onPlayQuest: (questId: string) => void;
  onLaunchMode: (mode: Exclude<AppMode, 'dashboard'>) => void;
  onOpenSavedLog: (row: SavedLogRow) => void;
  initialSavedLogs?: SavedLogRow[];
}

type MapNodeId = 'quest-1' | 'quest-2' | 'quest-3' | 'arcade';

interface MapNodeSpec {
  id: MapNodeId;
  symbol: string;
  label: string;
  tooltip: string;
  mystery: string;
  difficulty: string;
  xpLabel: string;
  left: string;
  top: string;
  questId?: string;
  questNumber?: 1 | 2 | 3;
  isArcade?: boolean;
}

const WORLD_NODES: readonly MapNodeSpec[] = [
  {
    id: 'quest-1',
    symbol: 'I',
    label: 'The Ghost Comet',
    tooltip: 'Your cyan comet drifts away from the crimson Server Truth comet. Find the rounding drift.',
    mystery: 'Math.fround() gravity drift peels the Ronin’s comet away from Server truth mid-flight.',
    difficulty: 'Beginner',
    xpLabel: '+100 XP',
    left: '22%',
    top: '58%',
    questId: DOJO_QUESTS[0].id,
    questNumber: 1,
  },
  {
    id: 'arcade',
    symbol: '★',
    label: 'Aether Duel',
    tooltip: 'Parry the Kitsune Sentinel’s comets as the Ronin—then watch cyan & crimson comets split when netcode breaks!',
    mystery: 'Ronin vs. Kitsune Sentinel in 60Hz. Deflect Spirit Comets as lag spikes and live faults split reality.',
    difficulty: 'Live Boss Duel',
    xpLabel: 'Live Arena',
    left: '49%',
    top: '44%',
    isArcade: true,
  },
  {
    id: 'quest-2',
    symbol: 'II',
    label: 'The Unlucky Volley',
    tooltip: 'The Kitsune Sentinel launches comets at different angles on Client vs. Server. Fix the seed.',
    mystery: 'Unseeded Math.random() breaks the Sentinel’s volley angle on the very first frame.',
    difficulty: 'Intermediate',
    xpLabel: '+150 XP',
    left: '72%',
    top: '67%',
    questId: DOJO_QUESTS[1].id,
    questNumber: 2,
  },
  {
    id: 'quest-3',
    symbol: 'III',
    label: 'The Late Parry',
    tooltip: 'Your Katana Parry checks hits before advancing the comet. Fix the update order.',
    mystery: 'Collision runs before comet motion, letting fast shots slip past the Ronin on Server.',
    difficulty: 'Advanced',
    xpLabel: '+200 XP',
    left: '87%',
    top: '38%',
    questId: DOJO_QUESTS[2].id,
    questNumber: 3,
  },
];

function difficultyBadgeClass(d: QuestDifficulty | string): string {
  if (d === 'Beginner') return 'border-[#65C99A]/45 bg-[#65C99A]/15 text-[#65C99A]';
  if (d === 'Intermediate') return 'border-[#F0C66A]/45 bg-[#F0C66A]/15 text-[#F0C66A]';
  if (d === 'Advanced') return 'border-[#9C8FD1]/45 bg-[#9C8FD1]/15 text-[#9C8FD1]';
  return 'border-[#80B8D8]/45 bg-[#80B8D8]/15 text-[#80B8D8]';
}

function formatLogDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

export function DashboardMode({
  authSession,
  solvedQuestIds,
  onPlayQuest,
  onLaunchMode,
  onOpenSavedLog,
  initialSavedLogs,
}: DashboardModeProps) {
  const [savedLogs, setSavedLogs] = useState<SavedLogRow[]>(
    initialSavedLogs ?? [],
  );
  const [logsLoading, setLogsLoading] = useState<boolean>(
    initialSavedLogs === undefined,
  );
  const [selectedNodeId, setSelectedNodeId] = useState<MapNodeId>('quest-1');
  const [logsOpen, setLogsOpen] = useState<boolean>(
    Boolean(initialSavedLogs && initialSavedLogs.length > 0),
  );
  const userId = authSession?.userId ?? null;

  useEffect(() => {
    if (initialSavedLogs !== undefined) return undefined;
    let active = true;
    void fetchSavedProLogs(userId).then((rows) => {
      if (!active) return;
      setSavedLogs(rows);
      setLogsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [userId, initialSavedLogs]);

  const handleDelete = useCallback(
    async (row: SavedLogRow) => {
      setSavedLogs((prev) => prev.filter((r) => r.id !== row.id));
      await deleteSavedProLog(row.id, userId);
    },
    [userId],
  );

  const activeNode =
    WORLD_NODES.find((n) => n.id === selectedNodeId) ?? WORLD_NODES[0];
  const activeSolved = activeNode.questId
    ? solvedQuestIds.includes(activeNode.questId)
    : false;

  const handlePlayActive = () => {
    if (activeNode.isArcade) {
      onLaunchMode('chaos');
    } else if (activeNode.questId) {
      onPlayQuest(activeNode.questId);
    }
  };

  return (
    <div
      data-testid="dashboard-mode"
      className="relative h-[calc(100vh-56px)] min-h-[560px] w-full overflow-hidden bg-[#0A1424]"
    >
      {/* Explicit full-bleed night valley painted artwork */}
      <img
        src="/art/dashboard-valley-night.webp"
        alt="Moonlit valley dojo world map"
        className="pointer-events-none absolute inset-0 z-0 h-full w-full object-cover object-center"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            'radial-gradient(ellipse at 50% 44%, rgba(10, 20, 36, 0.04) 0%, rgba(10, 20, 36, 0.24) 72%, rgba(10, 20, 36, 0.56) 100%)',
        }}
      />

      {/* World Map Interactive Layer */}
      <div
        aria-label="Dojo World Map"
        data-testid="dashboard-quest-map"
        className="relative z-10 h-full w-full"
      >
        {/* Subtle Glowing Dashed SVG Trail connecting all 4 nodes */}
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 z-0 h-full w-full"
        >
          <path
            d="M 22 58 Q 34 40 49 44 T 72 67 Q 81 56 87 38"
            fill="none"
            stroke="rgba(242, 194, 123, 0.28)"
            strokeWidth="1.1"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d="M 22 58 Q 34 40 49 44 T 72 67 Q 81 56 87 38"
            fill="none"
            stroke="#F2C27B"
            strokeWidth="0.45"
            strokeDasharray="1.8 2.2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* 4 Crisp Circular 48px Glowing RPG Map Nodes */}
        {WORLD_NODES.map((node) => {
          const solved = node.questId ? solvedQuestIds.includes(node.questId) : false;
          const isSelected = selectedNodeId === node.id;
          const testId = node.questNumber
            ? `dashboard-quest-${node.questNumber}`
            : 'dashboard-node-arcade';

          return (
            <button
              key={node.id}
              type="button"
              data-testid={testId}
              data-solved={solved ? 'true' : 'false'}
              data-selected={isSelected ? 'true' : 'false'}
              onClick={() => setSelectedNodeId(node.id)}
              onMouseEnter={() => setSelectedNodeId(node.id)}
              aria-label={node.label}
              style={{ left: node.left, top: node.top }}
              className="group absolute z-10 flex -translate-x-1/2 -translate-y-1/2 cursor-pointer flex-col items-center hover:z-30 focus-visible:z-30"
            >
              {/* Frosted-glass hover tooltip right above the node */}
              <span
                role="tooltip"
                data-testid={`node-tooltip-${node.id}`}
                className="pointer-events-none absolute bottom-full mb-3 w-60 rounded-lg border border-[#E8EEF7]/18 bg-[#0A1424]/88 px-3 py-2 text-center text-[11px] leading-snug text-[#E8EEF7] shadow-xl backdrop-blur-md transition-all duration-150 opacity-0 translate-y-1 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100"
              >
                {node.tooltip}
                <span
                  aria-hidden="true"
                  className="absolute top-full left-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1 rotate-45 border-r border-b border-[#E8EEF7]/18 bg-[#0A1424]/88"
                />
              </span>

              {/* Fixed square 48px medallion container so pulse halo stays perfectly circular */}
              <span className="relative flex h-12 w-12 items-center justify-center">
                <span
                  className={`dd-pin-pulse absolute inset-0 rounded-full ${
                    solved
                      ? 'bg-[#65C99A]'
                      : node.isArcade
                        ? 'bg-[#80B8D8]'
                        : 'bg-[#F2C27B]'
                  }`}
                />
                <span
                  className={`relative flex h-12 w-12 items-center justify-center rounded-full border-2 font-editorial text-base font-bold shadow-xl transition-transform ${
                    isSelected ? 'scale-110 ring-4 ring-[#F2C27B]/40' : 'group-hover:scale-105'
                  } ${
                    solved
                      ? 'border-[#E8EEF7] bg-[#65C99A] text-[#0A1424]'
                      : node.isArcade
                        ? 'border-[#E8EEF7] bg-[#80B8D8] text-[#0A1424]'
                        : 'border-[#E8EEF7] bg-[#F2C27B] text-[#0A1424]'
                  }`}
                >
                  {node.isArcade ? (
                    <Star className="h-5 w-5 fill-current" />
                  ) : (
                    node.symbol
                  )}
                </span>
              </span>
              <span
                className={`mt-2 block whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wide transition-colors ${
                  isSelected
                    ? 'bg-[#0A1424]/90 text-[#F2C27B]'
                    : 'bg-[#0A1424]/72 text-[#E8EEF7]'
                }`}
              >
                {node.label}
              </span>
            </button>
          );
        })}

        {/* ONE Compact Bottom-Center RPG Quest Bar */}
        <article
          data-testid="active-quest-card"
          className="dd-glass dd-quest-unlock absolute bottom-5 left-1/2 z-20 flex w-[92vw] max-w-[660px] -translate-x-1/2 flex-col items-stretch justify-between gap-3 rounded-xl px-5 py-3.5 sm:flex-row sm:items-center"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-editorial text-lg font-bold text-[#E8EEF7]">
                {activeNode.label}
              </h2>
              {activeSolved && <CheckCircle2 className="h-4 w-4 text-[#65C99A]" />}
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${difficultyBadgeClass(
                  activeNode.difficulty,
                )}`}
              >
                {activeNode.difficulty}
              </span>
              <span className="rounded-md border border-[#F2C27B]/45 bg-[#F2C27B]/12 px-2 py-0.5 font-mono text-[10px] font-bold text-[#F2C27B]">
                {activeNode.xpLabel}
              </span>
            </div>
            <p className="mt-1 truncate text-xs text-[#E8EEF7]/80">
              {activeNode.mystery}
            </p>
          </div>

          <button
            type="button"
            data-testid={
              activeNode.questNumber
                ? `play-quest-${activeNode.questNumber}`
                : 'launch-card-chaos'
            }
            onClick={handlePlayActive}
            className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg px-6 py-2.5 text-xs font-extrabold tracking-widest uppercase active:translate-y-0.5 ${
              activeSolved
                ? 'dd-btn-emerald'
                : 'dd-btn-gold'
            }`}
          >
            {activeSolved ? (
              <>
                <RotateCcw className="h-3.5 w-3.5" />
                <span>REPLAY</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>PLAY</span>
              </>
            )}
          </button>
        </article>

        {/* Tiny Collapsible Saved Pro Logs Drawer — Bottom Right */}
        <section
          aria-label="Pro Mode Saved Logs"
          data-testid="dashboard-saved-logs"
          className="dd-glass absolute right-5 bottom-5 z-20 hidden w-auto max-w-xs rounded-xl font-mono text-xs text-[#E8EEF7] lg:block"
        >
          <button
            type="button"
            onClick={() => setLogsOpen((o) => !o)}
            aria-expanded={logsOpen}
            data-testid="saved-logs-drawer-toggle"
            className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-[11px] hover:bg-[#1F3558]/40"
          >
            <FileCode2 className="h-3.5 w-3.5 text-[#7FA3C8]" />
            <span className="font-semibold tracking-wide">Saved Pro Logs</span>
            <span className="text-[#7FA3C8]">({savedLogs.length})</span>
            {logsOpen ? (
              <ChevronDown className="ml-1 h-3.5 w-3.5 text-[#7FA3C8]" />
            ) : (
              <ChevronUp className="ml-1 h-3.5 w-3.5 text-[#7FA3C8]" />
            )}
          </button>

          {logsOpen && (
            <div className="border-t border-[#E8EEF7]/14 px-3.5 py-2.5">
              {logsLoading ? (
                <p className="text-[11px] text-[#7FA3C8]">Loading…</p>
              ) : savedLogs.length === 0 ? (
                <p data-testid="saved-logs-empty" className="text-[11px] text-[#7FA3C8]">
                  No saved traces yet.
                </p>
              ) : (
                <ul className="max-h-44 space-y-1.5 overflow-y-auto">
                  {savedLogs.map((row) => (
                    <li
                      key={row.id}
                      data-testid="saved-log-row"
                      data-log-id={row.id}
                      className="flex items-center justify-between gap-3 border-b border-[#E8EEF7]/10 pb-1.5 last:border-b-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[11px] text-[#E8EEF7]">
                          {row.title}
                        </div>
                        <div className="text-[10px] text-[#7FA3C8]">
                          <span className="text-[#E56F76]">
                            {row.first_red_tick !== null ? `#${row.first_red_tick}` : 'SYNC'}
                          </span>
                          {' · '}
                          {formatLogDate(row.created_at)}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          data-testid="open-log-in-pro-btn"
                          onClick={() => onOpenSavedLog(row)}
                          className="cursor-pointer rounded border border-[#7FA3C8]/40 bg-[#1F3558]/70 px-1.5 py-0.5 text-[10px] text-[#E8EEF7] hover:bg-[#1F3558]"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          data-testid="delete-log-btn"
                          onClick={() => void handleDelete(row)}
                          className="cursor-pointer rounded border border-[#E8EEF7]/15 px-1.5 py-0.5 text-[10px] text-[#7FA3C8] hover:text-[#E56F76]"
                        >
                          Del
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default DashboardMode;
