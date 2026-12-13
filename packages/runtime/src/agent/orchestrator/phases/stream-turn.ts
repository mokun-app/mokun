/**
 * The `streaming` + `interpreting` phases.
 *
 * Thin spine: provider stream → tool-call resolution → pre-flight gates.
 * Provider streaming lives in `stream-turn-provider.ts`; interpretation gates
 * live in `stream-turn-gates.ts`.
 */

import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { recordStructuredEnvelopeLeak } from "../../../provider/wire-support-evidence.js";
import { dedupeToolCallsBySignature } from "../../stream-accumulator.js";
import {
  resolveForcedFinalAnswerTool,
  resolveStructuredToolEnvelope
} from "../structured-tool-mode.js";
import {
  isSubstantialAssistantAnswer,
  mergeReasoningContent,
  splitThinkingContent
} from "../empty-turn-policy.js";
import { streamProviderTurn, type StreamProviderHost } from "./stream-turn-provider.js";
import { appendRunOutput } from "./complete-turn.js";
import { assertReplyRoom, type StreamStopHost } from "./stream-turn-gates-shared.js";
import { runStreamTurnGates, type StreamTurnGatesHost } from "./stream-turn-gates.js";
import type { StreamTurnOutcome, OrchestratorHost, TurnContext } from "./types.js";
import type { LoopTurnContext } from "../loop-turn-context.js";
import { isTransientRecoveryMode } from "../recovery-mode.js";
import { rewriteInboundTurnToolCalls } from "./stream-turn-inbound-rewrite.js";

export type StreamTurnHost = StreamProviderHost &
  StreamTurnGatesHost &
  StreamStopHost &
  Parameters<typeof rewriteInboundTurnToolCalls>[0] &
  Pick<OrchestratorHost, "acc" | "eventEmitter">;

/** Emits the final telemetry snapshot after streaming completes. */
function emitFinalStreamTelemetry(
  host: Pick<OrchestratorHost, "eventEmitter" | "id">,
  tctx: TurnContext
): void {
  const finalPromptProgress = tctx.streamHandler.getPromptProgress();
  const finalTps = tctx.streamHandler.getTokensPerSecond();
  if (finalPromptProgress >= 0 || finalTps !== undefined) {
    const telemetryEvent: import("../../events.js").StreamTelemetryAgentEvent = {
      type: "stream_telemetry",
      orchestratorId: host.id
    };
    if (finalPromptProgress >= 0) {
      telemetryEvent.promptProgress = finalPromptProgress;
    }
    if (finalTps !== undefined) {
      telemetryEvent.tokensPerSecond = finalTps;
    }
    host.eventEmitter.emit(telemetryEvent);
  }
}

interface ExtractedToolCalls {
  toolCalls: ProviderToolCall[];
  structuredFinalMessage: string | undefined;
  structuredReasoning: string | undefined;
  structuredEnvelopeParsed: boolean;
  structuredEnvelopeFromReasoning: boolean;
}

