import type { MissMismatch } from "../../utils/replace-diagnosis.js";
import {
  diagnosticAlternateActionsForReplace,
  isLargeReplaceNeedle,
  diagnosticNextActionForReplace,
  formatToolDiagnosticEnvelope,
  type OfferedTools,
  type ToolDiagnosticNextAction
} from "../tool-result/tool-diagnostic-envelope.js";

export function buildReplaceDiagnosticError(input: {
  relativePath: string;
  label: string;
  kind: "match_miss" | "ambiguous_match";
  diagnosis: string;
  preview: string;
  suggestedOldString?: string;
  oldString?: string;
  failedIndex?: number;
  editsRequested?: number;
  editsApplied?: number;
  matchedIndices?: number[];
  mismatch?: MissMismatch;
  /** 1-based hunk of a patch transaction that failed. */
  failedHunk?: number;
  /** The tools this request offers: next actions name only these. */
  offered?: OfferedTools;
  /**
   * The caller's own remedies, for a replace outside the workspace edit tools
   * (`patch_artifact`): its next step and the tools it may name instead.
   */
  remedies?: { nextAction: ToolDiagnosticNextAction; alternateActions: string[] };
}): Error {
  const largeNeedle = input.kind === "match_miss" && isLargeReplaceNeedle(input.oldString);
  return new Error(
    formatToolDiagnosticEnvelope({
      kind: "diagnostic",
      class: input.kind,
      severity: "error",
      message: input.label,
      nextAction:
        input.remedies?.nextAction ??
        diagnosticNextActionForReplace({
          kind: input.kind,
          path: input.relativePath,
          hasSuggestedOldString: input.suggestedOldString !== undefined,
          largeNeedle,
          offered: input.offered
        }),
      evidence: {
        path: input.relativePath,
        diagnosis: input.diagnosis,
        ...(input.preview ? { preview: input.preview } : {}),
        ...(input.mismatch ? { mismatch: input.mismatch } : {}),
        ...(input.suggestedOldString !== undefined
          ? { suggested_old_string: input.suggestedOldString }
          : {}),
        ...(input.failedHunk !== undefined
          ? { failed_hunk: input.failedHunk, committed: false }
          : {}),
        ...(input.failedIndex !== undefined ? { failed_index: input.failedIndex } : {}),
        ...(input.editsRequested !== undefined
          ? {
              edits_requested: input.editsRequested,
              edits_applied: input.editsApplied ?? 0,
              committed: false,
              matched_indices: input.matchedIndices ?? []
            }
          : {})
      },
      alternateActions:
        input.remedies?.alternateActions ??
        diagnosticAlternateActionsForReplace({
          kind: input.kind,
          path: input.relativePath,
          largeNeedle,
          offered: input.offered
        }),
      doNotRepeat: true
    })
  );
}
