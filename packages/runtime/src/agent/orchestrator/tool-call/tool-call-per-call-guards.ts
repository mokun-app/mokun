/**
 * Per-call pre-guard pipeline — extracted from tool-call-pre-guards.ts so the
 * ordered PRE_GUARD_SEQUENCE engine stays thin. Behavior-preserving move only.
 */

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { FULL_FILE_REWRITE_TOOLS } from "../slice-write-policy.js";
import { parseToolContent, parseToolPath } from "../../turn/tool-call/tool-call-parsing.js";
import { loadProjectMap, validateProjectMapWrite } from "../../project-map/index.js";
import { steerOnShellFileAccess } from "./tool-call-per-call-guards-shell-access.js";
import { parseShellCommandFromToolCall } from "../../provenance/verification-pre-guards.js";
import { resolveSkillToolRefusal } from "../../../skills/skill-workspace-policy.js";
import { skillWriteScopeRefusal } from "../../turn/write/skill-write-scope.js";
import { applyCreateExistingGuard } from "../apply-create-existing-guard.js";
import { renderRefusal } from "../../policy/steering-render.js";
import type { GuardExecutionState } from "./tool-call-pre-guards-types.js";
import {
  boundaryRefusal,
  evaluateReadBoundary,
  evaluateWriteCallBoundary,
  externalReadPaths
} from "../../policy/path-boundary-policy.js";
import { toolCallWritesFiles } from "../../../tools/tool-effects.js";
import { toWorkspaceRelativePath } from "../../../workspace/workspace-path-resolve.js";
import {
  blocksOnEgress,
  blocksOnFileEgress,
  blocksOnShellProvenance,
  blocksOnWriteProvenance,
  type Ledger,
  type TrustedMessages
} from "./tool-call-per-call-guards-provenance.js";

/** Values computed once per batch and read by every per-call step. */
interface PerCallBatch {
  readonly state: GuardExecutionState;
  readonly projectMap: Awaited<ReturnType<typeof loadProjectMap>>;
  readonly ledger: Ledger | undefined;
  readonly trustedMessages: TrustedMessages;
}

/** Skill tool refusal; true = call blocked and dropped. */
function blocksOnSkillRefusal(state: GuardExecutionState, tc: ProviderToolCall): boolean {
  const skillRefusal = resolveSkillToolRefusal(
    tc.function.name,
    state.options.skillWorkspacePolicy,
    tc.function.arguments
  );
  return skillRefusal
    ? state.guard(tc, skillRefusal.refusal, {
        guardId: skillRefusal.guardId,
        subject: tc.function.name
      })
    : false;
}

/**
 * Path boundary — the first place this deny-tier guard actually reports
 * through the policy plane. Enforcement at the filesystem level stays in the
 * tools; this decides the ANSWER and makes the block observable.
 */
function blocksOnWriteBoundary(state: GuardExecutionState, tc: ProviderToolCall): boolean {
  const { options } = state;
  const boundary = evaluateWriteCallBoundary({
    toolName: tc.function.name,
    args: tc.function.arguments,
    workspaceRoot: options.workspaceRoot,
    ...(options.allowedPathPrefixes?.length
      ? { allowedPathPrefixes: options.allowedPathPrefixes }
      : {})
  });
  if (!boundary) return false;
  // A `deny` is ours. An `ask` belongs to the permission middleware, which
  // has the dialog — refusing it here would turn the threat model's
  // "allowed, but only after a question" into a question nobody can answer,
  // an exit-less block. Without a controller there IS no question, so the
  // refusal stands.
  const ownedHere =
    boundary.decision === "deny" ||
    (boundary.decision === "ask" && options.hasPermissionChannel !== true);
  if (ownedHere) {
    if (
      state.guard(tc, boundaryRefusal(boundary), {
        guardId: "path_boundary",
        subject: boundary.subject,
        remedy: {
          description:
            boundary.decision === "deny"
              ? "write inside the project instead, and exclude the harness directory in the tool that scans it"
              : "write inside the project, or ask the user to approve this path",
          verifiable: () => true
        }
      })
    ) {
      return true;
    }
  }
  // The first allowed scratch write of a run carries the lifetime caveat as a
  // steer note; the write proceeds, the model learns what `.mokun/tmp/` is for.
  if (
    boundary.decision === "allow" &&
    boundary.guidance &&
    !options.loopCtx.notes.has("scratch_area")
  ) {
    options.loopCtx.notes.mark("scratch_area");
    options.sink.addSteerNote?.(tc.id, renderRefusal("guidance", boundary.guidance));
  }
  return false;
}

/**
 * Read boundary: folders a call declares it reads outside the workspace.
 * The `ask` is the permission middleware's dialog; only without a channel
 * is it refused here (same split as the write boundary).
 */
