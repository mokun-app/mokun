/**
 * execute-tools sub-phase: runs the `spawn_subagent` / `subagent_task` calls of
 * this turn via `processSubAgentSpawnTurn`; see `runExecuteToolsPhase` for the
 * overall phase spine.
 */

import { bookSubAgentWrites, processSubAgentSpawnTurn } from "../sub-agent-spawn-turn.js";
import { recordVerificationEvidence } from "../../evidence/verification-evidence.js";
import { buildSubAgentParentBrief } from "../sub-agent-parent-context.js";
import { sessionThinkingOf } from "../../side-call/warm-side-call.js";
import { noteUntrustedProse } from "../../provenance/semantic-provenance.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { isOsShellSandboxClosed } from "../../../sandbox/index.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { resolveRecoveryMoveExit, type ExecutedMove } from "../recovery/recovery-mode-exit.js";
import { observeSubAgentCost, snapshotTaskBudget } from "../task-budget.js";
import {
  currentShellTaskOwner,
  runWithShellTaskOwner,
  subAgentShellTaskOwner
} from "../../../tools/shell/shell-task-owner.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";
import { getWarmTurnSurface } from "../orchestrator-facade-helpers.js";
import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import type { ExecutePhaseHost } from "./phase-hosts.js";

export type SpawnSubAgentsHost = Pick<
  OrchestratorHost,
  | "eventEmitter"
  | "history"
  | "id"
  | "subAgentHandler"
  | "toolSurface"
  | "traceRecorder"
  | "transitionTurn"
  | "turnState"
  | "untrustedContentLedger"
  | "workspaceRoot"
> &
  OwnerCallbacksHost<"getWorkingFolder"> &
  Pick<
    ExecutePhaseHost,
    "_filesCreatedBySubAgents" | "hasPermissionChannel" | "subAgentResultCompactor"
  > &
  OwnerCallbacksHost<"getReadRoots" | "sessionShellGrants"> &
  OwnerCallbacksHost<"getSkillWorkspacePolicy"> &
  SubmitInputHost<"traceSubmitId">;

type SubAgentRunObserver = NonNullable<SpawnSubAgentsHost["subAgentHandler"]["runObserver"]>;

type ObserverHost = Pick<
  SpawnSubAgentsHost,
  "eventEmitter" | "id" | "traceRecorder" | "workspaceRoot"
> &
  SubmitInputHost<"traceSubmitId">;

/** Routes a sub-agent's evidence, usage, trace rows and guard blocks into this turn's ledgers. */
function buildSubAgentRunObserver(
  host: ObserverHost,
  loopCtx: TurnContext["loopCtx"],
  pendingEvidence: Array<Promise<unknown>>
): SubAgentRunObserver {
  const submitId = host.submitInput.traceSubmitId;
  return {
    onToolResults: (results, agentId) => {
      pendingEvidence.push(
        recordVerificationEvidence({
          ledger: loopCtx.evidenceLedger,
          workspaceRoot: host.workspaceRoot,
          subjects: [...loopCtx.files.filesModifiedThisSession.keys()],
          results,
          agentId,
          parentId: host.id
        }).catch((error: unknown) => {
          // Fail safe: a lost record means the done gates re-verify, never a crash.
          console.warn(`[subagent-evidence] recording ${agentId} results failed.`, error);
        })
      );
    },
    // A sub-agent's tokens are this submit's cost: they reach the usage
    // ledger (under the agent's id) and the submit meter like the parent's.
    onUsage: (usage, agentId) => {
      observeSubAgentCost(loopCtx.taskBudget, usage);
      const taskBudget = snapshotTaskBudget(loopCtx.taskBudget);
      host.eventEmitter.emit({
        type: "stream_telemetry",
        orchestratorId: host.id,
        taskBudget,
        usageTurn: { submitId, agentId, ...usage }
      });
    },
    trace: (row) => host.traceRecorder?.record({ type: "subagent", submitId, ...row }),
    recordRecovery: (event) => host.traceRecorder?.record({ type: "recovery", submitId, event }),
    // A guard block inside the run is a guard-layer intervention like the
    // parent's — without this row it was invisible in every guard metric.
    recordGuardBlock: ({ guardId, ...row }) =>
      host.traceRecorder?.record({
        type: "policy_decision",
        submitId,
        layer: "guard",
        ...row,
        ...(guardId ? { guardId } : {}),
        decision: "block"
      })
  };
}

