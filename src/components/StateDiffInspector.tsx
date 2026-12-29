import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Search,
} from 'lucide-react';
import {
  classifyTick,
  type SimState,
  type TickClassification,
} from '../engine';
import {
  collectDivergedTreePaths,
  enrichFieldDiffs,
} from '../lib/diffPresenter';

export interface StateDiffInspectorProps {
  /** Authoritative Server state at the selected tick. */
  serverState: SimState | Record<string, unknown>;
  /** Predicted Client state at the selected tick. */
  clientState: SimState | Record<string, unknown>;
  /** Optional precomputed PRD 1.3 classification; computed synchronously via `classifyTick` if omitted. */
  classification?: TickClassification;
  /** Optional active lag flag used when `classification` is omitted. */
  lagActive?: boolean;
  /** Clean Pro Mode (`true`: monospace diff table + expandable raw JSON tree) vs. Cinematic (`false`: Anomaly Scanner + Clue Cards). */
  isProMode?: boolean;
  /** Whether the Expandable Raw JSON Tree drawer in Pro Mode starts open (defaults to `true`). */
  defaultJsonTreeOpen?: boolean;
  /** Flush hairline layout for edge-to-edge Pro Mode workstation. */
  frameless?: boolean;
}

function isExpandableObject(value: unknown): value is Record<string, unknown> | unknown[] {
  return typeof value === 'object' && value !== null;
}

function formatJsonPrimitive(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return String(value);
    return Number.isInteger(value) ? String(value) : value.toFixed(4);
  }
  return String(value);
}

interface JsonTreeNodeProps {
  label: string;
  value: unknown;
  logicalPath: string;
  expansionKey: string;
  expandedPaths: ReadonlySet<string>;
  onToggleExpand: (expansionKey: string) => void;
  divergedPaths: ReadonlySet<string>;
  depth: number;
}

