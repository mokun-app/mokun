import { resolveReasoningOnlyRetryLimits } from "../../harness-strictness.js";
import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import { retryAfterRecovery, stopWithAnswer } from "./complete-turn.js";
import type { RecoveryEvent } from "../recovery-engine.js";
import { HARNESS_STOP_EMPTY_RESPONSES, HARNESS_STOP_SURFACE_MISS } from "../../harness-stop.js";
import { isThinkingOnlyTurn, resolveGracefulStopAnswer } from "../empty-turn-policy.js";
import { isToolInSnapshot } from "../tool-snapshot.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { partitionToolSnapshotMisses } from "../offered-surface-fidelity.js";
import { completeTurn } from "./complete-turn.js";
import { discardReason } from "../chat-draft-presentation.js";
import { verificationOptOut } from "./completion-verification.js";
import type { OrchestratorHost, StreamTurnOutcome, TurnContext } from "./types.js";
import {
  chatShortcutMustFinalize,
  retryDiscardedTurn,
  type StreamTurnGateHelpers,
  type StreamTurnGateMutableState
} from "./stream-turn-gates-shared.js";
import { handleTruncatedWrites, type TruncatedWritesHost } from "./stream-turn-gates-truncated.js";
import {
  isAttachmentDiscoveryToolName,
  tabularReadRedirectResolutionPredicate
} from "../tool-call-pre-guards-tabular-read.js";
import { rewriteInboundTurnToolCalls } from "./stream-turn-inbound-rewrite.js";
import { hasAttachmentAnalysisPass } from "../../attachment-evidence-policy.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

/** Submit budget for discarding discovery calls that conflict with a tabular attachment. */
const TABULAR_REDIRECT_RETRY_LIMIT = 2;

/**
 * Thinking-only continuations per submit, across every refund (never reset):
 * a tool refresh refunds the per-class window, so this ceiling bounds the submit.
 */
export const REASONING_ONLY_ABSOLUTE_LIMIT =
  resolveReasoningOnlyRetryLimits("local_fragile").ceiling;

function persistThinkingOnlyTurn(
  host: Pick<OrchestratorHost, "emitTurnEndedToClient" | "history">,
  reasoningForTurn: string,
  clientContent: string
): void {
  host.emitTurnEndedToClient(clientContent, reasoningForTurn, []);
  host.history.addMessage({
    role: "assistant",
    content: "",
    reasoning_content: reasoningForTurn
  });
}

type EmptyTurnHost = Parameters<typeof completeTurn>[0] &
  Parameters<typeof stopWithAnswer>[0] &
  Parameters<typeof chatShortcutMustFinalize>[0] &
  Pick<
    OrchestratorHost,
    | "discardVisibleAssistantTurn"
    | "history"
    | "loopGuard"
    | "maybeRefreshToolsForContext"
    | "narratedUnregisteredTools"
    | "recordRecovery"
    | "resetSubmitRecoveryBudget"
    | "responseMode"
  >;

type SnapshotMissHost = Parameters<typeof stopWithAnswer>[0] &
  RunControlHost &
  Pick<
    OrchestratorHost,
    | "discardVisibleAssistantTurn"
    | "loopGuard"
    | "maybeRefreshToolsForContext"
    | "recordRecovery"
    | "resolveCapabilityCall"
    | "responseMode"
  > &
  SubmitInputHost<"traceSubmitId"> &
  ToolSurfaceStateHost<"activeToolSnapshot" | "subAgentTools">;

export type QualityGateHost = EmptyTurnHost &
  SnapshotMissHost &
  TruncatedWritesHost &
  Parameters<typeof rewriteInboundTurnToolCalls>[0] &
  Pick<OrchestratorHost, "acc">;

