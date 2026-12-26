/**
 * The full text of an oversized tool result on disk below the workspace, and
 * what the model is told about reading it back.
 */

import { randomUUID } from "node:crypto";
import { readdirSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";
import { MAX_LINE_LENGTH } from "./workspace-read/readers.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { openHarnessOwnedDirSync } from "../utils/harness-fs.js";
import { writeFileAtomic } from "../utils/atomic-write.js";

export const TOOL_RESULT_ARCHIVE_DIR = path.join(".mokun", "tool-output");
const TOOL_RESULT_ARCHIVE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // @provenance derived
/**
 * Files expire after days; listing and stat-ing every archive per oversized result buys nothing.
 * @provenance design
 */
const TOOL_RESULT_ARCHIVE_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const lastArchiveCleanupAt = new Map<string, number>();

function safeToolName(toolName: string): string {
  return toolName.replace(/[^a-zA-Z0-9_.-]+/g, "-").slice(0, 48) || "tool";
}

function lineCount(text: string): number {
  if (!text) return 0;
  return text.split(/\r?\n/).length;
}

/**
 * Browser/MCP scrapes and web collection return structured records that the
 * model often wants to reshape into a derived file (parsed JSON, a dashboard
 * dataset, etc.). Re-emitting that data through a workspace_create/create tool
 * call blows the token limit and the JSON safety guard blocks the truncated
 * result — the loop the user hit. Point the model at the deterministic path:
 * run_analysis reads the archived file and writes the full transformed result
 * host-side, so the data never has to stream back through the model.
 */
export function transformHintForArchivedResult(toolName: string, archivePath: string): string {
  const name = toolName.toLowerCase();
  const looksLikeData =
    name.startsWith("mcp_") ||
    name.includes("browser") ||
    name === "web_collect" ||
    name === "web_scrape" ||
    name === "web_fetch" ||
    name === "workspace_search";
  if (!looksLikeData) return "";
  return (
    ` To REFORMAT or TRANSFORM this data into a new file (parsed JSON, a dataset for a dashboard, etc.),` +
    ` call run_analysis with file="${archivePath}", output_file="<target path>", and code that returns the transformed result —` +
    ` the host writes the full result deterministically. Do NOT paste this data into workspace_create (it will exceed the token limit and be blocked as truncated).`
  );
}

export function cleanupArchivedToolOutputs(dir: string, now = Date.now()): void {
  const last = lastArchiveCleanupAt.get(dir);
  if (last !== undefined && now - last < TOOL_RESULT_ARCHIVE_CLEANUP_INTERVAL_MS) return;
  lastArchiveCleanupAt.set(dir, now);
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch (error) {
    noteSuppressedError("tool-result-archive.cleanupArchivedToolOutputs", error, "probe");
    return;
  }

  for (const entry of entries) {
    const abs = path.join(dir, entry);
    try {
      const stats = statSync(abs);
      if (stats.isFile() && now - stats.mtimeMs > TOOL_RESULT_ARCHIVE_RETENTION_MS) {
        unlinkSync(abs);
      }
    } catch (error) {
      // best-effort cleanup only
      noteSuppressedError("tool-result-archive.cleanupArchivedToolOutputs", error);
    }
  }
}

export interface ArchivedToolResult {
  relativePath: string;
  bytes: number;
  lines: number;
  /** A line past the read tool's display clip: `offset`/`limit` cannot reach its tail. */
  hasClippedLines: boolean;
}

function hasLineLongerThan(text: string, max: number): boolean {
  let start = 0;
  for (;;) {
    const end = text.indexOf("\n", start);
    if (end - start > max || (end < 0 && text.length - start > max)) return true;
    if (end < 0) return false;
    start = end + 1;
  }
}

/** How the model gets back into an archive; honest about what the read tool can reach. */
export function archiveReadHint(archive: ArchivedToolResult): string {
  const size = `${Math.ceil(archive.bytes / 1024).toLocaleString()} KB, ${archive.lines.toLocaleString()} lines`;
  if (archive.hasClippedLines) {
    return (
      ` Full output archived at ${archive.relativePath} (${size}). It has lines over ${MAX_LINE_LENGTH.toLocaleString()} characters,` +
      ` which workspace_read clips (offset/limit count lines, so they cannot reach the rest of such a line):` +
      ` read it with run_analysis file="${archive.relativePath}" and code that returns just the field or text slice you need.`
    );
  }
  return ` Full output archived at ${archive.relativePath} (${size}). Use workspace_read with that path and a 1-based line offset/limit, or workspace_search scoped to .mokun/tool-output, if more detail is needed.`;
}

export function archiveFullToolResult(
  toolName: string,
  content: string,
  workspaceRoot?: string
): ArchivedToolResult | undefined {
  if (!workspaceRoot) return undefined;

  try {
    const archiveDir = openHarnessOwnedDirSync(workspaceRoot, TOOL_RESULT_ARCHIVE_DIR);
    cleanupArchivedToolOutputs(archiveDir);

    const fileName = `${Date.now()}-${safeToolName(toolName)}-${randomUUID().slice(0, 8)}.txt`;
    const absPath = path.join(archiveDir, fileName);
    // A lost archive only costs a re-read; no fsync on the tool-result path.
    writeFileAtomic(absPath, content, { durable: false });

    return {
      relativePath: path.posix.join(TOOL_RESULT_ARCHIVE_DIR, fileName),
      bytes: Buffer.byteLength(content),
      lines: lineCount(content),
      hasClippedLines: hasLineLongerThan(content, MAX_LINE_LENGTH)
    };
  } catch (error) {
    noteSuppressedError("tool-result-archive.archiveFullToolResult", error, "best-effort");
    return undefined;
  }
}
