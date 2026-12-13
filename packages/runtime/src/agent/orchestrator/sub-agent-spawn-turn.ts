import type { ModelRole } from "../../models/types.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { AgentEventEmitter } from "../events.js";
import type { HistoryManager } from "./history-manager.js";
import { SubAgentResultCompactor, verifyFilesExist } from "./sub-agent-results.js";
import type { SubAgentHandler } from "./sub-agent-handler.js";
import type { SubAgentCallResult } from "./sub-agent-run-report.js";
import { parseSpawnSubAgentArgs, parseSubAgentTaskArgs } from "./sub-agent-tool-args.js";
import { classifySubAgentResult } from "./sub-agent-partial.js";
import type { SubAgentParentBrief } from "../sub-agent/types.js";
import { buildUnavailableParentBrief } from "../sub-agent/sub-agent-per-call-guards.js";
import { SUB_AGENT_WRITE_OWNER } from "../sub-agent/sub-agent-executor-helpers.js";
import { recordLedgerFileWrite } from "./loop-turn-file-ledger.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  formatToolDiagnosticEnvelope,
  type ToolDiagnosticEnvelope
} from "../tool-diagnostic-envelope.js";
import {
  buildSubAgentBatchCompleteDiagnostic,
  buildSubAgentMissingFilesDiagnostic,
  buildSubAgentRewriteDiagnostic,
  buildSubAgentSharedPathsDiagnostic,
  findSharedWrites
} from "./sub-agent-spawn-diagnostics.js";

/** The tools a sub-agent batch runs (the orchestrator executes both itself). */
export const SUB_AGENT_TOOL_NAMES: ReadonlySet<string> = new Set([
  "spawn_subagent",
  "subagent_task"
]);

export interface SubAgentSpawnTurnOptions {
  orchestratorId: string;
  workspaceRoot: string;
  role: ModelRole;
  abortSignal: AbortSignal;
  /** `spawn_subagent` and `subagent_task` calls of this turn, in call order. */
  spawnCalls: ProviderToolCall[];
  eventEmitter: AgentEventEmitter;
  history: HistoryManager;
  subAgentHandler: SubAgentHandler;
  subAgentResultCompactor: SubAgentResultCompactor;
  filesCreatedBySubAgents: Set<string>;
  filesModifiedThisSession: Map<string, string>;
  fileWriteGenerations?: Map<string, number>;
  getHistory: () => ProviderMessage[];
  /**
   * Called once when this batch actually changed the workspace.
   *
   * Sub-agent writes land in `filesModifiedThisSession` — which ARMS the
   * done-gate chain — but only this callback sets
   * `filesChangedSinceLastAutoVerify`, which is what makes the FINAL
   * auto-verification run. Without it a green verify earlier in the run leaves
   * the diagnosis skipped while the strict gate still blocks on stale
   * evidence: a blocker with no finding.
   */
  onWorkspaceMutated?: () => void;
  /**
   * Each report's compacted history text. The parent treats a sub-agent report
   * as an input it did not author: noting it keeps an action derived from the
   * report on the parent's provenance ledger (multi-agent boundary laundering).
   */
  onSubAgentReport?: (reportText: string) => Promise<void> | void;
  buildParentBrief?: (
    goal: string,
    ctxFiles: readonly string[]
  ) => Promise<SubAgentParentBrief | undefined> | SubAgentParentBrief | undefined;
  /** When false the user turned sub-agents off: every call is refused. */
  subAgentsEnabled?: boolean;
}

function startsSubAgentWork(call: ProviderToolCall): boolean {
  if (call.function.name === "spawn_subagent") return true;
  const args = parseSubAgentTaskArgs(call.function.arguments);
  return "error" in args || args.action === "message";
}

export const SUB_AGENTS_DISABLED_MESSAGE =
  "[error] Sub-agents are turned off in Settings (Agent → Sub-Agents). Do the work directly with your own tools.";

/** Book a sub-agent's workspace writes exactly like the parent's own. */
export interface SubAgentWriteBooking {
  filesCreatedBySubAgents: Set<string>;
  filesModifiedThisSession: Map<string, string>;
  fileWriteGenerations: Map<string, number>;
  onWorkspaceMutated?: (() => void) | undefined;
}

/** Returns the paths an EARLIER sub-agent of this session had already created. */
export function bookSubAgentWrites(
  paths: Iterable<string>,
  booking: SubAgentWriteBooking
): string[] {
  const rewritten: string[] = [];
  for (const filePath of paths) {
    // A rewrite of a file an earlier sub-agent created is still a workspace
    // change: it is booked and re-arms the final auto-verification exactly
    // like a first write. "Already created" is only a fact for the
    // model, never a reason to skip accounting.
    if (booking.filesCreatedBySubAgents.has(filePath)) rewritten.push(filePath);
    booking.filesCreatedBySubAgents.add(filePath);
    recordLedgerFileWrite(booking, filePath, SUB_AGENT_WRITE_OWNER);
    booking.onWorkspaceMutated?.();
  }
  return rewritten;
}