/** Thinking-only turn: refresh a narrated-missing tool, else spend the continuation budget. */
async function resolveThinkingOnlyTurn(
  host: EmptyTurnHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState,
  helpers: StreamTurnGateHelpers,
  reasoningForTurn: string
): Promise<StreamTurnOutcome> {
  let toolRefresh: RecoveryEvent | null = null;
  // Keep long CoT intact, but every continuation still spends a finite
  // submit budget. Exhaustion is heuristic, so accept this turn into the
  // ordinary final gates instead of blocking it.
  if (
    host.responseMode === "code" &&
    host.narratedUnregisteredTools(reasoningForTurn).length > 0 &&
    (toolRefresh = await host.maybeRefreshToolsForContext(
      "narrated_missing_tool",
      reasoningForTurn
    ))
  ) {
    persistThinkingOnlyTurn(host, reasoningForTurn, "");
    helpers.setStreamRetryText(
      "reasoning-missing-tool",
      "The tool(s) you referenced are now available for this turn. Call them now instead of reasoning again.",
      { oneShot: true }
    );
    host.resetSubmitRecoveryBudget("reasoning_only");
    host.loopGuard.recordTurn(false);
    host.loopGuard.clearTrulyEmptyStreak();
    return retryAfterRecovery(toolRefresh);
  }
  const reasoningOnlyLimits = resolveReasoningOnlyRetryLimits(
    tctx.loopCtx.taskHarness.servingClass
  );
  const reasoningOnlyRecovery = host.recordRecovery(
    {
      kind: "response_repair",
      subject: "thinking-only assistant turn",
      causeCode: "reasoning_only",
      budgetKey: "reasoning_only",
      cause: "the model returned reasoning without visible text or a tool call",
      remedy: "continue with a tool call or a user-facing answer",
      scope: "submit"
    },
    reasoningOnlyLimits.window,
    { budgetKey: "reasoning_only:ceiling", limit: reasoningOnlyLimits.ceiling }
  );
  if (!reasoningOnlyRecovery.allowed) {
    host.loopGuard.recordTurn(false);
    host.loopGuard.clearTrulyEmptyStreak();
    return {
      kind: "turn_ready",
      toolCalls: state.toolCalls,
      content: state.content,
      reasoningContent: helpers.reasoningContentForTurn
    };
  }
  const preview = reasoningForTurn.trim();
  persistThinkingOnlyTurn(
    host,
    reasoningForTurn,
    host.responseMode === "code" && preview
      ? "*Thinking — Mokun is continuing this turn…*\n\n" + preview
      : ""
  );
  host.loopGuard.recordTurn(false);
  host.loopGuard.clearTrulyEmptyStreak();
  return retryAfterRecovery(reasoningOnlyRecovery);
}

/** A turn with no text, reasoning or tool call and no earlier answer to fall back on. */
function retryEmptyResponse(
  host: EmptyTurnHost,
  tctx: TurnContext,
  helpers: StreamTurnGateHelpers
): StreamTurnOutcome {
  host.loopGuard.recordTrulyEmptyTurn();
  const emptyRecovery = host.recordRecovery(
    {
      kind: "response_repair",
      subject: "empty model response",
      causeCode: "empty_response",
      budgetKey: "empty_response",
      cause: "the provider returned no text, reasoning, or tool calls",
      remedy: "retry with an explicit tool-or-visible-answer instruction",
      scope: "submit"
    },
    2
  );
  if (!emptyRecovery.allowed) {
    return stopWithAnswer(
      host,
      tctx,
      HARNESS_STOP_EMPTY_RESPONSES(host.loopGuard.getConsecutiveTrulyEmptyTurns() || 3),
      "empty_response_exhausted",
      verificationOptOut("harness_stop")
    );
  }
  // Arm only after the budget verdict: an exhausted budget must not leave a
  // stream-retry contract (and its control) behind for the fallback turn.
  host.discardVisibleAssistantTurn(discardReason("discard.empty_response"), {
    code: "empty_response"
  });
  helpers.setStreamRetryText(
    "empty-response",
    "Your response was empty. Call a tool or provide a meaningful answer.",
    { oneShot: true, answerAllowed: true }
  );
  return retryAfterRecovery(emptyRecovery);
}

