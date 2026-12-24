import { createRequire } from "node:module";
import type * as Diff from "diff";

import { loadOnce } from "../../utils/load-once.js";

const requireOwn = createRequire(import.meta.url);
const diffLibrary = loadOnce(() => requireOwn("diff") as typeof Diff);

const DIFF_CONTEXT = 3;

/**
 * Myers' work is bounded by (lines in the changed region) × (edit length), and it runs
 * synchronously on every write. Measured on an M4 Pro with jsdiff 9: ~17 ns per cell; a
 * fully rewritten 2,000-line file took 274 ms unbounded (10,000 lines: 8 s) and 14.5 ms
 * capped at this many cells, so a stats count stays under ~45 ms in the worst case.
 * @provenance measured
 */
const LINE_DIFF_MAX_CELLS = 2_500_000;

/** The lines of a file: a final newline ends the last one, and an empty file has none. */
export function fileLines(text: string): string[] {
  if (!text) return [];
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** One changed stretch between two sequences: `[oldStart, oldEnd)` became `[newStart, newEnd)`. */
export interface ChangeHunk {
  oldStart: number;
  oldEnd: number;
  newStart: number;
  newEnd: number;
}

/**
 * Where two sequences differ, as hunks in order — a Myers diff of the stretch between the
 * shared head and tail, so distant hunks do not count the items between them. A stretch too
 * large for the cell budget is one hunk: wholly replaced.
 */
export function diffHunks<T>(oldItems: readonly T[], newItems: readonly T[]): ChangeHunk[] {
  let start = 0;
  while (
    start < oldItems.length &&
    start < newItems.length &&
    oldItems[start] === newItems[start]
  ) {
    start++;
  }
  let oldEnd = oldItems.length;
  let newEnd = newItems.length;
  while (oldEnd > start && newEnd > start && oldItems[oldEnd - 1] === newItems[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const region: ChangeHunk = { oldStart: start, oldEnd, newStart: start, newEnd };
  if (oldEnd === start && newEnd === start) return [];
  if (oldEnd === start || newEnd === start) return [region];

  const maxEditLength = Math.max(
    1,
    Math.floor(LINE_DIFF_MAX_CELLS / (oldEnd - start + (newEnd - start)))
  );
  const parts = diffLibrary().diffArrays(
    oldItems.slice(start, oldEnd),
    newItems.slice(start, newEnd),
    {
      maxEditLength
    }
  );
  if (!parts) return [region];
  const hunks: ChangeHunk[] = [];
  let open: ChangeHunk | null = null;
  let oldAt = start;
  let newAt = start;
  for (const part of parts) {
    const count = part.count ?? part.value.length;
    if (!part.added && !part.removed) {
      if (open) hunks.push(open);
      open = null;
      oldAt += count;
      newAt += count;
      continue;
    }
    open ??= { oldStart: oldAt, oldEnd: oldAt, newStart: newAt, newEnd: newAt };
    if (part.added) newAt = open.newEnd = newAt + count;
    else oldAt = open.oldEnd = oldAt + count;
  }
  if (open) hunks.push(open);
  return hunks;
}

/** Lines `[from, to)` of `lines`, each behind `sign`. */
function signed(sign: string, lines: readonly string[], from: number, to: number): string[] {
  return lines.slice(from, to).map((line) => `${sign}${line}`);
}

/** Hunks whose context would touch or overlap share one `@@` section. */
function groupHunks(hunks: readonly ChangeHunk[]): ChangeHunk[][] {
  const groups: ChangeHunk[][] = [];
  for (const hunk of hunks) {
    const last = groups.at(-1);
    if (last && hunk.oldStart - last.at(-1)!.oldEnd <= 2 * DIFF_CONTEXT) last.push(hunk);
    else groups.push([hunk]);
  }
  return groups;
}

/**
 * Unified diff for replace operations: one `@@` section per changed region (regions closer than
 * their context share one), so two distant edits do not show — or count — the lines between them.
 */
export function generateDiff(oldContent: string, newContent: string, filePath: string): string {
  const oldLines = fileLines(oldContent);
  const newLines = fileLines(newContent);
  const hunks = diffHunks(oldLines, newLines);
  if (hunks.length === 0) return "";
  const parts: string[] = [`--- ${filePath}`, `+++ ${filePath}`];

  for (const group of groupHunks(hunks)) {
    const first = group[0]!;
    const last = group.at(-1)!;
    const start = Math.max(0, first.oldStart - DIFF_CONTEXT);
    const oldEnd = Math.min(oldLines.length, last.oldEnd + DIFF_CONTEXT);
    const newEnd = Math.min(newLines.length, last.newEnd + DIFF_CONTEXT);
    parts.push(`@@ -${start + 1},${oldEnd - start} +${start + 1},${newEnd - start} @@`);
    let at = start;
    for (const hunk of group) {
      parts.push(
        ...signed(" ", oldLines, at, hunk.oldStart),
        ...signed("-", oldLines, hunk.oldStart, hunk.oldEnd),
        ...signed("+", newLines, hunk.newStart, hunk.newEnd)
      );
      at = hunk.oldEnd;
    }
    parts.push(...signed(" ", oldLines, at, oldEnd));
  }

  return parts.join("\n");
}
