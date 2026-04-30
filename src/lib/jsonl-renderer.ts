import type { TerminalToggleState } from "./types";

// ── ANSI color codes ──────────────────────────────────────────────────────
const RST = "\x1b[0m";

function bold(s: string): string {
  return `\x1b[1m${s}${RST}`;
}

function dim(s: string): string {
  return `\x1b[38;5;250m${s}${RST}`;
}

function green(s: string): string {
  return `\x1b[32m${s}${RST}`;
}

function yellow(s: string): string {
  return `\x1b[33m${s}${RST}`;
}

function blue(s: string): string {
  return `\x1b[34m${s}${RST}`;
}

function cyan(s: string): string {
  return `\x1b[36m${s}${RST}`;
}

function red(s: string): string {
  return `\x1b[31m${s}${RST}`;
}

// ── Tool classification constants ─────────────────────────────────────────
const TOOL_DANGER = new Set(["bash", "write", "edit", "multiedit", "notebookedit"]);
const TOOL_SAFE = new Set(["read", "glob", "grep", "ls", "notebookread"]);

const TOOL_INPUT_MAX = 120;
const TOOL_INPUT_MAX_CONDENSED = 50;
const RESULT_MAX = 200;
const RESULT_MAX_CONDENSED = 60;

// ── Tool classification ───────────────────────────────────────────────────
export function classifyTool(name: string): "dangerous" | "safe" | "neutral" {
  const nameLc = name.toLowerCase();
  if (TOOL_DANGER.has(nameLc)) return "dangerous";
  if (TOOL_SAFE.has(nameLc)) return "safe";
  return "neutral";
}

// ── JSON syntax highlighting ─────────────────────────────────────────────
export function highlightJson(text: string): string {
  const out: string[] = [];
  let i = 0;

  while (i < text.length) {
    const c = text[i];

    if (c === '"') {
      // Parse string token
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "\\") j += 2;
        else if (text[j] === '"') {
          j += 1;
          break;
        } else j += 1;
      }
      const token = text.slice(i, j);
      // Check if this is a key (followed by ':')
      if (text.slice(j).trimStart().startsWith(":")) {
        out.push(cyan(token));
      } else {
        out.push(green(token));
      }
      i = j;
    } else if (c === "-" || (c >= "0" && c <= "9")) {
      // Parse number token
      let j = i;
      while (j < text.length && "-0123456789.eE+".includes(text[j])) {
        j++;
      }
      out.push(yellow(text.slice(i, j)));
      i = j;
    } else if (text.slice(i, i + 4) === "true") {
      out.push(green("true"));
      i += 4;
    } else if (text.slice(i, i + 5) === "false") {
      out.push(red("false"));
      i += 5;
    } else if (text.slice(i, i + 4) === "null") {
      out.push(dim("null"));
      i += 4;
    } else {
      out.push(c);
      i += 1;
    }
  }

  return out.join("");
}

