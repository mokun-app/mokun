/** Summaries of workspace file results (edits, writes, listings, reads, searches) for the GUI and history. */

import { truncate, formatBytes } from "../../../utils/text-utils.js";
import { phrase, textPhrase } from "../../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { extractActualReadLineRange } from "../read-line-range.js";
import { countSearchMatchLines } from "../result-evidence.js";
import { stripHashesFromNumberedRead } from "../../../utils/line-hashing.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { asRecordOrEmpty, asScalarString } from "../../../utils/unknown-record.js";
import {
  chromePhrase,
  failurePhrase,
  joinPhrases,
  linesOf
} from "../../../tools/tool-result/result-phrase.js";

/** Keep write-gate recovery payloads visible to the model (not just the one-line error). */
function formatWriteToolFailure(parsed: Record<string, unknown>): DisplayPhrase {
  const parts = [failurePhrase(parsed.error, "result.operation_failed")];
  for (const key of ["recovery", "recoveryHint"] as const) {
    const value = parsed[key];
    if (typeof value === "string" && value.trim()) {
      parts.push(textPhrase(value.trim()));
    }
  }
  return joinPhrases("ask.layout.paragraphs", parts);
}

/** The edit summary of `workspace_replace`; null when the output is not its JSON. */
export function formatWorkspaceReplaceResult(
  toolName: string,
  rawOutput: string
): DisplayPhrase | null {
  if (toolName !== "workspace_replace" || !rawOutput.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(rawOutput) as {
      success?: boolean;
      path?: string;
      error?: string;
      additions?: number;
      deletions?: number;
      edits_applied?: number;
      files?: Array<{ path?: string; additions?: number; deletions?: number }>;
    };
    if (parsed.success) {
      const files = Array.isArray(parsed.files) ? parsed.files : [];
      const fileCount = phrase("result.workspace.n_files", { count: files.length });
      const path =
        typeof parsed.path === "string" && parsed.path
          ? parsed.path
          : typeof files[0]?.path === "string"
            ? files.length > 1
              ? fileCount
              : files[0].path
            : files.length > 0
              ? fileCount
              : undefined;
      if (path !== undefined) {
        const additions =
          typeof parsed.additions === "number"
            ? parsed.additions
            : files.reduce((sum, file) => sum + (file.additions ?? 0), 0);
        const deletions =
          typeof parsed.deletions === "number"
            ? parsed.deletions
            : files.reduce((sum, file) => sum + (file.deletions ?? 0), 0);
        const stats =
          typeof parsed.additions === "number" ||
          typeof parsed.deletions === "number" ||
          files.some((file) => file.additions != null || file.deletions != null)
            ? ` (+${additions}/-${deletions})`
            : "";
        const batch =
          typeof parsed.edits_applied === "number" && parsed.edits_applied > 1
            ? phrase("result.workspace.edit_batch", { count: parsed.edits_applied })
            : "";
        return phrase("result.workspace.edited", { path, stats, batch });
      }
    }
    return chromePhrase("failure", parsed.error || phrase("result.workspace.edit_failed"));
  } catch (error) {
    noteSuppressedError("tool-result-workspace-formatters.formatToolResult#1", error, "probe");
  }
  return null;
}

/** The write summary of `workspace_create` / `workspace_replace`; null when the output is not their JSON. */
export function formatWorkspaceWriteResult(
  toolName: string,
  rawOutput: string
): DisplayPhrase | null {
  if (
    (toolName !== "workspace_create" && toolName !== "workspace_replace") ||
    !rawOutput.startsWith("{")
  ) {
    return null;
  }
  try {
    const parsed = asRecordOrEmpty(JSON.parse(rawOutput) as unknown);
    if (parsed.success) {
      const path = parsed.path ? ` → ${asScalarString(parsed.path)}` : "";
      if (parsed.bytesWritten !== undefined) {
        return phrase("result.workspace.wrote", {
          size: formatBytes(parsed.bytesWritten as number),
          path
        });
      }
      if (parsed.originalLines !== undefined && parsed.modifiedLines !== undefined) {
        return phrase("result.workspace.edited_lines", {
          path: asScalarString(parsed.path),
          from: asScalarString(parsed.originalLines),
          to: asScalarString(parsed.modifiedLines)
        });
      }
      return phrase("result.workspace.success", { path });
    }
    return formatWriteToolFailure(parsed);
  } catch (error) {
    noteSuppressedError("tool-result-workspace-formatters.formatToolResult#4", error, "probe");
  }
  return null;
}

