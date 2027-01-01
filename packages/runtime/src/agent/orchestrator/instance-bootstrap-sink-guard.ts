/**
 * Wires the sink guard of one orchestrator: which folders it watches, how its
 * own writes reach the checkpoint plane, and where its verdicts are recorded.
 */

import path from "node:path";

import { ensureProjectStateDir } from "../../project-state/project-state-dir.js";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { openHarnessOwnedDirSync } from "../../utils/harness-fs.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { copiedProjectFile, subAgentWorktreeHomes } from "../../tools/session-worktree-homes.js";
import { currentToolWorkspace } from "../../tools/tool-workspace-scope.js";
import { currentSubAgentWorker } from "../../tools/shell/shell-task-owner.js";
import { createSinkWatchMiddleware } from "../permission/sink-watch-middleware.js";
import { provenanceEmbeddingProvider } from "../provenance/provenance-embedding-provider.js";
import { SinkGuard, type SinkFinding } from "../provenance/sink-guard.js";
import { SinkWatch } from "../provenance/sink-watch.js";
import type { RunHandleHost } from "./host-run-state.js";
import type { SubmitInputHost } from "./host-submit-input-state.js";
import type { OrchestratorBootstrapTarget } from "./instance-bootstrap-types.js";
import type { AgentOrchestratorConfig } from "./types.js";

const GUARD_ID = "untrusted_content_in_high_risk_action";
/** Where a file the guard took out of a sink is kept: no loader or runner looks here. */
const HELD_DIR = ".mokun/held";

type SinkGuardTarget = Pick<
  OrchestratorBootstrapTarget,
  | "middlewares"
  | "traceRecorder"
  | "policyEngine"
  | "history"
  | "untrustedContentLedger"
  | "workspaceRoot"
> &
  RunHandleHost<"activeLoopCtx"> &
  SubmitInputHost<"traceSubmitId">;

function insideWorkspace(root: string, abs: string): string | undefined {
  const relative = path.relative(root, abs);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative)
    ? relative
    : undefined;
}

/**
 * The folder a file taken out of a sink is kept in: beside Mokun's other
 * project files for a file of the workspace, in the project's state folder
 * for one outside it.
 */
function heldDirOf(root: string, abs: string): string | undefined {
  try {
    if (insideWorkspace(root, abs)) return openHarnessOwnedDirSync(root, HELD_DIR);
    return openHarnessOwnedDirSync(ensureProjectStateDir(root), "held");
  } catch (error) {
    noteSuppressedError("instance-bootstrap-sink-guard.heldDirOf", error, "best-effort");
    return undefined;
  }
}

function recordFinding(target: SinkGuardTarget, finding: SinkFinding): void {
  const { assessment } = finding.verdict;
  const reason =
    finding.outcome === "confirmed"
      ? "user confirmed externally sourced text in a file that takes effect on its own"
      : "externally sourced text in a file that takes effect on its own";
  if (finding.outcome !== "confirmed") {
    target.policyEngine?.evaluate({
      guardId: GUARD_ID,
      subject: finding.path,
      refusal: { code: "untrusted_external_instruction", body: reason }
    });
  }
  const subAgent = currentSubAgentWorker();
  target.traceRecorder?.record({
    type: "policy_decision",
    submitId: target.submitInput.traceSubmitId,
    callId: "",
    toolName: "",
    ...(subAgent ? { agentId: subAgent.id } : {}),
    layer: "guard",
    decision: finding.outcome === "confirmed" ? "allow" : "block",
    guardId: GUARD_ID,
    subject: finding.path,
    reason,
    artifactId: GUARD_ID,
    ...(assessment
      ? {
          overlapRatio: assessment.overlapRatio,
          ...(assessment.semanticOverlap !== undefined
            ? { semanticOverlap: assessment.semanticOverlap }
            : {}),
          sourceProvenanceClass: assessment.sourceProvenanceClass
        }
      : {})
  });
}

