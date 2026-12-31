/**
 * What a sub-agent run does after a turn: settle a turn without a tool call,
 * and the consecutive-failure and read-only-exploration guards.
 */

import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { StreamAccumulator } from "../dialect/stream-accumulator.js";
import {
  spendRecovery,
  type RecoveryIncident,
  type RunRecovery
} from "../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS, subAgentRefundKeys, withLimit } from "../turn/run/recovery-budgets.js";
import { resolveReasoningOnlyRetryLimits } from "../policy/harness-strictness.js";
import {
  buildAllFailedNudge,
  buildConsecutiveFailureSummary,
  buildEmptyResponseNudge,
  buildExploreOnlyNudge,
  buildMalformedToolJsonNudge,
  buildNarratedImplementationNudge,
  isSubAgentActingCall
} from "./sub-agent-loop-guards.js";
import {
  allToolCallsRefused,
  allToolResultsFailed,
  ranSuccessfully
} from "./sub-agent-write-tracking.js";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import type { SubAgentSession } from "./sub-agent-executor.js";
import type { SubAgentAbortBudget } from "./types.js";
import type { SubAgentRunProgress, SubAgentRunSetup } from "./sub-agent-executor-turns.js";

export type TurnStep = "continue" | "break";

/** Ends the run on a spent budget: the marker the model reads, the field the parent reads. */
export function abortRun(
  progress: SubAgentRunProgress,
  budget: SubAgentAbortBudget,
  after: string
): "break" {
  const marker = `[sub-agent aborted after ${after}]`;
  progress.output += `\n${marker}`;
  progress.stopMarker = marker;
  progress.stoppedBy = budget;
  return "break";
}

/** A spent malformed-call budget, from either of its two sources. */
export function abortOnMalformedCalls(progress: SubAgentRunProgress): "break" {
  return abortRun(progress, "subAgentMalformedCall", "repeated malformed tool calls");
}

const REASONING_ONLY: RecoveryIncident = {
  kind: "response_repair",
  subject: "thinking-only sub-agent turn",
  causeCode: "reasoning_only",
  cause: "the model returned reasoning without visible text or a tool call",
  remedy: "continue with a tool call or a report"
};

const NARRATED_PLAN: RecoveryIncident = {
  kind: "response_repair",
  subject: "narrated sub-agent implementation",
  causeCode: "text_only_tool_plan",
  cause: "a fresh sub-agent described the work instead of doing it",
  remedy: "call the write tools"
};

const EMPTY_RESPONSE: RecoveryIncident = {
  kind: "response_repair",
  subject: "empty sub-agent response",
  causeCode: "empty_response",
  cause: "the provider returned no text, reasoning, or tool calls",
  remedy: "resume with the next tool call or a brief error summary"
};

const CUT_BEFORE_OUTPUT: RecoveryIncident = {
  ...EMPTY_RESPONSE,
  causeCode: "output_limit_before_output",
  cause: "the output limit ended the turn before any text or tool call",
  remedy: "act in smaller steps"
};

interface ToolFreeTurnRun {
  progress: SubAgentRunProgress;
  recovery: RunRecovery;
  resumedSession: boolean;
}

/**
 * Thinking without text: the same class as in the parent loop, where long CoT
 * is not a repair. The reasoning is kept and the run continues, within the
 * parent loop's consecutive limit.
 */
function continueReasoningOnlyTurn(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  acc: StreamAccumulator,
  run: ToolFreeTurnRun
): TurnStep {
  const { window } = resolveReasoningOnlyRetryLimits(setup.servingClass);
  const budget = withLimit(RECOVERY_BUDGETS.subAgentReasoningOnly, window);
  if (!spendRecovery(run.recovery, budget, REASONING_ONLY).allowed) {
    return abortRun(run.progress, "subAgentReasoningOnly", "repeated reasoning-only turns");
  }
  const continuation = acc.takeContinuation();
  session.messages.push({
    role: "assistant" as const,
    content: "",
    reasoning_content: acc.reasoningContent,
    ...(continuation ? { continuation } : {})
  });
  return "continue";
}