function JsonTreeNode({
  label,
  value,
  logicalPath,
  expansionKey,
  expandedPaths,
  onToggleExpand,
  divergedPaths,
  depth,
}: JsonTreeNodeProps) {
  const isDiverged = logicalPath !== '' && divergedPaths.has(logicalPath);
  const indentPx = depth * 14;

  if (!isExpandableObject(value)) {
    return (
      <div
        style={{ paddingLeft: `${indentPx}px` }}
        className={`flex items-baseline gap-1.5 rounded px-1.5 py-0.5 font-mono text-[11px] ${
          isDiverged ? 'bg-red-950/50 text-red-200' : 'text-slate-300'
        }`}
      >
        <span className="text-slate-400">{label}:</span>
        <span
          className={
            isDiverged
              ? 'font-semibold text-red-300'
              : typeof value === 'number'
                ? 'text-sky-300'
                : 'text-emerald-300'
          }
        >
          {formatJsonPrimitive(value)}
        </span>
      </div>
    );
  }

  const isArray = Array.isArray(value);
  const entries: Array<{ childLabel: string; childVal: unknown; childLogicalPath: string }> =
    isArray
      ? value.map((item, idx) => ({
          childLabel: `[${idx}]`,
          childVal: item,
          childLogicalPath: logicalPath ? `${logicalPath}[${idx}]` : `[${idx}]`,
        }))
      : Object.keys(value).map((k) => ({
          childLabel: k,
          childVal: (value as Record<string, unknown>)[k],
          childLogicalPath: logicalPath ? `${logicalPath}.${k}` : k,
        }));

  const isOpen = expandedPaths.has(expansionKey);
  const summaryBracket = isArray
    ? `[${entries.length}]`
    : `{${entries.length}}`;

  return (
    <div>
      <button
        type="button"
        onClick={() => onToggleExpand(expansionKey)}
        aria-expanded={isOpen}
        style={{ paddingLeft: `${indentPx}px` }}
        className={`flex w-full cursor-pointer items-center gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[11px] hover:bg-slate-800/80 ${
          isDiverged ? 'bg-red-950/35 text-red-200' : 'text-slate-200'
        }`}
      >
        <span className="inline-block w-3 text-[10px] text-slate-400">
          {isOpen ? '▼' : '▶'}
        </span>
        <span className="font-medium">{label}</span>
        <span className="text-slate-500">{summaryBracket}</span>
        {isDiverged && (
          <span className="ml-1 rounded border border-red-500/40 bg-red-950/70 px-1 text-[9px] font-semibold uppercase text-red-300">
            diff
          </span>
        )}
      </button>

      {isOpen && (
        <div>
          {entries.length === 0 ? (
            <div
              style={{ paddingLeft: `${indentPx + 18}px` }}
              className="py-0.5 font-mono text-[11px] text-slate-500"
            >
              (empty)
            </div>
          ) : (
            entries.map((entry) => (
              <JsonTreeNode
                key={entry.childLabel}
                label={entry.childLabel}
                value={entry.childVal}
                logicalPath={entry.childLogicalPath}
                expansionKey={`${expansionKey}.${entry.childLabel}`}
                expandedPaths={expandedPaths}
                onToggleExpand={onToggleExpand}
                divergedPaths={divergedPaths}
                depth={depth + 1}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function StateDiffInspector({
  serverState,
  clientState,
  classification,
  lagActive = false,
  isProMode = false,
  defaultJsonTreeOpen = true,
  frameless = false,
}: StateDiffInspectorProps) {
  const [isJsonSectionOpen, setIsJsonSectionOpen] = useState<boolean>(
    defaultJsonTreeOpen,
  );
  const [expandedTreeNodes, setExpandedTreeNodes] = useState<Set<string>>(
    () => new Set<string>(['server', 'client']),
  );

  const resolved = useMemo(
    () => classification ?? classifyTick(serverState, clientState, lagActive),
    [classification, serverState, clientState, lagActive],
  );

  const enrichedDiffs = useMemo(
    () => enrichFieldDiffs(resolved.diffs),
    [resolved.diffs],
  );

  const divergedTreePaths = useMemo(
    () =>
      resolved.status === 'red'
        ? collectDivergedTreePaths(resolved.diffs)
        : new Set<string>(),
    [resolved.status, resolved.diffs],
  );

  const handleToggleTreeNode = (key: string) => {
    setExpandedTreeNodes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const tick = resolved.tick;
  const greenMessage = `✓ In Sync — Server and Client match 100% at Tick #${tick}.`;
  const yellowMessage = `⚠ Temporary Lag Prediction at Tick #${tick} — Client self-heals (Not a desync).`;

  // ==========================================================================
  // PRO MODE: Clean Monospace Key-Value Diff Table + Expandable Raw JSON Tree
  // ==========================================================================
  if (isProMode) {
    return (
      <section
        aria-label="State Diff Inspector"
        data-visual-mode="pro"
        data-sync-status={resolved.status}
        className={
          frameless
            ? 'bg-[#0A1424] p-4 font-mono text-xs text-[#E8EEF7]'
            : 'rounded-md border border-[#1F3558] bg-[#13233D] p-3 font-mono text-xs text-[#E8EEF7]'
        }
      >
        <header className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#1F3558] pb-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-semibold tracking-wide text-slate-100">
              STATE DIFF INSPECTOR
            </h2>
            <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
              Tick #{tick}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            {resolved.status === 'red' ? (
              <span className="rounded border border-[#E56F76]/50 bg-red-950/60 px-2 py-0.5 text-red-200">
                {enrichedDiffs.length}{' '}
                {enrichedDiffs.length === 1 ? 'mismatch' : 'mismatches'}
              </span>
            ) : resolved.status === 'yellow' ? (
              <span className="rounded border border-[#F0C66A]/50 bg-amber-950/50 px-2 py-0.5 text-amber-200">
                LAG WINDOW
              </span>
            ) : (
              <span className="rounded border border-[#65C99A]/40 bg-emerald-950/50 px-2 py-0.5 text-emerald-200">
                0 mismatches
              </span>
            )}
          </div>
        </header>

        {resolved.status === 'green' && (
          <div
            data-testid="diff-status-green"
            className="mb-3 rounded border border-[#65C99A]/35 bg-emerald-950/25 px-3 py-2 text-emerald-200"
          >
            {greenMessage}
          </div>
        )}

        {resolved.status === 'yellow' && (
          <div
            data-testid="diff-status-yellow"
            className="mb-3 rounded border border-[#F0C66A]/40 bg-amber-950/25 px-3 py-2 text-amber-200"
          >
            {yellowMessage}
          </div>
        )}

        {resolved.status === 'red' && (
          <div
            data-testid="pro-diff-table"
            className="mb-3 overflow-x-auto rounded border border-[#1F3558] bg-[#0A1424]"
          >
            <table className="w-full border-collapse text-left text-[11px]">
              <thead>
                <tr className="border-b border-[#1F3558] bg-[#13233D] text-[#7FA3C8]">
                  <th className="px-3 py-1.5 font-medium">Path</th>
                  <th className="px-3 py-1.5 font-medium">Server (Truth)</th>
                  <th className="px-3 py-1.5 font-medium">Client (Predicted)</th>
                  <th className="px-3 py-1.5 font-medium">Delta (&Delta;)</th>
                </tr>
              </thead>
              <tbody>
                {enrichedDiffs.map((diff) => (
                  <tr
                    key={diff.path}
                    data-diff-path={diff.path}
                    className="border-b border-slate-800/70 last:border-b-0 hover:bg-slate-900/60"
                  >
                    <td className="px-3 py-1.5 font-semibold text-red-300">
                      {diff.path}
                    </td>
                    <td className="px-3 py-1.5 text-sky-300">{diff.server}</td>
                    <td className="px-3 py-1.5 text-rose-300">{diff.client}</td>
                    <td className="px-3 py-1.5 text-slate-300">
                      {diff.delta !== null ? `Δ = ${diff.delta}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div
          data-testid="pro-raw-json-tree"
          className="rounded border border-[#1F3558] bg-[#0A1424]"
        >
          <button
            type="button"
            onClick={() => setIsJsonSectionOpen((open) => !open)}
            aria-expanded={isJsonSectionOpen}
            data-testid="pro-json-tree-toggle"
            className="flex w-full cursor-pointer items-center justify-between border-b border-[#1F3558] px-3 py-1.5 text-left text-[11px] font-semibold text-[#E8EEF7] hover:bg-[#13233D]"
          >
            <span>
              {isJsonSectionOpen ? '▼' : '▶'} Raw JSON State Tree (Tick #{tick})
            </span>
            <span className="text-[10px] font-normal text-slate-500">
              Click nodes to expand / collapse
            </span>
          </button>

          {isJsonSectionOpen && (
            <div className="grid grid-cols-1 gap-2 p-2.5 lg:grid-cols-2">
              <div className="rounded border border-slate-800/90 bg-slate-900/50 p-2">
                <JsonTreeNode
                  label="serverState"
                  value={serverState}
                  logicalPath=""
                  expansionKey="server"
                  expandedPaths={expandedTreeNodes}
                  onToggleExpand={handleToggleTreeNode}
                  divergedPaths={divergedTreePaths}
                  depth={0}
                />
              </div>
              <div className="rounded border border-slate-800/90 bg-slate-900/50 p-2">
                <JsonTreeNode
                  label="clientState"
                  value={clientState}
                  logicalPath=""
                  expansionKey="client"
                  expandedPaths={expandedTreeNodes}
                  onToggleExpand={handleToggleTreeNode}
                  divergedPaths={divergedTreePaths}
                  depth={0}
                />
              </div>
            </div>
          )}
        </div>
      </section>
    );
  }

  // ==========================================================================
  // CINEMATIC ANIME MODE: Translucent Anomaly Scanner + Plain-English Clues
  // ==========================================================================
  return (
    <section
      aria-label="Anomaly Scanner"
      data-visual-mode="gamified"
      data-sync-status={resolved.status}
      className={`dd-glass rounded-xl p-4 ${
        resolved.status === 'red'
          ? '!border-[#E56F76]/55'
          : resolved.status === 'yellow'
            ? '!border-[#F0C66A]/55'
            : ''
      }`}
    >
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#F3F1E9]/12 pb-2.5">
        <div className="flex items-center gap-2">
          <Search
            className={`h-3.5 w-3.5 ${
              resolved.status === 'red'
                ? 'text-[#E56F76]'
                : resolved.status === 'yellow'
                  ? 'text-[#F0C66A]'
                  : 'text-[#65C99A]'
            }`}
          />
          <h2 className="text-xs font-bold tracking-wider uppercase text-[#F3F1E9]">
            Anomaly Scanner
          </h2>
          <span className="rounded-md border border-[#80B8D8]/30 bg-[#101C32]/80 px-2 py-0.5 font-mono text-[11px] font-medium text-[#80B8D8]">
            Tick #{tick}
          </span>
        </div>

        {resolved.status === 'red' && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E56F76]/50 bg-[#E56F76]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#F3F1E9]">
            <AlertTriangle className="h-3 w-3 text-[#E56F76]" />
            {enrichedDiffs.length}{' '}
            {enrichedDiffs.length === 1 ? 'Anomaly Clue' : 'Anomaly Clues'} Found
          </span>
        )}
      </header>

      {resolved.status === 'green' && (
        <div
          data-testid="diff-status-green"
          className="flex items-center gap-2 rounded-lg border border-[#65C99A]/35 bg-[#65C99A]/12 px-3.5 py-2.5 text-xs font-medium text-[#65C99A]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{greenMessage}</span>
        </div>
      )}

      {resolved.status === 'yellow' && (
        <div
          data-testid="diff-status-yellow"
          className="flex items-center gap-2 rounded-lg border border-[#F0C66A]/40 bg-[#F0C66A]/12 px-3.5 py-2.5 text-xs font-medium text-[#F0C66A]"
        >
          <Clock className="h-4 w-4 shrink-0" />
          <span>{yellowMessage}</span>
        </div>
      )}

      {resolved.status === 'red' && (
        <div
          data-testid="gamified-clue-cards"
          className="grid grid-cols-1 gap-3 md:grid-cols-2"
        >
          {enrichedDiffs.map((diff, index) => (
            <article
              key={diff.path}
              data-testid="anomaly-clue-card"
              data-diff-path={diff.path}
              className="rounded-lg border border-[#F3F1E9]/14 bg-[#101C32]/75 p-3.5"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded border border-[#E56F76]/45 bg-[#E56F76]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#E56F76]">
                    Clue #{index + 1}
                  </span>
                  <h3 className="text-xs font-semibold text-[#F3F1E9]">
                    {diff.objectLabel}
                  </h3>
                </div>
                <span className="rounded border border-[#A69BCB]/35 bg-[#A69BCB]/15 px-2 py-0.5 text-[10px] font-medium text-[#A69BCB]">
                  {diff.clueCategory}
                </span>
              </div>

              <p className="mb-2 text-xs leading-relaxed text-[#F3F1E9]/70">
                {diff.plainExplanation}
              </p>

              <p className="rounded-md border border-[#F3F1E9]/10 bg-[#0b1424]/80 px-2.5 py-1.5 font-mono text-[11px] text-[#F3F1E9]">
                <span className="font-semibold text-[#E56F76]">{diff.path}</span>:{' '}
                Server <span className="text-[#80B8D8]">{diff.server}</span> | Client{' '}
                <span className="text-[#E56F76]">{diff.client}</span>
                {diff.delta !== null && (
                  <span className="ml-1 font-medium text-[#F5D36B]">
                    (&Delta; = {diff.delta})
                  </span>
                )}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export default StateDiffInspector;
