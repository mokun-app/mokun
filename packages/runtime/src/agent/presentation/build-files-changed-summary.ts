import type {
  FileChangeStat,
  TurnFilesChangedSummary,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";
import type { RunNetChanges } from "../../contracts/run-net-changes.js";
import { isHarnessScratchPath } from "../../workspace/harness-owned-paths.js";
import { toolWritesFiles } from "../../tools/tool-effects.js";
import { carriesLineCounts } from "./diff-stats.js";
import { isPreview } from "./preview-step.js";

/**
 * The step wrote a file. The pencil alone does not say so: a question to the user, a mail draft
 * and a follow-up carry it too, so the effects table answers for a tool of our own.
 */
export function stepEditsFile(
  step: Pick<TurnStepSnapshot, "icon" | "toolName" | "targetPath">
): boolean {
  if (step.icon !== "write") return false;
  return step.targetPath !== undefined || !step.toolName || toolWritesFiles(step.toolName);
}

/** A write that is done: one that failed, was refused or never finished changed no file. */
export function isWriteDiffStep(
  step: Pick<TurnStepSnapshot, "kind" | "phase" | "icon" | "toolName" | "phrases" | "targetPath">
): boolean {
  if (step.kind !== "tool" || step.phase !== "completed" || isPreview(step)) return false;
  if (stepEditsFile(step)) return true;
  const name = step.toolName?.toLowerCase() ?? "";
  return (
    name === "workspace_replace" ||
    name === "workspace_create" ||
    name === "workspace_append" ||
    name === "git_diff"
  );
}

/** The one rule for which steps a diff total counts; clients sum `countsInDiff` and never repeat it. */
export function withDiffCounts(steps: readonly TurnStepSnapshot[]): TurnStepSnapshot[] {
  return steps.map((step) => {
    const counts = isWriteDiffStep(step);
    if (counts === (step.countsInDiff === true)) return step;
    if (counts) return { ...step, countsInDiff: true };
    const { countsInDiff: _countsInDiff, ...rest } = step;
    return rest;
  });
}

/** Each path's file name, with as many folders before it as tell it from the others of that name. */
function displayNames(paths: readonly string[]): string[] {
  const split = paths.map((path) => path.split(/[\\/]/).filter(Boolean));
  const tail = (parts: readonly string[], length: number) => parts.slice(-length).join("/");
  return split.map((parts, index) => {
    const others = split.filter((other, at) => at !== index && other.at(-1) === parts.at(-1));
    let length = 1;
    while (length < parts.length && others.some((o) => tail(o, length) === tail(parts, length))) {
      length += 1;
    }
    return tail(parts, length) || paths[index]!;
  });
}

/** The files a write step changed: one per entry of a multi-file call, else the step's own path. */
function stepFileChanges(step: TurnStepSnapshot): FileChangeStat[] {
  if (step.fileChanges?.length) return step.fileChanges;
  const path = step.targetPath?.trim() || step.subtitle?.trim();
  return path ? [{ path, additions: step.additions ?? 0, deletions: step.deletions ?? 0 }] : [];
}

/**
 * Cursor-style “N Files Changed” aggregate from turn write steps.
 * Dedupes by path and sums +/− across multiple edits to the same file. A chat's scratch is no
 * change to the project: the repository ignores it, and it goes with the chat.
 */
export function buildFilesChangedSummary(
  steps: TurnStepSnapshot[]
): TurnFilesChangedSummary | undefined {
  const byPath = new Map<string, { additions: number; deletions: number }>();

  for (const step of steps) {
    if (!isWriteDiffStep(step)) continue;
    for (const { path, additions, deletions } of stepFileChanges(step)) {
      if (isHarnessScratchPath(path)) continue;
      // Keep path-only writes (create with no counted lines) so the card still lists them.
      const existing = byPath.get(path) ?? { additions: 0, deletions: 0 };
      existing.additions += additions;
      existing.deletions += deletions;
      byPath.set(path, existing);
    }
  }

  if (byPath.size === 0) return undefined;
  return summaryOf([...byPath.entries()].map(([path, stats]) => ({ path, ...stats })));
}

function summaryOf(changes: readonly FileChangeStat[]): TurnFilesChangedSummary {
  const names = displayNames(changes.map(({ path }) => path));
  const files = changes.map(({ path, additions, deletions }, index) => ({
    path,
    displayName: names[index]!,
    additions,
    deletions
  }));
  return {
    files,
    totalAdditions: files.reduce((sum, file) => sum + file.additions, 0),
    totalDeletions: files.reduce((sum, file) => sum + file.deletions, 0)
  };
}

/**
 * The steps' summary as the run left the disk: a file back at its earlier state is no change, a
 * file only a command changed is one, and the lines are those between before and now. A file whose
 * writer counts no lines keeps none.
 */
export function withNetChanges(
  summary: TurnFilesChangedSummary | undefined,
  steps: readonly TurnStepSnapshot[],
  net: RunNetChanges
): TurnFilesChangedSummary {
  const named = new Map(net.named.map((change) => [change.path, change]));
  const uncounted = new Set(
    steps
      .filter((step) => step.toolName && !carriesLineCounts(step.toolName))
      .flatMap((step) => stepFileChanges(step).map((change) => change.path))
  );
  const listed = (summary?.files ?? [])
    .filter((file) => !named.get(file.path)?.unchanged)
    .map((file) => {
      const { additions = file.additions, deletions = file.deletions } = uncounted.has(file.path)
        ? file
        : (named.get(file.path) ?? file);
      return { path: file.path, additions, deletions };
    });
  const others = net.others
    .filter((change) => !isHarnessScratchPath(change.path))
    .map(({ path, additions = 0, deletions = 0 }) => ({ path, additions, deletions }));
  return summaryOf([...listed, ...others]);
}
