/**
 * execute-tools sub-phase: the airlock/guard layer over `regularCalls`
 * (`filterRegularToolCalls`) followed by the actual tool execution
 * (`executeToolCalls`) with trace/event wiring. See `runExecuteToolsPhase`
 * for the overall phase spine.
 */

import { filterRegularToolCalls, type ToolGuardSink } from "../tool-call/tool-call-pre-guards.js";
import { classifyReplayTool } from "../../../replay/tool-mode.js";
import { hashReplayValue } from "../../../replay/trace-recorder.js";
import { normalizeToolArgumentsJson } from "../../../tools/tool-arg-normalize.js";
import { executeToolCalls, isToolError } from "../tool-executor.js";
import type { ToolOutcomePresentation } from "../../airlock/types.js";
import type { AirlockInputReport } from "../../airlock/types.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import type { ModelRole } from "../../../models/types.js";
import type { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import type { OrchestratorHost, TurnOutcome } from "./types.js";
import type { RunHandleHost } from "../host-run-state.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { renderBasePhrase } from "../../presentation/display-catalog/render-phrase.js";
import { extractUiDiff } from "../../../tools/workspace-write/diff-preview.js";
import { stampPolicyDecisionHarness } from "../policy-decision-stamp.js";
import { routeHarnessMessage } from "../harness-message-channel.js";
import { applyPolicySteerSuffix } from "./execute-tools-record-results.js";
import type { RefusalReadableResult } from "../turn-budget-rollback.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { overlayAdmittedTools, type AdmittedTool } from "../capability-call-admission.js";
import { bindNestedToolCalls } from "../../nested-tool-calls.js";
import { runWithNestedToolCalls } from "../../../tools/tool-call-context.js";
import { isOsShellSandboxClosed } from "../../../tools/shell-sandbox/index.js";
import {
  adoptTextToolTransportOnArgumentOrderEvidence,
  observeFreeArgumentOrder,
  toolTransportEnforcesDeclaredOrder
} from "./stream-turn-gates-recovery.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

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

type TraceHost = Pick<OrchestratorHost, "traceRecorder"> & SubmitInputHost<"traceSubmitId">;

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
  loopCtx: LoopTurnContext,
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
  loopCtx: LoopTurnContext,
  guardSteerNotes: Map<string, string[]>,
  guardDisplayNotes: Map<string, DisplayPhrase[]>
): ToolGuardSink {
  return {
    addToolMessage: (toolCallId, msgContent) =>
      host.history.addMessage({ role: "tool", tool_call_id: toolCallId, content: msgContent }),
    addSystemMessage: (msgContent, channel) =>
      routeHarnessMessage(
        {
          onHistory: (content) => {
            host.history.addSystemNoticeOnce(content);
          },
          onSteering: (controlKey, content) => host.setRunControl(controlKey, content)
        },
        msgContent,
        channel
      ),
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
  | "getSkillWorkspacePolicy"
  | "getReadRoots"
  | "getWorkingFolder"
  | "sessionShellGrants"
  | "hasPermissionChannel"
  | "history"
  | "hookRunner"
  | "policyEngine"
  | "recordProvenanceNearMiss"
  | "recordRecovery"
  | "registry"
  | "traceRecorder"
  | "untrustedContentLedger"
  | "workspaceRoot"
> &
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
  const workingFolder = host.getWorkingFolder?.();
  return filterRegularToolCalls({
    regularCalls,
    ...(host.hookRunner
      ? {
          preToolUseHook: (call: ProviderToolCall) => host.hookRunner!.preToolUse(call),
          releasePreToolUse: (id: string) => host.hookRunner!.discard(id)
        }
      : {}),
    spawnCallCount,
    role,
    loopCtx,
    preferredEditFormat: modelProfile.preferredEditFormat,
    workspaceRoot: host.workspaceRoot,
    registryToolNames: host.registry.all().map((tool) => tool.name),
    ...(host.getSkillWorkspacePolicy?.()
      ? { skillWorkspacePolicy: host.getSkillWorkspacePolicy() }
      : {}),
    policyEngine: host.policyEngine,
    history: host.history,
    untrustedContentLedger: host.untrustedContentLedger,
    ...(host.traceRecorder ? { traceRecorder: host.traceRecorder } : {}),
    ...(host.submitInput.traceSubmitId ? { traceSubmitId: host.submitInput.traceSubmitId } : {}),
    recordProvenanceNearMiss: ({ toolName, score, sourceProvenanceClass }) => {
      host.recordProvenanceNearMiss(toolName, score, sourceProvenanceClass);
    },
    hasPermissionChannel: host.hasPermissionChannel === true,
    shellSandboxClosed:
      isOsShellSandboxClosed() && !workingFolder && host.sessionShellGrants?.widened() !== true,
    shellNetworkClosed: isOsShellSandboxClosed(),
    shellGrantedHosts: host.sessionShellGrants?.granted().hosts ?? [],
    recordRecovery: (input, limit, ceiling) => host.recordRecovery(input, limit, ceiling),
    ...(workingFolder ? { allowedPathPrefixes: [workingFolder] } : {}),
    ...(host.getReadRoots ? { getReadRoots: host.getReadRoots } : {}),
    sink
  });
}

type ToolExecutionHooks = NonNullable<Parameters<typeof executeToolCalls>[3]>;
type ToolResultHook = NonNullable<ToolExecutionHooks["onResult"]>;

/** Per-batch tables the execution hooks read and fill, keyed by tool call id. */
interface BatchTables {
  guardSteerNotes: ReadonlyMap<string, string[]>;
  /** Catalog lines a guard adds to the call's card. */
  guardDisplayNotes: ReadonlyMap<string, DisplayPhrase[]>;
  airlockOutcomes: Map<string, ToolOutcomePresentation>;
  airlockInputs: Map<string, AirlockInputReport>;
}

type ExecutionHooksHost = TraceHost &
  Parameters<typeof adoptTextToolTransportOnArgumentOrderEvidence>[0] &
  Parameters<typeof observeFreeArgumentOrder>[0] &
  Pick<
    OrchestratorHost,
    "eventEmitter" | "id" | "recordDeliverableFidelity" | "transitionTurn" | "turnState"
  >;

const isInputRequestTool = (toolName: string): boolean =>
  toolName === "request_user_input" || toolName === "request_run_goal";

/** A call starts: park the turn on input requests, trace the call, tell the client. */
function announceToolStart(host: ExecutionHooksHost, tc: ProviderToolCall): void {
  if (isInputRequestTool(tc.function.name)) {
    host.transitionTurn("awaiting_input", `input:${tc.id}`);
  }
  host.traceRecorder?.record({
    type: "tool_call",
    submitId: host.submitInput.traceSubmitId,
    callId: tc.id,
    toolName: tc.function.name,
    rawArguments: tc.function.arguments,
    ...(normalizeToolArgumentsJson(tc.function.arguments)
      ? { normalizedArguments: normalizeToolArgumentsJson(tc.function.arguments)! }
      : {}),
    mode: classifyReplayTool(tc.function.name)
  });
  host.eventEmitter.emit({
    type: "tool_call",
    orchestratorId: host.id,
    toolName: tc.function.name,
    toolCallId: tc.id,
    arguments: tc.function.arguments
  });
}

/** The card's expand-only lines: the tool's own, then each guard note in its base rendering beside its phrase. */
function cardActions(
  lines: readonly string[] | undefined,
  notes: readonly DisplayPhrase[] | undefined
): { displayActions?: string[]; displayActionPhrases?: DisplayPhrase[] } {
  const all = [...(lines ?? []), ...(notes ?? []).map((note) => renderBasePhrase(note))];
  return {
    ...(all.length > 0 ? { displayActions: all } : {}),
    ...(notes?.length ? { displayActionPhrases: [...notes] } : {})
  };
}

/** A call finished: resume the parked turn, trace the presented result, tell the client. */
function announceToolResult(
  host: ExecutionHooksHost,
  tables: BatchTables,
  ...[tc, outputText, modelOutput, display]: Parameters<ToolResultHook>
): void {
  const policyNotes = tables.guardSteerNotes.get(tc.id);
  const extracted = extractUiDiff(outputText);
  const presentedOutput = applyPolicySteerSuffix(extracted.clean, policyNotes, tc.function.name);
  if (isInputRequestTool(tc.function.name) && host.turnState.current === "awaiting_input") {
    host.transitionTurn("executing", `input_resolved:${tc.id}`);
  }
  const outcome = tables.airlockOutcomes.get(tc.id);
  const airlockInput = tables.airlockInputs.get(tc.id);
  host.traceRecorder?.record({
    type: "tool_result",
    callId: tc.id,
    toolName: tc.function.name,
    output: presentedOutput,
    outputHash: hashReplayValue(presentedOutput),
    ...(modelOutput && modelOutput !== presentedOutput ? { modelOutput } : {}),
    ...(outcome ? { toolOutcome: outcome } : {}),
    ...(airlockInput ? { airlockInput } : {}),
    ...(isToolError(presentedOutput, tc.function.name) ? { isError: true } : {})
  });
  host.eventEmitter.emit({
    type: "tool_result",
    orchestratorId: host.id,
    toolName: tc.function.name,
    toolCallId: tc.id,
    arguments: tc.function.arguments,
    output: presentedOutput,
    ...(extracted.uiDiff ? { uiDiff: extracted.uiDiff } : {}),
    ...(outcome ? { outcome } : {}),
    ...(display?.displaySummary ? { displaySummary: display.displaySummary } : {}),
    ...(display?.displayPhrase ? { displayPhrase: display.displayPhrase } : {}),
    ...cardActions(display?.displayActions, tables.guardDisplayNotes.get(tc.id)),
    ...(display?.sources?.length ? { sources: display.sources } : {}),
    ...(display?.mcpApp ? { mcpApp: display.mcpApp } : {}),
    ...(display?.detail ? { detail: display.detail } : {})
  });
}

/** The airlock's verdict on a call: remember it for the result row; note a key order the grammar could not write. */
function recordAirlockOutcome(
  host: ExecutionHooksHost,
  tables: BatchTables,
  ...[tc, outcome, airlock]: Parameters<NonNullable<ToolExecutionHooks["onOutcome"]>>
): void {
  tables.airlockOutcomes.set(tc.id, outcome);
  tables.airlockInputs.set(tc.id, airlock.input);
  observeFreeArgumentOrder(host, tc.function.name, airlock.input.rawArguments);
  host.recordDeliverableFidelity(
    tc.function.name,
    outcome,
    airlock.input.canonicalArguments,
    airlock.rawContent
  );
}

/** Trace, client-event and airlock-table wiring for one batch's tool execution. */
function buildExecutionHooks(host: ExecutionHooksHost, tables: BatchTables): ToolExecutionHooks {
  return {
    onStart: (tc) => announceToolStart(host, tc),
    onResult: (...args) => announceToolResult(host, tables, ...args),
    onProgress: (tc, progress) => {
      host.eventEmitter.emit({
        type: "tool_progress",
        orchestratorId: host.id,
        toolName: tc.function.name,
        toolCallId: tc.id,
        progress
      });
    },
    onOutcome: (...args) => recordAirlockOutcome(host, tables, ...args)
  };
}

export type ToolGuardAndExecuteHost = ToolGuardSinkHost &
  PreGuardHost &
  ExecutionHooksHost &
  Parameters<typeof toolTransportEnforcesDeclaredOrder>[0] &
  Pick<OrchestratorHost, "middlewares" | "registry" | "untrustedContentLedger" | "workspaceRoot"> &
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
  const tables: BatchTables = {
    guardSteerNotes,
    guardDisplayNotes,
    airlockOutcomes: new Map<string, ToolOutcomePresentation>(),
    airlockInputs: new Map<string, AirlockInputReport>()
  };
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
  // One response climbs at most one transport rung, however many of its calls lost a key.
  adoptTextToolTransportOnArgumentOrderEvidence(
    host,
    [...tables.airlockInputs.values()].flatMap((input) => input.normalizations)
  );
  if (regularCalls.length > 0) host.transitionTurn("recording", "tool_results");

  return { outcome: null, regularCalls, results, guardSteerNotes };
}
