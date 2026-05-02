"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ClaudeSession, TerminalToggleState } from "@/lib/types";
import { renderJsonlObject } from "@/lib/jsonl-renderer";

function JsonViewer({ data }: { data: unknown }) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const toggle = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (typeof data !== "object" || data === null) {
    return <span className="text-zinc-300">{JSON.stringify(data)}</span>;
  }

  const isArray = Array.isArray(data);
  const keys = Object.keys(data);

  return (
    <div className="font-mono text-xs text-zinc-300 pl-4 border-l border-zinc-800/50 my-1">
      {keys.map((key) => {
        const val = (data as any)[key];
        const isObj = typeof val === "object" && val !== null;
        const pathKey = key;
        const isCollapsed = collapsed[pathKey];

        return (
          <div key={key} className="my-0.5">
            <div className="flex items-start group">
              {isObj ? (
                <button
                  onClick={() => toggle(pathKey)}
                  className="shrink-0 w-4 h-4 mt-0.5 flex items-center justify-center text-zinc-500 hover:text-zinc-300 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <svg className={`w-3 h-3 transition-transform ${isCollapsed ? "-rotate-90" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
              ) : (
                <span className="shrink-0 w-4 inline-block" />
              )}
              <div className="min-w-0">
                {!isArray && <span className="text-blue-400 mr-1">"{key}":</span>}
                {isObj ? (
                  isCollapsed ? (
                    <span className="text-zinc-500 cursor-pointer" onClick={() => toggle(pathKey)}>
                      {Array.isArray(val) ? `[... ${val.length} items]` : "{...}"}
                    </span>
                  ) : (
                    <JsonViewer data={val} />
                  )
                ) : (
                  <span className={typeof val === "string" ? "text-green-400" : typeof val === "number" ? "text-yellow-400" : typeof val === "boolean" ? "text-purple-400" : "text-zinc-500"}>
                    {JSON.stringify(val)}
                  </span>
                )}
                {/* Add comma if needed */}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface TerminalPaneProps {
  session: ClaudeSession;
  toggleState: TerminalToggleState;
  focused: boolean;
  onFocus: () => void;
}

const condenseFontSize = [12, 11, 10] as const;

const statusColors: Record<string, string> = {
  working: "bg-emerald-500",
  idle: "bg-amber-500",
  waiting: "bg-blue-500",
  errored: "bg-red-500",
  finished: "bg-zinc-600",
};

export function TerminalPane({ session, toggleState, focused, onFocus }: TerminalPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<any>(null);
  const fitAddonRef = useRef<any>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const bufferRef = useRef<Record<string, unknown>[]>([]);
  const pausedBufferRef = useRef<Record<string, unknown>[]>([]);
  const toggleStateRef = useRef(toggleState);
  const [isPaused, setIsPaused] = useState(false);
  const isPausedRef = useRef(isPaused);
  const [isLoading, setIsLoading] = useState(true);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

  // Close context menu on click outside
  useEffect(() => {
    if (!contextMenu) return;
    const handleClick = () => setContextMenu(null);
    window.addEventListener("click", handleClick);
    return () => window.removeEventListener("click", handleClick);
  }, [contextMenu]);

  useEffect(() => {
    isPausedRef.current = isPaused;
    if (!isPaused && pausedBufferRef.current.length > 0) {
      // Flush paused buffer
      for (const msg of pausedBufferRef.current) {
        bufferRef.current.push(msg);
        if (bufferRef.current.length > 1000) {
          bufferRef.current = bufferRef.current.slice(-800);
        }
        const lines = renderJsonlObject(msg, toggleStateRef.current);
        if (lines.length > 0 && termRef.current) {
          for (const line of lines) {
            termRef.current.writeln(line);
          }
        }
      }
      pausedBufferRef.current = [];
    }
  }, [isPaused]);

  const rerenderBuffer = useCallback((nextToggleState: TerminalToggleState) => {
    if (!termRef.current) return;

    termRef.current.clear();
    for (const obj of bufferRef.current) {
      const lines = renderJsonlObject(obj, nextToggleState);
      for (const line of lines) {
        termRef.current.writeln(line);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const { Terminal } = await import("xterm");
      const { FitAddon } = await import("@xterm/addon-fit");
      await import("xterm/css/xterm.css");

      if (cancelled) return;

      const term = new Terminal({
        theme: {
          background: "#0a0a0f",
          foreground: "#d4d4d8",
          cursor: "#0a0a0f",
          selectionBackground: "#3f3f46",
        },
        fontSize: condenseFontSize[toggleState.condense ?? 0] ?? 12,
        fontFamily: "'Geist Mono', 'SF Mono', Monaco, 'Cascadia Code', monospace",
        cursorBlink: false,
        cursorStyle: "bar",
        cursorWidth: 1,
        cursorInactiveStyle: "none",
        disableStdin: true,
        convertEol: true,
        scrollback: 5000,
      });

      const fitAddon = new FitAddon();
      term.loadAddon(fitAddon);

      if (containerRef.current) {
        term.open(containerRef.current);
        fitAddon.fit();

        const observer = new ResizeObserver(() => {
          try {
            fitAddon.fit();
          } catch {
            // Terminal may not be ready yet.
          }
        });
        observer.observe(containerRef.current);
        resizeObserverRef.current = observer;
      }

      termRef.current = term;
      fitAddonRef.current = fitAddon;
      rerenderBuffer(toggleStateRef.current);
      setIsLoading(false);
    }

    init();
    return () => {
      cancelled = true;
    };
  }, [rerenderBuffer]);

  // Handle SSE connection to stream JSONL messages
  useEffect(() => {
    if (!session.id) return;

    const tailUrl = session.historical && session.jsonlPath
      ? `/api/sessions/${session.id}/tail?backlog=2000&jsonlPath=${encodeURIComponent(session.jsonlPath)}`
      : `/api/sessions/${session.id}/tail?backlog=100`;
    const es = new EventSource(tailUrl);
    eventSourceRef.current = es;

    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "message" && data.message) {
          if (isPausedRef.current) {
            pausedBufferRef.current.push(data.message);
            // Cap paused buffer too
            if (pausedBufferRef.current.length > 5000) {
              pausedBufferRef.current = pausedBufferRef.current.slice(-4000);
            }
          } else {
            // Buffer the raw JSONL object
            bufferRef.current.push(data.message);

            // Keep buffer bounded to 1000 items
            if (bufferRef.current.length > 1000) {
              bufferRef.current = bufferRef.current.slice(-800);
            }

            // Render and write to terminal
            const lines = renderJsonlObject(
              data.message,
              toggleStateRef.current
            );
            if (lines.length > 0 && termRef.current) {
              for (const line of lines) {
                termRef.current.writeln(line);
              }
            } else if (toggleStateRef.current.raw) {
              // Trigger react render for raw mode overlay
              setForceRender(prev => prev + 1);
            }
          }
        }
      } catch (err) {
        console.error("Error parsing SSE message:", err);
      }
    };

    es.onerror = () => {
      // EventSource automatically attempts to reconnect
    };

    return () => {
      es.close();
    };
  }, [session.id]);

  const [rawMode, setRawMode] = useState(toggleState.raw);
  const [forceRender, setForceRender] = useState(0);

  // Keep toggleStateRef in sync with toggleState prop
  useEffect(() => {
    toggleStateRef.current = toggleState;
    if (toggleState.raw !== rawMode) {
      setRawMode(toggleState.raw);
    }
  }, [toggleState, rawMode]);

  // Re-render buffer when toggle state changes
  useEffect(() => {
    rerenderBuffer(toggleState);
  }, [rerenderBuffer, toggleState]);

  // Update terminal font size when condense level changes
  useEffect(() => {
    const term = termRef.current;
    const fit = fitAddonRef.current;
    if (!term) return;
    const size = condenseFontSize[toggleState.condense ?? 0] ?? 12;
    if (term.options.fontSize !== size) {
      term.options.fontSize = size;
      try { fit?.fit(); } catch { /* terminal may not be ready */ }
    }
  }, [toggleState.condense]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
      resizeObserverRef.current?.disconnect();
      termRef.current?.dispose();
    };
  }, []);

  return (
    <div
      onClick={onFocus}
      className={`flex flex-col rounded-xl border overflow-hidden transition-all h-full ${
        focused
          ? "border-blue-500/50 shadow-lg shadow-blue-500/10 ring-1 ring-blue-500/30"
          : "border-zinc-800/50 hover:border-zinc-700/50"
      }`}
      style={{ background: "#0a0a0f" }}
    >
      {/* Header bar with session info */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-zinc-900/80 border-b border-zinc-800/50">
        <div className="flex items-center gap-2 min-w-0">
          {session.historical ? (
            <span className="shrink-0 w-2 h-2 rounded-full bg-zinc-700" />
          ) : (
            <span className={`shrink-0 w-2 h-2 rounded-full ${statusColors[session.status]}`} />
          )}
          <span className="text-xs font-medium text-zinc-400 truncate">
            {session.repoName || session.workingDirectory.split("/").pop()}
          </span>
          <span className="shrink-0 text-xs text-zinc-600">#{session.id.slice(0, 8)}</span>
          {session.historical && (
            <span className="shrink-0 text-[10px] text-zinc-600 bg-zinc-800/50 px-1.5 py-0.5 rounded">replay</span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setIsPaused(!isPaused);
            }}
            className={`flex items-center justify-center w-6 h-6 rounded transition-colors ${
              isPaused
                ? "bg-amber-500/20 text-amber-400 hover:bg-amber-500/30"
                : "text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800"
            }`}
            title={isPaused ? "Resume output" : "Pause output"}
          >
            {isPaused ? (
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            ) : (
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Terminal container / Raw overlay */}
      <div className="flex-1 min-h-0 relative w-full h-full">
        {isLoading && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0a0a0f]">
            <div className="flex items-center gap-2 text-zinc-600 text-xs">
              <div className="w-3.5 h-3.5 rounded-full border border-zinc-700 border-t-zinc-400 animate-spin" />
              Loading...
            </div>
          </div>
        )}
        {rawMode ? (
          <div className="absolute inset-0 overflow-y-auto p-4 bg-[#0a0a0f] z-10 custom-scrollbar">
            {bufferRef.current.map((msg, i) => (
              <div key={i} className="mb-4">
                <JsonViewer data={msg} />
              </div>
            ))}
          </div>
        ) : null}
        <div
          ref={containerRef}
          className="absolute inset-0"
          onContextMenu={(e) => {
            e.preventDefault();
            const rect = containerRef.current?.getBoundingClientRect();
            if (!rect) return;
            setContextMenu({ x: e.clientX - rect.left, y: e.clientY - rect.top });
          }}
        >
          {contextMenu && (
            <div
              className="absolute z-50 bg-zinc-800 border border-zinc-700 rounded-lg shadow-xl py-1 min-w-[120px]"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                className="w-full px-3 py-1.5 text-left text-sm text-zinc-300 hover:bg-zinc-700 hover:text-white"
                onClick={() => {
                  if (termRef.current?.hasSelection()) {
                    navigator.clipboard.writeText(termRef.current.getSelection());
                    termRef.current.clearSelection();
                  }
                  setContextMenu(null);
                }}
              >
                Copy
              </button>
              <button
                className="w-full px-3 py-1.5 text-left text-sm text-zinc-300 hover:bg-zinc-700 hover:text-white"
                onClick={() => {
                  if (termRef.current) {
                    termRef.current.selectAll();
                  }
                  setContextMenu(null);
                }}
              >
                Select All
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
