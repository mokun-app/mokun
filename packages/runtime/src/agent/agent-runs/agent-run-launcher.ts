// ── Agent run launcher ──────────────────────────────────────────────────────
// Start a run: a new chat in the agent's project (app-wide agents in the shared
// chat space) that the user did not open. Pattern: `mokun exec` (`runExec`) and
// the side task (`workbench-wiring.ts`) — a background session, then the
// instruction as the composer text. Policy (may it start? is it listed?) stays
// in the runtime's run policy; this resolves scopes and wires the pieces.
import { agentRunUntrustedInput } from "./run-policy.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { withSessionThinkingState } from "../store/agent-store-session-reducers.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import type { SessionRunOrigin } from "../../sessions/session-run-origin.js";

import { fetchPullRequestHead } from "../../tools/git/git-pr-branch.js";
import { pullRequestWorktreeBranch } from "../../tools/session-worktree-homes.js";
import { ownProcessStartedAt } from "../../platform/process-liveness.js";
import { agentTitle, runProjectOf, type AgentProject } from "./agent-catalog.js";
import { entryNotifyMode } from "./agent-trigger-state.js";
import { acquireRunChat, type RunChat } from "./agent-run-chat.js";
import { deliverWhenCompleted } from "./agent-run-delivery.js";
import { applyAgentGrants, clearRunPowers, isUnattendedTrigger } from "./agent-run-grants.js";
import { startDryRun } from "./agent-dry-run.js";
import { endpointOf, laneBook } from "./agent-run-lane.js";
import { agentRunHub } from "./agent-run-hub.js";
import { setRunReadFolders } from "./agent-run-read-folders.js";
import type { AgentRunRequest, AgentRunStart } from "./agent-run-start.js";

import type { RunChatScope } from "./run-host-views.js";
import type { LaunchHost } from "./agent-run-start.js";
import { buildRunPrompt } from "./agent-run-prompt.js";
import { reservationKey, decideStart, decideLane, preflightGate } from "./agent-run-admission.js";
import {
  recordWhenSaved,
  sendRun,
  releaseAttachments,
  finishOfRun,
  queueBehindRunningTurn
} from "./agent-run-turn.js";
import { runScript } from "./agent-script-run.js";

export type { AgentRunRequest, AgentRunStart };

/**
 * Start a run. The agent is reserved before the first await, so two starts
 * racing through the preflight cannot both run: the second sees the first.
 */
export async function startAgentRun<S extends RunChatScope>(
  ctx: LaunchHost<S>,
  request: AgentRunRequest
): Promise<AgentRunStart> {
  // Chat projects belong to the chat runtime: a code workspace is not where their runs live.
  if (!ctx.isChatMode && request.project.projectId !== "") {
    return { status: "refused", code: "wrong_runtime" };
  }
  const home = runProjectOf(ctx, request.project, request.entry);
  const early = decideStart(ctx, request, home);
  if (early) return early;
  const key = reservationKey(home, request.entry);
  const book = laneBook(ctx);
  book.reserve(key, endpointOf(ctx, request.entry));
  try {
    const waiting = await decideLane(ctx, request, key);
    if (waiting) return waiting;
    const gated = await preflightGate(ctx, request, home);
    return gated ?? (await launchRun(ctx, request, home));
  } finally {
    book.release(key);
  }
}

async function launchRun<S extends RunChatScope>(
  ctx: LaunchHost<S>,
  request: AgentRunRequest,
  home: AgentProject
) {
  // Fetched before there is a chat: a start GitHub refuses leaves no empty one behind.
  const start =
    request.pullRequest && (await fetchPullRequestHead(home.root, request.pullRequest.head));
  const { sessionId, scope, opened, reused } = acquireRunChat(
    ctx,
    agentRunHub(ctx).ledger,
    request.entry,
    home,
    { ownFolder: request.pullRequest !== undefined }
  );
  const hub = agentRunHub(ctx);
  let recorded = false;
  try {
    const folder = start
      ? await ctx.runSessions.provisionWorktree(
          sessionId,
          pullRequestWorktreeBranch(sessionId, start.pullRequest),
          start
        )
      : home.root;
    return beginRun(ctx, request, { ...home, folder }, { sessionId, scope, opened, reused }, () => {
      recorded = true;
    });
  } catch (error) {
    // Whatever throws after the chat is open must not leave a running record or an open scope behind.
    noteSuppressedError("agent-run-launcher.launch", error, "best-effort");
    if (recorded) {
      hub.ledger.update(sessionId, {
        status: "failed",
        endedAt: Date.now(),
        error: unknownErrorMessage(error)
      });
    }
    clearRunPowers(ctx, sessionId);
    if (start) void ctx.runSessions.releaseWorktree(sessionId);
    opened.release();
    releaseAttachments(ctx, request.attachments ?? []);
    throw error;
  }
}

/** The chat's origin and the ledger record of a run that starts now. */
function runRecordOf(
  request: AgentRunRequest,
  home: AgentProject,
  sessionId: string,
  startedAt: number
) {
  const { entry, kind } = request;
  const origin: SessionRunOrigin = {
    agent: entry.name,
    trigger: kind,
    startedAt: new Date(startedAt).toISOString(),
    ...(request.scheduledFor ? { scheduledFor: request.scheduledFor } : {}),
    ...(request.dryRun ? { dryRun: true as const } : {}),
    ...(request.files?.length ? { newFiles: [...request.files] } : {}),
    ...(request.pullRequest ? { pullRequest: request.pullRequest.origin } : {}),
    ...(request.extraText?.trim() ? { extraText: request.extraText.trim() } : {})
  };
  const run = {
    sessionId,
    agent: entry.name,
    projectRoot: home.root,
    trigger: kind,
    startedAt,
    status: "running" as const,
    pid: process.pid,
    pidStartedAt: ownProcessStartedAt(),
    notifyMode: entryNotifyMode(entry),
    ...(request.dryRun ? { dryRun: true } : {}),
    ...(request.scheduledFor ? { scheduledFor: request.scheduledFor } : {})
  };
  return { origin, run };
}

