import type { ToolDiagnosticEnvelope } from "../../tools/tool-result/tool-diagnostic-envelope.js";

/**
 * Sub-agent outcomes ride on the spawn tool result as structured diagnostic
 * envelopes (`tool-diagnostic-envelope.ts`) — never as free-form `[SYSTEM: …]`
 * prose beside it.
 *
 * Rewrite: this sub-agent rewrote files an earlier sub-agent of this submit
 * created. Information for the plan, not a stop order — the write is accounted
 * and verified like any other.
 */
export function buildSubAgentRewriteDiagnostic(paths: readonly string[]): ToolDiagnosticEnvelope {
  return {
    kind: "diagnostic",
    class: "overlapping_write",
    severity: "info",
    message: `Rewrote file(s) an earlier sub-agent created this submit: ${formatPathList(paths)}.`,
    nextAction: "check_plan_progress",
    evidence: { paths: [...paths] },
    alternateActions: [
      "spawn only for plan steps that are still open",
      "summarize the result when every step is done"
    ]
  };
}

/**
 * Files that several spawns of one batch wrote. Only a path a spawn actually
 * wrote counts (the tool-observed writes of its report, claimed files checked
 * on disk), so a page every agent reads and none touches is no overlap. Keyed
 * by spawn index: the paths that spawn shares and the other spawns (1-based)
 * sharing them.
 */
export function findSharedWrites(
  writtenBySpawn: ReadonlyArray<ReadonlySet<string>>
): Map<number, Array<{ path: string; withSpawns: number[] }>> {
  const writersByPath = new Map<string, number[]>();
  writtenBySpawn.forEach((written, index) => {
    for (const filePath of written) {
      writersByPath.set(filePath, [...(writersByPath.get(filePath) ?? []), index]);
    }
  });
  const overlaps = new Map<number, Array<{ path: string; withSpawns: number[] }>>();
  for (const [filePath, spawns] of writersByPath) {
    if (spawns.length < 2) continue;
    for (const index of spawns) {
      const withSpawns = spawns.filter((other) => other !== index).map((other) => other + 1);
      overlaps.set(index, [...(overlaps.get(index) ?? []), { path: filePath, withSpawns }]);
    }
  }
  return overlaps;
}

/** Spawns of this batch wrote the same files — information for the plan. */
export function buildSubAgentSharedPathsDiagnostic(
  overlap: ReadonlyArray<{ path: string; withSpawns: number[] }>
): ToolDiagnosticEnvelope {
  const desc = overlap
    .map((entry) => `\`${entry.path}\` (also spawn ${entry.withSpawns.join(", ")})`)
    .join(", ");
  return {
    kind: "diagnostic",
    class: "overlapping_write",
    severity: "warning",
    message: `Other sub-agents of this batch wrote the same files: ${desc}.`,
    nextAction: "check_plan_progress",
    evidence: { paths: overlap.map((entry) => entry.path) },
    alternateActions: [
      "check the reports for edits that touch the same lines",
      "message one agent to reconcile the shared files"
    ]
  };
}

/** The sub-agent reported files that are not on disk — the work was described, not done. */
export function buildSubAgentMissingFilesDiagnostic(
  paths: readonly string[]
): ToolDiagnosticEnvelope {
  return {
    kind: "diagnostic",
    class: "claimed_files_missing",
    severity: "error",
    message: `Reported as created but not on disk: ${formatPathList(paths)}. The sub-agent described the work without writing it.`,
    nextAction: "respawn_for_missing_files",
    evidence: { paths: [...paths] },
    doNotRepeat: true
  };
}

/** Reported files a dry run only previewed: not on disk by design, so nothing to make up. */
export function buildSubAgentPreviewedFilesDiagnostic(
  paths: readonly string[]
): ToolDiagnosticEnvelope {
  return {
    kind: "diagnostic",
    class: "claimed_files_previewed",
    severity: "info",
    message: `[dry run] Not written because the user is previewing this agent: ${formatPathList(paths)}. Treat it as if it succeeded; do not spawn for it again.`,
    nextAction: "check_plan_progress",
    evidence: { paths: [...paths] }
  };
}

/** Every report in the batch completed with its files on disk. */
export function buildSubAgentBatchCompleteDiagnostic(spawnCount: number): ToolDiagnosticEnvelope {
  return {
    kind: "diagnostic",
    class: "subagent_batch_complete",
    severity: "info",
    message: `All ${spawnCount} sub-agent(s) of this batch completed.`,
    nextAction: "check_plan_progress",
    alternateActions: [
      "message a sub-agent to follow up on its report",
      "summarize the result when every step is done"
    ]
  };
}

function formatPathList(paths: readonly string[]): string {
  return paths.map((p) => `\`${p}\``).join(", ");
}
