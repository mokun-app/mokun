import { buildStructuredToolModeInstruction } from "../structured-tool-mode.js";
import { isSubstantialAssistantAnswer } from "../empty-turn-policy.js";
import { buildRepetitionRetryRecoveryMode } from "../recovery-mode-builders.js";
import { buildStreamWritePathRecoveryMode } from "../stream-write-path-policy.js";
import { preferredDialect } from "../../dialect/dialect-registry.js";
import type { Dialect } from "../../dialect/dialect-types.js";
import { getServingModelDescriptor } from "../../../models/serving-model-registry.js";
import type { ServingCapabilityIdentity } from "../../../provider/request-context-identity.js";
import { openAiChatToolsRequireReasoningNone } from "../../../provider/openai-chat-wire.js";
import { modelWireFamilyId } from "../../../models/model-identity.js";
import {
  recordArgumentOrderEvidence,
  recordFreeArgumentOrder,
  toolGrammarRung
} from "../../../provider/wire-support-evidence.js";
import {
  isArgumentOrderEvidence,
  MANGLED_KEY_NOTE,
  writesDeclaredKeysOutOfOrder
} from "../../airlock/wire-normalizer.js";
import { isLocalServingProviderUrl } from "../../../provider/provider-url-utils.js";
import { WRITE_COMPLETION_TOOLS } from "../write-completion-policy.js";
import { STREAM_REPETITION_ABSOLUTE_LIMIT } from "../orchestrator-facade-helpers.js";
import { completeTurn } from "./complete-turn.js";
import { verificationOptOut } from "./completion-verification.js";
import type { RecoveryEvent } from "../recovery-engine.js";
import { discardReason, type TurnDiscardAudit } from "../chat-draft-presentation.js";
import type { OrchestratorHost, StreamTurnOutcome, TurnContext } from "./types.js";
import type { DialectHost } from "../host-dialect-state.js";
import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import {
  chatShortcutMustFinalize,
  retryDiscardedTurn,
  stopAfterExhaustedStreamRecovery,
  type StreamStopHost,
  type StreamTurnGateHelpers,
  type StreamTurnGateMutableState
} from "./stream-turn-gates-shared.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

export const MALFORMED_TOOL_JSON_RETRY_LIMIT = 4; // @provenance cap
/**
 * One budget for the class "the model's tool call did not survive", whether
 * Mokun's repair or the provider's own parser found it
 * (`stream-turn-rejected-output.ts`), so alternating between the two cannot loop.
 */
export const MALFORMED_TOOL_JSON_BUDGET_KEY = "malformed_tool_json";

type RepetitionCutHost = Pick<
  OrchestratorHost,
  | "discardVisibleAssistantTurn"
  | "emitTurnEndedToClient"
  | "history"
  | "id"
  | "loopGuard"
  | "maxStreamRepetitionRetries"
  | "recordRecovery"
  | "responseMode"
  | "traceRecorder"
  | "transitionTurn"
  | "turnState"
  | "unresolvedPartialDeliverables"
> &
  SubmitInputHost<"traceSubmitId"> &
  SubmitCountersHost<"armRepetitionSampling" | "countStreamRepetition" | "streamRepetitionStrikes">;

