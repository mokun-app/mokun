/**
 * One sub-agent run's lifecycle edges: what the GUI and the trace learn when it
 * starts, makes progress and settles, and the parent facts it runs under.
 */

import type { AgentEventEmitter } from "../events.js";
import type { OpenAICompatibleGateway } from "../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import type { SubAgentSession } from "../sub-agent/sub-agent-executor.js";
import type { SubAgentModelPick } from "../sub-agent/sub-agent-model-pick.js";
import type {
  SubAgentEventHandler,
  SubAgentRunObserver,
  SubAgentRunResult
} from "../sub-agent/types.js";
import {
  formatRunReport,
  type SubAgentCallContext,
  type SubAgentCallResult
} from "./sub-agent-run-report.js";
import { headedByWorst, worstOutcome } from "./sub-agent-partial.js";
import { readableReport } from "./sub-agent-results.js";

export interface SubAgentEntry {
  readonly session: SubAgentSession;
  background: boolean;
  running: Promise<SubAgentCallResult> | null;
  abort: AbortController | null;
  lastResult: SubAgentCallResult | null;
  /**
   * `lastResult` reached the main agent (foreground return, wait, stop, or
   * notice). A report is handed over — and its writes booked — exactly once.
   */
  resultSeen: boolean;
  /** Set when the run serves on a model other than the chat's; unset = the role gateway. */
  pick?: SubAgentModelPick;
  /** Runs it waited for in its endpoint's lane before starting; unset = it started at once. */
  queuedBehind?: number;
  /** A run of this agent may have read text from outside the project, which stays in its context. */
  readOutside?: boolean;
  /** The abort signal of the parent run this run started under. */
  runSignal?: AbortSignal | undefined;
}

/** Where a run's lifecycle events go: the orchestrator that owns the sub-agents. */
export interface RunEvents {
  orchestratorId: string;
  emitter: AgentEventEmitter;
}

export function emitSafely(
  emitter: AgentEventEmitter,
  event: Parameters<AgentEventEmitter["emit"]>[0]
): void {
  try {
    emitter.emit(event);
  } catch (error) {
    console.warn(`[sub-agent] ${event.type} listener failed:`, error);
  }
}

/** The run starts: the GUI learns of the child, the trace of the phase. */
export function announceRun(
  host: RunEvents,
  entry: SubAgentEntry,
  goal: { label: string; brief: string },
  resumed: boolean,
  context: SubAgentCallContext,
  observer: SubAgentRunObserver | undefined
): void {
  const { state, config } = entry.session;
  emitSafely(host.emitter, {
    type: "child_added",
    orchestratorId: host.orchestratorId,
    childId: state.id,
    childName: state.name,
    agentType: state.type,
    ...(config.definition ? { definition: config.definition.name } : {}),
    goal: goal.label,
    brief: goal.brief,
    ...(resumed ? { resumed: true } : {}),
    ...(context.toolCallId ? { spawnToolCallId: context.toolCallId } : {})
  });
  observer?.trace?.({
    agentId: state.id,
    name: state.name,
    agentType: state.type,
    phase: "started",
    ...(entry.pick ? { model: entry.pick.model, provider: entry.pick.provider } : {}),
    ...(resumed ? { resumed: true } : {}),
    ...(entry.background ? { background: true } : {})
  });
}

/**
 * Called when the run ends: notes on the entry whether outside text came in
 * meanwhile. The ledger is the whole chat's, so another agent's web page counts
 * here too; without a ledger nobody knows, which counts as well.
 */
export function watchOutsideText(entry: SubAgentEntry): () => void {
  const ledger = entry.session.config.parentBrief?.provenance?.ledger;
  const before = ledger?.outsideNotes;
  return () => {
    if (!ledger || ledger.outsideNotes !== before) entry.readOutside = true;
  };
}

/** An unseen earlier report handed over together with the new one. */
function withCarried(carried: SubAgentCallResult, own: SubAgentCallResult): SubAgentCallResult {
  const outcome = worstOutcome([carried.outcome, own.outcome]);
  return {
    output: headedByWorst(`${carried.output}\n\n---\n\n${own.output}`, carried.outcome, outcome),
    isReport: true,
    outcome,
    filesWritten: [...new Set([...carried.filesWritten, ...own.filesWritten])],
    filesPreviewed: [...(carried.filesPreviewed ?? []), ...(own.filesPreviewed ?? [])],
    projectOnly: carried.projectOnly === true && own.projectOnly === true
  };
}