/**
 * A general sub-agent that answers with prose on its first turns of a fresh
 * spawn has "described" the work instead of doing it. Explore agents answer in
 * text by design, and a resumed agent may simply reply to the main agent's
 * question.
 */
function isNarratedImplementation(
  session: SubAgentSession,
  content: string,
  run: ToolFreeTurnRun
): boolean {
  const hasStructuredSubAgentResult =
    /```sub_agent_result\b|["']status["']\s*:\s*["'](?:completed|failed|partial)["']/i.test(
      content
    );
  const freshSpawn = !run.resumedSession && !session.messages.some((m) => m.role === "tool");
  return (
    session.state.type === "general" &&
    freshSpawn &&
    run.progress.turnCount <= RECOVERY_BUDGETS.subAgentNarratedPlan.limit &&
    latinEquivalentLength(content.trim()) > 30 &&
    !hasStructuredSubAgentResult
  );
}

/**
 * An empty response is re-asked; repeated emptiness ends the run. A provider
 * that hides its thinking returns nothing when the output limit falls inside it:
 * that turn is named as cut, so the retry and the parent know what to change.
 */
function retryEmptyTurn(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  cut: boolean,
  run: ToolFreeTurnRun
): TurnStep {
  const budget = RECOVERY_BUDGETS.subAgentEmptyResponse;
  if (spendRecovery(run.recovery, budget, cut ? CUT_BEFORE_OUTPUT : EMPTY_RESPONSE).allowed) {
    session.messages.push(buildEmptyResponseNudge(setup.servingClass, cut));
    return "continue";
  }
  return abortRun(
    run.progress,
    "subAgentEmptyResponse",
    cut ? "repeated turns cut at the output limit before any output" : "repeated empty responses"
  );
}

/** Calls whose arguments could not be repaired: re-asked within the run's malformed-call budget. */
function retryMalformedCall(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  acc: StreamAccumulator,
  run: ToolFreeTurnRun
): TurnStep {
  const failedNames = acc.toolCalls
    .map((tc) => tc.function.name)
    .filter(Boolean)
    .join(", ");
  const budget = RECOVERY_BUDGETS.subAgentMalformedCall;
  const decision = spendRecovery(run.recovery, budget, {
    kind: "response_repair",
    subject: failedNames || "model output",
    causeCode: "malformed_tool_json",
    cause: "model-emitted tool arguments could not be repaired as JSON",
    remedy: "call the tool again with valid arguments"
  });
  if (!decision.allowed) return abortOnMalformedCalls(run.progress);
  session.messages.push(buildMalformedToolJsonNudge(failedNames, setup.servingClass));
  return "continue";
}

/** A turn without a tool call: nudge and re-ask, abort on repeated emptiness, or take the final answer. */
export function settleToolCallFreeTurn(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  acc: StreamAccumulator,
  content: string,
  run: ToolFreeTurnRun
): TurnStep {
  const { progress } = run;
  const { servingClass } = setup;
  const messages = session.messages;
  // As in the main loop's gate order: a turn that attempted a call is not a
  // thinking-only turn, however much it reasoned.
  if (acc.toolCalls.length > 0) return retryMalformedCall(session, setup, acc, run);

  if (content.trim().length === 0 && acc.reasoningContent.trim().length > 0) {
    return continueReasoningOnlyTurn(session, setup, acc, run);
  }

  if (
    isNarratedImplementation(session, content, run) &&
    spendRecovery(run.recovery, RECOVERY_BUDGETS.subAgentNarratedPlan, NARRATED_PLAN).allowed
  ) {
    // The narrated prose is not fed back: the retry must act, not re-read a plan.
    messages.push(buildNarratedImplementationNudge(servingClass));
    return "continue"; // Force another turn with the correction in context
  }

  if (content.trim().length === 0) {
    return retryEmptyTurn(session, setup, acc.isTruncated, run);
  }
  // Final answer — natural completion. It stays in the conversation so
  // a later message from the main agent resumes from it.
  messages.push({ role: "assistant", content });
  // A message queued while this answer streamed was acknowledged as
  // "read at its next turn": give it that turn instead of dropping it.
  if (session.inbox.length > 0) return "continue";
  progress.finalMessage = content.trim();
  progress.completedNaturally = true;
  return "break";
}

/**
 * A batch of which no call ran (`allToolCallsRefused`) and whose results do not
 * all read as failures spends the main loop's refused-batch budget; one that
 * does read so is the failure guard's.
 */
function applyRefusedBatchGuard(
  recovery: RunRecovery,
  progress: SubAgentRunProgress
): TurnStep | "proceed" {
  const refused = spendRecovery(recovery, RECOVERY_BUDGETS.refusedBatch, {
    kind: "loop_recovery",
    subject: "wholly refused sub-agent turn",
    causeCode: "pre_guard_rejected_batch",
    cause: "every tool call of the turn was refused",
    remedy: "report what should change instead"
  });
  if (refused.allowed) return "proceed";
  return abortRun(progress, "refusedBatch", "repeated refused tool calls");
}

/**
 * Tool-failure loop guard: a turn in which no call succeeded — each one failed
 * or was refused — is a failure, and only a turn with a success gives the
 * budget back. Abort early with a clear error summary rather than letting the
 * sub-agent spiral through every possible tool.
 */
export function applyFailureGuard(
  messages: ProviderMessage[],
  toolResults: ProviderMessage[],
  recovery: RunRecovery,
  setup: SubAgentRunSetup,
  progress: SubAgentRunProgress
): TurnStep | "proceed" {
  if (ranSuccessfully(toolResults)) {
    recovery.giveBack(subAgentRefundKeys("executedBatch"));
    return "proceed";
  }
  if (allToolCallsRefused(toolResults) && !allToolResultsFailed(toolResults)) {
    return applyRefusedBatchGuard(recovery, progress);
  }
  const failed = spendRecovery(recovery, RECOVERY_BUDGETS.subAgentFailedTurns, {
    kind: "loop_recovery",
    subject: "all-failed sub-agent turn",
    causeCode: "all_tools_failed",
    cause: "no tool call of the turn succeeded",
    remedy: "diagnose the error and try a different strategy"
  });
  if (!failed.allowed) {
    return abortRun(
      progress,
      "subAgentFailedTurns",
      `${failed.attempt} consecutive tool failures:\n${buildConsecutiveFailureSummary(toolResults)}`
    );
  }
  messages.push(buildAllFailedNudge(failed.attempt, failed.limit + 1, setup.servingClass));
  return "proceed";
}

/**
 * Exploration guard: a turn of a general sub-agent whose calls only read spends
 * the explore budget; from its limit on, a nudge tells the sub-agent to stop
 * gathering and act. An acting call gives the budget back.
 */
export function applyExploreGuard(
  session: SubAgentSession,
  toolCalls: ProviderToolCall[],
  recovery: RunRecovery,
  setup: SubAgentRunSetup
): void {
  if (session.state.type !== "general") return;
  if (toolCalls.some((tc) => isSubAgentActingCall(tc))) {
    recovery.giveBack(subAgentRefundKeys("actingTurn"));
    return;
  }
  const budget = withLimit(RECOVERY_BUDGETS.subAgentExploreOnly, setup.maxExploreTurns);
  const quiet = spendRecovery(recovery, budget, {
    kind: "loop_recovery",
    subject: "read-only sub-agent turn",
    causeCode: "explore_only",
    cause: "the turn only read",
    remedy: "change the workspace"
  });
  if (quiet.attempt >= quiet.limit) {
    session.messages.push(buildExploreOnlyNudge(quiet.attempt, setup.servingClass));
  }
}