export function handleRepetitionCut(
  host: RepetitionCutHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState,
  helpers: StreamTurnGateHelpers
): StreamTurnOutcome | null {
  const { toolCalls, content } = state;
  if (!tctx.streamHandler.isStreamCutForRepetition()) return null;
  if (
    toolCalls.length === 0 &&
    (isSubstantialAssistantAnswer(content) ||
      (host.responseMode === "chat" && content.trim().length > 0))
  ) {
    if (host.responseMode === "code" || chatShortcutMustFinalize(host)) {
      return {
        kind: "turn_ready",
        toolCalls,
        content,
        reasoningContent: helpers.reasoningContentForTurn
      };
    }
    helpers.finishVisibleChatTurn();
    return completeTurn(host, tctx, {
      emitTurnEnded: false,
      verification: verificationOptOut("chat_mode_no_writes")
    });
  }
  const repetitionRecovery = host.recordRecovery(
    {
      kind: "loop_recovery",
      subject: "repetitive provider output",
      causeCode: "stream_repetition",
      budgetKey: "stream_repetition",
      cause: "the provider repeated an identical output pattern",
      remedy: "retry with a concise tool-or-final instruction",
      scope: "submit"
    },
    host.maxStreamRepetitionRetries,
    { budgetKey: "stream_repetition:ceiling", limit: STREAM_REPETITION_ABSOLUTE_LIMIT }
  );
  // Submit-wide count, not the refundable window: the banner shows once per submit.
  host.submitCounters.countStreamRepetition();
  const audit = {
    code: "stream_repetition",
    contentChars: content.length,
    reasoningChars: helpers.reasoningContentForTurn?.length ?? 0,
    ...(tctx.streamHandler.getRepetitionCut()
      ? { repetition: tctx.streamHandler.getRepetitionCut()! }
      : {})
  };
  if (!repetitionRecovery.allowed) {
    host.discardVisibleAssistantTurn(discardReason("discard.repetition_stopped"), audit);
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "repetitive_output" });
  }
  host.submitCounters.armRepetitionSampling();
  helpers.setRecoveryControl(
    "recovery-mode",
    buildRepetitionRetryRecoveryMode({ answerAllowed: host.responseMode === "chat" }),
    { ttlTurns: 2 }
  );
  return retryDiscardedTurn(host, repetitionRecovery, {
    reason:
      host.submitCounters.streamRepetitionStrikes === 1
        ? discardReason("discard.repetition_retry")
        : undefined,
    audit
  });
}

export function handleWritePathCut(
  host: Pick<
    OrchestratorHost,
    | "discardVisibleAssistantTurn"
    | "emitTurnEndedToClient"
    | "history"
    | "id"
    | "loopGuard"
    | "recordRecovery"
    | "traceRecorder"
    | "transitionTurn"
    | "turnState"
  > &
    SubmitInputHost<"traceSubmitId">,
  tctx: TurnContext,
  helpers: StreamTurnGateHelpers
): StreamTurnOutcome | null {
  if (!tctx.streamHandler.isStreamCutForWritePath()) return null;
  const abort = tctx.streamHandler.getWritePathAbort();
  const writePathRecovery = host.recordRecovery(
    {
      kind: "loop_recovery",
      subject: abort?.path ?? "write path",
      causeCode: "stream_write_path",
      budgetKey: "stream_write_path",
      cause: "write tool targeted a forbidden path while arguments were still streaming",
      remedy: "retry with the redirected deliverable path",
      scope: "submit"
    },
    4
  );
  if (!writePathRecovery.allowed) {
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "forbidden_write_paths" });
  }
  helpers.setRecoveryControl(
    "recovery-mode",
    buildStreamWritePathRecoveryMode(abort ?? undefined),
    {
      oneShot: true
    }
  );
  return retryDiscardedTurn(host, writePathRecovery, {
    reason: discardReason("discard.write_path"),
    audit: { code: "stream_write_path" }
  });
}

export function handleFabricationCut(
  host: Pick<
    OrchestratorHost,
    | "discardVisibleAssistantTurn"
    | "emitTurnEndedToClient"
    | "history"
    | "id"
    | "loopGuard"
    | "recordRecovery"
    | "traceRecorder"
    | "transitionTurn"
    | "turnState"
  > &
    SubmitInputHost<"traceSubmitId">,
  tctx: TurnContext,
  helpers: StreamTurnGateHelpers
): StreamTurnOutcome | null {
  if (!tctx.streamHandler.isStreamCutForFabrication()) return null;
  const marker = tctx.streamHandler.getFabricatedMarker() ?? "a tool result";
  const fabricationRecovery = host.recordRecovery(
    {
      kind: "loop_recovery",
      subject: marker,
      causeCode: "fabricated_tool_result",
      budgetKey: "fabricated_tool_result",
      cause: "model wrote its own tool result instead of waiting for the host",
      remedy: "re-issue the tool call and stop after it",
      scope: "submit"
    },
    6
  );
  if (!fabricationRecovery.allowed) {
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "fabricated_tool_results" });
  }
  helpers.setStreamRetryText(
    "recovery-mode",
    `You began emitting \`${marker}\` as if it were a tool result. Emit the tool call only, then stop and wait.`,
    { oneShot: true }
  );
  return retryDiscardedTurn(host, fabricationRecovery, {
    reason: discardReason("discard.fabricated_result"),
    audit: { code: "fabricated_tool_result" }
  });
}

