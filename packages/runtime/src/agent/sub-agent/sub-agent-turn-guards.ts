/**
 * What a sub-agent run does after a turn: settle a turn without a tool call,
 * and the consecutive-failure and read-only-exploration guards.
 */

import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { StreamAccumulator } from "../dialect/stream-accumulator.js";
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
import { allToolResultsFailed } from "./sub-agent-write-tracking.js";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import type { SubAgentSession } from "./sub-agent-executor.js";
import type { SubAgentRunProgress, SubAgentRunSetup } from "./sub-agent-executor-turns.js";

export interface TurnCounters {
  exploreOnlyTurns: number;
  consecutiveFailureTurns: number;
  emptyResponseTurns: number;
  reasoningOnlyTurns: number;
  rejectedOutputRetries: number;
}

export type TurnStep = "continue" | "break";

/** A turn without a tool call: nudge and re-ask, abort on repeated emptiness, or take the final answer. */
export function settleToolCallFreeTurn(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  acc: StreamAccumulator,
  content: string,
  run: { progress: SubAgentRunProgress; counters: TurnCounters; resumedSession: boolean }
): TurnStep {
  const { progress, counters } = run;
  const { servingClass } = setup;
  const messages = session.messages;
  if (content.trim().length === 0 && acc.reasoningContent.trim().length > 0) {
    // Same class as the parent loop: long CoT is not a repair. Persist
    // reasoning and continue, within the parent loop's consecutive limit.
    counters.reasoningOnlyTurns++;
    if (counters.reasoningOnlyTurns > resolveReasoningOnlyRetryLimits(servingClass).window) {
      progress.output += "\n[sub-agent aborted after repeated reasoning-only turns]";
      return "break";
    }
    const continuation = acc.takeContinuation();
    messages.push({
      role: "assistant" as const,
      content: "",
      reasoning_content: acc.reasoningContent,
      ...(continuation ? { continuation } : {})
    });
    return "continue";
  }

  if (acc.toolCalls.length > 0) {
    const failedNames = acc.toolCalls
      .map((tc) => tc.function.name)
      .filter(Boolean)
      .join(", ");
    messages.push(buildMalformedToolJsonNudge(failedNames, servingClass));
    return "continue";
  }

  // A general sub-agent that answers with prose on its first turn of a
  // fresh spawn has "described" the work instead of doing it. Explore
  // agents answer in text by design, and a resumed agent may simply
  // reply to the main agent's question.
  const hasStructuredSubAgentResult =
    /```sub_agent_result\b|["']status["']\s*:\s*["'](?:completed|failed|partial)["']/i.test(
      content
    );
  const freshSpawn = !run.resumedSession && !messages.some((m) => m.role === "tool");
  if (
    session.state.type === "general" &&
    freshSpawn &&
    progress.turnCount <= 2 &&
    latinEquivalentLength(content.trim()) > 30 &&
    !hasStructuredSubAgentResult
  ) {
    // The narrated prose is not fed back: the retry must act, not re-read a plan.
    messages.push(buildNarratedImplementationNudge(servingClass));
    return "continue"; // Force another turn with the correction in context
  }

  if (content.trim().length === 0) {
    counters.emptyResponseTurns++;
    if (counters.emptyResponseTurns <= 2) {
      messages.push(buildEmptyResponseNudge(servingClass));
      return "continue";
    }
    progress.output += "\n[sub-agent aborted after repeated empty responses]";
    return "break";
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
 * Tool-failure loop guard: if ALL tool calls this turn returned errors, count
 * the turn as a failure. Abort early with a clear error summary rather than
 * letting the sub-agent spiral through every possible tool.
 */
export function applyFailureGuard(
  messages: ProviderMessage[],
  toolResults: ProviderMessage[],
  counters: TurnCounters,
  setup: SubAgentRunSetup,
  progress: SubAgentRunProgress
): TurnStep | "proceed" {
  const MAX_CONSECUTIVE_FAILURES = 3;
  if (allToolResultsFailed(toolResults)) {
    counters.consecutiveFailureTurns++;
    if (counters.consecutiveFailureTurns >= MAX_CONSECUTIVE_FAILURES) {
      progress.output += `\n[sub-agent aborted after ${counters.consecutiveFailureTurns} consecutive tool failures:\n${buildConsecutiveFailureSummary(toolResults)}]`;
      return "break";
    }
    messages.push(
      buildAllFailedNudge(
        counters.consecutiveFailureTurns,
        MAX_CONSECUTIVE_FAILURES,
        setup.servingClass
      )
    );
  } else {
    counters.consecutiveFailureTurns = 0;
  }
  return "proceed";
}

/**
 * Exploration guard: if every tool call this turn was read-only (no writes),
 * increment the counter. After the explore budget of consecutive read-only
 * turns, inject a nudge so the general sub-agent stops gathering and acts.
 * Reset the counter whenever a write tool is used.
 */
export function applyExploreGuard(
  session: SubAgentSession,
  toolCalls: ProviderToolCall[],
  counters: TurnCounters,
  setup: SubAgentRunSetup
): void {
  if (session.state.type !== "general") return;
  const anyWrite = toolCalls.some((tc) => isSubAgentActingCall(tc));
  if (anyWrite) {
    counters.exploreOnlyTurns = 0;
  } else {
    counters.exploreOnlyTurns++;
    if (counters.exploreOnlyTurns >= setup.maxExploreTurns) {
      session.messages.push(buildExploreOnlyNudge(counters.exploreOnlyTurns, setup.servingClass));
    }
  }
}