// ── Main renderer ─────────────────────────────────────────────────────────
export function renderJsonlObject(
  obj: Record<string, unknown>,
  options: TerminalToggleState
): string[] {
  const lines: string[] = [];
  const typ = obj.type as string | undefined;

  // Skip certain types
  if (typ === "queue-operation" || typ === "progress") {
    return [];
  }

  const cond = options.condense ?? 0;

  // Raw mode: handled entirely by React overlay in TerminalPane
  if (options.raw) {
    return [];
  }

  // Full mode: return syntax-highlighted JSON with blank line
  if (options.full) {
    const jsonStr = JSON.stringify(obj, null, cond >= 2 ? 0 : 2);
    const result = [highlightJson(jsonStr)];
    if (cond === 0) result.push("");
    return result;
  }

  // Normal mode: extract message/content
  const message = (obj.message as Record<string, unknown> | undefined) || {};
  const role = (message.role as string | undefined) || (obj.role as string | undefined) || "";
  const usage = (message.usage as Record<string, unknown> | undefined) || (obj.usage as Record<string, unknown> | undefined);
  const rawContent = message.content ?? obj.content ?? [];
  const contentArray = typeof rawContent === "string"
    ? [{ type: "text", text: rawContent }]
    : Array.isArray(rawContent) ? rawContent : [];
  const content = contentArray.filter(
    (item): item is Record<string, unknown> => typeof item === "object" && item !== null
  );

  let hadOutput = false;

  // Process each content item
  for (const item of content) {
    const itemType = item.type as string | undefined;

    // Text items
    if (itemType === "text" && options.conversation) {
      const text = (item.text as string | undefined)?.trim() || "";
      if (text) {
        const label = role === "assistant" ? cyan(`[${role}]`) : yellow(`[${role}]`);
        lines.push(`${label} ${yellow(text)}`);
        hadOutput = true;
      }
    }

    // Tool use items
    else if (itemType === "tool_use" && options.tools) {
      const name = (item.name as string | undefined) || "?";
      const classification = classifyTool(name);

      let toolColor: (s: string) => string;
      if (classification === "dangerous") {
        toolColor = red;
      } else if (classification === "safe") {
        toolColor = green;
      } else {
        toolColor = blue;
      }

      if (options.toolsFull && cond < 2) {
        // Show full indented JSON input
        const input = item.input as Record<string, unknown> | undefined || {};
        const inputStr = JSON.stringify(input, null, 2);
        const inputLines = inputStr.split("\n");
        lines.push(`${toolColor("[tool]")} ${bold(name)}`);
        for (const line of inputLines) {
          lines.push(`  ${dim(line)}`);
        }
      } else {
        const input = item.input as Record<string, unknown> | undefined || {};
        const max = cond >= 2 ? TOOL_INPUT_MAX_CONDENSED : TOOL_INPUT_MAX;
        let inp = JSON.stringify(input);
        if (inp.length > max) {
          inp = inp.slice(0, max - 3) + "...";
        }
        lines.push(`${toolColor("[tool]")} ${bold(name)}  ${dim(inp)}`);
      }
      hadOutput = true;
    }

    // Tool result items
    else if (itemType === "tool_result" && options.tools) {
      let val: string;
      const content = item.content as string | Record<string, unknown>[] | unknown;
      if (Array.isArray(content)) {
        val = (content as Record<string, unknown>[])
          .filter((c): c is Record<string, unknown> => typeof c === "object" && c !== null)
          .map((c) => (c.text as string | undefined) || "")
          .join(" ");
      } else {
        val = String(content);
      }
      val = val.trim();

      const isError = item.is_error === true;
      const err = isError ? red(" [err]") : "";

      if (options.toolsFull && cond < 2) {
        // Show full output with line breaks
        const outLines = val.split("\n");
        if (outLines.length > 0) {
          lines.push(`${blue("[result]")}${err}  ${dim(outLines[0])}`);
          for (const line of outLines.slice(1)) {
            lines.push(`  ${dim(line)}`);
          }
        }
      } else {
        const max = cond >= 2 ? RESULT_MAX_CONDENSED : RESULT_MAX;
        let truncated = val;
        if (truncated.length > max) {
          truncated = truncated.slice(0, max - 3) + "...";
        }
        lines.push(`${blue("[result]")}${err}  ${dim(truncated)}`);
      }
      hadOutput = true;
    }
  }

  // Token/usage display
  if (options.tokens && usage) {
    const input = (usage.input_tokens as number | undefined) || 0;
    const cacheNew = (usage.cache_creation_input_tokens as number | undefined) || 0;
    const cacheHit = (usage.cache_read_input_tokens as number | undefined) || 0;
    const output = (usage.output_tokens as number | undefined) || 0;

    lines.push(dim(`  -> {in: ${input}, cache_new: ${cacheNew}, cache_hit: ${cacheHit}, out: ${output}}`));
    hadOutput = true;
  }

  // Add blank line separator if anything was rendered (skip when condensed)
  if (hadOutput && cond === 0) {
    lines.push("");
  }

  return lines;
}