/** The run ended: book its report on the entry, then tell listeners. */
export function settleRun(
  host: RunEvents,
  entry: SubAgentEntry,
  executed: { result: SubAgentRunResult; written: Set<string> },
  carried: SubAgentCallResult | undefined,
  observer: SubAgentRunObserver | undefined
): SubAgentCallResult {
  const { state } = entry.session;
  const { result, written } = executed;
  const formatted = formatRunReport(
    entry.session,
    { ...result, filesWritten: [...written] },
    entry.pick,
    entry.queuedBehind
  );
  const own: SubAgentCallResult = {
    output: formatted.text,
    isReport: true,
    outcome: formatted.outcome,
    filesWritten: [...written],
    filesPreviewed: [...entry.session.previewedPaths],
    projectOnly: entry.readOutside !== true
  };
  const callResult = carried ? withCarried(carried, own) : own;
  // Settle the entry before any listener runs: a throwing listener must
  // never leave it "running" and hold every later final answer.
  entry.lastResult = callResult;
  entry.running = null;
  entry.abort = null;
  emitSafely(host.emitter, {
    type: "child_finished",
    orchestratorId: host.orchestratorId,
    childId: state.id,
    childName: state.name,
    outcome: formatted.outcome,
    report: readableReport(formatted.text, formatted.outcome)
  });
  observer?.trace?.({
    agentId: state.id,
    name: state.name,
    agentType: state.type,
    phase: "finished",
    outcome: formatted.outcome
  });
  return callResult;
}

/**
 * Structured progress → `child_progress` for the GUI; each model turn's
 * usage and shape → the run observer (ledger, meter, trace).
 */
export function forwardProgress(
  host: RunEvents,
  entry: SubAgentEntry,
  observer: SubAgentRunObserver | undefined
): SubAgentEventHandler {
  const { id, name, type } = entry.session.state;
  return (progress) => {
    emitSafely(host.emitter, {
      type: "child_progress",
      orchestratorId: host.orchestratorId,
      childId: id,
      childName: name,
      progress
    });
    if (progress.kind !== "turn") return;
    // Every turn is booked, reported usage or not: a turn without it must
    // mark the session total incomplete, never vanish from it.
    observer?.onUsage?.(progress.usage ?? {}, id);
    observer?.trace?.({
      agentId: id,
      name,
      agentType: type,
      phase: "turn",
      turn: progress.turn,
      toolNames: progress.toolCalls.map((call) => call.function.name),
      ...(progress.usage ? { usage: progress.usage } : {})
    });
  };
}

/**
 * Every run (spawn or resume) runs under the CURRENT parent facts: this
 * submit's write ledger and brief, the live sub-agent gateway (settings may
 * have swapped the provider), and this batch's evidence hook — captured, so
 * a background run keeps booking into the ledger of the submit it serves.
 */
export function refreshRunConfig(
  session: SubAgentSession,
  context: SubAgentCallContext,
  abortSignal: AbortSignal,
  gateway: ProviderGateway | OpenAICompatibleGateway,
  observer: SubAgentRunObserver | undefined
): void {
  const config = session.config;
  config.abortSignal = abortSignal;
  config.gateway = gateway;
  if (context.parentFilesModifiedThisSession) {
    config.parentFilesModifiedThisSession = context.parentFilesModifiedThisSession;
    config.parentFilesModifiedAtSpawn = new Map(context.parentFilesModifiedThisSession);
  }
  if (context.parentFileWriteGenerations) {
    config.parentFileWriteGenerations = context.parentFileWriteGenerations;
    config.parentFileWriteGenerationsAtSpawn = new Map(context.parentFileWriteGenerations);
  }
  if (context.parentBrief) config.parentBrief = context.parentBrief;
  if (observer?.onToolResults) config.onToolResults = observer.onToolResults;
  if (observer?.recordGuardBlock) config.recordGuardBlock = observer.recordGuardBlock;
  const recordRecovery = observer?.recordRecovery;
  if (recordRecovery) {
    const { id } = session.state;
    config.recordRecovery = (event) =>
      recordRecovery({ ...event, subject: `${event.subject} (${id})` });
  }
}
