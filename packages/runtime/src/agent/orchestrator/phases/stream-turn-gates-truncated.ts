/**
 * Stream gates for output the limit cut (`finish_reason: "length"`). Policy and
 * model-facing copy live in the write-completion plane
 * (`write-completion-policy.ts`, `truncated-write-gate.ts`); this module only wires them into the turn.
 *
 * - `handleCutToolCall` (early, before the malformed-call gate): a call of any
 *   tool outside `WRITE_COMPLETION_TOOLS` that the cut left open never runs.
 *   Its repaired arguments are a silently narrowed input, e.g. a document
 *   without its blocks. A server runaway cut (`serverRunawayReason`) drops a
 *   cut write too: its prefix is degenerate output, not a first chunk.
 * - `handleTruncatedWrites` (after the tool-surface checks): a cut text write
 *   lands its parseable prefix as a first chunk and steers append, or retries
 *   when nothing executable streamed. A prefix that would replace existing
 *   bytes is held back and retried as read-then-replace.
 *
 * Both spend one budget per subject (`truncated_write:<path|tool>`) under one
 * submit ceiling, so alternating between them cannot loop. An exhausted budget
 * is a blocked soft-stop.
 */

import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import { historyIncludesWebCollectionExecution } from "../web-collection-policy.js";
import { setStructuredRunControl } from "../run-controls.js";
import { buildOrchestratorArtifactRecoveryOptions } from "../orchestrator-facade-helpers.js";
import {
  isWriteCompletionCall,
  MAX_TRUNCATED_WRITE_RETRIES,
  writeCompletionToolName
} from "../../turn/write/write-completion-policy.js";
import { buildCutToolCallRecovery } from "../../turn/tool-call/cut-tool-call-recovery.js";
import {
  buildWriteCompletionRecoveryMode,
  writeCompletionDiscardReason
} from "../../turn/write/write-completion-recovery.js";
import {
  extractWritePathLenient,
  resolveTruncatedWriteGate,
  writePathExistsOnDisk
} from "../../turn/write/truncated-write-gate.js";
import { renderHarnessNote } from "../../../display-catalog/harness-stop.js";
import { isSubstantialAssistantAnswer } from "../empty-turn-policy.js";
import { buildCutAnswerRecoveryMode } from "../../policy/recovery/recovery-mode-stream-builders.js";
import { appendRunOutput, retryAfterRecovery } from "./complete-turn.js";
import { discardReason } from "../../turn/run/discard-reason.js";
import { keepVisibleAnswerAndContinue } from "./finalize-turn-discard.js";
import type { OrchestratorHost, StreamTurnOutcome, TurnContext } from "./types.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import {
  retryDiscardedTurn,
  stopAfterExhaustedStreamRecovery,
  type StreamStopHost,
  type StreamTurnGateHelpers,
  type StreamTurnGateMutableState
} from "./stream-turn-gates-shared.js";
import type { RunControlHost } from "../run-controls.js";
import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";

/** Truncated-write retries per submit across every path (the per-path key is fresh per path). @provenance derived */
export const TRUNCATED_WRITE_ABSOLUTE_LIMIT = MAX_TRUNCATED_WRITE_RETRIES * 3;

const TRUNCATED_OUTPUT_CEILING = {
  budgetKey: "truncated_write:ceiling",
  limit: TRUNCATED_WRITE_ABSOLUTE_LIMIT
} as const;

/**
 * Continuations of one text answer the output limit cut, per submit. Each one
 * is a full completion, so this bounds a runaway answer, not a normal long one.
 * @provenance cap
 */
export const MAX_CUT_ANSWER_CONTINUATIONS = 3;

/** The offered schema of `name` this request (the dialect path sends no `tools`). */
function offeredParameters(
  host: ToolSurfaceStateHost<"activeToolSnapshot">,
  tctx: Pick<TurnContext, "toolSpecs">,
  name: string
): unknown {
  const specs = host.toolSurface.activeToolSnapshot?.toolSpecs ?? tctx.toolSpecs ?? [];
  return specs.find((spec) => spec.function.name === name)?.function.parameters;
}

export type CutToolCallHost = StreamStopHost &
  RunControlHost &
  Pick<OrchestratorHost, "acc" | "discardVisibleAssistantTurn" | "loopGuard" | "recordRecovery"> &
  ToolSurfaceStateHost<"activeToolSnapshot"> &
  SubmitCountersHost<"armRepetitionSampling">;