/** The turn has no text and no tool call: thinking-only, graceful answer, or empty retry. */
async function resolveEmptyTurn(
  host: EmptyTurnHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState,
  helpers: StreamTurnGateHelpers
): Promise<StreamTurnOutcome> {
  const { loopCtx } = tctx;
  const reasoningForTurn = helpers.reasoningContentForTurn ?? "";
  if (isThinkingOnlyTurn(state.content, reasoningForTurn)) {
    return resolveThinkingOnlyTurn(host, tctx, state, helpers, reasoningForTurn);
  }
  const gracefulAnswer =
    resolveGracefulStopAnswer(host.history.getHistory(), loopCtx.output.totalOutput) ??
    (loopCtx.output.lastSubstantialDeliverable || undefined);
  if (gracefulAnswer) {
    if (host.responseMode === "code" || chatShortcutMustFinalize(host)) {
      return {
        kind: "turn_ready",
        toolCalls: state.toolCalls,
        content: gracefulAnswer,
        reasoningContent: reasoningForTurn
      };
    }
    return completeTurn(host, tctx, {
      content: gracefulAnswer,
      appendToOutput: !loopCtx.output.totalOutput.trim(),
      reason: "empty_response_graceful",
      verification: verificationOptOut("chat_mode_no_writes")
    });
  }
  return retryEmptyResponse(host, tctx, helpers);
}

/**
 * A current tabular attachment is authoritative even when a model calls a
 * capability-pool discovery tool that was intentionally not offered. Do not
 * turn that miss into a mid-submit schema refresh: discard only the
 * conflicting discovery calls and let any valid analysis/unrelated calls
 * continue through the normal batch path.
 */
function redirectAttachmentDiscovery(
  host: SnapshotMissHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState,
  knownMisses: string[]
): { outcome: StreamTurnOutcome | null; redirectedMisses: string[]; attachmentMisses: string[] } {
  const { loopCtx } = tctx;
  const hasPendingAttachment =
    host.responseMode === "chat" &&
    loopCtx.attachmentAnalysisPaths.some(
      (attachmentPath) =>
        !hasAttachmentAnalysisPass({
          ledger: loopCtx.evidenceLedger,
          path: attachmentPath,
          epoch: host.submitInput.traceSubmitId
        })
    );
  const attachmentDiscoveryMisses = hasPendingAttachment
    ? knownMisses.filter((name) => isAttachmentDiscoveryToolName(name))
    : [];
  const tabularRecovery =
    attachmentDiscoveryMisses.length > 0
      ? host.recordRecovery(
          {
            kind: "response_repair",
            subject: attachmentDiscoveryMisses.join(", "),
            causeCode: "tabular_read_redirect",
            budgetKey: "tabular_read_redirect",
            cause: "workspace discovery was called while a tabular attachment is authoritative",
            remedy: "call run_analysis with the exact current attachment path",
            scope: "submit"
          },
          TABULAR_REDIRECT_RETRY_LIMIT
        )
      : null;
  if (tabularRecovery?.allowed) {
    setStructuredRunControl(
      host,
      "tabular-read-redirect",
      {
        kind: "advisory",
        summary:
          "The current tabular attachment is authoritative; workspace discovery is not needed.",
        requiredNextAction: "call run_analysis with the exact current attachment path",
        allowedToolFamilies: ["run_analysis"],
        forbiddenPatterns: attachmentDiscoveryMisses,
        exitCondition: "run_analysis returns a successful result for the current attachment"
      },
      {
        oneShot: true,
        family: "recovery",
        isResolved: tabularReadRedirectResolutionPredicate(loopCtx, host.submitInput.traceSubmitId)
      }
    );
    const blocked = new Set(attachmentDiscoveryMisses);
    state.toolCalls = state.toolCalls.filter((tc) => !blocked.has(tc.function.name));
    if (state.toolCalls.length === 0) {
      return {
        outcome: retryDiscardedTurn(host, tabularRecovery, {
          audit: { code: "tabular_read_redirect" },
          silent: true
        }),
        redirectedMisses: [],
        attachmentMisses: attachmentDiscoveryMisses
      };
    }
  }
  // Redirect budget spent: stop filtering (fail open) — the discovery calls
  // are harmless and the budgeted attachment gate still owns the report.
  return {
    outcome: null,
    redirectedMisses: tabularRecovery?.allowed ? attachmentDiscoveryMisses : [],
    attachmentMisses: attachmentDiscoveryMisses
  };
}

