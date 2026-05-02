import { describe, it, expect } from "vitest";
import { renderJsonlObject, classifyTool, highlightJson } from "./jsonl-renderer";
import type { TerminalToggleState } from "./types";
import { defaultTerminalToggles } from "./types";

// ── Test helpers ──────────────────────────────────────────────────────────
function withToggles(overrides: Partial<TerminalToggleState>): TerminalToggleState {
  return { ...defaultTerminalToggles, ...overrides };
}

// ── ANSI color constants ──────────────────────────────────────────────────
const ANSI_RST = "\x1b[0m";
const ANSI_BOLD = "\x1b[1m";
const ANSI_DIM = "\x1b[38;5;250m";
const ANSI_GREEN = "\x1b[32m";
const ANSI_YELLOW = "\x1b[33m";
const ANSI_BLUE = "\x1b[34m";
const ANSI_CYAN = "\x1b[36m";
const ANSI_RED = "\x1b[31m";

// ── Tool classification tests ─────────────────────────────────────────────
describe("classifyTool", () => {
  it("classifies dangerous tools", () => {
    expect(classifyTool("bash")).toBe("dangerous");
    expect(classifyTool("write")).toBe("dangerous");
    expect(classifyTool("edit")).toBe("dangerous");
    expect(classifyTool("multiedit")).toBe("dangerous");
    expect(classifyTool("notebookedit")).toBe("dangerous");
  });

  it("classifies dangerous tools (case-insensitive)", () => {
    expect(classifyTool("Bash")).toBe("dangerous");
    expect(classifyTool("BASH")).toBe("dangerous");
    expect(classifyTool("Write")).toBe("dangerous");
  });

  it("classifies safe tools", () => {
    expect(classifyTool("read")).toBe("safe");
    expect(classifyTool("glob")).toBe("safe");
    expect(classifyTool("grep")).toBe("safe");
    expect(classifyTool("ls")).toBe("safe");
    expect(classifyTool("notebookread")).toBe("safe");
  });

  it("classifies safe tools (case-insensitive)", () => {
    expect(classifyTool("Read")).toBe("safe");
    expect(classifyTool("READ")).toBe("safe");
    expect(classifyTool("Glob")).toBe("safe");
  });

  it("classifies unknown tools as neutral", () => {
    expect(classifyTool("Agent")).toBe("neutral");
    expect(classifyTool("unknown-tool")).toBe("neutral");
    expect(classifyTool("monitor")).toBe("neutral");
  });
});

// ── Skip types tests ──────────────────────────────────────────────────────
describe("renderJsonlObject: skip types", () => {
  it("skips queue-operation type", () => {
    const obj = { type: "queue-operation", data: "something" };
    expect(renderJsonlObject(obj, defaultTerminalToggles)).toEqual([]);
  });

  it("skips progress type", () => {
    const obj = { type: "progress", progress: 50 };
    expect(renderJsonlObject(obj, defaultTerminalToggles)).toEqual([]);
  });

  it("does not skip other types", () => {
    const obj = { type: "message", message: { role: "user", content: [{ type: "text", text: "hi" }] } };
    const result = renderJsonlObject(obj, defaultTerminalToggles);
    expect(result.length).toBeGreaterThan(0);
  });
});

// ── Raw mode tests ───────────────────────────────────────────────────────
describe("renderJsonlObject: raw mode", () => {
  it("returns dim JSON string in raw mode", () => {
    const obj = { type: "message", data: "test" };
    const result = renderJsonlObject(obj, withToggles({ raw: true }));
    expect(result).toHaveLength(1);
    expect(result[0]).toContain(ANSI_DIM);
    expect(result[0]).toContain(JSON.stringify(obj));
    expect(result[0]).toContain(ANSI_RST);
  });

  it("raw mode ignores other toggles", () => {
    const obj = { type: "message", message: { role: "user", content: [{ type: "text", text: "hi" }] } };
    const result = renderJsonlObject(obj, withToggles({ raw: true, conversation: false }));
    expect(result).toHaveLength(1);
    expect(result[0]).toContain("hi");
  });
});