/** Tool calls from the accumulator: native, then in-band dialect / XML / ReAct / structured envelope. */
function extractTurnToolCalls(
  host: Pick<OrchestratorHost, "acc"> & ToolSurfaceStateHost<"servingIdentity">,
  tctx: TurnContext
): ExtractedToolCalls {
  const { loopCtx, structuredToolModeThisTurn } = tctx;
  let toolCalls = host.acc.filterValidToolCalls();

  // Dialect mode: the model was asked for in-band blocks, so the dialect
  // scanner is the PRIMARY tool-call path, not a rescue. It runs first because
  // a provider that also emits a native `tool_calls` array here is echoing the
  // block it just wrote as text — parsing the text is what keeps the two in
  // sync. Structured mode answers in the envelope instead, so the scanner
  // stays out of it.
  if (tctx.inbandDialectThisTurn && !structuredToolModeThisTurn) {
    const inbandCalls = host.acc.extractInbandToolCalls(tctx.inbandDialectThisTurn);
    if (inbandCalls.length > 0) toolCalls = inbandCalls;
  }

  // If no JSON-format tool calls were produced, check for XML-format tool calls
  // emitted by some local models (e.g. Qwen variants).  extractXmlToolCalls()
  // strips the XML blocks from acc.content in-place and returns parsed calls.
  if (toolCalls.length === 0) {
    const xmlCalls = host.acc.extractXmlToolCalls();
    if (xmlCalls.length > 0) {
      toolCalls = xmlCalls;
    }
  }

  // Same class of failure: ReAct `[tools]/action:/action_input` plain text.
  // Promote + strip so the call executes and the markup never reaches the GUI.
  if (toolCalls.length === 0) {
    const reactCalls = host.acc.extractReactTextToolCalls();
    if (reactCalls.length > 0) {
      toolCalls = reactCalls;
    }
  }

  let structuredFinalMessage: string | undefined;
  let structuredReasoning: string | undefined;
  let structuredEnvelopeParsed = false;
  let structuredEnvelopeFromReasoning = false;
  if (structuredToolModeThisTurn && toolCalls.length === 0) {
    const structuredSource =
      host.acc.content.trim().length > 0 ? host.acc.content : host.acc.reasoningContent;
    structuredEnvelopeFromReasoning =
      host.acc.content.trim().length === 0 && host.acc.reasoningContent.trim().length > 0;
    const structured = resolveStructuredToolEnvelope(structuredSource, loopCtx.output.turnCount);
    toolCalls = structured.toolCalls;
    structuredFinalMessage = structured.structuredFinalMessage;
    structuredReasoning = structured.structuredReasoning;
    structuredEnvelopeParsed =
      toolCalls.length > 0 || Boolean(structuredFinalMessage || structuredReasoning);
    // The grammar guarantees an envelope; a finished turn that ran with
    // thinking and carries none shows thinking breaking the constrained channel.
    if (
      tctx.effectiveThinking &&
      !structuredEnvelopeParsed &&
      !host.acc.isTruncated &&
      structuredSource.trim().length > 0
    ) {
      recordStructuredEnvelopeLeak(tctx.selectedModel, host.toolSurface.servingIdentity);
    }
  }
  return {
    toolCalls,
    structuredFinalMessage,
    structuredReasoning,
    structuredEnvelopeParsed,
    structuredEnvelopeFromReasoning
  };
}

/** Rewrites, dedupes and unwraps the forced `final_answer` tool; the note reaches history once. */
function settleTurnToolCalls(
  host: Pick<StreamTurnHost, "history" | "traceRecorder"> &
    ToolSurfaceStateHost<"activeToolSnapshot">,
  tctx: TurnContext,
  calls: ProviderToolCall[]
): { toolCalls: ProviderToolCall[]; finalAnswerFromTool: string | undefined } {
  // Collapse exact-duplicate calls from every source (native dedup lives
  // in filterValidToolCalls; this also covers the XML and structured
  // envelope paths, which build their own arrays).
  let toolCalls = rewriteInboundTurnToolCalls(host, calls);
  toolCalls = dedupeToolCallsBySignature(toolCalls);
  const forcedFinal = resolveForcedFinalAnswerTool(toolCalls);
  toolCalls = forcedFinal.toolCalls;
  if (forcedFinal.finalAnswerIgnoredNote) {
    host.history.addSystemNoticeOnce(forcedFinal.finalAnswerIgnoredNote);
  }
  return { toolCalls, finalAnswerFromTool: forcedFinal.finalAnswerFromTool };
}

/** The visible content and merged reasoning of the turn. */
function splitTurnContent(
  host: Pick<OrchestratorHost, "acc">,
  extracted: ExtractedToolCalls,
  toolCalls: ProviderToolCall[],
  finalAnswerFromTool: string | undefined
): { content: string; reasoningContentForTurn: string | undefined } {
  const rawContent =
    finalAnswerFromTool ??
    extracted.structuredFinalMessage ??
    (extracted.structuredEnvelopeParsed && toolCalls.length > 0 ? "" : host.acc.content);
  const thinkingParts = splitThinkingContent(rawContent);
  const reasoningContentForTurn = mergeReasoningContent(
    extracted.structuredEnvelopeFromReasoning ? undefined : host.acc.reasoningContent,
    thinkingParts.reasoningContent,
    extracted.structuredReasoning
  );
  return { content: thinkingParts.visibleContent, reasoningContentForTurn };
}

