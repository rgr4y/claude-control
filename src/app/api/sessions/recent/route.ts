import { readdir, stat } from "fs/promises";
import { join } from "path";
import { NextResponse } from "next/server";
import { CLAUDE_PROJECTS_DIR } from "@/lib/constants";
import { repoNameFromPath } from "@/lib/paths";

export const dynamic = "force-dynamic";

interface RecentSession {
  id: string;
  jsonlPath: string;
  repoName: string;
  workingDirectory: string;
  lastActivity: string;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const count = Math.min(10, Math.max(1, parseInt(url.searchParams.get("count") ?? "4", 10)));

  try {
    const projectDirs = await readdir(CLAUDE_PROJECTS_DIR);
    const allFiles: { path: string; mtime: Date; projectDir: string }[] = [];

    await Promise.all(
      projectDirs.map(async (dir) => {
        const fullDir = join(CLAUDE_PROJECTS_DIR, dir);
        try {
          const dirStat = await stat(fullDir);
          if (!dirStat.isDirectory()) return;

          const entries = await readdir(fullDir);
          const jsonlFiles = entries.filter((e) => e.endsWith(".jsonl"));

          await Promise.all(
            jsonlFiles.map(async (file) => {
              const filePath = join(fullDir, file);
              try {
                const s = await stat(filePath);
                if (s.size > 0) {
                  allFiles.push({ path: filePath, mtime: s.mtime, projectDir: dir });
                }
              } catch {
                // skip inaccessible files
              }
            }),
          );
        } catch {
          // skip inaccessible dirs
        }
      }),
    );

    allFiles.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
    const top = allFiles.slice(0, count);

    const sessions: RecentSession[] = top.map((f) => {
      const filename = f.path.split("/").pop()!;
      const id = filename.replace(/\.jsonl$/, "");
      // Reconstruct working directory from escaped dir name (- → /)
      // Note: names with hyphens (e.g. claude-control) lose fidelity, but this is cosmetic
      const workingDirectory = f.projectDir.replace(/^-/, "/").replace(/-/g, "/");
      return {
        id,
        jsonlPath: f.path,
        repoName: repoNameFromPath(workingDirectory),
        workingDirectory,
        lastActivity: f.mtime.toISOString(),
      };
    });

    return NextResponse.json({ sessions });
  } catch (error) {
    console.error("Failed to scan recent sessions:", error);
    return NextResponse.json({ sessions: [] }, { status: 500 });
  }
}