/** Runs the turn's spawn calls in the sub-agent shell scope. */
function processSpawnCalls(
  host: SpawnSubAgentsHost,
  tctx: TurnContext,
  spawnCalls: ProviderToolCall[]
): Promise<unknown> {
  const { role, loopCtx } = tctx;
  const liveSurface = getWarmTurnSurface(host);
  // Sub-agents reuse the parent's tool closures, so they run in their own
  // shell scope: their background tasks never hold the parent's answer and
  // never become the parent's settle notices, yet the parent's cancel still
  // stops them (`spawnedBy`).
  return runWithShellTaskOwner(subAgentShellTaskOwner(currentShellTaskOwner()), () =>
    processSubAgentSpawnTurn({
      orchestratorId: host.id,
      workspaceRoot: host.workspaceRoot,
      role,
      abortSignal: tctx.abortSignal,
      spawnCalls,
      eventEmitter: host.eventEmitter,
      history: host.history,
      subAgentHandler: host.subAgentHandler,
      subAgentResultCompactor: host.subAgentResultCompactor,
      filesCreatedBySubAgents: host._filesCreatedBySubAgents,
      filesModifiedThisSession: loopCtx.files.filesModifiedThisSession,
      fileWriteGenerations: loopCtx.files.fileWriteGenerations,
      getHistory: () => host.history.getHistory(),
      // A sub-agent write must trigger the final auto-verification exactly like a
      // parent write does; otherwise the strict gate blocks on stale evidence
      // without ever running the check that would say WHY.
      onWorkspaceMutated: () => {
        loopCtx.verify.noteWorkspaceChanged();
      },
      // A sub-agent report is prose the parent reads as input: untrusted.
      onSubAgentReport: (reportText) => noteUntrustedProse(host.untrustedContentLedger, reportText),
      buildParentBrief: (goal, ctxFiles) =>
        buildSubAgentParentBrief(loopCtx, host.workspaceRoot, goal, ctxFiles, {
          hasPermissionChannel: host.hasPermissionChannel,
          ...(liveSurface ? { thinking: sessionThinkingOf(liveSurface) } : {}),
          ...(host.owner.getReadRoots ? { readRoots: host.owner.getReadRoots() } : {}),
          ...(host.owner.getSkillWorkspacePolicy
            ? { skillWorkspacePolicy: host.owner.getSkillWorkspacePolicy() }
            : {}),
          provenance: {
            trustedMessages: host.history.getHistory(),
            ledger: host.untrustedContentLedger,
            shellSandboxClosed:
              isOsShellSandboxClosed() &&
              !host.owner.getWorkingFolder?.() &&
              host.owner.sessionShellGrants?.widened() !== true,
            shellNetworkClosed: isOsShellSandboxClosed(),
            shellGrantedHosts: host.owner.sessionShellGrants?.granted().hosts ?? [],
            ...workingFolderFact(host)
          }
        })
    })
  );
}

function workingFolderFact(host: OwnerCallbacksHost<"getWorkingFolder">) {
  const workingFolder = host.owner.getWorkingFolder?.();
  return workingFolder ? { workingFolder } : {};
}