/** Commits a chat answer that completes the turn straight from a stream gate. */
function commitVisibleChatTurn(
  host: Pick<OrchestratorHost, "emitTurnEndedToClient" | "history">,
  loopCtx: LoopTurnContext,
  content: string,
  reasoningContentForTurn: string | undefined
): void {
  host.emitTurnEndedToClient(content, reasoningContentForTurn, []);
  host.history.dropTrailingNoThinkAnchor();
  host.history.addMessage({
    role: "assistant",
    content,
    ...(reasoningContentForTurn ? { reasoning_content: reasoningContentForTurn } : {})
  });
  appendRunOutput(loopCtx, content);
  if (isSubstantialAssistantAnswer(content.trim())) {
    loopCtx.output.setDeliverable(content.trim());
  }
  loopCtx.output.markCompleted();
}

/**
 * A well-formed turn ends a transient transport/stream recovery armed by an
 * earlier turn (recovery-mode.ts `isTransientRecoveryMode`). Its controls
 * retire through their channel-owned `isResolved` predicate.
 */
function clearTransientRecoveryAfterWellFormedTurn(
  loopCtx: LoopTurnContext,
  modeBeforeGates: LoopTurnContext["activeRecoveryMode"]
): void {
  const modeAfterGates = loopCtx.activeRecoveryMode;
  if (
    modeBeforeGates &&
    modeAfterGates === modeBeforeGates &&
    isTransientRecoveryMode(modeBeforeGates.kind)
  ) {
    loopCtx.clearRecoveryMode();
  }
}

/** Books the gated answer into the run's output and the before-turn snapshot. */
function recordGatedOutput(tctx: TurnContext, gatedContent: string): void {
  const { loopCtx } = tctx;
  tctx.totalOutputBeforeTurn = loopCtx.output.totalOutput;
  tctx.lastSubstantialDeliverableBeforeTurn = loopCtx.output.lastSubstantialDeliverable;
  appendRunOutput(loopCtx, gatedContent);
  if (isSubstantialAssistantAnswer(gatedContent.trim())) {
    loopCtx.output.setDeliverable(gatedContent.trim());
  }
}

/** Streams one provider turn and interprets it. Returns a control decision for `runLoop`. */
export async function runStreamTurnPhase(
  host: StreamTurnHost,
  tctx: TurnContext
): Promise<StreamTurnOutcome> {
  const { loopCtx } = tctx;

  assertReplyRoom(host, tctx);
  const providerOutcome = await streamProviderTurn(host, tctx);
  if (providerOutcome) return providerOutcome;

  host.transitionTurn("interpreting", "provider_finished");
  tctx.streamHandler.emitContent();
  emitFinalStreamTelemetry(host, tctx);

  const extracted = extractTurnToolCalls(host, tctx);
  const { toolCalls, finalAnswerFromTool } = settleTurnToolCalls(host, tctx, extracted.toolCalls);
  host.transitionTurn("policy", "tool_calls_resolved");

  const { content, reasoningContentForTurn } = splitTurnContent(
    host,
    extracted,
    toolCalls,
    finalAnswerFromTool
  );

  // A question the model ends its turn with is an answer, not a defect: the
  // user is right there. Discarding it and retrying toward request_user_input
  // or a "safe assumption" would turn conversational replies and follow-up
  // offers after delivered work into defects.
  const modeBeforeGates = loopCtx.activeRecoveryMode;
  const gateOutcome = await runStreamTurnGates(host, tctx, {
    toolCalls,
    content,
    reasoningContentForTurn,
    finishVisibleChatTurn: () =>
      commitVisibleChatTurn(host, loopCtx, content, reasoningContentForTurn)
  });
  if (gateOutcome.kind !== "turn_ready") return gateOutcome;
  clearTransientRecoveryAfterWellFormedTurn(loopCtx, modeBeforeGates);

  const gatedContent = gateOutcome.content;
  recordGatedOutput(tctx, gatedContent);

  return {
    kind: "turn_ready",
    toolCalls: gateOutcome.toolCalls,
    content: gatedContent,
    reasoningContent: gateOutcome.reasoningContent
  };
}
