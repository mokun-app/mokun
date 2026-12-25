import { stat } from "node:fs/promises";
import { readGuardedText } from "../workspace-read/text-source.js";
import { extractRegexSkeleton } from "../../symbols/file-skeleton.js";
import { getFileSkeletonAst } from "../../symbols/symbol-bridge.js";
import { fileLines } from "../workspace-write/diff.js";
import { validateSandbox } from "../workspace-write/guards.js";
import {
  formatErrorEnvelope,
  formatToolResultEnvelope
} from "../tool-result/tool-result-envelope.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export type WorkspaceReduceMode = "auto" | "skeleton" | "excerpt";

export interface WorkspaceReduceOptions {
  maxChars?: number;
  mode?: WorkspaceReduceMode;
  sessionId?: string;
}

/**
 * Fixed contract: the tool schema states "default 8000, max 24000" in the byte-stable
 * prefix, so these sizes do not follow the live window; the history plane scales what is
 * kept of the result.
 * @provenance contract
 */
const DEFAULT_MAX_CHARS = 8_000;
const EXCERPT_HEAD_LINES = 80;
const EXCERPT_TAIL_LINES = 40;

const textLines = (text: string) => fileLines(text.replaceAll("\r\n", "\n"));

function excerptLines(content: string, maxChars: number): string {
  const lines = textLines(content);
  if (lines.join("\n").length <= maxChars) {
    return lines.map((line, index) => `${index + 1}: ${line}`).join("\n");
  }

  const numbered = (from: number, slice: string[]): string[] =>
    slice.map((line, index) => `${from + index + 1}: ${line}`);
  // A short file has no gap to omit: head and tail would overlap.
  const body =
    lines.length <= EXCERPT_HEAD_LINES + EXCERPT_TAIL_LINES
      ? numbered(0, lines).join("\n")
      : [
          ...numbered(0, lines.slice(0, EXCERPT_HEAD_LINES)),
          `[… ${(lines.length - EXCERPT_HEAD_LINES - EXCERPT_TAIL_LINES).toLocaleString()} lines omitted — use workspace_read with offset/limit for full content …]`,
          ...numbered(lines.length - EXCERPT_TAIL_LINES, lines.slice(-EXCERPT_TAIL_LINES))
        ].join("\n");

  if (body.length <= maxChars) return body;
  return `${body.slice(0, Math.max(0, maxChars - 120)).trimEnd()}\n[… truncated to ${maxChars.toLocaleString()} chars — use workspace_read for more …]`;
}

async function reduceFileContent(
  absPath: string,
  relativePath: string,
  raw: string,
  options: WorkspaceReduceOptions
): Promise<string> {
  const maxChars = Math.max(1_500, Math.min(24_000, options.maxChars ?? DEFAULT_MAX_CHARS));
  const mode = options.mode ?? "auto";

  let reduced = "";
  let strategy = "excerpt";

  if (mode === "excerpt") {
    reduced = excerptLines(raw, maxChars);
    strategy = "excerpt";
  } else {
    const skeleton =
      (await getFileSkeletonAst(absPath, {
        ...(options.sessionId ? { sessionId: options.sessionId } : {})
      })) ?? extractRegexSkeleton(raw);
    if (mode === "skeleton" || skeleton.length <= maxChars) {
      reduced = skeleton;
      strategy = "skeleton";
    } else {
      reduced = excerptLines(raw, maxChars);
      strategy = "excerpt";
    }
  }

  if (reduced.length > maxChars) {
    reduced = `${reduced.slice(0, maxChars - 80).trimEnd()}\n[… truncated to ${maxChars.toLocaleString()} chars …]`;
  }

  return formatToolResultEnvelope({
    ok: true,
    kind: "file",
    path: relativePath,
    result: {
      strategy,
      totalLines: textLines(raw).length,
      totalChars: raw.length,
      reducedChars: reduced.length,
      content: reduced
    }
  });
}

/**
 * Produce a context-budget-friendly view of a workspace file (skeleton or excerpt).
 */
export async function workspaceReduce(
  workspaceRoot: string,
  relativePath: string,
  readOnlyRoots: string[] = [],
  options: WorkspaceReduceOptions = {}
): Promise<string> {
  let absPath: string;
  try {
    absPath = validateSandbox(workspaceRoot, relativePath, readOnlyRoots);
  } catch (err) {
    return formatErrorEnvelope("error", relativePath, String(err));
  }

  let fileStat: Awaited<ReturnType<typeof stat>>;
  try {
    fileStat = await stat(absPath);
  } catch (err: unknown) {
    const message = unknownErrorMessage(err);
    const kind = /ENOENT/i.test(message) ? "not_found" : "error";
    return formatErrorEnvelope(kind, relativePath, message);
  }

  if (fileStat.isDirectory()) {
    return formatErrorEnvelope(
      "error",
      relativePath,
      "Expected a file path, got a directory. Use workspace_ls to explore directories."
    );
  }

  try {
    const guarded = await readGuardedText(absPath, relativePath);
    if (!guarded.ok) return formatErrorEnvelope("error", relativePath, guarded.error);
    return await reduceFileContent(absPath, relativePath, guarded.text, options);
  } catch (err: unknown) {
    const message = unknownErrorMessage(err);
    return formatErrorEnvelope("error", relativePath, `Cannot read file: ${message}`);
  }
}