export async function runSpawnSubAgentsPhase(
  host: SpawnSubAgentsHost,
  tctx: TurnContext,
  spawnCalls: ProviderToolCall[]
): Promise<void> {
  const { loopCtx } = tctx;
  if (host.turnState.current === "policy") host.transitionTurn("executing", "subagent_batch");

  // Verification a sub-agent ran must reach the same ledger the done gates read,
  // booked under the sub-agent's own id with the parent recorded.
  const pendingEvidence: Array<Promise<unknown>> = [];
  host.subAgentHandler.runObserver = buildSubAgentRunObserver(host, loopCtx, pendingEvidence);

  try {
    await processSpawnCalls(host, tctx, spawnCalls);
  } finally {
    // A throwing spawn must not leave the hooks pointing at this turn's ledgers.
    host.subAgentHandler.runObserver = undefined;
  }
  if (pendingEvidence.length > 0) {
    await Promise.all(pendingEvidence);
    await loopCtx.flushEvidence();
  }
  // A sub-agent batch never reaches the regular post-effects, so the move it
  // made (a `subagent_task` wait) resolves the standing mode here.
  resolveRecoveryMoveExit(loopCtx, spawnResults(host, spawnCalls));
  host.transitionTurn("recording", "subagent_results");
}

/**
 * Deliver finished background sub-agent reports at a safe boundary (turn
 * assembly: every tool result of the last batch is paired). One append-only
 * notice per report — the same channel as background-shell settle notices —
 * and the writes the run made are booked like the parent's own, so they arm
 * the final verification.
 */
export async function deliverBackgroundSubAgentReports(
  host: Pick<OrchestratorHost, "history" | "subAgentHandler" | "untrustedContentLedger"> &
    Pick<ExecutePhaseHost, "_filesCreatedBySubAgents" | "subAgentResultCompactor">,
  tctx: TurnContext
): Promise<number> {
  const { loopCtx } = tctx;
  const reports = host.subAgentHandler.takeBackgroundReports();
  for (const report of reports) {
    bookSubAgentWrites(report.filesWritten, {
      filesCreatedBySubAgents: host._filesCreatedBySubAgents,
      filesModifiedThisSession: loopCtx.files.filesModifiedThisSession,
      fileWriteGenerations: loopCtx.files.fileWriteGenerations,
      onWorkspaceMutated: () => {
        loopCtx.verify.noteWorkspaceChanged();
      }
    });
    const compacted = host.subAgentResultCompactor.compact(report.report, report.outcome);
    noteUntrustedProse(host.untrustedContentLedger, compacted);
    host.history.addSystemNoticeOnce(
      `[BACKGROUND SUB-AGENT FINISHED] ${report.name} (${report.agentId}). Its report is below; ` +
        `continue it with subagent_task action="message" if you need more.\n\n${compacted}`
    );
  }
  // Verification the background run did was recorded through the evidence
  // hook bound when it started; make it visible to this turn's gates.
  if (reports.length > 0) await loopCtx.flushEvidence();
  return reports.length;
}

/** Each spawn call paired with the tool result the spawn turn recorded for it. */
function spawnResults(
  host: Pick<OrchestratorHost, "history">,
  spawnCalls: readonly ProviderToolCall[]
): ExecutedMove[] {
  const contentById = new Map<string, string>();
  for (const message of host.history.getHistory()) {
    if (message.role === "tool" && message.tool_call_id && typeof message.content === "string") {
      contentById.set(message.tool_call_id, message.content);
    }
  }
  return spawnCalls
    .filter((call) => contentById.has(call.id))
    .map((call) => ({ call, content: contentById.get(call.id)! }));
}

/**
 * A batch that ends (stop / cancel) before some of its calls run still
 * owes every call a result — an assistant tool call without one is an orphan
 * the next request cannot pair. Written before any stop text reaches history.
 */
export function recordUnrunCalls(
  host: Pick<OrchestratorHost, "eventEmitter" | "history" | "id">,
  calls: readonly ProviderToolCall[],
  reason: string
): void {
  for (const call of calls) {
    const output = `[${call.function.name} not run: ${reason}]`;
    host.history.addMessage({ role: "tool", tool_call_id: call.id, content: output });
    host.eventEmitter.emit({
      type: "tool_result",
      orchestratorId: host.id,
      toolName: call.function.name,
      toolCallId: call.id,
      arguments: call.function.arguments,
      output
    });
  }
}
