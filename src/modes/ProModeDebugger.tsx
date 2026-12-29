import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  ClipboardPaste,
  Code2,
  Copy,
  Database,
  Download,
  FileJson2,
  Save,
  Upload,
} from 'lucide-react';
import {
  DualArenaRenderer,
  ProTelemetryGraph,
  StateDiffInspector,
  TimelineScrubber,
} from '../components';
import { findFrameIndexByTick } from '../lib/timelineController';
import {
  buildSampleProLog,
  generateMarkdownBugReport,
  parseProLogJson,
  PRO_LOG_SCHEMA_EXAMPLE,
  PRO_TEN_LINE_LOGGER_SNIPPET,
  type ParsedProLog,
} from '../lib/proModeLog';
import {
  fetchSavedProLogs,
  savedLogRowToParsedLog,
  saveProLogToDashboard,
  type SavedLogRow,
} from '../lib/proLogPersistence';

export interface ProModeDebuggerProps {
  /** Optional pre-parsed log (e.g. opened from Saved Logs on Dashboard or injected in unit tests). */
  initialLog?: ParsedProLog;
  /** Optional initial modal open state for deterministic rendering tests. */
  initialModal?: 'paste' | 'logger' | null;
  /** Optional callback fired when a log is saved to the Dashboard. */
  onLogSaved?: (title: string) => void;
  /** Signed-in user ID (`guest-demo` for guests) so logs are saved under the right account. */
  userId?: string | null;
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy fallback
    }
  }

  if (typeof document !== 'undefined' && document.body) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

