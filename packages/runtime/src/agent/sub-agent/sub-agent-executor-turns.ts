import type {
  ProviderMessage,
  ProviderToolCall,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import type { resolveServingModelRuntimeProfile } from "../../models/model-runtime-profile.js";
import { getTokenEstimateCalibration } from "../../models/token-calibration.js";
import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { countTokens } from "../../utils/tokenizer.js";
import type { StreamAccumulator } from "../dialect/stream-accumulator.js";
import { executeToolCallsWithScheduler } from "../orchestrator/tool-executor.js";
import {
  resolveTruncatedWriteGate,
  writePathExistsOnDisk
} from "../orchestrator/truncated-write-gate.js";
import type { ProviderUsageReport } from "../orchestrator/usage-ledger.js";
import type { ServingClass } from "../task-harness/task-harness-types.js";
import { resolveReasoningOnlyRetryLimits } from "../policy/harness-strictness.js";
import { formatParentMessage, pruneSubAgentMessages } from "./sub-agent-executor-helpers.js";
import { resolveTurnToolCalls, streamSubAgentTurn } from "./sub-agent-executor-stream.js";
import {
  buildAllFailedNudge,
  buildConsecutiveFailureSummary,
  buildEmptyResponseNudge,
  buildExploreOnlyNudge,
  buildMalformedToolJsonNudge,
  buildNarratedImplementationNudge,
  buildTurnBudgetSpentNudge,
  buildTruncatedWriteRecoveryMessage,
  dropCutToolCall,
  isSubAgentActingCall
} from "./sub-agent-loop-guards.js";
import {
  executeSubAgentToolCall,
  type SubAgentAirlockProfile
} from "./sub-agent-tool-call-runner.js";
import {
  allToolResultsFailed,
  buildWriteLedgerMessage,
  collectSuccessfulWrites
} from "./sub-agent-write-tracking.js";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import type { SubAgentEventHandler } from "./types.js";
import type { SubAgentSession } from "./sub-agent-executor.js";

/** Per-run values resolved once before the turn loop. */
export interface SubAgentRunSetup {
  selectedModel: string;
  modelProfile: ReturnType<typeof resolveServingModelRuntimeProfile>;
  /** Airlock settings the parent derives from the same profile and transport. */
  airlockProfile: SubAgentAirlockProfile;
  enableThinking: boolean;
  /** The parent session's level, sent only with the thinking state it names. */
  reasoningEffort: import("../thinking-mode-config.js").ReasoningEffortWire | undefined;
  requestTools: ProviderToolDefinition[] | undefined;
  useStructuredToolMode: boolean;
  toolSpecTokens: number;
  maxTurns: number;
  maxOutput: number;
  compactTokens: number;
  servingClass: ServingClass;
  maxExploreTurns: number;
  rejectedOutputRetryLimit: number;
}

/** What the turn loop has produced so far; read by the run's catch block too. */
export interface SubAgentRunProgress {
  output: string;
  finalMessage: string;
  turnCount: number;
  /** True when the loop exited with a final answer (not abort / max-turns). */
  completedNaturally: boolean;
}

interface TurnCounters {
  exploreOnlyTurns: number;
  consecutiveFailureTurns: number;
  emptyResponseTurns: number;
  reasoningOnlyTurns: number;
  rejectedOutputRetries: number;
}

type TurnStep = "continue" | "break";

/** Runs turns until a final answer, an abort, the turn budget, or a loop guard stops the run. */
export async function driveSubAgentTurns(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  progress: SubAgentRunProgress,
  writtenThisRun: Set<string>,
  resumedSession: boolean,
  onEvent?: SubAgentEventHandler
): Promise<void> {
  const { config } = session;
  const counters: TurnCounters = {
    exploreOnlyTurns: 0,
    consecutiveFailureTurns: 0,
    emptyResponseTurns: 0,
    reasoningOnlyTurns: 0,
    rejectedOutputRetries: 0
  };

  let stoppedByGuard = false;
  while (progress.turnCount < setup.maxTurns && !config.abortSignal?.aborted) {
    progress.turnCount++;
    enqueueInbox(session);
    compactHistory(session, setup);
    const messages = session.messages;

    const streamed = await streamSubAgentTurn(config, setup, messages, counters, onEvent);
    if (streamed === "retry") continue;
    const { acc, turnUsage } = streamed;

    const resolved = resolveTurnToolCalls(acc, messages, setup, progress.turnCount);
    const { content, assistantReasoningContent } = resolved;
    let toolCalls = resolved.toolCalls;
    reportTurn(toolCalls, content, turnUsage, progress, setup, onEvent);

    // A call the output limit cut open never runs (main loop: `handleCutToolCall`);
    // the notice follows this turn's tool results, or replaces the turn.
    const cutCall = dropCutToolCall(
      acc,
      toolCalls,
      setup.requestTools,
      turnUsage,
      setup.servingClass
    );
    toolCalls = cutCall.toolCalls;
    if (cutCall.notice && toolCalls.length === 0) {
      messages.push(cutCall.notice);
      continue;
    }

    if (acc.isTruncated) {
      const gated = applyTruncatedWriteGate(session, setup, acc, toolCalls);
      if (gated === "retry") continue;
      toolCalls = gated;
    }

    if (toolCalls.length === 0) {
      const step = settleToolCallFreeTurn(session, setup, acc, content, {
        progress,
        counters,
        resumedSession
      });
      if (step === "break") {
        stoppedByGuard = true;
        break;
      }
      continue;
    }
    counters.emptyResponseTurns = 0;
    counters.reasoningOnlyTurns = 0;

    const assistantContinuation = acc.takeContinuation();
    messages.push({
      role: "assistant",
      tool_calls: toolCalls,
      ...(assistantReasoningContent ? { reasoning_content: assistantReasoningContent } : {}),
      ...(assistantContinuation ? { continuation: assistantContinuation } : {})
    });

    const toolResults = await executeToolBatch(session, setup.airlockProfile, toolCalls, onEvent);
    messages.push(...toolResults);
    if (cutCall.notice) messages.push(cutCall.notice);

    bookToolResults(session, toolCalls, toolResults, writtenThisRun);
    if (applyFailureGuard(messages, toolResults, counters, setup, progress) === "break") {
      stoppedByGuard = true;
      break;
    }
    applyExploreGuard(session, toolCalls, counters, setup);
  }

  const budgetSpent =
    !stoppedByGuard &&
    !progress.completedNaturally &&
    !config.abortSignal?.aborted &&
    progress.turnCount >= setup.maxTurns;
  if (budgetSpent) await runReportTurn(session, setup, progress, counters, onEvent);
}

/**
 * One tool-less turn after the budget ran out, so the work already read comes
 * back as a report instead of a first sentence. A failed or empty turn leaves
 * the run as it was; the max-turn marker still classifies it partial.
 */
async function runReportTurn(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  progress: SubAgentRunProgress,
  counters: TurnCounters,
  onEvent?: SubAgentEventHandler
): Promise<void> {
  const { config } = session;
  const reportSetup: SubAgentRunSetup = {
    ...setup,
    requestTools: undefined,
    useStructuredToolMode: false
  };
  const rollback = session.messages.length;
  session.messages.push(buildTurnBudgetSpentNudge(setup.maxTurns, setup.servingClass));
  try {
    const streamed = await streamSubAgentTurn(
      config,
      reportSetup,
      session.messages,
      counters,
      onEvent
    );
    if (streamed !== "retry") {
      const resolved = resolveTurnToolCalls(
        streamed.acc,
        session.messages,
        reportSetup,
        progress.turnCount
      );
      const report = resolved.content.trim();
      if (resolved.toolCalls.length === 0 && report.length > 0) {
        reportTurn([], report, streamed.turnUsage, progress, setup, onEvent);
        session.messages.push({ role: "assistant", content: report });
        return;
      }
    }
  } catch (error) {
    if (config.abortSignal?.aborted) throw error;
    noteSuppressedError("sub-agent.report-turn", error, "best-effort");
  }
  session.messages.length = rollback;
}

/** Turn boundary: every tool result of the last batch is paired, so a queued main-agent message can enter as the next user turn. */
function enqueueInbox(session: SubAgentSession): void {
  for (const message of session.inbox.splice(0)) {
    session.messages.push({ role: "user", content: formatParentMessage(message) });
  }
}

/** Keeps sub-agent requests under the parent/user budget; tool schemas count because local providers reject the whole request. */
function compactHistory(session: SubAgentSession, setup: SubAgentRunSetup): void {
  const KEEP_INITIAL_SUB = 4;
  // Keep more recent turns so compaction doesn't destroy read results
  // that the model still needs as reference while writing.
  const KEEP_RECENT_SUB_TURNS = 8;
  const historyTokens = Math.round(
    session.messages.reduce(
      (sum, m) => sum + countTokens(`${m.role}\n${messageContentText(m.content)}`),
      setup.toolSpecTokens
    ) * getTokenEstimateCalibration(setup.selectedModel)
  );
  if (
    historyTokens > setup.compactTokens &&
    session.messages.filter((m) => m.role === "user" || m.role === "assistant").length >
      KEEP_INITIAL_SUB + KEEP_RECENT_SUB_TURNS + 2
  ) {
    session.messages = pruneSubAgentMessages(
      session.messages,
      KEEP_INITIAL_SUB,
      KEEP_RECENT_SUB_TURNS
    );
  }
}

function reportTurn(
  toolCalls: ProviderToolCall[],
  content: string,
  turnUsage: ProviderUsageReport | undefined,
  progress: SubAgentRunProgress,
  setup: SubAgentRunSetup,
  onEvent?: SubAgentEventHandler
): void {
  onEvent?.({
    kind: "turn",
    turn: progress.turnCount,
    toolNames: toolCalls.map((call) => call.function.name),
    ...(turnUsage ? { usage: turnUsage } : {})
  });

  if (content && content.trim().length > 0) {
    if (progress.output.length < setup.maxOutput)
      progress.output += truncate(content, setup.maxOutput - progress.output.length, "") + "\n";
    onEvent?.({ kind: "note", text: truncate(content, 500, "") });
  }
}

/** Decides what a length-truncated turn may still execute; "retry" re-asks with a recovery message. */
function applyTruncatedWriteGate(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  acc: StreamAccumulator,
  toolCalls: ProviderToolCall[]
): ProviderToolCall[] | "retry" {
  const { config } = session;
  const decision = resolveTruncatedWriteGate({
    validToolCalls: toolCalls,
    rawToolCalls: acc.toolCalls,
    pathExists: (relative) => writePathExistsOnDisk(config.cwd ?? process.cwd(), relative),
    sessionHasFile: (relative) => session.filesModified.has(relative),
    usesArtifactTool: false,
    hasDataAnalysisPath: false
  });
  if (decision.action === "execute") {
    return decision.toolCallsToKeep;
  }
  if (decision.action === "retry") {
    session.messages.push(
      buildTruncatedWriteRecoveryMessage(decision.strategy.toolName ?? "write", setup.servingClass)
    );
    return "retry";
  }
  return toolCalls;
}

/** A turn without a tool call: nudge and re-ask, abort on repeated emptiness, or take the final answer. */
function settleToolCallFreeTurn(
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

function executeToolBatch(
  session: SubAgentSession,
  airlockProfile: SubAgentAirlockProfile,
  toolCalls: ProviderToolCall[],
  onEvent?: SubAgentEventHandler
): Promise<ProviderMessage[]> {
  const { config, state, executableTools } = session;
  const fullRewriteClaimsThisTurn = new Map<string, string>();
  return executeToolCallsWithScheduler(
    toolCalls,
    (toolCall) =>
      executeSubAgentToolCall(toolCall, {
        config,
        state,
        executableTools,
        filesModifiedInSubAgent: session.filesModified,
        appendFingerprintsInSubAgent: session.appendFingerprints,
        fullRewriteClaimsThisTurn,
        airlockProfile,
        ...(onEvent ? { onEvent } : {}),
        ...(config.recordGuardBlock ? { recordGuardBlock: config.recordGuardBlock } : {})
      }),
    undefined,
    { isMcpToolReadOnly: (toolName) => executableTools.get(toolName)?.readOnly === true }
  );
}

/** Reports what actually ran so the parent can book verification evidence under this sub-agent's id, then appends the write ledger. */
function bookToolResults(
  session: SubAgentSession,
  toolCalls: ProviderToolCall[],
  toolResults: ProviderMessage[],
  writtenThisRun: Set<string>
): void {
  const { config, state } = session;
  if (config.onToolResults) {
    config.onToolResults(
      toolCalls.map((tc, index) => ({
        name: tc.function.name,
        content: typeof toolResults[index]?.content === "string" ? toolResults[index].content : ""
      })),
      state.id
    );
  }

  const successfulWrites = collectSuccessfulWrites(
    toolCalls,
    toolResults,
    session.filesModified,
    session.appendFingerprints
  );
  for (const write of successfulWrites) writtenThisRun.add(write.path);
  if (successfulWrites.length > 0) {
    session.messages.push(buildWriteLedgerMessage(successfulWrites));
  }
}

/**
 * Tool-failure loop guard: if ALL tool calls this turn returned errors, count
 * the turn as a failure. Abort early with a clear error summary rather than
 * letting the sub-agent spiral through every possible tool.
 */
function applyFailureGuard(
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
function applyExploreGuard(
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
