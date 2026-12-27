import { classifyReplayTool } from "../../trace/tool-mode.js";
import { hashReplayValue } from "../../trace/trace-recorder.js";
import { normalizeToolArgumentsJson } from "../../dialect/tool-arg-json.js";
import { executeToolCalls } from "../../turn/tool-call/tool-executor.js";
import { isToolError } from "../../turn/tool-call/tool-result-report.js";
import type { ToolOutcomePresentation } from "../../airlock/types.js";
import type { AirlockInputReport } from "../../airlock/types.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import type { OrchestratorHost } from "./types.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { renderBasePhrase } from "../../../display-catalog/render-phrase.js";
import { extractUiDiff } from "../../../tools/workspace-write/diff-preview.js";
import { applyPolicySteerSuffix } from "./execute-tools-record-results.js";
import {
  adoptTextToolTransportOnArgumentOrderEvidence,
  observeFreeArgumentOrder
} from "./stream-turn-gates-recovery.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";
import { recordDeliverableFidelity } from "../recovery/recovery-facade.js";

export type TraceHost = Pick<OrchestratorHost, "traceRecorder"> & SubmitInputHost<"traceSubmitId">;

type ToolExecutionHooks = NonNullable<Parameters<typeof executeToolCalls>[3]>;

type ToolResultHook = NonNullable<ToolExecutionHooks["onResult"]>;

/** Per-batch tables the execution hooks read and fill, keyed by tool call id. */
export interface BatchTables {
  guardSteerNotes: ReadonlyMap<string, string[]>;
  /** Catalog lines a guard adds to the call's card. */
  guardDisplayNotes: ReadonlyMap<string, DisplayPhrase[]>;
  airlockOutcomes: Map<string, ToolOutcomePresentation>;
  airlockInputs: Map<string, AirlockInputReport>;
}

export type ExecutionHooksHost = TraceHost &
  Parameters<typeof adoptTextToolTransportOnArgumentOrderEvidence>[0] &
  Parameters<typeof observeFreeArgumentOrder>[0] &
  Pick<
    OrchestratorHost,
    "eventEmitter" | "id" | "transitionTurn" | "turnState" | "unresolvedPartialDeliverables"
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
    ...(display?.simulated ? { simulated: true as const } : {}),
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
  recordDeliverableFidelity(
    host,
    tc.function.name,
    outcome,
    airlock.input.canonicalArguments,
    airlock.rawContent
  );
}

/** Trace, client-event and airlock-table wiring for one batch's tool execution. */
export function buildExecutionHooks(
  host: ExecutionHooksHost,
  tables: BatchTables
): ToolExecutionHooks {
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