// ── Full mode tests ──────────────────────────────────────────────────────
describe("renderJsonlObject: full mode", () => {
  it("returns syntax-highlighted JSON in full mode", () => {
    const obj = { type: "message", value: 123, flag: true };
    const result = renderJsonlObject(obj, withToggles({ full: true }));
    expect(result.length).toBeGreaterThan(1);
    expect(result[result.length - 1]).toBe("");
    // Check for color codes
    expect(result[0]).toContain(ANSI_CYAN); // keys are cyan
    expect(result.join("")).toContain(ANSI_YELLOW); // numbers are yellow
    expect(result.join("")).toContain(ANSI_GREEN); // true is green
  });

  it("full mode preserves JSON formatting", () => {
    const obj = { nested: { key: "value" } };
    const result = renderJsonlObject(obj, withToggles({ full: true }));
    const joined = result.join("\n");
    // Should have indentation (from JSON.stringify with indent=2)
    expect(joined).toMatch(/\s{2}/);
  });

  it("full mode ends with blank line", () => {
    const obj = { type: "test" };
    const result = renderJsonlObject(obj, withToggles({ full: true }));
    expect(result[result.length - 1]).toBe("");
  });
});

// ── JSON highlighting tests ──────────────────────────────────────────────
describe("highlightJson", () => {
  it("highlights JSON keys as cyan", () => {
    const json = '"key": "value"';
    const result = highlightJson(json);
    expect(result).toContain(ANSI_CYAN);
    expect(result).toContain('"key"');
  });

  it("highlights JSON string values as green", () => {
    const json = '"value"';
    const result = highlightJson(json);
    expect(result).toContain(ANSI_GREEN);
    expect(result).toContain('"value"');
  });

  it("highlights JSON numbers as yellow", () => {
    const json = "123";
    const result = highlightJson(json);
    expect(result).toContain(ANSI_YELLOW);
  });

  it("highlights true as green", () => {
    const json = "true";
    const result = highlightJson(json);
    expect(result).toContain(ANSI_GREEN);
  });

  it("highlights false as red", () => {
    const json = "false";
    const result = highlightJson(json);
    expect(result).toContain(ANSI_RED);
  });

  it("highlights null as dim", () => {
    const json = "null";
    const result = highlightJson(json);
    expect(result).toContain(ANSI_DIM);
  });

  it("handles escaped quotes in strings", () => {
    const json = '"a\\"b"';
    const result = highlightJson(json);
    expect(result).toBeDefined();
  });
});

// ── Conversation text rendering ───────────────────────────────────────────
describe("renderJsonlObject: conversation text", () => {
  it("renders assistant text with cyan label", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Hello" }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: true }));
    expect(result.length).toBeGreaterThan(0);
    const joined = result.join("");
    expect(joined).toContain(ANSI_CYAN);
    expect(joined).toContain("[assistant]");
    expect(joined).toContain(ANSI_YELLOW);
    expect(joined).toContain("Hello");
  });

  it("renders user text with yellow label", () => {
    const obj = {
      type: "message",
      message: {
        role: "user",
        content: [{ type: "text", text: "Hi there" }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: true }));
    const joined = result.join("");
    expect(joined).toContain(ANSI_YELLOW);
    expect(joined).toContain("[user]");
  });

  it("skips conversation when toggle is off", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Hello" }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: false }));
    expect(result).toEqual([]);
  });

  it("skips empty text content", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "   " }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: true }));
    expect(result).toEqual([]);
  });

  it("handles top-level role/content", () => {
    const obj = {
      type: "message",
      role: "assistant",
      content: [{ type: "text", text: "Hello" }],
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: true }));
    const joined = result.join("");
    expect(joined).toContain("[assistant]");
    expect(joined).toContain("Hello");
  });

  it("skips non-dict content items", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: ["string item", { type: "text", text: "Hello" }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: true }));
    expect(result.length).toBeGreaterThan(0);
    const joined = result.join("");
    expect(joined).toContain("Hello");
    expect(joined).not.toContain("string item");
  });
});