/** Model and thinking the definition sets on the run chat before the first turn. */
function applyRunModel(store: RunChatScope["store"], entry: AgentCatalogEntry): void {
  if (entry.model) {
    store.setState((prev) => ({
      ...prev,
      activeModel: entry.model!.id,
      activeProvider: entry.model!.provider
    }));
  }
  // The definition decides on every run, so a reused chat follows an edit and no `thinking` returns it to the app setting.
  store.setState((prev) => withSessionThinkingState(prev, entry.thinking));
}

/** The ledger record of a run that starts now (a reused chat's record restarts), with the chat's origin. */
function recordRunStart(
  ctx: LaunchHost,
  request: AgentRunRequest,
  home: AgentProject,
  sessionId: string,
  reused: boolean
) {
  const hub = agentRunHub(ctx);
  const startedAt = Date.now();
  const { origin, run } = runRecordOf(request, home, sessionId, startedAt);
  if (reused) hub.ledger.restart(sessionId, run);
  else hub.ledger.start(run);
  return { origin, startedAt };
}

/** What the run's chat gets beside its powers: the definition's skills, and for a preview the simulated writes. */
function equipRun<S extends RunChatScope>(
  ctx: LaunchHost<S>,
  scope: S,
  request: AgentRunRequest,
  home: AgentProject
): void {
  // A skill loads as one the user picked in chat: the same activation a typed `/skill` makes.
  for (const skillId of request.entry.skills ?? []) scope.skillService.activateForCommand(skillId);
  if (request.dryRun) startDryRun(ctx, scope, request.entry, home);
}

/** The grants and read folders the run's own turn works under. */
function takeRunPowers(ctx: LaunchHost, sessionId: string, request: AgentRunRequest): void {
  const { entry, kind } = request;
  applyAgentGrants(ctx, sessionId, isUnattendedTrigger(kind) ? (entry.grants ?? []) : []);
  setRunReadFolders(ctx, sessionId, request.readFolders ?? []);
}

function deliverRunAnswer(
  ctx: LaunchHost,
  entry: AgentCatalogEntry,
  sessionId: string,
  startedAt: number,
  store: RunChatScope["store"]
): void {
  deliverWhenCompleted({
    ledger: agentRunHub(ctx).ledger,
    entry,
    sessionId,
    startedAt,
    messages: () => store.getState().messages
  });
}

function beginRun<S extends RunChatScope>(
  ctx: LaunchHost<S>,
  request: AgentRunRequest,
  home: AgentProject & { folder: string },
  chat: RunChat<S>,
  markRecorded: () => void
) {
  const { entry, kind } = request;
  const hub = agentRunHub(ctx);
  const { sessionId, scope, opened, reused } = chat;
  const { store } = opened.deps;
  applyRunModel(store, entry);
  // Unattended runs have nobody to ask: only the agent's grants pass unasked.
  // A run the user starts keeps the normal approvals — also in a chat an
  // earlier unattended run left its grants on. A start that queues behind the
  // chat's running turn takes its powers when its own turn begins: until then
  // the turn in front keeps the ones it was given.
  const queued = reused && store.getState().generating;
  const takePowers = () => takeRunPowers(ctx, sessionId, request);
  if (!queued) takePowers();
  equipRun(ctx, scope, request, home);

  const { origin, startedAt } = recordRunStart(ctx, request, home, sessionId, reused);
  markRecorded();
  const stopRecording = recordWhenSaved(ctx, scope, origin, agentTitle(entry));
  if (entry.mode === "script" && entry.script) {
    runScript(ctx, {
      scope,
      sessionId,
      entry,
      cwd: home.folder,
      stopRecording,
      release: opened.release
    });
    return { status: "started" as const, sessionId };
  }
  laneBook(ctx).hold(sessionId, endpointOf(ctx, entry));
  const prompt = buildRunPrompt(entry, request);
  // A preview never delivers: its simulated answer is not a result.
  if (!request.dryRun) deliverRunAnswer(ctx, entry, sessionId, startedAt, store);
  const finish = finishOfRun(ctx, {
    sessionId,
    store,
    dryRun: request.dryRun,
    stopRecording,
    release: opened.release
  });
  // The persistent chat may still be answering: this run waits its turn there.
  const attachments = request.attachments ?? [];
  const untrustedInput = agentRunUntrustedInput(kind, request);
  if (
    queued &&
    queueBehindRunningTurn(ctx, {
      scope,
      sessionId,
      prompt,
      attachments,
      untrustedInput,
      takePowers,
      finish,
      stopRecording,
      release: opened.release
    })
  ) {
    return { status: "started" as const, sessionId };
  }
  if (queued) takePowers();
  void sendRun(
    ctx,
    scope,
    prompt,
    (error) => hub.ledger.update(sessionId, { status: "failed", endedAt: Date.now(), error }),
    attachments,
    untrustedInput
  ).finally(() => {
    finish();
    releaseAttachments(ctx, attachments);
  });
  return { status: "started" as const, sessionId };
}
