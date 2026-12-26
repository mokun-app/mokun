/**
 * FIFO permission-ask queue — one dialog slot (`pendingPermission`), many waiters.
 *
 * Parallel tool batches can each hit `ask` at once; superseding the prior prompt
 * auto-denied still-waiting tools (`permission denied: superseded`). Queue
 * waiters instead and promote the next entry when the head resolves.
 * The queue itself is the shared `interaction-slot-queue` mechanism.
 */

import type { AgentStore } from "../store/agent-store.js";
import type { AgentState } from "../../contracts/agent-state.js";
import { createInteractionSlotQueue, type QueuedInteraction } from "../interaction-slot-queue.js";
import {
  normalizePermissionResolution,
  type PermissionResolution
} from "../../permissions/permission-resolution.js";

export type ParkedPermissionAsk = NonNullable<AgentState["pendingPermission"]>;

export type PermissionAskEnqueueSlot = QueuedInteraction<ParkedPermissionAsk>;

const queue = createInteractionSlotQueue<ParkedPermissionAsk>({
  read: (store) => store.getState().pendingPermission,
  write: (store, entry) => store.setPendingPermission(entry),
  clear: (store) => store.clearPendingPermission()
});

/**
 * Park a permission ask. Returns whether this slot is the visible head (vs queued).
 */
export function enqueuePermissionAsk(store: AgentStore, slot: PermissionAskEnqueueSlot): boolean {
  return queue.enqueue(store, slot);
}

/** Resolve the visible prompt and show the next queued ask, if any. */
export function completePermissionAsk(
  store: AgentStore,
  resolution: boolean | PermissionResolution
): void {
  const current = store.getState().pendingPermission;
  if (!current) return;
  const normalized = normalizePermissionResolution(resolution);
  current.resolve(normalized);
  queue.advance(store);
}

/** Stop / session cancel — reject every waiter, not only the visible dialog. */
export function cancelAllPermissionAsks(store: AgentStore): void {
  queue.drain(store, (entry) => entry.resolve({ allowed: false, code: "cancelled" }));
}

export function pendingPermissionQueueDepth(store: AgentStore): number {
  return queue.depth(store);
}
