import { isSubstantialAssistantAnswer } from "../empty-turn-policy.js";
import { buildRepetitionRetryRecoveryMode } from "../../policy/recovery/recovery-mode-builders.js";
import { buildStreamWritePathRecoveryMode } from "../stream-write-path-policy.js";
import type { ServingCapabilityIdentity } from "../../../models/request-context-identity.js";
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
import { isLocalServingProviderUrl } from "../../../models/provider-url-utils.js";
import { STREAM_REPETITION_ABSOLUTE_LIMIT } from "../orchestrator-facade-helpers.js";
import { completeTurn } from "./complete-turn.js";
import { verificationOptOut } from "./completion-verification.js";
import { discardReason } from "../chat-draft-presentation.js";
import type { OrchestratorHost, StreamTurnOutcome, TurnContext } from "./types.js";
import type { DialectHost } from "../host-dialect-state.js";
import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import {
  chatShortcutMustFinalize,
  retryDiscardedTurn,
  stopAfterExhaustedStreamRecovery,
  type StreamTurnGateHelpers,
  type StreamTurnGateMutableState
} from "./stream-turn-gates-shared.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";
import { resolveInbandDialect } from "./stream-turn-malformed-json.js";

// @provenance cap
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