/** One spawn call's compacted result plus the files its report claims or observed. */
interface SubAgentOutcome {
  spawnCall: ProviderToolCall;
  compactResult: string;
  claimedFiles: string[];
  written: string[];
}

function collectSubAgentOutcomes(
  spawnCalls: readonly ProviderToolCall[],
  rawResults: readonly SubAgentCallResult[],
  subAgentResultCompactor: SubAgentResultCompactor
): {
  outcomes: SubAgentOutcome[];
  reportCount: number;
  allReportsCompleted: boolean;
  reportTexts: string[];
} {
  let reportCount = 0;
  let allReportsCompleted = true;
  const reportTexts: string[] = [];
  const outcomes = spawnCalls.map((spawnCall, i) => {
    const result = rawResults[i]!;
    if (!result.isReport) {
      return { spawnCall, compactResult: result.output, claimedFiles: [], written: [] };
    }
    reportCount += 1;
    // Structured outcome only — free-text "error"/"failed" in summaries must not
    // mark a successful run incomplete (see classifySubAgentResult).
    const outcome = classifySubAgentResult(result.output);
    if (outcome === "failed" || outcome === "partial") allReportsCompleted = false;
    const compactResult = subAgentResultCompactor.compact(result.output);
    reportTexts.push(compactResult);
    return {
      spawnCall,
      compactResult,
      claimedFiles: subAgentResultCompactor.claimedFiles(result.output),
      written: result.filesWritten
    };
  });
  return { outcomes, reportCount, allReportsCompleted, reportTexts };
}

function emitSpawnToolCalls(
  eventEmitter: AgentEventEmitter,
  orchestratorId: string,
  spawnCalls: readonly ProviderToolCall[]
): void {
  for (const spawnCall of spawnCalls) {
    eventEmitter.emit({
      type: "tool_call",
      orchestratorId,
      toolName: spawnCall.function.name,
      toolCallId: spawnCall.id,
      arguments: spawnCall.function.arguments
    });
  }
}

/**
 * One call's failure is that call's result: the siblings of the batch still
 * run and every call is answered, or one bad spawn would fail the whole run.
 */
function settledCallResult(settled: PromiseSettledResult<SubAgentCallResult>): SubAgentCallResult {
  if (settled.status === "fulfilled") return settled.value;
  return {
    output: `[error] Sub-agent call failed: ${unknownErrorMessage(settled.reason)}`,
    isReport: false,
    filesWritten: []
  };
}

/** The summary only enriches the brief; a failing summary model never blocks a spawn. */
async function readParentSummary(
  history: HistoryManager,
  role: ModelRole
): Promise<string | undefined> {
  try {
    return await history.getSummary(role);
  } catch (error) {
    noteSuppressedError("sub-agent-spawn-turn.parent-summary", error, "best-effort");
    return undefined;
  }
}

interface SpawnCallContext {
  abortSignal: AbortSignal;
  subAgentHandler: SubAgentHandler;
  parentFacts: {
    abortSignal: AbortSignal;
    parentFilesModifiedThisSession: Map<string, string>;
    parentFileWriteGenerations: Map<string, number>;
  };
  buildParentBrief: SubAgentSpawnTurnOptions["buildParentBrief"];
  subAgentsEnabled: boolean;
  summary: string | undefined;
}

/**
 * The brief carries the parent's guard facts (harness snapshot, skill scopes,
 * provenance) — they do not depend on the call args, so the brief is built even
 * when the args do not parse. A builder that still throws is logged and the
 * sub-agent runs on an explicit unavailable brief: universal guards on safe
 * defaults, and file writes refused because their scope guards lack parent facts.
 */
async function buildBriefFor(
  buildParentBrief: SubAgentSpawnTurnOptions["buildParentBrief"],
  callId: string,
  goal: string,
  ctxFiles: string[]
): Promise<SubAgentParentBrief | undefined> {
  if (!buildParentBrief) return undefined;
  try {
    return await buildParentBrief(goal, ctxFiles);
  } catch (error) {
    console.warn(
      `[sub-agent] parent brief failed for ${callId}; sub-agent writes fail closed:`,
      error
    );
    return buildUnavailableParentBrief();
  }
}

/** One spawn / task call of the batch, answered even when it fails. */
async function runSpawnCall(
  spawnCall: ProviderToolCall,
  ctx: SpawnCallContext
): Promise<SubAgentCallResult> {
  // Off means no new work: spawns and messages are refused, but wait /
  // stop / list still collect agents started before the switch — the
  // final gate holds the answer for them.
  if (!ctx.subAgentsEnabled && startsSubAgentWork(spawnCall)) {
    return { output: SUB_AGENTS_DISABLED_MESSAGE, isReport: false, filesWritten: [] };
  }
  const briefFor = (goal: string, ctxFiles: string[]) =>
    buildBriefFor(ctx.buildParentBrief, spawnCall.id, goal, ctxFiles);
  if (spawnCall.function.name !== "spawn_subagent") {
    const task = parseSubAgentTaskArgs(spawnCall.function.arguments);
    // A resume (`subagent_task` message) gets a fresh brief: the session must
    // not run on the facts of the submit that spawned it.
    const resumes = !("error" in task) && task.action === "message";
    const parentBrief = resumes ? await briefFor(task.message ?? "", []) : undefined;
    return ctx.subAgentHandler.handleSubAgentTask(spawnCall, {
      ...ctx.parentFacts,
      ...(parentBrief ? { parentBrief } : {})
    });
  }
  const args = parseSpawnSubAgentArgs(spawnCall.function.arguments);
  const parentBrief = await briefFor(args?.prompt ?? "", args?.ctxFiles ?? []);
  return ctx.subAgentHandler.handleSpawnSubAgent(spawnCall, {
    ...ctx.parentFacts,
    parentHistorySummary: ctx.summary,
    parentBrief
  });
}

