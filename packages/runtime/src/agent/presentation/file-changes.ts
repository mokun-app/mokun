/**
 * Per-file changes of one write call. A call that changed several files (`workspace_replace`
 * with `edits[]` across files) ships one joined unified diff; this is the one place that takes it
 * apart, so a step's counts and a client's hunks never treat the call as one file.
 */
import { leadingJsonText } from "../../utils/json-in-text.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { countUnifiedDiffStats } from "./diff-stats.js";
import type { FileChangeStat } from "../../contracts/presentation-types.js";

export interface FileDiff {
  path: string;
  diff: string;
}

const NEW_FILE_SOURCE = "/dev/null";

function headerPath(line: string): string {
  return line.slice(4).split("\t")[0]!.trim();
}

/** A file header is `--- x`, `+++ y`, `@@`: a hunk line always carries a sign or a space first. */
function startsFile(lines: readonly string[], at: number): boolean {
  return (
    lines[at]!.startsWith("--- ") &&
    lines[at + 1]?.startsWith("+++ ") === true &&
    lines[at + 2]?.startsWith("@@") === true
  );
}

/** The sections of a joined unified diff, one per file header, in order; a repeated file is one. */
export function splitDiffByFile(diff: string): FileDiff[] {
  const lines = diff.split("\n");
  const byPath = new Map<string, string[]>();
  let current: string[] | undefined;
  for (let at = 0; at < lines.length; at += 1) {
    if (startsFile(lines, at)) {
      const target = headerPath(lines[at + 1]!);
      const path = target === NEW_FILE_SOURCE ? headerPath(lines[at]!) : target;
      current = byPath.get(path) ?? [];
      byPath.set(path, current);
      if (current.length > 0) current.push("");
    }
    current?.push(lines[at]!);
  }
  return [...byPath].map(([path, section]) => ({ path, diff: section.join("\n").trimEnd() }));
}

function reportedStats(output: string | undefined): Map<string, FileChangeStat> {
  const reported = new Map<string, FileChangeStat>();
  if (!output?.trimStart().startsWith("{")) return reported;
  try {
    const files = (JSON.parse(leadingJsonText(output)) as { files?: unknown }).files;
    for (const file of Array.isArray(files) ? files : []) {
      if (!isRecord(file) || typeof file.path !== "string") continue;
      if (typeof file.additions !== "number" || typeof file.deletions !== "number") continue;
      reported.set(file.path, {
        path: file.path,
        additions: file.additions,
        deletions: file.deletions
      });
    }
  } catch (error) {
    // A result that is not JSON reports no per-file counts; the diff sections count themselves.
    noteSuppressedError("file-changes.reportedStats", error, "probe");
  }
  return reported;
}

/**
 * What each file of a multi-file write changed, or undefined for a call that touched one file.
 * The tool's own per-file counts win; the diff section counts only a file the result left out
 * (its section may be capped, the result's count never is).
 */
export function resolveFileChanges(input: {
  output?: string;
  uiDiff?: string;
}): FileChangeStat[] | undefined {
  if (!input.uiDiff) return undefined;
  const sections = splitDiffByFile(input.uiDiff);
  if (sections.length < 2) return undefined;
  const reported = reportedStats(input.output);
  return sections.map(
    ({ path, diff }) => reported.get(path) ?? { path, ...countUnifiedDiffStats(diff) }
  );
}