/**
 * The in-band dialect for this serving identity: the syntax the served chat
 * template teaches when the server exposes it, else the model family's.
 */
export function resolveInbandDialect(
  modelId: string,
  identity: ServingCapabilityIdentity | undefined
): Dialect {
  const descriptor = getServingModelDescriptor(identity?.endpointUrl, modelId);
  return preferredDialect(modelId, descriptor?.toolCallDialect?.value);
}

/** A local serving stack: the endpoints Mokun sends closed, `strict` tool schemas to. */
function sendsStrictTools(identity: ServingCapabilityIdentity | undefined): boolean {
  const endpoint = identity?.endpointUrl;
  return Boolean(endpoint && isLocalServingProviderUrl(endpoint, identity?.provider));
}

/**
 * Whether tool calls arrive through a grammar compiled from the tool schema:
 * the native channel (no in-band text transport, no structured envelope) of a
 * local serving stack, unless it has since written keys out of declared order.
 * Such a grammar may write keys in declared order; only there can a missing key
 * be the grammar's doing. Hosted APIs get no grammar from Mokun: a key missing
 * there is the model's, and the handler's own error answers it.
 */
export function toolTransportEnforcesDeclaredOrder(
  host: ToolSurfaceStateHost<"servingIdentity"> &
    DialectHost<"dialectModelId" | "inbandDialectActive" | "structuredToolFallbackActive">
): boolean {
  if (host.dialect.inbandDialectActive || host.dialect.structuredToolFallbackActive) return false;
  if (!sendsStrictTools(host.toolSurface.servingIdentity)) return false;
  const model = host.dialect.dialectModelId;
  return !model || toolGrammarRung(model, host.toolSurface.servingIdentity) !== "free";
}

/** A call on the native channel without `strict` that wrote keys out of declared order proves the order free. */
export function observeFreeArgumentOrder(
  host: ToolSurfaceStateHost<"activeToolSnapshot" | "servingIdentity"> &
    DialectHost<"dialectModelId" | "inbandDialectActive" | "structuredToolFallbackActive">,
  toolName: string,
  /** The arguments as the model wrote them, before the airlock rewrote any. */
  rawArguments: string
): void {
  const model = host.dialect.dialectModelId;
  if (!model || !toolTransportEnforcesDeclaredOrder(host)) return;
  const schema = host.toolSurface.activeToolSnapshot?.toolSpecs.find(
    (spec) => spec.function.name === toolName
  )?.function.parameters;
  if (writesDeclaredKeysOutOfOrder(rawArguments, schema)) {
    recordFreeArgumentOrder(model, host.toolSurface.servingIdentity);
  }
}

/**
 * The argument-order rungs of the ladder, climbed on EVIDENCE that the native
 * channel loses arguments while emitting valid JSON: a declared key that
 * arrived mangled (`"code] "`, `"path a.pdf#p=1"`), or a target key absent
 * behind a later-declared one (`foreclosed_key:`, noted only on a channel
 * {@link toolTransportEnforcesDeclaredOrder}). First the tools go without
 * `strict`, which keeps the model's own call syntax; an endpoint that still
 * orders keys (or that never got `strict`) moves to the in-band dialect, where
 * the provider gets no `tools` — no grammar, any key order. Learned per serving
 * identity, so the next chat starts there. Call once per model response: one
 * response climbs one rung. Returns true when this run moved to the text
 * transport.
 */
