import path from "node:path";

import type { ModelRole } from "../../models/types.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { AgentEventEmitter } from "../events.js";
import type { HistoryManager } from "./history/history-manager.js";
import { SubAgentResultCompactor, verifyFilesExist } from "./sub-agent-results.js";
import type { SubAgentHandler } from "./sub-agent-handler.js";
import type { SubAgentCallResult } from "./sub-agent-run-report.js";
import { SUB_AGENT_WRITE_OWNER } from "../sub-agent/sub-agent-executor-helpers.js";
import { recordLedgerFileWrite } from "./loop-turn/loop-turn-file-ledger.js";
import {
  readParentSummary,
  runSpawnCall,
  settledCallResult,
  userWrittenTexts,
  type ParentBriefBuilder,
  type SpawnCallContext
} from "./sub-agent-spawn-call.js";
import {
  formatToolDiagnosticEnvelope,
  type ToolDiagnosticEnvelope
} from "../../tools/tool-result/tool-diagnostic-envelope.js";
import {
  buildSubAgentBatchCompleteDiagnostic,
  buildSubAgentMissingFilesDiagnostic,
  buildSubAgentPreviewedFilesDiagnostic,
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
   * The compacted history text of each report that may carry outside text.
   * Noting it keeps an action derived from the report on the parent's
   * provenance ledger (multi-agent boundary laundering).
   */
  onOutsideReport?: (reportText: string) => Promise<void> | void;
  buildParentBrief?: ParentBriefBuilder;
}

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
  previewed: string[];
}

function collectSubAgentOutcomes(
  spawnCalls: readonly ProviderToolCall[],
  finished: readonly FinishedCall[],
  subAgentResultCompactor: SubAgentResultCompactor
): {
  outcomes: SubAgentOutcome[];
  reportCount: number;
  allReportsCompleted: boolean;
  outsideReports: string[];
} {
  let reportCount = 0;
  let allReportsCompleted = true;
  const outsideReports: string[] = [];
  const outcomes = spawnCalls.map((spawnCall, i) => {
    const { result, compactResult } = finished[i]!;
    if (!result.isReport) {
      return { spawnCall, compactResult, claimedFiles: [], written: [], previewed: [] };
    }
    reportCount += 1;
    if (result.outcome !== "completed") allReportsCompleted = false;
    if (!result.projectOnly) outsideReports.push(compactResult);
    return {
      spawnCall,
      compactResult,
      claimedFiles: subAgentResultCompactor.claimedFiles(result.output),
      written: result.filesWritten,
      previewed: result.filesPreviewed ?? []
    };
  });
  return { outcomes, reportCount, allReportsCompleted, outsideReports };
}

interface FinishedCall {
  result: SubAgentCallResult;
  compactResult: string;
}

/**
 * Runs every call of the batch and reports each one as it ends, so the chat does not show a finished
 * agent as running while another still works. Concurrency is the handler's run-slot limit (shared
 * with background runs), so all start at once and queue there.
 */
