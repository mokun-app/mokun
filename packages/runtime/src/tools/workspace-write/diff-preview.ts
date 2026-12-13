import { looksBinary } from "../workspace-read/utils.js";
import { diffHunks, generateDiff } from "./diff.js";

const DEFAULT_MAX_DIFF_LINES = 200; // @provenance cap
/** Leading characters inspected for the binary test. */
const BINARY_SNIFF_CHARS = 4_000; // @provenance cap
const BINARY_MARKER = "[binary or non-text content — diff omitted]";

export interface WriteDiffPreview {
  /** Capped unified diff for human UI (never for model context). */
  diff: string;
  truncated: boolean;
  additions: number;
  deletions: number;
}

/** Lines added and removed between two texts (`diffHunks` over their lines). */
export function countLineChanges(
  before: string,
  after: string
): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const hunk of diffHunks(before.split("\n"), after.split("\n"))) {
    additions += hunk.newEnd - hunk.newStart;
    deletions += hunk.oldEnd - hunk.oldStart;
  }
  return { additions, deletions };
}

/** Model-facing note when a replace matched but left the file byte-identical. */
export const NO_CHANGE_NOTE =
  "[NO CHANGE] The edit matched, but new_string equals the matched text — nothing was written and the file is as it was. Change new_string, or stop if the file is already right.";

/**
 * Build a capped unified diff for GUI presentation.
 * Binary / empty-identical → marker or empty string (caller may omit).
 */
export function buildWriteDiffPreview(
  before: string | null,
  after: string,
  filePath: string,
  maxLines = DEFAULT_MAX_DIFF_LINES
): WriteDiffPreview {
  if (before !== null && looksBinary(before.slice(0, BINARY_SNIFF_CHARS))) {
    return { diff: BINARY_MARKER, truncated: false, additions: 0, deletions: 0 };
  }
  if (looksBinary(after.slice(0, BINARY_SNIFF_CHARS))) {
    return { diff: BINARY_MARKER, truncated: false, additions: 0, deletions: 0 };
  }

  const oldContent = before ?? "";
  let diff = generateDiff(oldContent, after, filePath);
  if (!diff && before === null) {
    // New file — synthesize a create-style unified diff.
    const lines = after.split("\n");
    const body = lines.map((l) => `+${l}`).join("\n");
    diff = [`--- /dev/null`, `+++ ${filePath}`, `@@ -0,0 +1,${lines.length} @@`, body].join("\n");
  }

  const rawLines = diff ? diff.split("\n") : [];
  let truncated = false;
  let capped = diff;
  if (rawLines.length > maxLines) {
    truncated = true;
    capped = rawLines.slice(0, maxLines).join("\n") + `\n…[diff truncated at ${maxLines} lines]`;
  }
  const stats = countLineChanges(oldContent, after);
  return {
    diff: capped,
    truncated,
    additions: stats.additions,
    deletions: stats.deletions
  };
}

/** Sentinel so tool output can carry a UI-only diff that is stripped for the model. */
export const UI_DIFF_SENTINEL = "\n\n__MOKUN_UI_DIFF__\n";

export function attachUiDiff(output: string, diff: string): string {
  if (!diff.trim()) return output;
  return `${output}${UI_DIFF_SENTINEL}${diff}`;
}

export function extractUiDiff(output: string): { clean: string; uiDiff?: string } {
  const idx = output.indexOf(UI_DIFF_SENTINEL);
  if (idx < 0) return { clean: output };
  return {
    clean: output.slice(0, idx),
    uiDiff: output.slice(idx + UI_DIFF_SENTINEL.length)
  };
}
