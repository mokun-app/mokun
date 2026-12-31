/**
 * Sends the next queued follow-up once a run settles: the flush owns
 * `generating` while attachments resolve, requeues the item when the send fails
 * before admission, and chains to the following item.
 */

import type { AgentStore } from "../store/agent-store.js";
import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { ComposerItemTracker } from "../composer/composer-item-tracker.js";
import type { SendComposerOptions } from "../composer/send-composer.js";
import {
  type ComposerQueueItem,
  isPassiveQueueItem,
  nextComposerQueueFlushItem,
  queuedItemSendOptions,
  removeComposerQueueItem,
  requeueComposerQueueItem,
  shouldFlushComposerQueue
} from "../composer-queue.js";

/** What a flush reads and drives on its controller. */
export interface ComposerFlushHost {
  store: AgentStore;
  attachments: AgentControllerDeps["attachments"];
  flushItems: ComposerItemTracker;
  /** The controller's run epoch; admission and Stop both bump it. */
  epoch: () => number;
  /** How many times the user pressed Stop. */
  stopCount: () => number;
  send: (input: string, options: SendComposerOptions) => Promise<void>;
  /** Puts a passive item (an FYI, a harness note) into the transcript of the idle chat (`session-message-note.ts`). */
  note: (item: ComposerQueueItem) => void;
  /** The next item is being edited: the flush is owed until that ends. */
  waitForEdit: () => void;
}

/**
 * An FYI another session sent that no run took (it ended first, or was
 * stopped) joins the transcript now, in queue order: an idle chat keeps no
 * queue for it, and a chat released while idle would lose it.
 */
export function settlePassiveQueueItems(store: AgentStore, note: ComposerFlushHost["note"]): void {
  const state = store.getState();
  if (state.generating || state.isLoading) return;
  const passive = (state.composerQueue ?? []).filter(isPassiveQueueItem);
  if (passive.length === 0) return;
  const ids = new Set(passive.map((item) => item.id));
  store.setState((prev) => ({
    ...prev,
    composerQueue: (prev.composerQueue ?? []).filter((item) => !ids.has(item.id))
  }));
  for (const item of passive) note(item);
}

/**
 * When generation settles, send the next queued follow-up if any (`id`: the
 * item the user steered while idle). Safe to call from finally paths —
 * no-ops while still generating or mid-flush.
 */
export async function flushComposerQueue(host: ComposerFlushHost, id?: string): Promise<void> {
  if (id === undefined) settlePassiveQueueItems(host.store, host.note);
  const state = host.store.getState();
  if (
    !shouldFlushComposerQueue({
      generating: state.generating,
      queue: state.composerQueue,
      flushInFlight: host.flushItems.active
    })
  ) {
    return;
  }
  const item = nextComposerQueueFlushItem(state.composerQueue, id)!;
  if (id === undefined && item.editing) {
    host.waitForEdit();
    return;
  }
  host.flushItems.begin(item.id);
  const stopsBefore = host.stopCount();
  let sent = false;
  const epochBefore = host.epoch();
  // Admission bumps the epoch (`sendComposerImpl`), a Stop bumps it too.
  const admitted = () => host.epoch() - epochBefore > host.stopCount() - stopsBefore;
  // The flush owns `generating` from here: resolving attachments and the
  // prompt hook await before the send marks it, and a user send in that gap
  // would skip the queue and cancel the run this flush starts.
  host.store.setState((prev) => ({
    ...prev,
    generating: true,
    composerQueue: removeComposerQueueItem(prev.composerQueue, item.id)
  }));
  try {
    const ids = [...(item.imageAttachmentIds ?? []), ...(item.documentAttachmentIds ?? [])];
    const resolved = host.attachments
      ? await host.attachments.resolve(ids)
      : { images: [], documents: [], missing: ids };
    const attachmentFailures = resolved.missing.map((id) => ({
      label: id,
      path: "",
      code: "attachment_missing",
      message: "The queued attachment expired before the message was sent."
    }));
    try {
      await host.send(item.text, {
        imageAttachments: resolved.images,
        documentAttachments: resolved.documents,
        ...(attachmentFailures.length > 0 ? { attachmentFailures } : {}),
        ...queuedItemSendOptions(item)
      });
      sent = true;
      if (!admitted()) host.store.setState((prev) => ({ ...prev, generating: false }));
    } finally {
      await host.attachments?.releaseRun(ids);
    }
  } catch (error) {
    console.error("[agent-controller] flushComposerQueue failed:", error);
    // Failed before the send took the message: the user's text goes back to
    // its queue position instead of vanishing.
    host.store.setState((prev) => ({
      ...prev,
      generating: false,
      isLoading: false,
      ...(admitted() ? {} : { composerQueue: requeueComposerQueueItem(prev.composerQueue, item) })
    }));
    host.store.applyNotice("start_failed", {
      source: "queued_message",
      detail: String(error)
    });
  } finally {
    host.flushItems.end(item.id, sent);
  }
  // The flushed run's own settle hook ran while this flush was in flight (a
  // no-op), so the chain continues here — one item per settled run, until
  // the user stops one.
  if (sent && host.stopCount() === stopsBefore) void flushComposerQueue(host);
}
