/**
 * How a session message reaches the target chat, and how its sender learns
 * that a request ended. What the sender declared (`intent`) decides, not the
 * target's status alone:
 *
 * - a running chat reads any message at its next step (a steered queue item);
 * - an idle chat starts a run for a `request` or a `reply` (the receiver was
 *   asked for work, or waits for the answer), and for an `inform` it only keeps
 *   a note in its transcript (`session-message-note.ts`) — an FYI never costs a
 *   run.
 */
import type { AgentStore } from "../store/agent-store.js";
import type { RunOutcome } from "../../contracts/agent-state.js";
import type { SessionMessageOrigin } from "../../contracts/store-message.js";
import {
  normalizeComposerQueueItem,
  resolveComposerSendDisposition,
  type ComposerQueueItem
} from "../composer/composer-queue.js";
import type { SessionMessageEndpoint } from "./session-messages.js";

/** `steered`: a running chat reads it at its next step; `noted`: kept in an idle chat; `started`: an idle chat runs with it. */
export type SessionDelivery = "steered" | "noted" | "started";

export function deliverSessionMessage(
  target: SessionMessageEndpoint,
  text: string,
  origin: SessionMessageOrigin
): { delivery: SessionDelivery; queuedId?: string; sent?: Promise<"ok" | "failed"> } {
  if (resolveComposerSendDisposition(target.store.getState().generating) === "enqueue") {
    // Plain text is always steerable; the run takes it at its next boundary.
    const item = normalizeComposerQueueItem({ text, steer: true, fromSession: origin });
    if (item) target.controller.enqueueComposerFollowUp(item);
    return { delivery: "steered", ...(item ? { queuedId: item.id } : {}) };
  }
  if (origin.intent === "inform") {
    target.controller.noteSessionMessage(text, origin);
    return { delivery: "noted" };
  }
  const sent = target.controller.sendComposer(text, { fromSession: origin }).then(
    () => "ok" as const,
    (error: unknown) => {
      console.error("[session-messages] delivery failed:", error);
      target.store.setState((prev) => ({ ...prev, generating: false, isLoading: false }));
      target.store.applyNotice("start_failed", {
        source: "session_message",
        detail: String(error)
      });
      return "failed" as const;
    }
  );
  return { delivery: "started", sent };
}

/**
 * The harness's note to a chat (`recordHarnessNote`): a running chat takes it at
 * its next boundary, an idle one keeps it at once. It starts no run.
 */
export function deliverHarnessNotice(
  target: SessionMessageEndpoint,
  notice: NonNullable<ComposerQueueItem["notice"]>,
  text: string
): void {
  if (resolveComposerSendDisposition(target.store.getState().generating) === "enqueue") {
    const item = normalizeComposerQueueItem({ text, steer: true, notice });
    if (item) target.controller.enqueueComposerFollowUp(item);
    return;
  }
  target.controller.noteHarnessNotice(notice, text);
}

/**
 * Watches the run that took a request. `onSettled` fires once when it ends: the
 * chat is idle again (and, for a steered item, the item has left its queue — a
 * run that ended before the boundary hands it to the next one); `outcome` is
 * how it ended, a stop settles at once. `onWaiting` fires once when the run
 * stops on the user (a permission ask or a question): such a run never ends by
 * itself, so without it the sender would wait in silence. `sent` (a started
 * run's send) settling before any run was seen ends the watch too: the send
 * failed or never began a run, and a later run is not this one.
 */
export function watchRequestRun(
  store: AgentStore,
  watch: {
    queuedId: string | undefined;
    sent: Promise<"ok" | "failed"> | undefined;
    onSettled: (outcome: RunOutcome | undefined) => void;
    onWaiting: (waitingFor: "permission" | "answer") => void;
  }
): void {
  let armed = store.getState().generating;
  let told = false;
  const stop = store.subscribe((state) => {
    if (state.generating || state.isLoading) {
      armed = true;
      const waitingFor = state.pendingPermission
        ? "permission"
        : state.pendingUserInput
          ? "answer"
          : null;
      if (waitingFor && !told) {
        told = true;
        watch.onWaiting(waitingFor);
      }
      return;
    }
    if (!armed) return;
    const { queuedId } = watch;
    const stillQueued =
      queuedId !== undefined && state.composerQueue?.some((i) => i.id === queuedId);
    if (stillQueued && state.lastRunOutcome !== "cancelled") {
      armed = false;
      return;
    }
    stop();
    watch.onSettled(state.lastRunOutcome);
  });
  void watch.sent?.then((result) => {
    if (armed) return;
    stop();
    watch.onSettled(result === "failed" ? "failed" : undefined);
  });
}