function formatWorkspaceReadResult(
  rawOutput: string,
  args: Record<string, unknown> | undefined
): DisplayPhrase {
  if (rawOutput.includes("[Image attached for vision:")) {
    const imageCount = rawOutput.split("[Image attached for vision:").length - 1;
    if (imageCount > 1) return phrase("result.workspace.attached_images", { count: imageCount });
    const path =
      typeof args?.path === "string" && args.path.length > 0
        ? args.path
        : (rawOutput.match(/vision:\s*([^\]]+)/)?.[1]?.trim() ??
          phrase("result.workspace.default_image"));
    // No emoji glyph — Swift rail maps presentation.icon "image" → SF Symbol `photo`.
    return phrase("result.workspace.attached_image", { path });
  }
  const lines = rawOutput.split("\n");
  const byteCount = Buffer.byteLength(rawOutput, "utf8");
  const path =
    typeof args?.path === "string" && args.path.length > 0
      ? args.path
      : phrase("result.default_file");
  const numberedLines = lines.filter((line) => /^\d+:\s?/.test(line));
  const actualRange = extractActualReadLineRange(rawOutput);
  const totalMatch =
    rawOutput.match(/\(End of file - total (\d+) lines\)/) ??
    rawOutput.match(/\(Showing lines \d+-\d+ of (\d+) total lines\./);
  const totalLines = totalMatch?.[1];
  const range = actualRange
    ? totalLines
      ? phrase("result.workspace.lines_of", {
          start: actualRange.start,
          end: actualRange.end,
          total: totalLines
        })
      : phrase("result.workspace.lines_range", { start: actualRange.start, end: actualRange.end })
    : phrase("result.workspace.line_count", { count: lines.filter(Boolean).length });
  const preview = numberedLines
    .map((line) => stripHashesFromNumberedRead(line))
    .filter((line) => line.replace(/^\d+:\s?/, "").trim().length > 0)
    .slice(0, 10)
    .join("\n");
  const read = phrase("result.workspace.read", { path, range, size: formatBytes(byteCount) });
  return preview ? linesOf([read, textPhrase(preview)]) : read;
}

/** Summaries of the read-only workspace tools (`workspace_ls` / `_read` / `_search` / `_glob`). */
export function formatWorkspaceListingResult(
  toolName: string,
  rawOutput: string,
  args: Record<string, unknown> | undefined
): DisplayPhrase | null {
  // `workspace_ls` with a pattern answers as the glob does: hits, without the folder's own line.
  const globbed = toolName === "workspace_ls" && asScalarString(args?.pattern ?? "").trim() !== "";
  if (toolName === "workspace_ls" && !globbed) {
    const lines = rawOutput.split("\n").filter(Boolean);
    const first = lines[0] ?? "";
    const entryCount = Math.max(0, lines.length - 1);
    return entryCount > 0
      ? phrase("result.listed_entries", { path: first, count: entryCount })
      : phrase("result.listed", { path: first });
  }
  if (toolName === "workspace_read") return formatWorkspaceReadResult(rawOutput, args);
  if (toolName === "workspace_search") {
    const matchCount = countSearchMatchLines(rawOutput);
    if (matchCount === undefined) return textPhrase(truncate(rawOutput.split("\n")[0] ?? "", 120));
    return matchCount === 0
      ? phrase("result.no_matches")
      : phrase("result.matches", { count: matchCount });
  }
  if (toolName === "workspace_glob" || globbed) {
    const lines = rawOutput.split("\n").filter(Boolean);
    if (lines.length === 0 || rawOutput === "(no matches)") return phrase("result.no_matches");
    return phrase("result.matches", { count: lines.length });
  }
  return null;
}
