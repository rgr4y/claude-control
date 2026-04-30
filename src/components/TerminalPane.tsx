"use client";

import { useCallback, useEffect, useRef } from "react";
import type { ClaudeSession, TerminalToggleState } from "@/lib/types";
import { renderJsonlObject } from "@/lib/jsonl-renderer";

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
  const toggleStateRef = useRef(toggleState);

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

  // Keep toggleStateRef in sync with toggleState prop
  useEffect(() => {
    toggleStateRef.current = toggleState;
  }, [toggleState]);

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
      className={`flex flex-col rounded-xl border overflow-hidden transition-all ${
        focused
          ? "border-blue-500/50 shadow-lg shadow-blue-500/10 ring-1 ring-blue-500/30"
          : "border-zinc-800/50 hover:border-zinc-700/50"
      }`}
      style={{ background: "#0a0a0f" }}
    >
      {/* Header bar with session info */}
      <div className="flex items-center gap-2 px-3 py-1.5 bg-zinc-900/80 border-b border-zinc-800/50">
        {session.historical ? (
          <span className="w-2 h-2 rounded-full bg-zinc-700" />
        ) : (
          <span className={`w-2 h-2 rounded-full ${statusColors[session.status]}`} />
        )}
        <span className="text-xs font-medium text-zinc-400 truncate">
          {session.repoName || session.workingDirectory.split("/").pop()}
        </span>
        <span className="text-xs text-zinc-600">#{session.id.slice(0, 8)}</span>
        {session.historical && (
          <span className="text-[10px] text-zinc-600 bg-zinc-800/50 px-1.5 py-0.5 rounded">replay</span>
        )}
      </div>

      {/* Terminal container */}
      <div ref={containerRef} className="flex-1 min-h-0" style={{ minHeight: "300px" }} />
    </div>
  );
}