export function adoptTextToolTransportOnArgumentOrderEvidence(
  host: Pick<OrchestratorHost, "traceRecorder" | "id"> &
    SubmitInputHost<"traceSubmitId"> &
    ToolSurfaceStateHost<"servingIdentity"> &
    DialectHost<
      "inbandDialectActive" | "structuredToolFallbackActive" | "dialectModelId" | "adoptInband"
    >,
  normalizations: readonly string[] | undefined
): boolean {
  const model = host.dialect.dialectModelId;
  if (!model || host.dialect.inbandDialectActive || host.dialect.structuredToolFallbackActive) {
    return false;
  }
  const seen = (normalizations ?? []).some(isArgumentOrderEvidence);
  const before = toolGrammarRung(model, host.toolSurface.servingIdentity);
  const rung = seen
    ? recordArgumentOrderEvidence(
        model,
        host.toolSurface.servingIdentity,
        sendsStrictTools(host.toolSurface.servingIdentity)
      )
    : before;
  if (rung === "unforced" && rung !== before) {
    recordTransportChange(host, `unforced:${transportEvidenceReason(normalizations, seen)}`);
  }
  if (rung !== "text") return false;
  // GPT-5.* native function tools: in-band XML is a local-model dialect.
  const familyModelId = modelWireFamilyId(model, host.toolSurface.servingIdentity?.endpointUrl);
  if (openAiChatToolsRequireReasoningNone(familyModelId)) return false;
  host.dialect.adoptInband(resolveInbandDialect(model, host.toolSurface.servingIdentity));
  recordTransportChange(
    host,
    `inband:${host.dialect.inbandDialectActive}:${transportEvidenceReason(normalizations, seen)}`
  );
  return true;
}

function recordTransportChange(
  host: Pick<OrchestratorHost, "traceRecorder" | "id"> & SubmitInputHost<"traceSubmitId">,
  change: string
): void {
  host.traceRecorder?.record({
    type: "state_transition",
    submitId: host.submitInput.traceSubmitId,
    agentId: host.id,
    from: "assembling",
    to: "assembling",
    valid: true,
    reason: `tool_transport:${change}`
  });
}

function transportEvidenceReason(
  normalizations: readonly string[] | undefined,
  seen: boolean
): string {
  if (!seen) return "learned_order_enforced_grammar";
  return (normalizations ?? []).some((note) => note.startsWith(MANGLED_KEY_NOTE))
    ? "mangled_argument_keys"
    : "foreclosed_argument_keys";
}

export type MalformedToolJsonHost = StreamStopHost &
  Pick<OrchestratorHost, "acc" | "discardVisibleAssistantTurn" | "loopGuard" | "recordRecovery"> &
  ToolSurfaceStateHost<"activeToolSnapshot" | "servingIdentity"> &
  SubmitCountersHost<"malformedToolJsonStrikes" | "noteMalformedToolJson"> &
  DialectHost<
    "inbandDialectActive" | "structuredToolFallbackActive" | "adoptInband" | "adoptStructuredTools"
  >;

/** True when the turn attempted tool calls and none survived repair. */
function turnHasUnrepairedToolCall(
  host: Pick<OrchestratorHost, "acc">,
  state: StreamTurnGateMutableState
): boolean {
  // An attempted call that did not survive repair is never delivered as an
  // answer — with or without prose around it, native or in-band (the in-band
  // scanner books unparseable blocks into `acc.toolCalls`). With prose, only a
  // call no repair can fix counts: a valid call consumed upstream (final_answer)
  // or an empty provider delta is not a failed attempt.
  const attempted =
    state.content.trim().length === 0
      ? host.acc.toolCalls.length > 0
      : host.acc.failedToolCallAttempts().length > 0;
  if (!(state.toolCalls.length === 0 && attempted)) {
    return false;
  }
  // Truncated write args are write-completion's job (commit parseable / salvage /
  // budget identical dumps). Dialect retry of the same oversized JSON is the stall.
  return !(
    host.acc.isTruncated &&
    host.acc.toolCalls.some((tc) => WRITE_COMPLETION_TOOLS.has(tc.function.name))
  );
}

