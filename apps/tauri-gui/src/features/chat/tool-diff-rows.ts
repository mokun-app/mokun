/**
 * Unified diff -> before/after rows — Swift `ToolDiffPreviewData`. Context
 * lines sit on both sides; each run of removals is paired with the additions
 * that follow it, so the side-by-side view reads like Cursor's.
 */

import { trimTrailing } from "../../domain/char-trim.js";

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
  /**
   * Diff order (a run's removals before its additions) for the unified view. An unchanged line has
   * its number in the new file: the line an editor opens and a comment names.
   */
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
      out.push(row.after ?? row.before);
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

export interface DiffFile {
  path: string;
  /** This file's section of the joined diff, for `parseUnifiedDiff`. */
  diff: string;
  additions: number;
  deletions: number;
  /** The runtime capped the diff: the counts cover only what is shown. */
  truncated: boolean;
}

const TRUNCATED = /^…\[diff truncated at \d+ lines\]$/m;

function headerPath(line: string): string {
  return line.slice(4).split("\t")[0]!.trim();
}

/** The file a diff's first header names; undefined for bare hunks. */
export function diffTargetPath(diff: string): string | undefined {
  return splitDiffByFile(diff)[0]?.path;
}

/** A file header is `--- x`, `+++ y`, `@@`: a hunk line always carries a sign or a space first. */
function startsFile(lines: readonly string[], at: number): boolean {
  return (
    lines[at]!.startsWith("--- ") &&
    lines[at + 1]?.startsWith("+++ ") === true &&
    lines[at + 2]?.startsWith("@@") === true
  );
}

function diffFile(path: string, lines: readonly string[]): DiffFile {
  const diff = trimTrailing(lines.join("\n"), "\n");
  const shown = (parseUnifiedDiff(diff) ?? []).flatMap((hunk) => hunk.unified);
  return {
    path,
    diff,
    additions: shown.filter((line) => line.kind === "added").length,
    deletions: shown.filter((line) => line.kind === "removed").length,
    truncated: TRUNCATED.test(diff)
  };
}

/**
 * A joined diff taken apart per file header, in order, a repeated file once
 * (the runtime's `splitDiffByFile`). Empty when it has no file header.
 */
export function splitDiffByFile(diff: string): DiffFile[] {
  const lines = diff.split(/\r?\n/);
  const byPath = new Map<string, string[]>();
  let current: string[] | undefined;
  for (let at = 0; at < lines.length; at += 1) {
    if (startsFile(lines, at)) {
      const target = headerPath(lines[at + 1]!);
      const path = target === "/dev/null" ? headerPath(lines[at]!) : target;
      current = byPath.get(path);
      if (current) {
        // A second header of the same file would read as a removed line: keep its hunks only.
        at += 1;
        continue;
      }
      current = [];
      byPath.set(path, current);
    }
    current?.push(lines[at]!);
  }
  return [...byPath].map(([path, section]) => diffFile(path, section));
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