// ── Tool use rendering ────────────────────────────────────────────────────
describe("renderJsonlObject: tool use", () => {
  it("renders dangerous tool with red color", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", name: "bash", input: { command: "ls" } }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true }));
    const joined = result.join("");
    expect(joined).toContain(ANSI_RED);
    expect(joined).toContain("[tool]");
    expect(joined).toContain(ANSI_BOLD);
    expect(joined).toContain("bash");
  });

  it("renders safe tool with green color", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", name: "read", input: { file: "test.txt" } }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true }));
    const joined = result.join("");
    expect(joined).toContain(ANSI_GREEN);
    expect(joined).toContain("[tool]");
  });

  it("renders neutral tool with blue color", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", name: "CustomTool", input: {} }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true }));
    const joined = result.join("");
    expect(joined).toContain(ANSI_BLUE);
    expect(joined).toContain("[tool]");
  });

  it("skips tools when toggle is off", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", name: "bash", input: { command: "ls" } }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: false }));
    expect(result).toEqual([]);
  });

  it("truncates tool input to 120 chars in compact mode", () => {
    const longInput = { command: "x".repeat(150) };
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", name: "bash", input: longInput }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true, toolsFull: false }));
    const joined = result.join("");
    expect(joined).toContain("...");
    expect(joined.length).toBeLessThan(200);
  });

  it("shows full tool input in toolsFull mode", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            name: "bash",
            input: { command: "ls", verbose: true },
          },
        ],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true, toolsFull: true }));
    expect(result.length).toBeGreaterThan(1);
    // Should have multiple lines (one for tool name, one+ for JSON)
    const joined = result.join("\n");
    expect(joined).toContain("bash");
    expect(joined).toContain("verbose");
  });

  it("defaults missing tool input to empty object", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", name: "bash" }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true }));
    expect(result.length).toBeGreaterThan(0);
    const joined = result.join("");
    expect(joined).toContain("bash");
  });
});

// ── Tool result rendering ────────────────────────────────────────────────
describe("renderJsonlObject: tool result", () => {
  it("renders tool result with blue label", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_result", content: "output text", is_error: false }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true }));
    const joined = result.join("");
    expect(joined).toContain(ANSI_BLUE);
    expect(joined).toContain("[result]");
    expect(joined).toContain("output text");
  });

  it("appends red [err] when is_error is true", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_result", content: "error message", is_error: true }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true }));
    const joined = result.join("");
    expect(joined).toContain(ANSI_RED);
    expect(joined).toContain("[err]");
  });

  it("does not append [err] when is_error is false", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_result", content: "success", is_error: false }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true }));
    const joined = result.join("");
    expect(joined).not.toContain("[err]");
  });

  it("handles array content by joining text fields", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [
          {
            type: "tool_result",
            content: [
              { type: "text", text: "line 1" },
              { type: "text", text: "line 2" },
            ],
            is_error: false,
          },
        ],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true }));
    const joined = result.join("");
    expect(joined).toContain("line 1");
    expect(joined).toContain("line 2");
  });

  it("truncates result to 200 chars in compact mode", () => {
    const longContent = "x".repeat(250);
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_result", content: longContent, is_error: false }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true, toolsFull: false }));
    const joined = result.join("");
    expect(joined).toContain("...");
    // The line should not exceed roughly 250 chars (200 + label + dim codes)
  });

  it("shows full result in toolsFull mode with line breaks", () => {
    const multilineContent = "line 1\nline 2\nline 3";
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_result", content: multilineContent, is_error: false }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true, toolsFull: true }));
    expect(result.length).toBeGreaterThan(1);
    const joined = result.join("\n");
    expect(joined).toContain("line 1");
    expect(joined).toContain("line 2");
    expect(joined).toContain("line 3");
  });

  it("skips tool results when toggle is off", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_result", content: "output", is_error: false }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: false }));
    expect(result).toEqual([]);
  });
});

