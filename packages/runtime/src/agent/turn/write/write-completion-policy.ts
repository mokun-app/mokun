/**
 * Write-completion plane — single owner of "how to finish writing path P".
 *
 * Truncation and CREATE TARGET EXISTS (block path) recovery must not emit
 * contradictory next actions (create/append vs replace-only), so one strategy
 * decides them. This module owns the strategy;
 * the recovery copy is `write-completion-recovery.ts`, the cut-write gate
 * `truncated-write-gate.ts`, and the copy for a cut call of any other tool
 * `cut-tool-call-recovery.ts`.
 * Whether a create may overwrite an existing file (any non-empty create may) lives
 * in `create-on-existing-policy.ts`.
 */

import { resolveEffectiveArtifactToolName } from "../../../tools/artifact/artifact-actions.js";

/** Tools whose free-form payload can hit the generation token ceiling. */
export const WRITE_COMPLETION_TOOLS = new Set([
  "workspace_create",
  "workspace_append",
  "workspace_replace",
  "create_artifact",
  "update_artifact"
]);

/**
 * The write handler a call runs: an `artifact` frontdoor call resolves through
 * its `action`, which the declared key order writes first, so a cut call still
 * names it.
 */
export function writeCompletionToolName(call: {
  function: { name: string; arguments?: string };
}): string {
  return resolveEffectiveArtifactToolName(call.function.name, call.function.arguments ?? "");
}

/** The call is a write whose payload can hit the generation token ceiling. */
export function isWriteCompletionCall(call: {
  function: { name: string; arguments?: string };
}): boolean {
  return WRITE_COMPLETION_TOOLS.has(writeCompletionToolName(call));
}

/**
 * Identical unparseable truncated writes of the same path — one retry with
 * chunked recovery, then stop. Re-emitting the same oversized dump is a loop
 * the host must not feed.
 */
export const MAX_TRUNCATED_WRITE_RETRIES = 2;

export type WriteCompletionReason = "truncated" | "create_exists";

export type WriteCompletionKind =
  "chunked_create_append" | "read_then_replace" | "run_analysis" | "artifact";

export interface WriteCompletionInput {
  path?: string;
  /** True when the path already has real (non-stub) content on disk. */
  pathExists?: boolean;
  toolName?: string;
  reason?: WriteCompletionReason;
  usesArtifactTool?: boolean;
  hasDataAnalysisPath?: boolean;
  /** When usesArtifactTool: skill owns visual output (skill_output path). */
  skillOwnsOutput?: boolean;
  workspaceRoot?: string;
}

export interface WriteCompletionStrategy {
  kind: WriteCompletionKind;
  /** A cut write's parseable prefix was written — recovery continues it, never redoes it. */
  prefixSaved?: boolean;
  path?: string;
  toolName?: string;
  reason?: WriteCompletionReason;
  skillOwnsOutput?: boolean;
  workspaceRoot?: string;
}

/**
 * Infer whether a write tool implies an existing path when disk state is unknown.
 * Replace/append always target an existing file; create defaults to new.
 */
export function inferPathExistsForWriteTool(
  toolName: string | undefined,
  pathExists: boolean | undefined
): boolean {
  if (typeof pathExists === "boolean") return pathExists;
  if (toolName === "workspace_replace" || toolName === "workspace_append") return true;
  return false;
}

export function resolveWriteCompletionStrategy(
  input: WriteCompletionInput
): WriteCompletionStrategy {
  const path = input.path?.trim() || undefined;
  const toolName = input.toolName;
  const reason = input.reason;

  if (input.usesArtifactTool) {
    return {
      kind: "artifact",
      ...(path ? { path } : {}),
      ...(toolName ? { toolName } : {}),
      ...(reason ? { reason } : {}),
      ...(input.skillOwnsOutput ? { skillOwnsOutput: true } : {}),
      ...(input.workspaceRoot ? { workspaceRoot: input.workspaceRoot } : {})
    };
  }

  if (input.hasDataAnalysisPath) {
    return {
      kind: "run_analysis",
      ...(path ? { path } : {}),
      ...(toolName ? { toolName } : {}),
      ...(reason ? { reason } : {})
    };
  }

  const exists = inferPathExistsForWriteTool(toolName, input.pathExists);
  if (exists || reason === "create_exists") {
    return {
      kind: "read_then_replace",
      ...(path ? { path } : {}),
      ...(toolName ? { toolName } : {}),
      ...(reason ? { reason } : {})
    };
  }

  return {
    kind: "chunked_create_append",
    ...(path ? { path } : {}),
    ...(toolName ? { toolName } : {}),
    ...(reason ? { reason } : {})
  };
}
