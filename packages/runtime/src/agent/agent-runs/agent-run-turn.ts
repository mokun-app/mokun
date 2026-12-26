// ── Agent run turn ──────────────────────────────────────────────────────────
// The run chat's side of a start: its list entry, the send and its end.
import { enqueueRun, watchQueuedRun } from "./agent-run-chat.js";
import { agentRunHub } from "./agent-run-hub.js";
import { endDryRun } from "./agent-dry-run-state.js";
import { clearRunPowers } from "./agent-run-grants.js";
import { isTerminalStatus } from "./run-policy.js";
import { finalAnswerOf } from "../sub-agent/quiet-run.js";
import { sessionActivityOf } from "../session/session-activity.js";
import type { RunChatScope } from "./run-host-views.js";
import type { LaunchHost } from "./agent-run-start.js";
import type { SessionRunOrigin } from "../../sessions/session-run-origin.js";
import type { SubmitUntrustedInput } from "../provenance/untrusted-content-ledger.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

/**
 * The run chat enters the list (and gets its origin and title) once it holds a
 * user message: a session file exists from then on, and not before.
 */
export function recordWhenSaved<S extends RunChatScope>(
  ctx: LaunchHost<S>,
  scope: S,
  origin: SessionRunOrigin,
  title: string
): () => void {
  let done = false;
  const attempt = () => {
    if (done || !scope.store.getState().messages.some((m) => m.role === "user")) return;
    done = true;
    ctx.runSessions.save(scope);
    ctx.runSessions.setOrigin(scope.sessionId, origin);
    ctx.runSessions.rename(scope.sessionId, title);
    ctx.ipcServer.broadcastSessionListUpdated();
  };
  const unsubscribe = scope.store.subscribe(attempt);
  attempt();
  return unsubscribe;
}

export async function sendRun(
  ctx: LaunchHost,
  scope: RunChatScope,
  text: string,
  onFailed: (message: string) => void,
  attachments: readonly string[] = [],
  untrustedInput?: SubmitUntrustedInput
): Promise<void> {
  try {
    await ctx.ensureWorkspaceBoundaryReady();
    await ctx.mcpStacks.ensure(ctx.mcpStacks.rootFor(scope));
    // The registry's own resolution: what a normal send hands the first turn.
    const resolved = attachments.length > 0 ? await ctx.attachments.resolve(attachments) : null;
    const options = {
      ...(resolved
        ? { imageAttachments: resolved.images, documentAttachments: resolved.documents }
        : {}),
      ...(untrustedInput ? { untrustedInput } : {})
    };
    if (Object.keys(options).length > 0) await scope.controller.sendComposer(text, options);
    else await scope.controller.sendComposer(text);
  } catch (error) {
    noteSuppressedError("agent-run-launcher.send", error, "best-effort");
    scope.store.setState((prev) => ({ ...prev, generating: false, isLoading: false }));
    scope.store.applyNotice("start_failed", {
      source: "side_task",
      detail: unknownErrorMessage(error)
    });
    onFailed(unknownErrorMessage(error));
  }
}

export function releaseAttachments(ctx: LaunchHost, attachments: readonly string[]): void {
  if (attachments.length === 0) return;
  ctx.attachments.markSent(attachments);
  void ctx.attachments.releaseRun(attachments);
}

/** How a run ends in its chat: the record follows the chat's state, the run's powers go. */
export function finishOfRun(
  ctx: LaunchHost,
  run: {
    sessionId: string;
    store: RunChatScope["store"];
    dryRun: boolean | undefined;
    stopRecording: () => void;
    release: () => void;
  }
): (clearPowers?: boolean) => void {
  const { sessionId, store } = run;
  const hub = agentRunHub(ctx);
  return (clearPowers = true) => {
    run.stopRecording();
    // A preview ends with its run: the chat goes on as a real one from here.
    if (run.dryRun) endDryRun(ctx, sessionId);
    const state = store.getState();
    hub.ledger.applyActivity(sessionId, sessionActivityOf(state), Date.now(), () =>
      finalAnswerOf(state.messages)
    );
    // A run still waiting in the queue (a later start of this chat) keeps the grants it was given.
    const record = hub.ledger.get(sessionId);
    if (clearPowers && record && isTerminalStatus(record.status) && !record.queuedItemId) {
      clearRunPowers(ctx, sessionId);
    }
    run.release();
    ctx.ipcServer.broadcastSessionListUpdated();
  };
}

/**
 * Puts a start into the queue of a chat that is still answering. True when the
 * start is dealt with: queued, or failed to queue. False = send it now.
 */
export function queueBehindRunningTurn<S extends RunChatScope>(
  ctx: LaunchHost<S>,
  run: {
    scope: S;
    sessionId: string;
    prompt: string;
    attachments: readonly string[];
    untrustedInput: SubmitUntrustedInput | undefined;
    takePowers: () => void;
    finish: (clearPowers?: boolean) => void;
    stopRecording: () => void;
    release: () => void;
  }
): boolean {
  const { scope, sessionId, prompt, attachments, untrustedInput } = run;
  const { takePowers, finish, stopRecording } = run;
  const hub = agentRunHub(ctx);
  let queuedItemId: string | null = null;
  try {
    queuedItemId = enqueueRun(ctx, scope, prompt, attachments, untrustedInput);
  } catch (error) {
    noteSuppressedError("agent-run-launcher.enqueue", error, "best-effort");
    hub.ledger.update(sessionId, {
      status: "failed",
      endedAt: Date.now(),
      error: unknownErrorMessage(error)
    });
    // The turn in front is not this run's: its powers stay as they are.
    finish(false);
    releaseAttachments(ctx, attachments);
    return true;
  }
  if (queuedItemId) {
    hub.ledger.update(sessionId, { queuedItemId });
    watchQueuedRun(ctx, scope, { sessionId, queuedItemId, takePowers });
    stopRecording();
    run.release();
    return true;
  }
  return false;
}
