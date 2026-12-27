/**
 * Unified diff -> before/after rows — Swift `ToolDiffPreviewData`. Context
 * lines sit on both sides; each run of removals is paired with the additions
 * that follow it, so the side-by-side view reads like Cursor's.
 */

export type DiffLineKind = "context" | "removed" | "added";

export interface DiffLine {
  number: number;
  text: string;
  kind: DiffLineKind;
}

export interface DiffRow {
  before: DiffLine | null;
  after: DiffLine | null;
}

export interface DiffHunk {
  header: string;
  /** Paired for the side-by-side view. */
  rows: DiffRow[];
  /** Diff order (a run's removals before its additions) for the unified view. */
  unified: DiffLine[];
}

/**
 * First screen of a long diff, and each "show more" step (`ToolDiffRenderWindow`).
 * @provenance design
 */
export const DIFF_WINDOW_ROWS = 40;

const HUNK_START = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

function pairRuns(rows: DiffRow[]): DiffRow[] {
  const out: DiffRow[] = [];
  let removed: DiffLine[] = [];
  let added: DiffLine[] = [];
  const flush = (): void => {
    for (let i = 0; i < Math.max(removed.length, added.length); i += 1) {
      out.push({ before: removed[i] ?? null, after: added[i] ?? null });
    }
    removed = [];
    added = [];
  };
  for (const row of rows) {
    if (row.before?.kind === "removed" && row.after === null) {
      if (added.length > 0) flush();
      removed.push(row.before);
    } else if (row.after?.kind === "added" && row.before === null) {
      added.push(row.after);
    } else {
      flush();
      out.push(row);
    }
  }
  flush();
  return out;
}

function unifiedOf(rows: DiffRow[]): DiffLine[] {
  const out: DiffLine[] = [];
  for (const row of rows) {
    if (row.before?.kind === "context") {
      out.push(row.before);
      continue;
    }
    if (row.before) out.push(row.before);
    if (row.after) out.push(row.after);
  }
  return out;
}

/** Hunks of a unified diff; `null` when it has none. File headers before a hunk are skipped. */
export function parseUnifiedDiff(diff: string): DiffHunk[] | null {
  const hunks: DiffHunk[] = [];
  let header: string | null = null;
  let rows: DiffRow[] = [];
  let oldLine = 0;
  let newLine = 0;
  const flush = (): void => {
    if (header === null) return;
    hunks.push({ header, rows: pairRuns(rows), unified: unifiedOf(rows) });
    rows = [];
  };
  // The line break that ends the diff starts no line of its own.
  for (const raw of diff.replace(/\r?\n$/, "").split(/\r?\n/)) {
    if (raw.startsWith("diff --git ")) {
      flush();
      header = null;
      continue;
    }
    if (header === null && (raw.startsWith("+++ ") || raw.startsWith("--- "))) continue;
    if (raw.startsWith("@@")) {
      flush();
      header = raw;
      const start = HUNK_START.exec(raw);
      oldLine = Number(start?.[1] ?? 0);
      newLine = Number(start?.[2] ?? 0);
      continue;
    }
    if (header === null || raw.startsWith("\\")) continue;
    if (raw.startsWith("+")) {
      rows.push({ before: null, after: { number: newLine, text: raw.slice(1), kind: "added" } });
      newLine += 1;
    } else if (raw.startsWith("-")) {
      rows.push({ before: { number: oldLine, text: raw.slice(1), kind: "removed" }, after: null });
      oldLine += 1;
    } else {
      const text = raw.startsWith(" ") ? raw.slice(1) : raw;
      rows.push({
        before: { number: oldLine, text, kind: "context" },
        after: { number: newLine, text, kind: "context" }
      });
      oldLine += 1;
      newLine += 1;
    }
  }
  flush();
  return hunks.length > 0 ? hunks : null;
}

/** Rows of the diff in the given layout (paired rows side by side, lines in the unified list). */
export function layoutLength(hunk: DiffHunk, sideBySide: boolean): number {
  return sideBySide ? hunk.rows.length : hunk.unified.length;
}

/** Rows each hunk shows within a window of `limit` rows over the whole diff. */
export function windowRowCounts(
  hunks: readonly DiffHunk[],
  limit: number,
  sideBySide: boolean
): number[] {
  let remaining = Math.max(0, limit);
  return hunks.map((hunk) => {
    const visible = Math.min(layoutLength(hunk, sideBySide), remaining);
    remaining -= visible;
    return visible;
  });
}
