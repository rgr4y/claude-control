"use client";

import { TerminalToggleState } from "@/lib/types";

interface TerminalControlsProps {
  toggleState: TerminalToggleState;
  onToggleChange: (next: TerminalToggleState) => void;
}

const toggles = [
  { key: "conversation" as const, label: "Conv", shortcut: "c" },
  { key: "tools" as const, label: "Tools", shortcut: "t" },
  { key: "tokens" as const, label: "Tokens", shortcut: "k" },
  { key: "full" as const, label: "Full", shortcut: "f" },
  { key: "toolsFull" as const, label: "Tools-Full", shortcut: "x" },
  { key: "raw" as const, label: "Raw", shortcut: "r" },
];

const condenseLevels = ["Off", "Tight", "Dense"] as const;

export function TerminalControls({
  toggleState,
  onToggleChange,
}: TerminalControlsProps) {
  const handleToggle = (key: keyof TerminalToggleState) => {
    const isCurrentlyActive = toggleState[key];

    if (key === "full" || key === "toolsFull" || key === "raw") {
      // Mutually exclusive: these three
      if (isCurrentlyActive) {
        // Turning off an active exclusive toggle returns all three to false
        onToggleChange({
          ...toggleState,
          full: false,
          toolsFull: false,
          raw: false,
        });
      } else {
        // Turning on one turns the other two off
        onToggleChange({
          ...toggleState,
          full: key === "full",
          toolsFull: key === "toolsFull",
          raw: key === "raw",
        });
      }
    } else {
      // conversation, tools, tokens — at least one must stay on
      if (isCurrentlyActive) {
        const mainKeys = ["conversation", "tools", "tokens"] as const;
        const othersOn = mainKeys.some((k) => k !== key && toggleState[k]);
        if (!othersOn) return;
      }
      onToggleChange({
        ...toggleState,
        [key]: !isCurrentlyActive,
      });
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 px-3 py-2 bg-zinc-900/50 border border-zinc-800/50 rounded-lg titlebar-no-drag">
        {toggles.map(({ key, label, shortcut }) => {
          const isActive = toggleState[key];
          return (
            <button
              key={key}
              onClick={() => handleToggle(key)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                isActive
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                  : "bg-zinc-800/30 text-zinc-500 border border-zinc-700/30 hover:text-zinc-400 hover:bg-zinc-800/50"
              }`}
              title={`Toggle ${label} (${shortcut})`}
            >
              <span className="font-mono text-[10px] opacity-60">{shortcut}:</span>
              <span>{label}</span>
            </button>
          );
        })}
        <span className="w-px h-4 bg-zinc-700/50" />
        <button
          onClick={() => {
            const next = ((toggleState.condense ?? 0) + 1) % 3 as 0 | 1 | 2;
            onToggleChange({ ...toggleState, condense: next });
          }}
          className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
            toggleState.condense
              ? "bg-orange-500/20 text-orange-300 border border-orange-500/30"
              : "bg-zinc-800/30 text-zinc-500 border border-zinc-700/30 hover:text-zinc-400 hover:bg-zinc-800/50"
          }`}
          title={`Condense: ${condenseLevels[toggleState.condense ?? 0]} (d)`}
        >
          <span className="font-mono text-[10px] opacity-60">d:</span>
          <span>{condenseLevels[toggleState.condense ?? 0]}</span>
        </button>
      </div>
      <p className="text-xs text-zinc-600 px-3">Live filters for terminal panes</p>
    </div>
  );
}