// ── Token display tests ──────────────────────────────────────────────────
describe("renderJsonlObject: tokens", () => {
  it("displays tokens when toggle is on and usage exists", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        usage: {
          input_tokens: 100,
          output_tokens: 50,
          cache_creation_input_tokens: 10,
          cache_read_input_tokens: 20,
        },
        content: [],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tokens: true }));
    const joined = result.join("");
    expect(joined).toContain("in: 100");
    expect(joined).toContain("cache_new: 10");
    expect(joined).toContain("cache_hit: 20");
    expect(joined).toContain("out: 50");
  });

  it("skips tokens when toggle is off", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        usage: {
          input_tokens: 100,
          output_tokens: 50,
        },
        content: [],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tokens: false }));
    expect(result).toEqual([]);
  });

  it("skips tokens when no usage info exists", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tokens: true }));
    expect(result).toEqual([]);
  });

  it("defaults missing token counts to 0", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        usage: { input_tokens: 50 },
        content: [],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tokens: true }));
    const joined = result.join("");
    expect(joined).toContain("in: 50");
    expect(joined).toContain("cache_new: 0");
    expect(joined).toContain("cache_hit: 0");
    expect(joined).toContain("out: 0");
  });

  it("token display is dimmed", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        usage: { input_tokens: 100, output_tokens: 50 },
        content: [],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tokens: true }));
    const joined = result.join("");
    expect(joined).toContain(ANSI_DIM);
  });
});

// ── Blank line separator tests ───────────────────────────────────────────
describe("renderJsonlObject: blank line separator", () => {
  it("adds blank line after conversation output", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Hello" }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: true }));
    expect(result[result.length - 1]).toBe("");
  });

  it("adds blank line after tool output", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", name: "bash", input: { command: "ls" } }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tools: true }));
    expect(result[result.length - 1]).toBe("");
  });

  it("adds blank line after token display", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        usage: { input_tokens: 100, output_tokens: 50 },
        content: [],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ tokens: true }));
    expect(result[result.length - 1]).toBe("");
  });

  it("returns empty array when nothing is rendered", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: true, tools: true }));
    expect(result).toEqual([]);
  });
});

// ── Edge cases and integration tests ──────────────────────────────────────
describe("renderJsonlObject: edge cases", () => {
  it("handles object without message wrapper", () => {
    const obj = {
      type: "message",
      role: "user",
      content: [{ type: "text", text: "Hi" }],
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: true }));
    expect(result.length).toBeGreaterThan(0);
    const joined = result.join("");
    expect(joined).toContain("Hi");
  });

  it("handles object with missing type", () => {
    const obj = {
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Hello" }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: true }));
    expect(result.length).toBeGreaterThan(0);
  });

  it("handles empty content array", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [],
      },
    };
    const result = renderJsonlObject(obj, defaultTerminalToggles);
    expect(result).toEqual([]);
  });

  it("handles mixed content types", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [
          { type: "text", text: "Text response" },
          { type: "tool_use", name: "bash", input: { command: "ls" } },
          { type: "tool_result", content: "output", is_error: false },
        ],
      },
    };
    const result = renderJsonlObject(obj, defaultTerminalToggles);
    const joined = result.join("");
    expect(joined).toContain("Text response");
    expect(joined).toContain("[tool]");
    expect(joined).toContain("[result]");
  });

  it("handles toggles that disable everything", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Hello" }],
      },
    };
    const result = renderJsonlObject(obj, withToggles({ conversation: false, tools: false, tokens: false }));
    expect(result).toEqual([]);
  });

  it("handles all toggles enabled", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        usage: { input_tokens: 100, output_tokens: 50 },
        content: [
          { type: "text", text: "Hello" },
          { type: "tool_use", name: "bash", input: { command: "ls" } },
          { type: "tool_result", content: "output", is_error: false },
        ],
      },
    };
    const result = renderJsonlObject(obj, {
      conversation: true,
      tools: true,
      tokens: true,
      full: false,
      toolsFull: false,
      raw: false,
    });
    expect(result.length).toBeGreaterThan(3);
  });

  it("raw mode takes precedence over other toggles", () => {
    const obj = {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Hello" }],
      },
    };
    const result = renderJsonlObject(obj, {
      conversation: true,
      tools: true,
      tokens: true,
      full: true, // full is also on
      toolsFull: true,
      raw: true, // but raw takes precedence
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toContain(ANSI_DIM);
  });

  it("full mode takes precedence over raw (if raw is false)", () => {
    const obj = {
      type: "message",
      data: "test",
    };
    const result = renderJsonlObject(obj, {
      conversation: true,
      tools: true,
      tokens: true,
      full: true,
      toolsFull: true,
      raw: false,
    });
    expect(result[result.length - 1]).toBe("");
    expect(result.join("")).toContain(ANSI_CYAN); // key highlighting
  });
});