function runSpawnCalls(
  { orchestratorId, eventEmitter, spawnCalls, subAgentResultCompactor }: SubAgentSpawnTurnOptions,
  context: SpawnCallContext
): Promise<FinishedCall[]> {
  return Promise.all(
    spawnCalls.map(async (spawnCall) => {
      const [settled] = await Promise.allSettled([runSpawnCall(spawnCall, context)]);
      const result = settledCallResult(settled);
      const compactResult = result.isReport
        ? subAgentResultCompactor.compact(result.output, result.outcome)
        : result.output;
      eventEmitter.emit({
        type: "tool_result",
        orchestratorId,
        toolName: spawnCall.function.name,
        toolCallId: spawnCall.id,
        arguments: spawnCall.function.arguments,
        output: compactResult
      });
      return { result, compactResult };
    })
  );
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

/** Splits off the claims that name a file the run only previewed: a dry run put none on disk. */
function separatePreviewedClaims(
  workspaceRoot: string,
  outcome: SubAgentOutcome
): SubAgentOutcome & { previewedClaims: string[] } {
  const previewed = new Set(outcome.previewed.map((p) => path.resolve(workspaceRoot, p)));
  const isPreviewed = (p: string): boolean => previewed.has(path.resolve(workspaceRoot, p));
  return {
    ...outcome,
    claimedFiles: outcome.claimedFiles.filter((p) => !isPreviewed(p)),
    previewedClaims: outcome.claimedFiles.filter(isPreviewed)
  };
}

/** The batch's claimed files checked on disk, and from them what each call landed. */
async function checkSubAgentClaims(
  workspaceRoot: string,
  outcomes: readonly SubAgentOutcome[]
): Promise<{
  missing: Set<string>;
  landedBySpawn: Set<string>[];
  overlaps: ReturnType<typeof findSharedWrites>;
}> {
  // Claims are checked against disk before anything is booked: a file the
  // sub-agent only described never arms verification or the session ledger.
  // Observed writes need no check — the write tool reported them.
  const claimed = new Set(outcomes.flatMap((outcome) => outcome.claimedFiles));
  const missing = new Set(
    claimed.size > 0 ? (await verifyFilesExist(workspaceRoot, claimed)).missing : []
  );

  const landedBySpawn = outcomes.map(
    ({ written, claimedFiles }) =>
      new Set([...written, ...claimedFiles.filter((filePath) => !missing.has(filePath))])
  );
  const overlaps = findSharedWrites(landedBySpawn);

  return { missing, landedBySpawn, overlaps };
}

/** Book each call's writes, then answer it with its report and the batch diagnostics. */
function answerSubAgentCalls(
  history: HistoryManager,
  batch: {
    outcomes: ReadonlyArray<SubAgentOutcome & { previewedClaims: string[] }>;
    landedBySpawn: readonly Set<string>[];
    overlaps: ReturnType<typeof findSharedWrites>;
    missing: ReadonlySet<string>;
    reportCount: number;
    allReportsCompleted: boolean;
  },
  booking: SubAgentWriteBooking
): void {
  const { outcomes, landedBySpawn, overlaps, missing, reportCount, allReportsCompleted } = batch;
  outcomes.forEach(({ spawnCall, compactResult, claimedFiles, previewedClaims }, i) => {
    const missingFiles = claimedFiles.filter((filePath) => missing.has(filePath));
    const rewrittenFiles = bookSubAgentWrites(landedBySpawn[i]!, booking);

    const diagnostics: ToolDiagnosticEnvelope[] = [];
    const overlap = overlaps.get(i);
    if (overlap) diagnostics.push(buildSubAgentSharedPathsDiagnostic(overlap));
    if (rewrittenFiles.length > 0) diagnostics.push(buildSubAgentRewriteDiagnostic(rewrittenFiles));
    if (previewedClaims.length > 0)
      diagnostics.push(buildSubAgentPreviewedFilesDiagnostic(previewedClaims));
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
    onOutsideReport,
    buildParentBrief
  } = options;

  if (spawnCalls.length === 0) return;

  let summary: string | undefined;
  if (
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
    summary,
    userTexts: userWrittenTexts(getHistory())
  };

  const finished = await runSpawnCalls(options, callContext);

  const collected = collectSubAgentOutcomes(spawnCalls, finished, subAgentResultCompactor);
  const { outcomes, reportCount, outsideReports } = collected;
  let { allReportsCompleted } = collected;

  // Before the parent reads them as input.
  if (onOutsideReport) {
    await Promise.all(outsideReports.map((text) => Promise.resolve(onOutsideReport(text))));
  }

  const checked = outcomes.map((o) => separatePreviewedClaims(workspaceRoot, o));
  const { missing, landedBySpawn, overlaps } = await checkSubAgentClaims(workspaceRoot, checked);
  if (missing.size > 0) allReportsCompleted = false;

  const booking: SubAgentWriteBooking = {
    filesCreatedBySubAgents,
    filesModifiedThisSession,
    fileWriteGenerations,
    onWorkspaceMutated
  };
  answerSubAgentCalls(
    history,
    { outcomes: checked, landedBySpawn, overlaps, missing, reportCount, allReportsCompleted },
    booking
  );
}
