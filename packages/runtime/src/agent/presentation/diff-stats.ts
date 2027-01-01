/**
 * Count added/removed lines from a unified diff (or a JSON payload that embeds one).
 * Matches Cursor/Claude agent chrome: green +N / red −N next to edit steps.
 */
import { leadingJsonText } from "../../utils/json-in-text.js";
import { isRendererOwnerTool } from "./renderer-owned-write-policy.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export function countUnifiedDiffStats(text: string): {
  additions: number;
  deletions: number;
} {
  let source = text;
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(leadingJsonText(trimmed)) as {
        diff?: unknown;
        additions?: unknown;
        deletions?: unknown;
      };
      // Prefer explicit model-facing stats when a tool omitted the unified diff.
      if (typeof parsed.additions === "number" || typeof parsed.deletions === "number") {
        return {
          additions: typeof parsed.additions === "number" ? parsed.additions : 0,
          deletions: typeof parsed.deletions === "number" ? parsed.deletions : 0
        };
      }
      if (typeof parsed.diff === "string" && parsed.diff.trim()) {
        source = parsed.diff;
      }
    } catch (error) {
      // keep raw text
      noteSuppressedError("diff-stats.countUnifiedDiffStats", error, "probe");
    }
  }

  let additions = 0;
  let deletions = 0;
  for (const line of source.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) additions += 1;
    else if (line.startsWith("-")) deletions += 1;
  }
  return { additions, deletions };
}

/** Line count for a new-file write when no unified diff is present. */
export function countContentLines(content: unknown): number {
  if (typeof content !== "string" || !content) return 0;
  // Match editor convention: trailing newline does not add an empty line.
  if (content.length === 0) return 0;
  const normalized = content.endsWith("\n") ? content.slice(0, -1) : content;
  if (!normalized) return 1;
  return normalized.split("\n").length;
}

/**
 * Tools whose file is rendered from a spec the user never reads as text (board, deck, Word and Excel
 * files — the renderer owners, and `edit_document` on them): a +/− of the spec's JSON or of the
 * file's markup counts nothing the user wrote.
 */
export function carriesLineCounts(toolName: string): boolean {
  return !isRendererOwnerTool(toolName) && toolName.toLowerCase() !== "edit_document";
}

export function resolveWriteDiffStats(input: {
  toolName: string;
  output?: string;
  args?: Record<string, unknown>;
}): { additions: number; deletions: number } | null {
  const name = input.toolName.toLowerCase();
  if (!carriesLineCounts(name)) return null;

  // Prefer a real unified diff (@@ hunks) whenever the tool shipped one —
  // including workspace_edit_anchored / replace_symbol via uiDiff. Do not gate
  // on an allowlist: evidence is evidence; bare `+`/`-` bullets stay rejected.
  if (input.output?.trim()) {
    const fromDiff = countUnifiedDiffStats(input.output);
    const looksLikeUnifiedDiff =
      input.output.includes("@@") ||
      input.output.includes("\n+++ ") ||
      input.output.includes("\n--- ") ||
      /^\{\s*"/.test(input.output.trim());
    if (looksLikeUnifiedDiff && (fromDiff.additions > 0 || fromDiff.deletions > 0)) {
      return fromDiff;
    }
  }

  // New-file create/write: treat content length as additions when no diff.
  if (name === "workspace_create") {
    const lines = countContentLines(input.args?.content);
    if (lines > 0) return { additions: lines, deletions: 0 };
  }

  return null;
}
