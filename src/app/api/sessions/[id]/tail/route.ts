import { open, stat, watch } from "node:fs/promises";
import { resolve } from "node:path";
import { discoverSessions } from "@/lib/discovery";
import { CLAUDE_PROJECTS_DIR } from "@/lib/constants";

export const dynamic = "force-dynamic";

interface SSEEvent {
  type: string;
  [key: string]: unknown;
}

const encoder = new TextEncoder();

function sendSSEEvent(controller: ReadableStreamDefaultController, event: SSEEvent): void {
  const data = JSON.stringify(event);
  controller.enqueue(encoder.encode(`data: ${data}\n\n`));
}

async function readBacklog(filePath: string, backlogSize: number): Promise<string[]> {
  try {
    const fh = await open(filePath, "r");
    try {
      const fileSize = (await fh.stat()).size;
      if (fileSize === 0) return [];

      const chunkSize = Math.min(backlogSize * 256, fileSize);
      const offset = Math.max(0, fileSize - chunkSize);
      const buf = Buffer.alloc(chunkSize);
      const { bytesRead } = await fh.read(buf, 0, chunkSize, offset);
      const text = buf.toString("utf-8", 0, bytesRead);
      const allLines = text.split("\n").filter((line) => line.trim());

      const trimmedLines = offset > 0 && allLines.length > 0 ? allLines.slice(1) : allLines;

      return trimmedLines.slice(-backlogSize);
    } finally {
      await fh.close();
    }
  } catch {
    return [];
  }
}

async function readNewContent(filePath: string, startOffset: number): Promise<string[]> {
  try {
    const fh = await open(filePath, "r");
    try {
      const fileSize = (await fh.stat()).size;
      if (fileSize <= startOffset) return [];

      const buf = Buffer.alloc(fileSize - startOffset);
      const { bytesRead } = await fh.read(buf, 0, buf.length, startOffset);
      const text = buf.toString("utf-8", 0, bytesRead);
      const lines = text.split("\n").filter((line) => line.trim());
      return lines;
    } finally {
      await fh.close();
    }
  } catch {
    return [];
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const url = new URL(request.url);
  const backlogParam = url.searchParams.get("backlog");
  const backlogSize = backlogParam ? Math.max(1, Math.min(1000, parseInt(backlogParam, 10))) : 50;

  const historicalPath = url.searchParams.get("jsonlPath");
  let jsonlPath: string;
  let isHistorical = false;

  if (historicalPath) {
    // Validate path is under CLAUDE_PROJECTS_DIR to prevent path traversal
    const resolved = resolve(historicalPath);
    if (!resolved.startsWith(CLAUDE_PROJECTS_DIR)) {
      return new Response(JSON.stringify({ error: "Invalid path" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }
    jsonlPath = resolved;
    isHistorical = true;
  } else {
    let sessions: Awaited<ReturnType<typeof discoverSessions>>;
    try {
      sessions = await discoverSessions();
    } catch (error) {
      console.error("Failed to discover sessions:", error);
      return new Response("Internal server error", { status: 500 });
    }

    const session = sessions.find((s) => s.id === id);
    if (!session || !session.jsonlPath) {
      return new Response(JSON.stringify({ error: "Session not found or no transcript available" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    jsonlPath = session.jsonlPath;
  }

  try {
    await stat(jsonlPath);
  } catch {
    return new Response(JSON.stringify({ error: "Transcript file not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  let currentFileSize = 0;
  try {
    const s = await stat(jsonlPath);
    currentFileSize = s.size;
  } catch {
    // File may have been deleted
  }

  const stream = new ReadableStream({
    async start(controller) {
      let isClosed = false;
      let lastActivityTime = Date.now();
      const pendingTimeouts: NodeJS.Timeout[] = [];
      let watcher: AsyncIterable<{ eventType: string; filename: string | null }> | null = null;

      const cleanup = () => {
        isClosed = true;
        pendingTimeouts.forEach((t) => clearTimeout(t));
        pendingTimeouts.length = 0;
      };

      const close = () => {
        cleanup();
        controller.close();
      };

      try {
        sendSSEEvent(controller, {
          type: "connected",
          sessionId: id,
          file: jsonlPath,
        });

        const backlogLines = await readBacklog(jsonlPath, isHistorical ? 2000 : backlogSize);
        for (const line of backlogLines) {
          try {
            const parsed = JSON.parse(line);
            sendSSEEvent(controller, {
              type: "message",
              message: parsed,
            });
          } catch {
            // Skip malformed lines
          }
        }

        if (isHistorical) {
          sendSSEEvent(controller, { type: "historical", complete: true });
          close();
          return;
        }

        let lastSeenSize = currentFileSize;
        let changeDebounceTimeout: NodeJS.Timeout | null = null;

        const handleFileChange = async () => {
          if (isClosed) return;

          try {
            const newStat = await stat(jsonlPath);
            const newSize = newStat.size;
            lastActivityTime = Date.now();

            if (newSize > lastSeenSize) {
              const newLines = await readNewContent(jsonlPath, lastSeenSize);
              lastSeenSize = newSize;

              for (const line of newLines) {
                try {
                  const parsed = JSON.parse(line);
                  sendSSEEvent(controller, {
                    type: "message",
                    message: parsed,
                  });
                } catch {
                  // Skip malformed lines
                }
              }
            }
          } catch (error) {
            if (!isClosed) {
              console.error("Error reading new content:", error);
              sendSSEEvent(controller, {
                type: "error",
                error: "Failed to read transcript file",
              });
            }
          }
        };

        const debouncedChange = () => {
          if (changeDebounceTimeout) {
            clearTimeout(changeDebounceTimeout);
          }
          changeDebounceTimeout = setTimeout(() => {
            handleFileChange().catch((err) => {
              console.error("Error in handleFileChange:", err);
            });
          }, 100);
          pendingTimeouts.push(changeDebounceTimeout);
        };

        // Start watching the file
        try {
          watcher = watch(jsonlPath, { persistent: true });

          // Run watcher in background
          (async () => {
            try {
              for await (const event of watcher!) {
                if (isClosed) break;
                if (event.eventType === "change") {
                  debouncedChange();
                }
              }
            } catch (error) {
              if (!isClosed) {
                console.error("Watcher error:", error);
              }
            }
          })().catch((err) => {
            console.error("Watcher task error:", err);
          });
        } catch (error) {
          console.error("Failed to set up watcher:", error);
          sendSSEEvent(controller, {
            type: "error",
            error: "Failed to set up file watcher",
          });
        }

        // Set up inactivity timeout checker
        const inactivityCheckInterval = setInterval(() => {
          if (isClosed) {
            clearInterval(inactivityCheckInterval);
            return;
          }
          const timeSinceLastActivity = Date.now() - lastActivityTime;
          if (timeSinceLastActivity > 5 * 60 * 1000) {
            clearInterval(inactivityCheckInterval);
            sendSSEEvent(controller, {
              type: "timeout",
              reason: "No activity for 5 minutes",
            });
            close();
          }
        }, 10000);

        // Handle abort signal
        request.signal.addEventListener("abort", () => {
          clearInterval(inactivityCheckInterval);
          close();
        });
      } catch (error) {
        console.error("Error in SSE stream:", error);
        sendSSEEvent(controller, {
          type: "error",
          error: error instanceof Error ? error.message : "Unknown error",
        });
        close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
