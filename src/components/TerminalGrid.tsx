"use client";

import { useState, useEffect, useCallback } from "react";
import { ClaudeSession, TerminalToggleState } from "@/lib/types";
import { TerminalPane } from "./TerminalPane";

interface TerminalGridProps {
  sessions: ClaudeSession[];
  toggleState: TerminalToggleState;
}

const replayCounts = [2, 4, 6] as const;

interface RecentSession {
  id: string;
  jsonlPath: string;
  repoName: string;
  workingDirectory: string;
  lastActivity: string;
}

function toClaudeSession(r: RecentSession): ClaudeSession {
  return {
    id: r.id,
    pid: null,
    workingDirectory: r.workingDirectory,
    repoName: r.repoName,
    parentRepo: null,
    isWorktree: false,
    branch: null,
    status: "finished",
    lastActivity: r.lastActivity,
    startedAt: null,
    git: null,
    preview: { lastUserMessage: null, lastAssistantText: null, assistantIsNewer: false, lastTools: [], messageCount: 0 },
    taskSummary: null,
    hasPendingToolUse: false,
    jsonlPath: r.jsonlPath,
    prUrl: null,
    orphaned: false,
    tmuxSession: null,
    historical: true,
  };
}

export function TerminalGrid({ sessions, toggleState }: TerminalGridProps) {
  const [focusedSessionId, setFocusedSessionId] = useState<string | null>(null);
  const [replaySessions, setReplaySessions] = useState<ClaudeSession[]>([]);
  const [replayCount, setReplayCount] = useState<number | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);

  // Auto-clear replay when live sessions appear
  useEffect(() => {
    if (sessions.length > 0 && replaySessions.length > 0) {
      setReplaySessions([]);
      setReplayCount(null);
    }
  }, [sessions.length, replaySessions.length]);

  const loadReplay = useCallback(async (count: number) => {
    setReplayCount(count);
    setReplayLoading(true);
    try {
      const res = await fetch(`/api/sessions/recent?count=${count}`);
      const data = await res.json();
      setReplaySessions((data.sessions ?? []).map(toClaudeSession));
    } catch {
      setReplaySessions([]);
    } finally {
      setReplayLoading(false);
    }
  }, []);

  // Handle Escape key to clear focus
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && focusedSessionId) {
        setFocusedSessionId(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [focusedSessionId]);

  const displaySessions = sessions.length > 0 ? sessions : replaySessions;

  // Check if focused session still exists
  const focusedSession = focusedSessionId
    ? displaySessions.find((s) => s.id === focusedSessionId)
    : null;

  // Empty state with replay toggle
  if (sessions.length === 0 && replaySessions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-32">
        <div className="w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-6">
          <svg
            className="w-8 h-8 text-zinc-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M6.75 7.5l3 2.25-3 2.25m4.5 0h3m-9 8.25h13.5A2.25 2.25 0 0021 18V6a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 6v12a2.25 2.25 0 002.25 2.25z"
            />
          </svg>
        </div>
        <p className="text-zinc-400 text-base font-medium mb-4">
          No active sessions to stream
        </p>
        <div className="flex flex-col items-center gap-2">
          <p className="text-zinc-600 text-xs">Load recent sessions</p>
          <div className="flex items-center gap-1">
            {replayCounts.map((count) => (
              <button
                key={count}
                onClick={() => loadReplay(count)}
                disabled={replayLoading}
                className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                  replayCount === count && replayLoading
                    ? "bg-blue-500/20 text-blue-300 border border-blue-500/30"
                    : "bg-zinc-800/50 text-zinc-400 border border-zinc-700/30 hover:text-zinc-200 hover:bg-zinc-800 hover:border-zinc-600/50"
                }`}
              >
                {replayCount === count && replayLoading ? "..." : count}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Grid of panes — always rendered to preserve xterm/SSE state
  return (
    <div>
      {focusedSession && (
        <div className="fixed inset-0 z-[60] bg-zinc-950 flex items-center justify-between p-4 pt-10 pointer-events-none"
          style={{ height: "40px" }}
        >
          <h3 className="text-sm font-semibold text-zinc-300 pointer-events-auto">
            {focusedSession.repoName ||
              focusedSession.workingDirectory.split("/").pop()}
            {" #"}
            {focusedSession.id.slice(0, 8)}
          </h3>
          <button
            onClick={() => setFocusedSessionId(null)}
            className="flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-zinc-400 hover:text-zinc-200 bg-zinc-900/50 hover:bg-zinc-800 border border-zinc-800/50 rounded transition-colors titlebar-no-drag pointer-events-auto"
          >
            <svg
              className="w-3 h-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 15L3 9m0 0l6-6m-6 6h18"
              />
            </svg>
            Back to grid
            <kbd className="ml-1 px-1 py-0.5 text-[10px] bg-zinc-800 rounded border border-zinc-700">Esc</kbd>
          </button>
        </div>
      )}
      {replaySessions.length > 0 && !focusedSession && (
        <div className="flex items-center justify-between mb-3 px-1">
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500">Showing {replaySessions.length} recent sessions</span>
            <div className="flex items-center gap-1">
              {replayCounts.map((count) => (
                <button
                  key={count}
                  onClick={() => loadReplay(count)}
                  disabled={replayLoading}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors ${
                    replayCount === count
                      ? "bg-blue-500/20 text-blue-300 border border-blue-500/30"
                      : "bg-zinc-800/30 text-zinc-500 border border-zinc-700/30 hover:text-zinc-300 hover:bg-zinc-800/50"
                  }`}
                >
                  {count}
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={() => { setReplaySessions([]); setReplayCount(null); }}
            className="text-xs text-zinc-600 hover:text-zinc-400 transition-colors"
          >
            Clear
          </button>
        </div>
      )}
      <div className={focusedSession ? "contents" : "grid grid-cols-1 min-[500px]:grid-cols-2 gap-4"}>
        {displaySessions.map((session) => {
          const isFocused = session.id === focusedSessionId;
          return (
            <div
              key={session.id}
              className={isFocused
                ? "fixed inset-0 z-[59] bg-zinc-950 p-4 pt-[72px] pb-4"
                : focusedSession ? "hidden" : ""
              }
              style={isFocused ? undefined : { height: "400px" }}
            >
              <TerminalPane
                session={session}
                toggleState={toggleState}
                focused={isFocused}
                onFocus={() => setFocusedSessionId(session.id)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