/** The discard audit of a malformed call, with the call itself for the trace. */
function malformedCallAudit(host: Pick<OrchestratorHost, "acc">): TurnDiscardAudit {
  const attempt = host.acc.failedToolCallAttempts()[0] ?? host.acc.toolCalls[0];
  const call =
    host.acc.bookedMalformed.values().next().value ??
    (attempt ? `${attempt.function.name || "(no name)"} ${attempt.function.arguments}` : "");
  return { code: "malformed_tool_json", ...(call.trim() ? { malformedCall: call } : {}) };
}

/** First rung: the in-band tool dialect (no `tools` on the wire). */
function retryWithInbandDialect(
  host: MalformedToolJsonHost,
  tctx: TurnContext,
  recovery: RecoveryEvent,
  failedNames: string
): StreamTurnOutcome | null {
  // GPT-5.* native function tools (Responses) — in-band XML is a local-model
  // dialect. Activating it dumps Harmony/`<invoke>` into the visible channel.
  const offeredSpecs = host.toolSurface.activeToolSnapshot?.toolSpecs ?? [];
  const skipInband = openAiChatToolsRequireReasoningNone(
    modelWireFamilyId(tctx.selectedModel, host.toolSurface.servingIdentity?.endpointUrl)
  );
  if (
    !skipInband &&
    !host.dialect.inbandDialectActive &&
    !host.dialect.structuredToolFallbackActive &&
    offeredSpecs.length > 0
  ) {
    host.dialect.adoptInband(
      resolveInbandDialect(tctx.selectedModel, host.toolSurface.servingIdentity)
    );
    return retryDiscardedTurn(host, recovery, {
      reason: discardReason(
        "discard.malformed_inband",
        failedNames ? { tools: failedNames } : undefined
      ),
      audit: malformedCallAudit(host)
    });
  }
  return null;
}

/** Second rung: grammar-constrained structured tool output. */
function retryWithStructuredToolOutput(
  host: MalformedToolJsonHost,
  tctx: TurnContext,
  recovery: RecoveryEvent,
  failedNames: string
): StreamTurnOutcome | null {
  const offeredSpecs = host.toolSurface.activeToolSnapshot?.toolSpecs ?? [];
  const structuredEscalationStrikes = tctx.modelProfile.preferStructuredToolCalls ? 2 : 3;
  if (
    !host.dialect.structuredToolFallbackActive &&
    host.submitCounters.malformedToolJsonStrikes >= structuredEscalationStrikes &&
    tctx.modelProfile.supportsStructuredOutput &&
    offeredSpecs.length > 0
  ) {
    host.dialect.adoptStructuredTools(
      offeredSpecs.map((spec) => spec.function.name).join("\u0000")
    );
    host.history.addSystemNoticeOnce(buildStructuredToolModeInstruction(offeredSpecs, "reactive"));
    return retryDiscardedTurn(host, recovery, {
      reason: discardReason(
        "discard.malformed_structured",
        failedNames ? { tools: failedNames } : undefined
      ),
      audit: malformedCallAudit(host)
    });
  }
  return null;
}

/**
 * The array-typed parameters of a tool's offered schema whose identifier
 * extends the repeated one (`url` → `urls`): only such a sibling is the
 * several-values form of that parameter; any other array means something else.
 */
function arrayParameterNames(
  specs: readonly { function: { name: string; parameters?: unknown } }[],
  tool: string,
  repeated: string
): string[] {
  const properties = (
    specs.find((spec) => spec.function.name === tool)?.function.parameters as
      | { properties?: Record<string, { type?: unknown }> }
      | undefined
  )?.properties;
  return Object.entries(properties ?? {})
    .filter(
      ([name, schema]) =>
        name !== repeated &&
        name.startsWith(repeated) &&
        (Array.isArray(schema?.type) ? schema.type.includes("array") : schema?.type === "array")
    )
    .map(([name]) => name);
}

