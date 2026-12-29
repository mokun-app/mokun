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
import {
  resolveTruncatedWriteGate,
  writePathExistsOnDisk
} from "../turn/write/truncated-write-gate.js";
import type { ProviderUsageReport } from "../turn/provider-limits/usage-ledger.js";
import type { ServingClass } from "../task-harness/task-harness-types.js";
import { formatParentMessage, pruneSubAgentMessages } from "./sub-agent-executor-helpers.js";
import {
  resolveTurnToolCalls,
  streamSubAgentTurn,
  type ResolvedTurnCalls
} from "./sub-agent-executor-stream.js";
import {
  buildTurnBudgetSpentNudge,
  buildTruncatedWriteRecoveryMessage,
  dropCutToolCall
} from "./sub-agent-loop-guards.js";
import { bookToolResults, executeToolBatch } from "./sub-agent-executor-tool-batch.js";
import type { SubAgentAirlockProfile } from "./sub-agent-tool-call-runner.js";
import type { SubAgentEventHandler, SubAgentStop } from "./types.js";
import type { SubAgentSession } from "./sub-agent-executor.js";
import {
  abortOnMalformedCalls,
  abortRun,
  applyExploreGuard,
  applyFailureGuard,
  settleToolCallFreeTurn
} from "./sub-agent-turn-guards.js";
import { RunRecovery, spendRecovery } from "../turn/run/recovery-engine.js";
import { forSubject, RECOVERY_BUDGETS, subAgentRefundKeys } from "../turn/run/recovery-budgets.js";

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
}

/** What the turn loop has produced so far; read by the run's catch block too. */
export interface SubAgentRunProgress {
  output: string;
  finalMessage: string;
  turnCount: number;
  /** True when the loop exited with a final answer (not abort / max-turns). */
  completedNaturally: boolean;
  /** Set by the guard that ended the loop. */
  stoppedBy?: SubAgentStop;
  stopMarker?: string;
}

/** A spent cut-call budget, named as the run's abort marker names what was cut. */
interface Exhausted {
  exhausted: "cut-off tool calls" | "cut-off writes";
}

/**
 * Spends the main loop's cut-call budget, per path or tool under one ceiling;
 * false once it is spent.
 */
function spendCutCall(recovery: RunRecovery, subject: string): boolean {
  const budget = forSubject(RECOVERY_BUDGETS.truncatedWrite, subject);
  return spendRecovery(recovery, budget, {
    kind: "response_repair",
    subject,
    causeCode: "truncated_tool_call",
    cause: "the output limit cut a call before its arguments were complete",
    remedy: "re-ask for it in parts or with shorter arguments"
  }).allowed;
}

/**
 * The calls of a turn that may run: a call the output limit cut open is dropped,
 * a truncated turn's writes pass the gate. "retry" re-asks without running.
 */
function admitTurnCalls(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  acc: StreamAccumulator,
  parsedCalls: ProviderToolCall[],
  turnUsage: ProviderUsageReport | undefined,
  recovery: RunRecovery
): { toolCalls: ProviderToolCall[]; notice: ProviderMessage | undefined } | "retry" | Exhausted {
  // A call the output limit cut open never runs (main loop: `handleCutToolCall`);
  // the notice follows this turn's tool results, or replaces the turn.
  const cutCall = dropCutToolCall(
    acc,
    parsedCalls,
    setup.requestTools,
    turnUsage,
    setup.servingClass
  );
  let toolCalls = cutCall.toolCalls;
  if (cutCall.notice) {
    // Spent whether or not complete calls stand beside the cut one.
    if (!spendCutCall(recovery, cutCall.subject!)) return { exhausted: "cut-off tool calls" };
    if (toolCalls.length === 0) {
      session.messages.push(cutCall.notice);
      return "retry";
    }
  }

  if (acc.isTruncated) {
    const gated = applyTruncatedWriteGate(session, setup, acc, toolCalls);
    if (!Array.isArray(gated)) {
      if (!spendCutCall(recovery, gated.subject)) return { exhausted: "cut-off writes" };
      session.messages.push(gated.notice);
      return "retry";
    }
    toolCalls = gated;
  }
  return { toolCalls, notice: cutCall.notice };
}