export function handleCutToolCall(
  host: CutToolCallHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState
): StreamTurnOutcome | null {
  const cut = host.acc.cutToolCall();
  if (!cut) return null;
  const toolName = cut.function.name.trim();
  const runaway = host.acc.serverRunaway;
  // Unnamed fragments carry no attempt; cut text writes keep their first chunk.
  if (!toolName || (isWriteCompletionCall(cut) && runaway === undefined)) return null;
  const recovery = buildCutToolCallRecovery({
    toolName,
    path: extractWritePathLenient(cut.function.arguments),
    parameters: offeredParameters(host, tctx, toolName),
    outputTokens: tctx.lastProviderUsage?.completionTokens,
    outputLimit: tctx.completionMaxTokens,
    runaway
  });
  const decision = host.recordRecovery(
    {
      kind: "response_repair",
      subject: recovery.subject,
      causeCode: "truncated_tool_call",
      budgetKey: `truncated_write:${recovery.subject}`,
      cause:
        runaway === undefined
          ? `the output limit cut the ${toolName} call before its arguments were complete`
          : `the server's runaway guard cut the ${toolName} call: ${runaway}`,
      remedy: "do not run the cut call; re-ask for it in parts or with shorter arguments",
      scope: "submit"
    },
    MAX_TRUNCATED_WRITE_RETRIES,
    TRUNCATED_OUTPUT_CEILING
  );
  if (!decision.allowed) {
    host.discardVisibleAssistantTurn(undefined, { code: "truncated_tool_call" });
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "cutoff_calls", tool: toolName });
  }
  setStructuredRunControl(
    host,
    "truncated-write",
    { kind: "recovery-mode", mode: recovery.mode, evidence: recovery.evidence },
    { oneShot: true }
  );
  state.toolCalls = state.toolCalls.filter((tc) => tc.id !== cut.id);
  // A runaway is degenerate output: the next request samples like a repetition retry.
  if (runaway !== undefined) host.submitCounters.armRepetitionSampling();
  // Complete calls of the same batch still run; the notice reaches the next request.
  if (state.toolCalls.length > 0) return null;
  return retryDiscardedTurn(host, decision, {
    reason: discardReason("discard.cut_call", { tool: toolName }),
    audit: { code: "truncated_tool_call" }
  });
}

export type TruncatedWritesHost = StreamStopHost &
  RunControlHost &
  Pick<
    OrchestratorHost,
    | "acc"
    | "discardVisibleAssistantTurn"
    | "loopGuard"
    | "recordRecovery"
    | "registry"
    | "workspaceRoot"
  > &
  OwnerCallbacksHost<"getSkillWorkspacePolicy">;

function decideTruncatedWrite(
  host: TruncatedWritesHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState
): ReturnType<typeof resolveTruncatedWriteGate> {
  const { loopCtx } = tctx;
  const rawWrites = host.acc.toolCalls.filter(isWriteCompletionCall);
  const validWrites = state.toolCalls.filter(isWriteCompletionCall);
  const usesArtifactTool = [...rawWrites, ...validWrites].some((tc) =>
    ["create_artifact", "update_artifact"].includes(writeCompletionToolName(tc))
  );
  const truncatedPaths = [...rawWrites, ...validWrites].map(
    (tc) => extractWritePathLenient(tc.function.arguments) ?? ""
  );
  const targetsDataFile = truncatedPaths.some((p) => /\.(?:json|jsonl|ndjson|csv|tsv)$/i.test(p));
  const hasDataSourceOnDisk =
    host.registry.has("run_analysis") &&
    (targetsDataFile || historyIncludesWebCollectionExecution(host.history.getHistory()));
  return resolveTruncatedWriteGate({
    validToolCalls: state.toolCalls,
    rawToolCalls: host.acc.toolCalls,
    pathExists: (relative) => writePathExistsOnDisk(host.workspaceRoot, relative),
    sessionHasFile: (relative) => loopCtx.filesModifiedThisSession.has(relative),
    usesArtifactTool,
    hasDataAnalysisPath: hasDataSourceOnDisk && !usesArtifactTool,
    ...(usesArtifactTool
      ? {
          artifactRecovery: buildOrchestratorArtifactRecoveryOptions(
            host.owner.getSkillWorkspacePolicy
          )
        }
      : {})
  });
}