/** Execute the `spawn_subagent` / `subagent_task` calls of one orchestrator turn. */
export async function processSubAgentSpawnTurn(options: SubAgentSpawnTurnOptions): Promise<void> {
  const {
    orchestratorId,
    workspaceRoot,
    role,
    abortSignal,
    spawnCalls,
    eventEmitter,
    history,
    subAgentHandler,
    subAgentResultCompactor,
    filesCreatedBySubAgents,
    filesModifiedThisSession,
    fileWriteGenerations = new Map<string, number>(),
    getHistory,
    onWorkspaceMutated,
    onSubAgentReport,
    buildParentBrief,
    subAgentsEnabled = true
  } = options;

  if (spawnCalls.length === 0) return;

  let summary: string | undefined;
  if (
    subAgentsEnabled &&
    spawnCalls.some((call) => call.function.name === "spawn_subagent") &&
    getHistory().length > 20
  ) {
    summary = await readParentSummary(history, role);
  }

  emitSpawnToolCalls(eventEmitter, orchestratorId, spawnCalls);
  const callContext: SpawnCallContext = {
    abortSignal,
    subAgentHandler,
    parentFacts: {
      abortSignal,
      parentFilesModifiedThisSession: filesModifiedThisSession,
      parentFileWriteGenerations: fileWriteGenerations
    },
    buildParentBrief,
    subAgentsEnabled,
    summary
  };

  // Concurrency is the handler's run-slot limit (shared with background runs),
  // so every call of the batch starts at once and queues there.
  const settled = await Promise.allSettled(
    spawnCalls.map((spawnCall) => runSpawnCall(spawnCall, callContext))
  );
  const rawResults = settled.map(settledCallResult);

  const collected = collectSubAgentOutcomes(spawnCalls, rawResults, subAgentResultCompactor);
  const { outcomes, reportCount, reportTexts } = collected;
  let { allReportsCompleted } = collected;

  // A sub-agent read untrusted content and now reports prose the parent will
  // read as input: note it on the parent's provenance ledger so an action the
  // parent derives from the report is caught (multi-agent boundary laundering).
  if (onSubAgentReport && reportTexts.length > 0) {
    await Promise.all(reportTexts.map((text) => Promise.resolve(onSubAgentReport(text))));
  }

  // Claims are checked against disk before anything is booked: a file the
  // sub-agent only described never arms verification or the session ledger.
  // Observed writes need no check — the write tool reported them.
  const claimed = new Set(outcomes.flatMap((outcome) => outcome.claimedFiles));
  const missing = new Set(
    claimed.size > 0 ? (await verifyFilesExist(workspaceRoot, claimed)).missing : []
  );
  if (missing.size > 0) allReportsCompleted = false;

  const landedBySpawn = outcomes.map(
    ({ written, claimedFiles }) =>
      new Set([...written, ...claimedFiles.filter((filePath) => !missing.has(filePath))])
  );
  const overlaps = findSharedWrites(landedBySpawn);

  const booking: SubAgentWriteBooking = {
    filesCreatedBySubAgents,
    filesModifiedThisSession,
    fileWriteGenerations,
    onWorkspaceMutated
  };
  outcomes.forEach(({ spawnCall, compactResult, claimedFiles }, i) => {
    const missingFiles = claimedFiles.filter((filePath) => missing.has(filePath));
    const rewrittenFiles = bookSubAgentWrites(landedBySpawn[i]!, booking);

    const diagnostics: ToolDiagnosticEnvelope[] = [];
    const overlap = overlaps.get(i);
    if (overlap) diagnostics.push(buildSubAgentSharedPathsDiagnostic(overlap));
    if (rewrittenFiles.length > 0) diagnostics.push(buildSubAgentRewriteDiagnostic(rewrittenFiles));
    if (missingFiles.length > 0)
      diagnostics.push(buildSubAgentMissingFilesDiagnostic(missingFiles));
    if (reportCount > 1 && allReportsCompleted && i === outcomes.length - 1) {
      diagnostics.push(buildSubAgentBatchCompleteDiagnostic(reportCount));
    }
    history.addMessage({
      role: "tool",
      tool_call_id: spawnCall.id,
      content: [compactResult, ...diagnostics.map(formatToolDiagnosticEnvelope)].join("\n\n")
    });
    eventEmitter.emit({
      type: "tool_result",
      orchestratorId,
      toolName: spawnCall.function.name,
      toolCallId: spawnCall.id,
      arguments: spawnCall.function.arguments,
      output: compactResult
    });
  });
}
