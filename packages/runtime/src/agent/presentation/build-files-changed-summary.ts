import type {
  FileChangeStat,
  TurnFilesChangedSummary,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";
import { isHarnessScratchPath } from "../../workspace/harness-owned-paths.js";
import { isPreview } from "./preview-step.js";

/** A write that is done: one that failed, was refused or never finished changed no file. */
export function isWriteDiffStep(
  step: Pick<TurnStepSnapshot, "kind" | "phase" | "icon" | "toolName" | "phrases">
): boolean {
  if (step.kind !== "tool" || step.phase !== "completed" || isPreview(step)) return false;
  if (step.icon === "write") return true;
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

function displayNameForPath(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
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

  const files = [...byPath.entries()].map(([path, stats]) => ({
    path,
    displayName: displayNameForPath(path),
    additions: stats.additions,
    deletions: stats.deletions
  }));

  return {
    files,
    totalAdditions: files.reduce((sum, file) => sum + file.additions, 0),
    totalDeletions: files.reduce((sum, file) => sum + file.deletions, 0)
  };
}
