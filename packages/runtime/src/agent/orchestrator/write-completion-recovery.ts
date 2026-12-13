/**
 * The model-facing recovery for a write that must finish another way: one
 * builder per {@link WriteCompletionKind}, and the copy that names the way.
 */

import { pathKindHasSymbols } from "../edit-guidance.js";
import type { RecoveryModeState } from "./recovery-mode.js";
import { dynamicEvidenceScope } from "./recovery-evidence-scope.js";
import { buildArtifactWriteRecoveryMode } from "../artifact-write-recovery.js";
import type { WriteCompletionStrategy } from "./write-completion-policy.js";
import { discardReason, type DiscardReason } from "./chat-draft-presentation.js";

function artifactRecovery(strategy: WriteCompletionStrategy, focus: string): RecoveryModeState {
  const mode = buildArtifactWriteRecoveryMode({
    ...(strategy.skillOwnsOutput ? { skillOwnsOutput: true } : {}),
    ...(strategy.workspaceRoot ? { workspaceRoot: strategy.workspaceRoot } : {})
  });
  return {
    ...mode,
    ...(strategy.path ? { subjectPaths: [strategy.path] } : {}),
    evidenceScope: dynamicEvidenceScope([`artifact write on ${focus}`, mode.evidenceScope ?? ""])
  };
}

function runAnalysisRecovery(
  strategy: WriteCompletionStrategy,
  focus: string,
  tool: string
): RecoveryModeState {
  return {
    kind: "write_recovery",
    summary:
      `${tool} failed because output was cut off at the token limit, so ${focus} was not written. ` +
      "A JSON/data file cannot be built in chunks with workspace_append. Do not paste the data into a write call. " +
      "Use run_analysis with `file`, `output_file`, and `code` so the host writes the full result deterministically.",
    requiredNextAction: "complete_write_recovery",
    exitCondition: "run_analysis writes the full result via the host-side data path",
    forbiddenPatterns: [
      "chunked workspace_append of JSON/data",
      "pasting the entire dataset into workspace_create/replace"
    ],
    allowedToolFamilies: ["structured data write"],
    suggestedTools: ["run_analysis"],
    ...(strategy.path ? { subjectPaths: [strategy.path] } : {}),
    evidenceScope: dynamicEvidenceScope([`run_analysis for ${focus}`])
  };
}

function readThenReplaceRecovery(
  strategy: WriteCompletionStrategy,
  focus: string,
  tool: string
): RecoveryModeState {
  const cut = strategy.reason === "truncated";
  const allowSymbol = pathKindHasSymbols(strategy.path);
  const editLane = allowSymbol
    ? "workspace_replace / workspace_replace_symbol"
    : "workspace_replace";
  return {
    kind: "write_recovery",
    summary:
      `${focus} already exists with real content.` +
      (cut
        ? ` Your ${tool} call was cut off at the output limit and did not run — the file is unchanged.`
        : "") +
      ` Read it, then apply small ${editLane} hunks ` +
      "(or a full-file replace where old_string is the entire current content).",
    requiredNextAction: "complete_write_recovery",
    exitCondition: `the existing file is updated via workspace_read then ${editLane} (or full-file replace)`,
    forbiddenPatterns: [
      cut ? "re-sending the whole file in one call" : "workspace_create with empty content",
      "chunked workspace_create/append for an existing path"
    ],
    allowedToolFamilies: ["workspace read", "repair edit", "incremental edit"],
    suggestedTools: allowSymbol
      ? [
          "workspace_read",
          "workspace_replace",
          "workspace_replace_symbol",
          "workspace_edit_anchored"
        ]
      : ["workspace_read", "workspace_replace"],
    ...(strategy.path ? { subjectPaths: [strategy.path] } : {}),
    evidenceScope: dynamicEvidenceScope([`finish write on existing ${focus}`])
  };
}

/** A cut write is a failure: only now is the chunked way offered, and a saved prefix is continued. */
function cutWriteRecovery(
  strategy: WriteCompletionStrategy,
  focus: string,
  tool: string
): RecoveryModeState {
  const saved = strategy.prefixSaved === true;
  return {
    kind: "write_recovery",
    summary: saved
      ? `${tool} of ${focus} was cut off at the output limit; the part that arrived is saved. ` +
        "Continue it with workspace_append from where it stops — the saved part stays as it is."
      : `${tool} of ${focus} was cut off at the output limit before anything could be written. ` +
        "The easier way now: workspace_create a first part, then workspace_append the rest.",
    requiredNextAction: "complete_write_recovery",
    exitCondition: saved
      ? `the rest of ${focus} is appended after the saved part`
      : "the file is written as a first part with workspace_create, then workspace_append",
    forbiddenPatterns: saved
      ? ["rewriting the saved part from scratch", "re-sending the whole file in one call"]
      : ["re-sending the same whole file in one call"],
    allowedToolFamilies: ["workspace write", "incremental edit"],
    suggestedTools: saved ? ["workspace_append"] : ["workspace_create", "workspace_append"],
    ...(strategy.path ? { subjectPaths: [strategy.path] } : {}),
    evidenceScope: dynamicEvidenceScope([`finish the cut write of ${focus}`])
  };
}

function chunkedCreateRecovery(
  strategy: WriteCompletionStrategy,
  focus: string,
  tool: string
): RecoveryModeState {
  return {
    kind: "write_recovery",
    summary:
      `${tool} must write ${focus} incrementally. ` +
      "Use workspace_create for the first chunk, then workspace_append for the rest — or small workspace_replace hunks after create.",
    requiredNextAction: "complete_write_recovery",
    exitCondition:
      "the file is written via workspace_create for the first chunk then workspace_append, or via small workspace_replace hunks",
    forbiddenPatterns: ["pasting the entire deliverable into one tool argument"],
    allowedToolFamilies: ["workspace write", "incremental edit"],
    suggestedTools: ["workspace_create", "workspace_append", "workspace_replace"],
    ...(strategy.path ? { subjectPaths: [strategy.path] } : {}),
    evidenceScope: dynamicEvidenceScope([`chunked write for ${focus}`])
  };
}

export function buildWriteCompletionRecoveryMode(
  strategy: WriteCompletionStrategy
): RecoveryModeState {
  const focus = strategy.path ? `\`${strategy.path}\`` : "the target file";
  const tool = strategy.toolName ?? "write tool";
  if (strategy.kind === "artifact") return artifactRecovery(strategy, focus);
  if (strategy.kind === "run_analysis") return runAnalysisRecovery(strategy, focus, tool);
  if (strategy.kind === "read_then_replace" && strategy.prefixSaved !== true) {
    return readThenReplaceRecovery(strategy, focus, tool);
  }
  // chunked_create_append — new / missing paths only; an existing path is
  // read_then_replace (`existingFileRewriteLane`). A saved prefix is continued —
  // also an append's on an existing path, since a cut prefix only ever adds bytes.
  return strategy.reason === "truncated"
    ? cutWriteRecovery(strategy, focus, tool)
    : chunkedCreateRecovery(strategy, focus, tool);
}

/** The UI discard line for truncated writes — strategy-aware. */
export function writeCompletionDiscardReason(strategy: WriteCompletionStrategy): DiscardReason {
  switch (strategy.kind) {
    case "artifact":
      return discardReason("discard.write_limit_artifact");
    case "run_analysis":
      return discardReason("discard.write_limit_data");
    case "read_then_replace":
      return discardReason("discard.write_limit_replace");
    case "chunked_create_append":
      return discardReason("discard.write_limit_chunked", { tools: "workspace_create/append" });
  }
}