function blocksOnReadBoundary(state: GuardExecutionState, tc: ProviderToolCall): boolean {
  const { options } = state;
  const readPaths = externalReadPaths(tc.function.name, tc.function.arguments);
  if (readPaths.length === 0 || options.hasPermissionChannel === true) return false;
  const boundary = evaluateReadBoundary({
    paths: readPaths,
    toolName: tc.function.name,
    workspaceRoot: options.workspaceRoot,
    allowedPathPrefixes: [
      ...(options.allowedPathPrefixes ?? []),
      ...(options.getReadRoots?.() ?? [])
    ]
  });
  return (
    boundary.decision !== "allow" &&
    state.guard(tc, boundaryRefusal(boundary), {
      guardId: "path_boundary",
      subject: boundary.subject,
      remedy: {
        description: "read inside the project, or ask the user to attach the folder to this chat",
        verifiable: () => true
      }
    })
  );
}

/** `workspace_create` onto an existing file; true = call blocked and dropped. */
async function blocksOnCreateExisting(
  state: GuardExecutionState,
  tc: ProviderToolCall,
  p: string | undefined
): Promise<boolean> {
  const { options } = state;
  if (!options.policyEngine || tc.function.name !== "workspace_create" || !p) return false;
  const relativePath = toWorkspaceRelativePath(p, options.workspaceRoot);
  const content = parseToolContent(tc.function.arguments);
  return applyCreateExistingGuard({
    workspaceRoot: options.workspaceRoot,
    toolCall: tc,
    relativePath,
    sink: options.sink,
    policyEngine: options.policyEngine,
    ...(content != null ? { newContentChars: content.length } : {})
  });
}

/**
 * Skill workspace guards apply to write calls only — a plain
 * `read_skill_file` must never be blocked by a write-scope policy.
 */
function blocksOnSkillWriteScope(state: GuardExecutionState, tc: ProviderToolCall): boolean {
  const refusal = skillWriteScopeRefusal(
    tc.function.name,
    tc.function.arguments,
    state.options.skillWorkspacePolicy
  );
  return refusal
    ? state.guard(tc, refusal.refusal, { guardId: refusal.guardId, subject: refusal.subject })
    : false;
}

/** Project-map layout check of a full-file rewrite; only ever adds a steer note. */
function steerOnProjectMapWrite(
  batch: PerCallBatch,
  tc: ProviderToolCall,
  p: string | undefined
): void {
  const { loopCtx, workspaceRoot, sink } = batch.state.options;
  if (!(
    loopCtx.bootstrapRecord.projectMapEnabled &&
    p &&
    FULL_FILE_REWRITE_TOOLS.has(tc.function.name)
  ))
    return;
  const mapCheck = validateProjectMapWrite({
    map: batch.projectMap,
    workspaceRoot,
    tool: tc.function.name,
    relPath: p
  });
  if (mapCheck.message) sink.addSteerNote?.(tc.id, mapCheck.message);
}

/** Runs one call through the ordered guards; true = call blocked and dropped. */
async function blocksOnPerCallGuards(batch: PerCallBatch, tc: ProviderToolCall): Promise<boolean> {
  const { state, ledger, trustedMessages } = batch;
  if (blocksOnSkillRefusal(state, tc)) return true;
  const shellCommand = parseShellCommandFromToolCall(tc);

  if (
    shellCommand &&
    ledger &&
    (await blocksOnShellProvenance(state, tc, shellCommand, trustedMessages, ledger))
  ) {
    return true;
  }

  if (ledger && blocksOnEgress(state, tc, trustedMessages, ledger)) return true;
  if (ledger && blocksOnFileEgress(state, tc, ledger)) return true;

  // A call writes where its own arguments say: a skill file copy to `to`, not `path`.
  const writesFiles = toolCallWritesFiles(tc.function.name, tc.function.arguments);
  const p = parseToolPath(tc.function.arguments, writesFiles ? tc.function.name : "");

  if (ledger && (await blocksOnWriteProvenance(state, tc, trustedMessages, ledger))) {
    return true;
  }
  if (writesFiles && blocksOnWriteBoundary(state, tc)) return true;
  if (blocksOnReadBoundary(state, tc)) return true;
  if (await blocksOnCreateExisting(state, tc, p)) return true;
  if (writesFiles && blocksOnSkillWriteScope(state, tc)) return true;
  steerOnProjectMapWrite(batch, tc, p);
  steerOnShellFileAccess(state, tc, shellCommand);
  return false;
}

/**
 * Per-call pipeline: every remaining call runs through the ordered per-call
 * guards (blocked calls are dropped); survivors are re-collected.
 */
export const perCallPipelineStep = async (state: GuardExecutionState): Promise<void> => {
  const { options } = state;
  const { loopCtx, workspaceRoot } = options;

  const allowedRegularCalls: ProviderToolCall[] = [];
  const ledger = options.untrustedContentLedger;
  const batch: PerCallBatch = {
    state,
    projectMap: loopCtx.bootstrapRecord.projectMapEnabled ? loadProjectMap(workspaceRoot) : null,
    ledger,
    trustedMessages: ledger ? (options.history?.getHistory() ?? []) : []
  };

  for (const tc of state.regularCalls) {
    if (await blocksOnPerCallGuards(batch, tc)) continue;
    allowedRegularCalls.push(tc);
  }

  state.regularCalls = allowedRegularCalls;
};
