/** A file's patch: parsed into hunks, or written for an untracked file without a git process. */

import path from "node:path";
import { lstat, readFile, readlink } from "node:fs/promises";

import { noteSuppressedError } from "../utils/unknown-error.js";

export type WorkspaceDiffLine = {
  raw: string;
  kind: "added" | "removed" | "context" | "metadata";
};

export type WorkspaceDiffHunk = {
  id: string;
  header: string;
  lines: WorkspaceDiffLine[];
};

export function parsePatch(patch: string): {
  hunks: WorkspaceDiffHunk[];
  insertions: number;
  deletions: number;
} {
  const hunks: WorkspaceDiffHunk[] = [];
  let currentHeader: string | null = null;
  let currentLines: WorkspaceDiffLine[] = [];
  let insertions = 0;
  let deletions = 0;
  let hunkIndex = 0;

  const flush = () => {
    if (!currentHeader) return;
    hunks.push({
      id: `hunk-${hunkIndex}`,
      header: currentHeader,
      lines: currentLines
    });
    hunkIndex += 1;
    currentHeader = null;
    currentLines = [];
  };

  const lines = patch.split("\n");
  // The line break that ends the patch starts no line of its own: as a context line git would look for it.
  if (lines.at(-1) === "") lines.pop();
  for (const raw of lines) {
    if (raw.startsWith("@@")) {
      flush();
      currentHeader = raw;
      continue;
    }
    if (!currentHeader) continue;
    if (raw.startsWith("+") && !raw.startsWith("+++")) {
      insertions += 1;
      currentLines.push({ raw, kind: "added" });
    } else if (raw.startsWith("-") && !raw.startsWith("---")) {
      deletions += 1;
      currentLines.push({ raw, kind: "removed" });
    } else if (raw.startsWith("\\")) {
      currentLines.push({ raw, kind: "metadata" });
    } else {
      currentLines.push({ raw, kind: "context" });
    }
  }
  flush();
  return { hunks, insertions, deletions };
}

/**
 * git's binary test: a NUL byte in the first 8000 bytes.
 * @provenance external
 */
const BINARY_SNIFF_BYTES = 8000;

/**
 * Largest untracked file shown line by line; the same buffer a tracked file's `git diff` gets.
 * @provenance cap
 */
const UNTRACKED_PATCH_MAX_BYTES = 2 * 1024 * 1024;

/**
 * The patch `git diff --no-index /dev/null <file>` prints for an untracked
 * file, read in-process. An untracked dependency tree (`node_modules` without
 * a `.gitignore`) holds thousands of files; a git process for each held the
 * runtime's main thread in `spawn` (synchronous on Windows) for minutes and
 * starved every other request, chat submits included.
 */
export async function untrackedPatch(workspaceRoot: string, relPath: string): Promise<string> {
  const absolutePath = path.join(workspaceRoot, relPath);
  const info = await lstat(absolutePath).catch((error: unknown) => {
    noteSuppressedError("workspace-git-patch.untrackedPatch", error, "probe");
    return null;
  });
  if (!info) return "";
  const mode = info.isSymbolicLink()
    ? "120000"
    : process.platform !== "win32" && (info.mode & 0o111) !== 0
      ? "100755"
      : "100644";
  const head = `diff --git a/${relPath} b/${relPath}\nnew file mode ${mode}\n`;
  const files = `--- a/${relPath}\n+++ b/${relPath}\n`;
  if (!info.isSymbolicLink() && !info.isFile()) return head;
  if (info.size > UNTRACKED_PATCH_MAX_BYTES) return head + files;
  const content = info.isSymbolicLink()
    ? Buffer.from(await readlink(absolutePath))
    : await readFile(absolutePath);
  if (content.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
    return `${head}Binary files /dev/null and b/${relPath} differ\n`;
  }
  if (content.length === 0) return head;
  const text = content.toString("utf8");
  const endsWithNewline = text.endsWith("\n");
  const lines = (endsWithNewline ? text.slice(0, -1) : text).split("\n");
  const range = lines.length === 1 ? "1" : `1,${lines.length}`;
  return (
    `${head}${files}@@ -0,0 +${range} @@\n` +
    lines.map((line) => `+${line}\n`).join("") +
    (endsWithNewline ? "" : "\\ No newline at end of file\n")
  );
}