/** Runs the turn's calls, then records the assistant turn with their results (then any cut-call notice). */
async function runToolBatchTurn(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  turn: {
    acc: StreamAccumulator;
    toolCalls: ProviderToolCall[];
    reasoningContent: string | undefined;
    notice: ProviderMessage | undefined;
  },
  onEvent?: SubAgentEventHandler
): Promise<ProviderMessage[]> {
  const { messages } = session;
  const { toolCalls, reasoningContent } = turn;
  const assistantContinuation = turn.acc.takeContinuation();
  const toolResults = await executeToolBatch(session, setup.airlockProfile, toolCalls, onEvent);
  // Appended together: a batch that throws leaves no call without its result
  // in a conversation a later message resumes.
  messages.push(
    {
      role: "assistant",
      tool_calls: toolCalls,
      ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
      ...(assistantContinuation ? { continuation: assistantContinuation } : {})
    },
    ...toolResults
  );
  if (turn.notice) messages.push(turn.notice);
  return toolResults;
}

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
  const recovery = new RunRecovery();

  while (progress.turnCount < setup.maxTurns && !config.abortSignal?.aborted) {
    progress.turnCount++;
    enqueueInbox(session, onEvent);
    compactHistory(session, setup);
    const messages = session.messages;

    const streamed = await streamSubAgentTurn(config, setup, messages, recovery, onEvent);
    if (streamed === "retry") continue;
    if (streamed === "exhausted") {
      abortOnMalformedCalls(progress);
      break;
    }
    const { acc, turnUsage } = streamed;

    const resolved = resolveTurnToolCalls(acc, messages, setup, progress.turnCount);
    const { content, assistantReasoningContent } = resolved;
    let toolCalls = resolved.toolCalls;
    reportTurn(resolved, turnUsage, progress, setup, onEvent);

    const admitted = admitTurnCalls(session, setup, acc, toolCalls, turnUsage, recovery);
    if (admitted === "retry") continue;
    if ("exhausted" in admitted) {
      abortRun(progress, "truncatedWrite", `repeated ${admitted.exhausted}`);
      break;
    }
    toolCalls = admitted.toolCalls;

    if (toolCalls.length === 0) {
      const step = settleToolCallFreeTurn(session, setup, acc, content, {
        progress,
        recovery,
        resumedSession
      });
      if (step === "break") break;
      continue;
    }
    recovery.giveBack(subAgentRefundKeys("toolTurn"));

    const toolResults = await runToolBatchTurn(
      session,
      setup,
      { acc, toolCalls, reasoningContent: assistantReasoningContent, notice: admitted.notice },
      onEvent
    );

    bookToolResults(session, toolCalls, toolResults, writtenThisRun);
    if (applyFailureGuard(messages, toolResults, recovery, setup, progress) === "break") break;
    applyExploreGuard(session, toolCalls, recovery, setup);
  }

  const budgetSpent =
    progress.stoppedBy === undefined &&
    !progress.completedNaturally &&
    !config.abortSignal?.aborted &&
    progress.turnCount >= setup.maxTurns;
  if (budgetSpent) await runReportTurn(session, setup, progress, recovery, onEvent);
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
  recovery: RunRecovery,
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
      recovery,
      onEvent
    );
    if (typeof streamed !== "string") {
      const resolved = resolveTurnToolCalls(
        streamed.acc,
        session.messages,
        reportSetup,
        progress.turnCount
      );
      const report = resolved.content.trim();
      if (resolved.toolCalls.length === 0 && report.length > 0) {
        reportTurn({ ...resolved, content: report }, streamed.turnUsage, progress, setup, onEvent);
        session.messages.push({ role: "assistant", content: report });
        return;
      }
    }
  } catch (error) {
    if (config.abortSignal?.aborted) throw error;
    noteSuppressedError("sub-agent-executor-turns.report-turn", error, "best-effort");
  }
  session.messages.length = rollback;
}

/** Turn boundary: every tool result of the last batch is paired, so a queued main-agent message can enter as the next user turn. */
function enqueueInbox(session: SubAgentSession, onEvent?: SubAgentEventHandler): void {
  for (const message of session.inbox.splice(0)) {
    session.messages.push({ role: "user", content: formatParentMessage(message) });
    onEvent?.({ kind: "parent_message", text: message });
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
  { toolCalls, content, assistantReasoningContent: reasoning }: ResolvedTurnCalls,
  turnUsage: ProviderUsageReport | undefined,
  progress: SubAgentRunProgress,
  setup: SubAgentRunSetup,
  onEvent?: SubAgentEventHandler
): void {
  onEvent?.({
    kind: "turn",
    turn: progress.turnCount,
    toolCalls,
    content,
    reasoning,
    ...(turnUsage ? { usage: turnUsage } : {})
  });

  if (content.trim().length > 0 && progress.output.length < setup.maxOutput) {
    progress.output += truncate(content, setup.maxOutput - progress.output.length, "") + "\n";
  }
}

/** A cut write that cannot run: its budget subject and the notice of the re-ask. */
interface CutWrite {
  subject: string;
  notice: ProviderMessage;
}

/** What a length-truncated turn may still execute, or the re-ask when none of its writes can run. */
function applyTruncatedWriteGate(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  acc: StreamAccumulator,
  toolCalls: ProviderToolCall[]
): ProviderToolCall[] | CutWrite {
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
    const { path, toolName } = decision.strategy;
    return {
      subject: path ?? toolName ?? "write",
      notice: buildTruncatedWriteRecoveryMessage(toolName ?? "write", setup.servingClass)
    };
  }
  return toolCalls;
}