export function handleTruncatedWrites(
  host: TruncatedWritesHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState
): StreamTurnOutcome | null {
  if (!host.acc.isTruncated) return null;
  const decision = decideTruncatedWrite(host, tctx, state);
  if (decision.action === "execute") {
    state.toolCalls = decision.toolCallsToKeep;
    if (decision.steer) {
      setStructuredRunControl(
        host,
        "truncated-write",
        {
          kind: "recovery-mode",
          mode: buildWriteCompletionRecoveryMode(decision.strategy)
        },
        { oneShot: true }
      );
    }
  } else if (decision.action === "retry") {
    const subject = decision.strategy.path ?? decision.strategy.toolName ?? "write";
    const truncatedRecovery = host.recordRecovery(
      {
        kind: "response_repair",
        subject,
        causeCode: "truncated_write",
        budgetKey: `truncated_write:${subject}`,
        cause: "write tool call hit the token limit with args that could not execute",
        remedy: "chunk via create/append; do not re-emit the same oversized payload",
        scope: "submit"
      },
      MAX_TRUNCATED_WRITE_RETRIES,
      TRUNCATED_OUTPUT_CEILING
    );
    if (!truncatedRecovery.allowed) {
      return stopAfterExhaustedStreamRecovery(host, tctx, {
        cause: "truncated_writes",
        ...(decision.strategy.path ? { path: decision.strategy.path } : {})
      });
    }
    setStructuredRunControl(
      host,
      "truncated-write",
      {
        kind: "recovery-mode",
        mode: buildWriteCompletionRecoveryMode(decision.strategy)
      },
      { oneShot: true }
    );
    state.toolCalls = state.toolCalls.filter((tc) => !isWriteCompletionCall(tc));
    if (state.toolCalls.length === 0) {
      return retryDiscardedTurn(host, truncatedRecovery, {
        reason: writeCompletionDiscardReason(decision.strategy),
        audit: { code: "truncated_write" }
      });
    }
  }
  return null;
}

export type CutAnswerHost = Pick<
  OrchestratorHost,
  "acc" | "emitTurnEndedToClient" | "history" | "loopGuard" | "recordRecovery" | "responseMode"
>;

/**
 * A text-only answer the output limit cut (`finish_reason: "length"`, not a
 * server runaway). The words the user already watched stay: they are committed
 * as an intermediate message and kept in history, and the retry is told to
 * continue below them. A spent budget delivers the text with a note that it
 * ends short, so a cut never reads as a finished answer.
 */
export function handleCutAnswer(
  host: CutAnswerHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState,
  helpers: StreamTurnGateHelpers
): StreamTurnOutcome | null {
  const { acc } = host;
  const text = state.content.trim();
  if (!acc.isTruncated || acc.serverRunaway !== undefined || !text) return null;
  if (state.toolCalls.length > 0 || acc.toolCalls.length > 0) return null;
  const { loopCtx } = tctx;
  const recovery = host.recordRecovery(
    {
      kind: "response_repair",
      subject: "text answer cut at the output limit",
      causeCode: "truncated_answer",
      budgetKey: "truncated_answer",
      cause: "the answer text hit the token limit before it was complete",
      remedy: "continue the text where it stopped without repeating it",
      scope: "submit"
    },
    MAX_CUT_ANSWER_CONTINUATIONS
  );
  if (!recovery.allowed) {
    const note = { code: "answer_cut_off" } as const;
    loopCtx.deliveryNotes.push(note);
    state.content = `${state.content.trimEnd()}\n\n${renderHarnessNote(note)}`;
    return null;
  }
  host.history.dropTrailingNoThinkAnchor();
  host.history.addMessage({
    role: "assistant",
    content: state.content,
    ...(helpers.reasoningContentForTurn
      ? { reasoning_content: helpers.reasoningContentForTurn }
      : {})
  });
  loopCtx.output.setAwaitingClientCommit(true);
  keepVisibleAnswerAndContinue(
    host,
    tctx,
    { text, reasoningContent: helpers.reasoningContentForTurn },
    undefined
  );
  appendRunOutput(loopCtx, text);
  if (isSubstantialAssistantAnswer(text)) loopCtx.output.setDeliverable(text);
  helpers.setRecoveryControl(
    "truncated-answer",
    buildCutAnswerRecoveryMode({ toolCallAllowed: host.responseMode === "code" }),
    { oneShot: true }
  );
  host.loopGuard.recordTurn(false);
  return retryAfterRecovery(recovery);
}
