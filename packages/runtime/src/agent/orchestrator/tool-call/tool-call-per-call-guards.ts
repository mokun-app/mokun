/**
 * Per-call pipeline of the parent loop: every remaining call runs through the
 * shared ordered guards (`turn/tool-call/per-call-guards.ts`); this module
 * applies their findings to the policy plane, the trace and the sink, and adds
 * the parent's steer-only notes.
 */

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { loadProjectMap, validateProjectMapWrite } from "../../project-map/index.js";
import { renderRefusal } from "../../policy/steering-render.js";
import { extractDirectTextWrites } from "../../provenance/direct-write-content.js";
import { parseShellCommandFromToolCall } from "../../provenance/verification-pre-guards.js";
import {
  PARENT_LOOP_RULES,
  type PerCallFinding,
  type PerCallGuardFacts,
  type PerCallVerdict,
  type ProvenanceDecision
} from "../../turn/tool-call/per-call-guard-types.js";
import { PER_CALL_GUARDS } from "../../turn/tool-call/per-call-guards.js";
import { perCallTargetPath } from "../../turn/tool-call/per-call-target-path.js";
import { FULL_FILE_REWRITE_TOOLS } from "../slice-write-policy.js";
import { applyCreateExistingGuard } from "../apply-create-existing-guard.js";
import { steerOnShellFileAccess } from "./tool-call-per-call-guards-shell-access.js";
import type { GuardExecutionState } from "./tool-call-pre-guards-types.js";

/** Values computed once per batch and read by every call. */
interface PerCallBatch {
  readonly state: GuardExecutionState;
  readonly projectMap: Awaited<ReturnType<typeof loadProjectMap>>;
  readonly facts: PerCallGuardFacts;
  /** What the calls that passed will write (`WriteSite.pending`). */
  readonly pendingWrites: Map<string, string>;
}

function parentGuardFacts(
  state: GuardExecutionState,
  pendingWrites: ReadonlyMap<string, string>
): PerCallGuardFacts {
  const { options } = state;
  const ledger = options.untrustedContentLedger;
  return {
    rules: PARENT_LOOP_RULES,
    workspaceRoot: options.workspaceRoot,
    hasPermissionChannel: options.hasPermissionChannel === true,
    ...(ledger
      ? {
          provenance: {
            ledger,
            trustedMessages: options.history?.getHistory() ?? [],
            shellSandboxClosed: options.shellSandboxClosed === true,
            shellNetworkClosed: options.shellNetworkClosed === true,
            shellGrantedHosts: options.shellGrantedHosts ?? [],
            embeddingProvider: options.embeddingProvider,
            // The parent's one write prefix is the chat's working folder.
            workingFolder: options.allowedPathPrefixes?.[0],
            pendingWrites
          }
        }
      : {}),
    skillWorkspacePolicy: options.skillWorkspacePolicy,
    writePrefixes: options.allowedPathPrefixes,
    readPrefixes: () => [
      ...(options.allowedPathPrefixes ?? []),
      ...(options.getReadRoots?.() ?? [])
    ],
    checksCreateOverExisting: Boolean(options.policyEngine)
  };
}

function recordProvenanceDecision(
  state: GuardExecutionState,
  tc: ProviderToolCall,
  found: ProvenanceDecision
): void {
  const { traceRecorder, traceSubmitId } = state.options;
  traceRecorder?.record({
    type: "policy_decision",
    callId: tc.id,
    toolName: tc.function.name,
    layer: "guard",
    decision: found.decision,
    guardId: "untrusted_content_in_high_risk_action",
    subject: found.subject,
    reason: found.reason,
    artifactId: "untrusted_content_in_high_risk_action",
    ...found.measures,
    ...(traceSubmitId ? { submitId: traceSubmitId } : {})
  });
}