/** The repair hint: the recorded defect when the dialect knows it, else a transport-true generic. */
function malformedToolCallHint(
  host: Pick<OrchestratorHost, "acc"> &
    ToolSurfaceStateHost<"activeToolSnapshot"> &
    DialectHost<"inbandDialectActive">,
  failedNames: string
): string {
  const defect = host.acc.inbandDefects[0];
  if (defect) {
    const others = arrayParameterNames(
      host.toolSurface.activeToolSnapshot?.toolSpecs ?? [],
      defect.tool,
      defect.parameter
    );
    const arrays =
      others.length > 0
        ? ` To pass several values, use the array parameter ${others.map((name) => `\`${name}\``).join(", ")}.`
        : "";
    return `The ${defect.tool} call repeated the parameter \`${defect.parameter}\`, which takes a single value, so it was not run.${arrays} Independent calls go in separate call blocks, one per call. Re-issue the call with every parameter written once.`;
  }
  if (host.dialect.inbandDialectActive) {
    return `${failedNames ? `Tool call(s) for ${failedNames}` : "A tool call"} could not be parsed. Write each call as one complete block in the call syntax, with every parameter once, then re-call the tool.`;
  }
  return `${failedNames ? `Tool call(s) for ${failedNames}` : "A tool call"} had malformed JSON that could not be repaired. Ensure valid JSON: no trailing commas, all quotes/brackets closed, then re-call the tool with valid arguments.`;
}

/** Last rung: re-ask in plain text with the repair hint. */
function retryMalformedToolJsonAsText(
  host: Pick<OrchestratorHost, "acc" | "discardVisibleAssistantTurn" | "loopGuard"> &
    ToolSurfaceStateHost<"activeToolSnapshot"> &
    DialectHost<"inbandDialectActive">,
  helpers: StreamTurnGateHelpers,
  recovery: RecoveryEvent,
  failedNames: string
): StreamTurnOutcome {
  helpers.setStreamRetryText("malformed-tool-json", malformedToolCallHint(host, failedNames), {
    oneShot: true
  });
  return retryDiscardedTurn(host, recovery, {
    reason: discardReason(
      "discard.malformed_retry",
      failedNames ? { tools: failedNames } : undefined
    ),
    audit: malformedCallAudit(host)
  });
}

export function handleMalformedToolJson(
  host: MalformedToolJsonHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState,
  helpers: StreamTurnGateHelpers
): StreamTurnOutcome | null {
  if (!turnHasUnrepairedToolCall(host, state)) return null;
  const malformedRecovery = host.recordRecovery(
    {
      kind: "response_repair",
      subject: host.acc.toolCalls.map((call) => call.function.name).join(", "),
      causeCode: "malformed_tool_json",
      budgetKey: MALFORMED_TOOL_JSON_BUDGET_KEY,
      cause: "model-emitted tool arguments could not be repaired as JSON",
      remedy:
        "retry in the model's in-band call syntax, then grammar-constrained structured output, then a repair hint in plain text",
      scope: "submit"
    },
    MALFORMED_TOOL_JSON_RETRY_LIMIT
  );
  host.submitCounters.noteMalformedToolJson(malformedRecovery.attempt);
  const failedNames = host.acc.toolCalls
    .map((tc) => tc.function.name)
    .filter((n) => n)
    .join(", ");
  if (!malformedRecovery.allowed) {
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "tool_call_json" });
  }
  return (
    retryWithInbandDialect(host, tctx, malformedRecovery, failedNames) ??
    retryWithStructuredToolOutput(host, tctx, malformedRecovery, failedNames) ??
    retryMalformedToolJsonAsText(host, helpers, malformedRecovery, failedNames)
  );
}
