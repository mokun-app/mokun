/**
 * The user's Stop: ends the live run, withdraws its open asks, records the
 * outcome and leaves the composer queue to wait for the next send.
 */
import type { AgentStore } from "../store/agent-store.js";
import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { ControllerSessionState } from "./agent-controller-session-state.js";
import { cancelAllPermissionAsks } from "../permission/permission-ask-queue.js";
import { cancelAllUserInputAsks } from "../user-input-ask-queue.js";
import { unsteerComposerQueue } from "../composer-queue.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";

export interface RunStopHost {
  store: AgentStore;
  session: ControllerSessionState;
  deps: Pick<AgentControllerDeps, "cancelSideEffects">;
  /** Moves the FYIs no run took into the transcript of the stopped chat. */
  settlePassiveQueue: () => void;
}

export function stopConversationRun(host: RunStopHost, options: { silent?: boolean }): void {
  const { store, session, deps } = host;
  session.epoch += 1;
  session.eventBridge?.cancelInFlightTools("Stopped by user");
  // The orchestrator's cancel stops the shell commands its model and
  // sub-agents are waiting on — never their background handles, the user's
  // inspector terminal or another chat's work, so no process-global kill here.
  session.currentOrchestrator?.cancel();
  // MCP / other host-owned side effects (disconnect stdio clients, etc.).
  try {
    deps.cancelSideEffects?.();
  } catch (error) {
    noteSuppressedError("agent-controller-stop.cancel", error);
  }
  const state = store.getState();
  const runWasLive = state.generating || state.isLoading;
  if (state.pendingPermission) {
    cancelAllPermissionAsks(store);
  }
  if (state.pendingUserInput) {
    cancelAllUserInputAsks(store);
  }
  session.eventBridge?.settleStoppedTurn();
  store.setLoading(false);
  const stopped = phrase("error.stopped_by_user");
  store.setGenerationOutcome(
    "stopped",
    options.silent ? undefined : renderBasePhrase(stopped),
    undefined,
    options.silent ? undefined : stopped
  );
  // Steered items not yet injected fall back to "send after the run"; the
  // queue itself stays (the cancelled submit's finally does not flush it).
  store.setState((prev) => {
    const composerQueue = unsteerComposerQueue(prev.composerQueue);
    return { ...prev, isPaused: false, ...(composerQueue ? { composerQueue } : {}) };
  });
  if (runWasLive && !options.silent) store.applyNotice("run_stopped", {});
  host.settlePassiveQueue();
}