/** Offered tools the model called but the request snapshot lacks: restore them or stop. */
async function restoreMissingTools(
  host: SnapshotMissHost,
  tctx: TurnContext,
  refreshableKnownMisses: string[]
): Promise<StreamTurnOutcome> {
  const restored = await host.maybeRefreshToolsForContext(
    "tool_failure",
    `restore offered tools: ${refreshableKnownMisses.join(", ")}`
  );
  if (restored) {
    return retryDiscardedTurn(host, restored, {
      audit: { code: "surface_miss" },
      silent: true
    });
  }
  return stopWithAnswer(
    host,
    tctx,
    HARNESS_STOP_SURFACE_MISS(refreshableKnownMisses.join(", ")),
    "surface_miss_exhausted",
    verificationOptOut("harness_stop")
  );
}

async function handleToolSnapshotMisses(
  host: SnapshotMissHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState
): Promise<StreamTurnOutcome | null> {
  // A switched-off chat builtin called by name is no miss: admission runs it as itself.
  const snapshotMissCalls = state.toolCalls.filter(
    (tc) =>
      tc.function.name &&
      !isToolInSnapshot(host.toolSurface.activeToolSnapshot, tc.function.name) &&
      host.resolveCapabilityCall?.(tc)?.call.function.name !== tc.function.name
  );
  if (snapshotMissCalls.length === 0) return null;
  const capabilityNames = new Set((host.toolSurface.subAgentTools ?? []).map((tool) => tool.name));
  const { knownMisses } = partitionToolSnapshotMisses(
    snapshotMissCalls.map((tc) => tc.function.name),
    (name) => isToolInSnapshot(host.toolSurface.activeToolSnapshot, name),
    capabilityNames
  );
  const redirect = redirectAttachmentDiscovery(host, tctx, state, knownMisses);
  if (redirect.outcome) return redirect.outcome;
  const refreshableKnownMisses = knownMisses.filter(
    (name) => !redirect.redirectedMisses.includes(name) && !redirect.attachmentMisses.includes(name)
  );
  if (refreshableKnownMisses.length > 0) {
    return restoreMissingTools(host, tctx, refreshableKnownMisses);
  }
  // True unknown names (not in the capability pool) run like any other
  // call: the executor answers each with a "not available in this request
  // snapshot" tool result, and record-results joins the `tool_failure`
  // refresh (tool_surface_missing budget).
  return null;
}

export async function handleQualityAndToolIntegrity(
  host: QualityGateHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState,
  helpers: StreamTurnGateHelpers
): Promise<StreamTurnOutcome | null> {
  state.toolCalls = rewriteInboundTurnToolCalls(host, state.toolCalls);
  // A call the output limit cut open (an in-band write booked unrepaired) is
  // not an empty or thinking-only turn: the truncated-write gate below owns it.
  if (
    state.toolCalls.length === 0 &&
    state.content.trim().length === 0 &&
    !host.acc.cutToolCall()?.function.name.trim()
  ) {
    return resolveEmptyTurn(host, tctx, state, helpers);
  }
  const missOutcome = await handleToolSnapshotMisses(host, tctx, state);
  if (missOutcome) return missOutcome;
  return handleTruncatedWrites(host, tctx, state);
}
