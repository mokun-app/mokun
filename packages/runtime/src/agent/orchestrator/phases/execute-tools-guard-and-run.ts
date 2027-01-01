/**
 * execute-tools sub-phase: the airlock/guard layer over `regularCalls`
 * (`filterRegularToolCalls`) followed by the actual tool execution
 * (`executeToolCalls`) with trace/event wiring. See `runExecuteToolsPhase`
 * for the overall phase spine.
 */

import { filterRegularToolCalls, type ToolGuardSink } from "../tool-call/tool-call-pre-guards.js";
import { classifyReplayTool } from "../../trace/tool-mode.js";
import { hashReplayValue } from "../../trace/trace-recorder.js";
import { executeToolCalls } from "../../turn/tool-call/tool-executor.js";
import type { ToolOutcomePresentation } from "../../airlock/types.js";
import type { AirlockInputReport } from "../../airlock/types.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import type { ModelRole } from "../../../models/types.js";
import type { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import type { OrchestratorHost, TurnOutcome } from "./types.js";
import type { RunHandleHost } from "../host-run-state.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { stampPolicyDecisionHarness } from "../policy-decision-stamp.js";
import type { RefusalReadableResult } from "../turn-budget-rollback.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { overlayAdmittedTools, type AdmittedTool } from "../capability-call-admission.js";
import { bindNestedToolCalls } from "../../nested-tool-calls.js";
import { runWithNestedToolCalls } from "../../../utils/tool-call-context.js";
import { isOsShellSandboxClosed } from "../../../sandbox/index.js";
import { adoptTextToolTransportOnArgumentOrderEvidence } from "./stream-turn-gates-recovery.js";
import { toolTransportEnforcesDeclaredOrder } from "../../turn/tool-call/tool-transport-order.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";
import {
  type BatchTables,
  type ExecutionHooksHost,
  type TraceHost,
  buildExecutionHooks
} from "./execute-tools-hooks.js";
import { recordProvenanceNearMiss } from "../orchestrator-spine-facade.js";
import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import type { ExecutePhaseHost } from "./phase-hosts.js";

export interface ToolGuardAndExecuteResult {
  /** Set when the caller must return this outcome immediately. */
  outcome: TurnOutcome | null;
  /** Every call was rejected by the pre-guards; nothing executed. */
  batchRejected?: boolean;
  regularCalls: ProviderToolCall[];
  /** Index-aligned with `regularCalls`; a cancelled batch leaves holes for calls that never ran. */
  results: Array<
    { id: string; name: string; content: string; modelContent: string } & RefusalReadableResult
  >;
  guardSteerNotes: Map<string, string[]>;
}

type GuardDecisionRecorder = NonNullable<ToolGuardSink["recordGuardDecision"]>;

/** A guard's block as three trace rows: the policy decision, the call, and its error result. */
function traceGuardBlock(
  host: TraceHost,
  tc: ProviderToolCall,
  reason: string,
  guardId: string | undefined
): void {
  host.traceRecorder?.record({
    type: "policy_decision",
    submitId: host.submitInput.traceSubmitId,
    callId: tc.id,
    toolName: tc.function.name,
    layer: "guard",
    decision: "block",
    // Telemetry attributes the intervention to the guard, not the tool name.
    ...(guardId ? { guardId } : {}),
    reason
  });
  host.traceRecorder?.record({
    type: "tool_call",
    submitId: host.submitInput.traceSubmitId,
    callId: tc.id,
    toolName: tc.function.name,
    rawArguments: tc.function.arguments,
    mode: classifyReplayTool(tc.function.name),
    guardVerdict: "block"
  });
  host.traceRecorder?.record({
    type: "tool_result",
    callId: tc.id,
    toolName: tc.function.name,
    output: reason,
    outputHash: hashReplayValue(reason),
    isError: true
  });
}

/** A guard verdict (allow, steer, nudge, block, ...) as one policy-decision trace row. */
function traceGuardDecision(
  host: TraceHost,
  loopCtx: Pick<LoopTurnContext, "submitModelId" | "submitReliabilityTier" | "taskHarness">,
  tc: ProviderToolCall,
  decision: Parameters<GuardDecisionRecorder>[1]
): void {
  host.traceRecorder?.record({
    type: "policy_decision",
    submitId: host.submitInput.traceSubmitId,
    callId: tc.id,
    toolName: tc.function.name,
    layer: "guard",
    decision: decision.verdict.kind,
    guardId: decision.guardId,
    subject: decision.subject,
    ...(decision.incident ? { incident: decision.incident.reason } : {}),
    ...(decision.verdict.kind === "steer"
      ? { reason: decision.verdict.note }
      : decision.verdict.kind === "recoverable_block" || decision.verdict.kind === "deny"
        ? { reason: decision.verdict.reason }
        : {}),
    ...stampPolicyDecisionHarness(loopCtx)
  });
}

type ToolGuardSinkHost = RunControlHost &
  TraceHost &
  Pick<OrchestratorHost, "eventEmitter" | "history" | "id" | "loopGuard" | "setRunControl">;

/** Where the pre-guards write: history, run controls, client events, trace rows and the steer-note table. */
function buildToolGuardSink(
  host: ToolGuardSinkHost,
  loopCtx: Pick<LoopTurnContext, "submitModelId" | "submitReliabilityTier" | "taskHarness">,
  guardSteerNotes: Map<string, string[]>,
  guardDisplayNotes: Map<string, DisplayPhrase[]>
): ToolGuardSink {
  return {
    addToolMessage: (toolCallId, msgContent) =>
      host.history.addMessage({ role: "tool", tool_call_id: toolCallId, content: msgContent }),
    addStructuredControl: (key, state, options) =>
      setStructuredRunControl(host, key, state, options),
    emitToolCall: (tc) =>
      host.eventEmitter.emit({
        type: "tool_call",
        orchestratorId: host.id,
        toolName: tc.function.name,
        toolCallId: tc.id,
        arguments: tc.function.arguments
      }),
    emitToolResult: (tc, output) =>
      host.eventEmitter.emit({
        type: "tool_result",
        orchestratorId: host.id,
        toolName: tc.function.name,
        toolCallId: tc.id,
        arguments: tc.function.arguments,
        output
      }),
    recordGuardBlock: (tc, reason, guardId) => traceGuardBlock(host, tc, reason, guardId),
    recordGuardDecision: (tc, decision) => traceGuardDecision(host, loopCtx, tc, decision),
    addSteerNote: (toolCallId, note) => {
      const notes = guardSteerNotes.get(toolCallId) ?? [];
      if (!notes.includes(note)) notes.push(note);
      guardSteerNotes.set(toolCallId, notes);
    },
    addDisplayNote: (toolCallId, note) => {
      const notes = guardDisplayNotes.get(toolCallId) ?? [];
      notes.push(note);
      guardDisplayNotes.set(toolCallId, notes);
    },
    recordTurnFailed: () => host.loopGuard.recordTurn(false)
  };
}

type PreGuardHost = Pick<
  OrchestratorHost,
  | "history"
  | "policyEngine"
  | "recordRecovery"
  | "registry"
  | "submitCounters"
  | "submitInput"
  | "traceRecorder"
  | "untrustedContentLedger"
  | "workspaceRoot"
> &
  OwnerCallbacksHost<"getWorkingFolder"> &
  Pick<ExecutePhaseHost, "hasPermissionChannel"> &
  OwnerCallbacksHost<"getReadRoots" | "hookRunner" | "sessionShellGrants"> &
  OwnerCallbacksHost<"getSkillWorkspacePolicy"> &
  RunHandleHost<"abortController"> &
  SubmitInputHost<"traceSubmitId">;

/** The guard/airlock layer over the batch: the calls that survive, and whether the guards asked to retry. */
function runPreGuards(
  host: PreGuardHost,
  regularCalls: ProviderToolCall[],
  spawnCallCount: number,
  role: ModelRole,
  loopCtx: LoopTurnContext,
  modelProfile: ModelRuntimeProfile,
  sink: ToolGuardSink
): ReturnType<typeof filterRegularToolCalls> {
  const workingFolder = host.owner.getWorkingFolder?.();
  return filterRegularToolCalls({
    regularCalls,
    ...(host.owner.hookRunner
      ? {
          preToolUseHook: (call: ProviderToolCall) =>
            host.owner.hookRunner!.preToolUse(call, host.run.abortController?.signal),
          releasePreToolUse: (id: string) => host.owner.hookRunner!.discard(id)
        }
      : {}),
    spawnCallCount,
    role,
    loopCtx,
    preferredEditFormat: modelProfile.preferredEditFormat,
    workspaceRoot: host.workspaceRoot,
    registryToolNames: host.registry.all().map((tool) => tool.name),
    ...(host.owner.getSkillWorkspacePolicy?.()
      ? { skillWorkspacePolicy: host.owner.getSkillWorkspacePolicy() }
      : {}),
    policyEngine: host.policyEngine,
    history: host.history,
    untrustedContentLedger: host.untrustedContentLedger,
    ...(host.traceRecorder ? { traceRecorder: host.traceRecorder } : {}),
    ...(host.submitInput.traceSubmitId ? { traceSubmitId: host.submitInput.traceSubmitId } : {}),
    recordProvenanceNearMiss: ({ toolName, score, sourceProvenanceClass }) => {
      recordProvenanceNearMiss(host, toolName, score, sourceProvenanceClass);
    },
    hasPermissionChannel: host.hasPermissionChannel === true,
    shellSandboxClosed:
      isOsShellSandboxClosed() &&
      !workingFolder &&
      host.owner.sessionShellGrants?.widened() !== true,
    shellNetworkClosed: isOsShellSandboxClosed(),
    shellGrantedHosts: host.owner.sessionShellGrants?.granted().hosts ?? [],
    recordRecovery: (input, limit, ceiling) => host.recordRecovery(input, limit, ceiling),
    ...(workingFolder ? { allowedPathPrefixes: [workingFolder] } : {}),
    ...(host.owner.getReadRoots ? { getReadRoots: host.owner.getReadRoots } : {}),
    sink
  });
}

/** The per-call side tables of one batch: the guards' notes plus what the airlock reports. */
function createBatchTables(
  guardSteerNotes: Map<string, string[]>,
  guardDisplayNotes: Map<string, DisplayPhrase[]>
): BatchTables {
  return {
    guardSteerNotes,
    guardDisplayNotes,
    airlockOutcomes: new Map<string, ToolOutcomePresentation>(),
    airlockInputs: new Map<string, AirlockInputReport>()
  };
}

/** After execution: climb the tool transport on argument-order evidence, then record results. */
function settleExecutedBatch(
  host: Parameters<typeof adoptTextToolTransportOnArgumentOrderEvidence>[0] &
    Pick<OrchestratorHost, "transitionTurn">,
  regularCalls: readonly ProviderToolCall[],
  airlockInputs: BatchTables["airlockInputs"]
): void {
  // One response climbs at most one transport rung, however many of its calls lost a key.
  adoptTextToolTransportOnArgumentOrderEvidence(
    host,
    [...airlockInputs.values()].flatMap((input) => input.normalizations)
  );
  if (regularCalls.length > 0) host.transitionTurn("recording", "tool_results");
}

export type ToolGuardAndExecuteHost = ToolGuardSinkHost &
  PreGuardHost &
  ExecutionHooksHost &
  Parameters<typeof toolTransportEnforcesDeclaredOrder>[0] &
  Pick<OrchestratorHost, "registry" | "untrustedContentLedger" | "workspaceRoot"> &
  Pick<ExecutePhaseHost, "middlewares"> &
  RunHandleHost<"abortController">;

/**
 * Runs `filterRegularToolCalls` (the guard/airlock layer) over `regularCalls`,
 * then — unless the guard already asked to retry the turn — executes the
 * surviving calls via `executeToolCalls`, wiring trace recording and tool
 * event emission along the way.
 */
export async function runToolGuardAndExecute(
  host: ToolGuardAndExecuteHost,
  regularCallsInput: ProviderToolCall[],
  spawnCallCount: number,
  role: ModelRole,
  loopCtx: LoopTurnContext,
  modelProfile: ModelRuntimeProfile,
  /** Inner tools of admitted capability calls — executable this batch only, never on the wire. */
  admitted: ReadonlyMap<string, AdmittedTool> = new Map()
): Promise<ToolGuardAndExecuteResult> {
  const guardSteerNotes = new Map<string, string[]>();
  const guardDisplayNotes = new Map<string, DisplayPhrase[]>();
  const sink = buildToolGuardSink(host, loopCtx, guardSteerNotes, guardDisplayNotes);
  const guardResult = await runPreGuards(
    host,
    regularCallsInput,
    spawnCallCount,
    role,
    loopCtx,
    modelProfile,
    sink
  );
  const regularCalls = guardResult.regularCalls;
  // The channel this batch streamed through — read before a call in it moves
  // the session to the text transport.
  const orderEnforcingGrammar = toolTransportEnforcesDeclaredOrder(host);
  if (guardResult.shouldContinueLoop) {
    // The guards answered every call with a tool message and nothing ran. The
    // caller decides retry vs stop under a finite budget (branded retries).
    return {
      outcome: null,
      batchRejected: true,
      regularCalls,
      results: [],
      guardSteerNotes
    };
  }

  // H2: a cancel that arrived after streaming but before execution must not
  // land writes. Skip the batch; the caller answers the survivors as not run.
  const abortSignal = host.run.abortController?.signal;
  if (abortSignal?.aborted) {
    return { outcome: null, regularCalls, results: [], guardSteerNotes };
  }

  const execution = overlayAdmittedTools(
    host.registry,
    host.toolSurface.activeToolSnapshot,
    admitted
  );
  const tables = createBatchTables(guardSteerNotes, guardDisplayNotes);
  const results =
    regularCalls.length > 0
      ? (host.transitionTurn("executing", "tool_batch"),
        await runWithNestedToolCalls(
          bindNestedToolCalls(host.middlewares, host.untrustedContentLedger, host.workspaceRoot),
          () =>
            executeToolCalls(
              regularCalls,
              execution.registry,
              host.middlewares,
              buildExecutionHooks(host, tables),
              execution.snapshot,
              {
                mode: "enforce",
                resultRendering: modelProfile.resultRendering,
                normalization: modelProfile.normalization,
                orderEnforcingGrammar
              },
              abortSignal
            )
        ))
      : [];
  settleExecutedBatch(host, regularCalls, tables.airlockInputs);

  return { outcome: null, regularCalls, results, guardSteerNotes };
}