function downloadJsonTrace(log: ParsedProLog): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  try {
    const blob = new Blob([JSON.stringify(log.frames, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = log.title.endsWith('.json') ? log.title : `${log.title}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch {
    // Ignore download errors in headless environments
  }
}

export function ProModeDebugger({
  initialLog,
  initialModal = null,
  onLogSaved,
  userId = null,
}: ProModeDebuggerProps) {
  const [activeLog, setActiveLog] = useState<ParsedProLog>(() =>
    initialLog ?? buildSampleProLog(),
  );

  const [currentTick, setCurrentTick] = useState<number>(() => {
    const startLog = initialLog ?? buildSampleProLog();
    return (
      startLog.summary.firstRedTick ??
      startLog.classifications[0]?.tick ??
      0
    );
  });
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const [openModal, setOpenModal] = useState<'paste' | 'logger' | null>(
    initialModal,
  );
  const [pasteInput, setPasteInput] = useState<string>('');
  const [pasteTitle, setPasteTitle] = useState<string>('pasted-trace.json');
  const [importError, setImportError] = useState<string | null>(null);

  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState<boolean>(false);
  const [copiedSnippet, setCopiedSnippet] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savedSessions, setSavedSessions] = useState<SavedLogRow[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!initialLog) return;
    setIsPlaying(false);
    setActiveLog(initialLog);
    setCurrentTick(
      initialLog.summary.firstRedTick ??
        initialLog.classifications[0]?.tick ??
        0,
    );
  }, [initialLog]);

  useEffect(() => {
    let active = true;
    void fetchSavedProLogs(userId).then((rows) => {
      if (!active) return;
      setSavedSessions(rows);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    if (!isPlaying || typeof window === 'undefined') return undefined;

    const frames = activeLog.classifications;
    if (frames.length === 0) return undefined;

    const timer = window.setInterval(() => {
      setCurrentTick((prev) => {
        const idx = findFrameIndexByTick(frames, prev);
        if (idx < 0 || idx >= frames.length - 1) {
          setIsPlaying(false);
          return frames[frames.length - 1].tick;
        }
        return frames[idx + 1].tick;
      });
    }, 33);

    return () => {
      window.clearInterval(timer);
    };
  }, [isPlaying, activeLog.classifications]);

  const applyLoadedLog = useCallback((nextLog: ParsedProLog) => {
    setIsPlaying(false);
    setImportError(null);
    setOpenModal(null);
    setActiveLog(nextLog);

    const snapTick =
      nextLog.summary.firstRedTick ??
      nextLog.classifications[0]?.tick ??
      0;
    setCurrentTick(snapTick);
    setStatusBanner(
      nextLog.summary.firstRedTick !== null
        ? `Loaded ${nextLog.title} (${nextLog.summary.totalFrames} frames) — Snapped to Tick #${nextLog.summary.firstRedTick}`
        : `Loaded ${nextLog.title} (${nextLog.summary.totalFrames} frames) — 0 divergences`,
    );
  }, []);

  const handleLoadSampleLog = useCallback(() => {
    applyLoadedLog(buildSampleProLog());
  }, [applyLoadedLog]);

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = parseProLogJson(text, file.name);
      if (!parsed.ok) {
        setImportError(parsed.error);
        setStatusBanner(null);
      } else {
        applyLoadedLog(parsed.log);
      }
    } catch (err) {
      setImportError(
        `Failed to read file: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      e.target.value = '';
    }
  };

  const handlePasteSubmit = () => {
    const parsed = parseProLogJson(
      pasteInput,
      pasteTitle.trim() || 'pasted-trace.json',
    );
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }
    setPasteInput('');
    applyLoadedLog(parsed.log);
  };

  const handleSaveToDashboard = async () => {
    setIsSaving(true);
    try {
      const res = await saveProLogToDashboard(activeLog, { userId });
      setSavedSessions((prev) => [res.row, ...prev].slice(0, 25));
      if (res.savedToSupabase) {
        setStatusBanner(`Saved "${activeLog.title}" to saved_logs.`);
      } else if (res.savedLocally) {
        setStatusBanner(`Saved "${activeLog.title}" to local sessions.`);
      } else {
        setStatusBanner(`Save failed: ${res.error ?? 'Storage unavailable'}`);
      }
      onLogSaved?.(activeLog.title);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyBugReport = async () => {
    const markdown = generateMarkdownBugReport(activeLog, currentTick);
    await copyTextSafe(markdown);
    setCopiedReport(true);
    setStatusBanner('Markdown bug report copied to clipboard.');
    setTimeout(() => {
      setCopiedReport(false);
    }, 2500);
  };

  const handleCopyLoggerSnippet = async () => {
    await copyTextSafe(PRO_TEN_LINE_LOGGER_SNIPPET);
    setCopiedSnippet(true);
    setTimeout(() => {
      setCopiedSnippet(false);
    }, 2500);
  };

  const activeFrameIdx = useMemo(() => {
    const idx = findFrameIndexByTick(activeLog.classifications, currentTick);
    return idx >= 0 ? idx : 0;
  }, [activeLog.classifications, currentTick]);

  const activeRawFrame = activeLog.frames[activeFrameIdx];
  const activeArenaServer = activeLog.arenaServerStates[activeFrameIdx];
  const activeArenaClient = activeLog.arenaClientStates[activeFrameIdx];
  const activeClassification = activeLog.classifications[activeFrameIdx];

  return (
    <div
      data-testid="pro-mode-debugger"
      data-visual-mode="pro"
      className="flex min-h-[calc(100vh-56px)] w-full flex-col bg-[#0A1424] font-mono text-xs text-[#E8EEF7] lg:flex-row"
    >
      {/* SLIM EDGE-TO-EDGE LEFT SIDEBAR (220px, hairline border only) */}
      <aside
        aria-label="Pro Workstation Sidebar"
        data-testid="pro-devtools-toolbar"
        className="flex shrink-0 flex-col border-b border-[#7FA3C8]/14 bg-[#13233D]/55 lg:w-[220px] lg:border-r lg:border-b-0"
      >
        <input
          id="pro-json-file-input"
          name="pro-json-file-input"
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileUpload}
          data-testid="pro-file-input"
          className="hidden"
        />

        <div className="border-b border-[#7FA3C8]/14 py-2">
          <div className="px-3.5 pb-1.5 text-[10px] font-semibold tracking-wider text-[#7FA3C8] uppercase">
            Trace Input
          </div>
          <button
            type="button"
            onClick={handleLoadSampleLog}
            data-testid="pro-load-sample-btn"
            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-[11px] text-[#E8EEF7] hover:bg-[#1F3558]/60"
          >
            <FileJson2 className="h-3.5 w-3.5 shrink-0 text-[#7FA3C8]" />
            <span>Load Sample Pro Log</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            data-testid="pro-upload-json-btn"
            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-[11px] text-[#E8EEF7] hover:bg-[#1F3558]/60"
          >
            <Upload className="h-3.5 w-3.5 shrink-0 text-[#7FA3C8]" />
            <span>Upload .json</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setOpenModal('paste');
            }}
            data-testid="pro-paste-json-btn"
            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-[11px] text-[#E8EEF7] hover:bg-[#1F3558]/60"
          >
            <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-[#7FA3C8]" />
            <span>Paste JSON</span>
          </button>
          <button
            type="button"
            onClick={() => setOpenModal('logger')}
            data-testid="pro-logger-snippet-btn"
            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-[11px] text-sky-300 hover:bg-[#1F3558]/60"
          >
            <Code2 className="h-3.5 w-3.5 shrink-0 text-sky-300" />
            <span>10-Line Logger Snippet</span>
          </button>
        </div>

        <div className="border-b border-[#7FA3C8]/14 py-2">
          <div className="px-3.5 pb-1.5 text-[10px] font-semibold tracking-wider text-[#7FA3C8] uppercase">
            Export
          </div>
          <button
            type="button"
            onClick={handleSaveToDashboard}
            disabled={isSaving}
            data-testid="pro-save-dashboard-btn"
            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-[11px] text-[#E8EEF7] hover:bg-[#1F3558]/60 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5 shrink-0 text-[#7FA3C8]" />
            <span>{isSaving ? 'Saving...' : 'Save Log to Dashboard'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopyBugReport}
            data-testid="pro-copy-report-btn"
            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-[11px] font-medium text-sky-200 hover:bg-sky-900/40"
          >
            <Copy className="h-3.5 w-3.5 shrink-0 text-sky-300" />
            <span>{copiedReport ? 'Bug Report Copied ✓' : 'Copy Bug Report'}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadJsonTrace(activeLog)}
            data-testid="pro-export-json-btn"
            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-[11px] text-[#7FA3C8] hover:bg-[#1F3558]/60 hover:text-[#E8EEF7]"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>Export JSON Trace</span>
          </button>
        </div>

        <div className="flex-1 py-2">
          <div className="flex items-center justify-between px-3.5 pb-1.5 text-[10px] font-semibold tracking-wider text-[#7FA3C8] uppercase">
            <span className="flex items-center gap-1.5">
              <Database className="h-3 w-3" />
              Saved Sessions
            </span>
            <span>{savedSessions.length}</span>
          </div>
          {savedSessions.length === 0 ? (
            <p className="px-3.5 py-1 text-[10px] text-[#7FA3C8]/70">
              No saved sessions.
            </p>
          ) : (
            <ul className="max-h-64 divide-y divide-[#7FA3C8]/10 overflow-y-auto">
              {savedSessions.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => applyLoadedLog(savedLogRowToParsedLog(row))}
                    className="w-full cursor-pointer px-3.5 py-2 text-left hover:bg-[#1F3558]/50"
                  >
                    <div className="truncate text-[11px] text-sky-300">
                      {row.title}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[10px] text-[#7FA3C8]">
                      <span>
                        {row.first_red_tick !== null
                          ? `Red #${row.first_red_tick}`
                          : 'Synced'}
                      </span>
                      <span>{row.created_at.slice(0, 10)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {/* FLUSH EDGE-TO-EDGE MAIN WORKSPACE (hairline dividers only) */}
      <div className="min-w-0 flex-1 divide-y divide-[#7FA3C8]/14 bg-[#0A1424]">
        {/* 1. Slim Trace Header Bar */}
        <section className="flex flex-wrap items-center justify-between gap-2 bg-[#0D1A2F]/65 px-4 py-2">
          <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
            <span className="font-semibold text-[#E8EEF7]">
              TRACE: <code className="text-sky-300">{activeLog.title}</code>
            </span>
            <span className="text-[#7FA3C8]/35">|</span>
            <span className="text-[#7FA3C8]">
              {activeLog.summary.totalFrames} frames
            </span>
          </div>

          {importError && (
            <span
              role="alert"
              data-testid="pro-import-error"
              className="text-[11px] text-[#E56F76]"
            >
              Import Error: {importError}
            </span>
          )}

          {statusBanner && !importError && (
            <div
              role="status"
              data-testid="pro-status-banner"
              className="flex items-center gap-2 text-[11px] text-[#7FA3C8]"
            >
              <span>{statusBanner}</span>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                className="cursor-pointer text-[#E8EEF7]/60 hover:text-[#E8EEF7]"
              >
                ×
              </button>
            </div>
          )}
        </section>

        {/* Inline Paste JSON Drawer */}
        {openModal === 'paste' && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Paste JSON Trace"
            data-testid="pro-paste-modal"
            className="bg-[#13233D]/85 px-4 py-3"
          >
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#E8EEF7]">
                PASTE JSON TICK LOG
              </h2>
              <button
                type="button"
                onClick={() => setOpenModal(null)}
                className="cursor-pointer border border-[#1F3558] bg-[#0A1424] px-2 py-0.5 text-[11px] text-[#7FA3C8] hover:text-[#E8EEF7]"
              >
                Close
              </button>
            </div>

            <div className="mb-2 flex items-center gap-2">
              <label htmlFor="pro-log-title-input" className="text-[11px] text-[#7FA3C8]">
                Trace Name:
              </label>
              <input
                id="pro-log-title-input"
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                className="border border-[#1F3558] bg-[#0A1424] px-2 py-1 text-xs text-[#E8EEF7] focus:border-sky-500 focus:outline-none"
              />
            </div>

            <textarea
              id="pro-paste-trace"
              name="pro-paste-trace"
              aria-label="Raw JSON Trace Input"
              data-testid="pro-paste-textarea"
              rows={6}
              spellCheck={false}
              placeholder='[ { "tick": 0, "inputs": {}, "serverState": { ... }, "clientState": { ... } } ]'
              value={pasteInput}
              onChange={(e) => setPasteInput(e.target.value)}
              className="w-full border border-[#1F3558] bg-[#0A1424] p-2.5 text-xs text-[#E8EEF7] focus:border-sky-500 focus:outline-none"
            />

            <div className="mt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpenModal(null)}
                className="cursor-pointer border border-[#1F3558] bg-[#0A1424] px-3 py-1 text-xs text-[#7FA3C8]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePasteSubmit}
                data-testid="pro-paste-submit-btn"
                className="cursor-pointer border border-sky-500/50 bg-sky-950/60 px-3 py-1 text-xs font-semibold text-sky-200 hover:bg-sky-900/70"
              >
                Load JSON Trace
              </button>
            </div>
          </div>
        )}

        {/* Inline 10-Line Logger Snippet Drawer */}
        {openModal === 'logger' && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="10-Line Logger Snippet"
            data-testid="pro-logger-modal"
            className="bg-[#13233D]/85 px-4 py-3"
          >
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#E8EEF7]">
                10-LINE LOGGER SNIPPET &amp; JSON SCHEMA
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyLoggerSnippet}
                  data-testid="pro-copy-snippet-btn"
                  className="cursor-pointer border border-sky-500/50 bg-sky-950/60 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-900/70"
                >
                  {copiedSnippet ? 'Copied ✓' : 'Copy Snippet'}
                </button>
                <button
                  type="button"
                  onClick={() => setOpenModal(null)}
                  className="cursor-pointer border border-[#1F3558] bg-[#0A1424] px-2 py-1 text-[11px] text-[#7FA3C8]"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <pre className="overflow-x-auto border border-[#1F3558] bg-[#0A1424] p-3 text-[11px] leading-5 text-sky-200">
                <code>{PRO_TEN_LINE_LOGGER_SNIPPET}</code>
              </pre>
              <pre className="overflow-x-auto border border-[#1F3558] bg-[#0A1424] p-3 text-[11px] leading-5 text-[#7FA3C8]">
                <code>{PRO_LOG_SCHEMA_EXAMPLE}</code>
              </pre>
            </div>
          </div>
        )}

        {/* 2. Real Interactive Telemetry Graphs (Metrics Strip + Divergence Area Chart) */}
        <ProTelemetryGraph
          serverStates={activeLog.arenaServerStates}
          clientStates={activeLog.arenaClientStates}
          classifications={activeLog.classifications}
          currentTick={activeClassification ? activeClassification.tick : currentTick}
          onSelectTick={(tick) => {
            setIsPlaying(false);
            setCurrentTick(tick);
          }}
        />

        {/* 3. Flush Dual Wireframe Arena */}
        {activeArenaServer && activeArenaClient && activeClassification && (
          <DualArenaRenderer
            serverState={activeArenaServer}
            clientState={activeArenaClient}
            classification={activeClassification}
            isProMode={true}
            frameless={true}
          />
        )}

        {/* 4. Flush Three-Color Tick Scrubber */}
        <TimelineScrubber
          frames={activeLog.classifications}
          currentTick={activeClassification ? activeClassification.tick : currentTick}
          isPlaying={isPlaying}
          onSelectTick={setCurrentTick}
          onPlayStateChange={setIsPlaying}
          isProMode={true}
          frameless={true}
        />

        {/* 5. Flush Variable Diff Table + Raw JSON Tree */}
        {activeRawFrame && activeClassification && (
          <StateDiffInspector
            serverState={activeRawFrame.serverState}
            clientState={activeRawFrame.clientState}
            classification={activeClassification}
            isProMode={true}
            frameless={true}
          />
        )}
      </div>
    </div>
  );
}

export default ProModeDebugger;