/** Routes one verdict into the policy plane; true = call blocked and dropped. */
async function applyVerdict(
  state: GuardExecutionState,
  tc: ProviderToolCall,
  verdict: PerCallVerdict
): Promise<boolean> {
  const { guardId, refusal, subject, remedy, arms } = verdict;
  const { policyEngine, sink, workspaceRoot } = state.options;
  // The applier that arms the mode owns this block's trace and steer note too.
  if (arms === "create_on_existing" && policyEngine) {
    return applyCreateExistingGuard({
      workspaceRoot,
      toolCall: tc,
      relativePath: subject,
      sink,
      policyEngine,
      refusal
    });
  }
  return state.guard(tc, refusal, {
    guardId,
    subject,
    ...(remedy ? { remedy: { description: remedy, verifiable: () => true } } : {})
  });
}

/** Applies one guard's finding; true = call blocked and dropped. */
async function applyFinding(
  state: GuardExecutionState,
  tc: ProviderToolCall,
  finding: PerCallFinding
): Promise<boolean> {
  const { loopCtx, sink, recordProvenanceNearMiss } = state.options;
  const { nearMiss, decision, verdict, ifRun, guidance } = finding;
  if (nearMiss) recordProvenanceNearMiss?.({ toolName: tc.function.name, ...nearMiss });
  if (decision) recordProvenanceDecision(state, tc, decision);
  if (verdict && (await applyVerdict(state, tc, verdict))) return true;
  if (ifRun?.displayNote) sink.addDisplayNote?.(tc.id, ifRun.displayNote);
  if (ifRun?.nearMiss) {
    recordProvenanceNearMiss?.({ toolName: tc.function.name, ...ifRun.nearMiss });
  }
  if (guidance && !loopCtx.notes.has("scratch_area")) {
    loopCtx.notes.mark("scratch_area");
    sink.addSteerNote?.(tc.id, renderRefusal("guidance", guidance));
  }
  return false;
}

/** Project-map layout check of a full-file rewrite; only ever adds a steer note. */
function steerOnProjectMapWrite(batch: PerCallBatch, tc: ProviderToolCall): void {
  const { loopCtx, workspaceRoot, sink } = batch.state.options;
  const p = perCallTargetPath(tc);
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

/** Records what a call that passed will write, for the copies checked after it. */
function notePendingWrites(batch: PerCallBatch, tc: ProviderToolCall): void {
  const { facts, pendingWrites } = batch;
  if (!facts.provenance) return;
  const site = { workspaceRoot: facts.workspaceRoot, pending: pendingWrites };
  for (const write of extractDirectTextWrites(tc, site)) {
    const before = pendingWrites.get(write.path);
    pendingWrites.set(write.path, before ? `${before}\n${write.content}` : write.content);
  }
}

/** Runs one call through the ordered guards; true = call blocked and dropped. */
async function blocksOnPerCallGuards(batch: PerCallBatch, tc: ProviderToolCall): Promise<boolean> {
  const { state, facts } = batch;
  for (const guard of PER_CALL_GUARDS) {
    const finding = await guard.evaluate(tc, facts);
    if (finding && (await applyFinding(state, tc, finding))) return true;
  }
  steerOnProjectMapWrite(batch, tc);
  steerOnShellFileAccess(state, tc, parseShellCommandFromToolCall(tc));
  notePendingWrites(batch, tc);
  return false;
}

/** Blocked calls are dropped; survivors are re-collected. */
export const perCallPipelineStep = async (state: GuardExecutionState): Promise<void> => {
  const { loopCtx, workspaceRoot } = state.options;

  const allowedRegularCalls: ProviderToolCall[] = [];
  const pendingWrites = new Map<string, string>();
  const batch: PerCallBatch = {
    state,
    projectMap: loopCtx.bootstrapRecord.projectMapEnabled ? loadProjectMap(workspaceRoot) : null,
    facts: parentGuardFacts(state, pendingWrites),
    pendingWrites
  };

  for (const tc of state.regularCalls) {
    if (await blocksOnPerCallGuards(batch, tc)) continue;
    allowedRegularCalls.push(tc);
  }

  state.regularCalls = allowedRegularCalls;
};