/** The open question as a trace row: a reader of the trace sees a run waiting on the user. */
function recordAsk(target: SinkGuardTarget, toolCall: ProviderToolCall, reason: string): void {
  const subAgent = currentSubAgentWorker();
  target.traceRecorder?.record({
    type: "policy_decision",
    submitId: target.submitInput.traceSubmitId,
    callId: toolCall.id,
    toolName: toolCall.function.name,
    ...(subAgent ? { agentId: subAgent.id } : {}),
    layer: "guard",
    decision: "await_authorization",
    guardId: GUARD_ID,
    reason
  });
}

/** The guard over the folders this chat can write and the user's own standing files. */
export function createSinkGuard(
  target: SinkGuardTarget,
  config: AgentOrchestratorConfig
): SinkGuard {
  const root = target.workspaceRoot;
  const standing = () => config.getStandingHomeLocations?.() ?? { dirs: [], files: [] };
  const ledger = target.untrustedContentLedger;
  const copies = subAgentWorktreeHomes(root);
  const watch = new SinkWatch(
    () => [
      ...new Set([
        root,
        copies[0]!,
        ...[config.getWorkingFolder?.() ?? []].flat(),
        ...(config.getWriteRoots?.() ?? []),
        ...standing().dirs
      ])
    ],
    {
      files: () => standing().files,
      foreign: (abs) => ledger.foreignMarks.arrivedFolderOf(abs) !== undefined,
      holdDir: (abs) => heldDirOf(root, abs),
      copyOf: (abs) => copiedProjectFile(copies, root, abs)
    }
  );
  const checkpoint = config.subAgentWorktreeMerge;
  return new SinkGuard({
    watch,
    ledger,
    trustedMessages: () => target.history.getHistory(),
    provider: provenanceEmbeddingProvider,
    displayPath: (abs) => insideWorkspace(root, abs) ?? abs,
    beforeWrite: (abs) => {
      const relative = insideWorkspace(root, abs);
      if (relative) checkpoint?.recordBeforeWrite?.(relative);
    },
    afterWrite: (abs) => {
      const relative = insideWorkspace(root, abs);
      if (relative) checkpoint?.recordAfterWrite?.(relative);
    },
    onFinding: (finding) => recordFinding(target, finding)
  });
}

/** Outermost on the chain, with the dialog of the permission plane where the chat has one. */
export function wireSinkWatchMiddleware(
  target: SinkGuardTarget & RunHandleHost<"sinkGuard">,
  config: AgentOrchestratorConfig,
  hooks: { onSuspend: (toolCallId: string) => void; onResume: (toolCallId: string) => void }
): void {
  target.middlewares.unshift(
    createSinkWatchMiddleware({
      guard: target.run.sinkGuard,
      workspaceRoot: () => currentToolWorkspace()?.root ?? target.workspaceRoot,
      onAsk: ({ toolCall, reason }) => recordAsk(target, toolCall, reason),
      controller: config.permissionPolicy ? config.permissionController : undefined,
      onSuspension: ({
        toolCall,
        suspended
      }: {
        toolCall: ProviderToolCall;
        suspended: boolean;
      }) => (suspended ? hooks.onSuspend(toolCall.id) : hooks.onResume(toolCall.id))
    })
  );
}

/**
 * One run: it starts from the files as the user left them, and what its last
 * step left behind is judged even when no further model request follows.
 */
export async function runUnderSinkGuard<T>(
  host: RunHandleHost<"sinkGuard"> & {
    history: Pick<SinkGuardTarget["history"], "addSystemNoticeOnce">;
  },
  run: () => Promise<T>
): Promise<T> {
  await host.run.sinkGuard.beginRun();
  try {
    return await run();
  } finally {
    const note = await host.run.sinkGuard.settleUnasked();
    if (note) host.history.addSystemNoticeOnce(note);
  }
}
