/**
 * One dialog slot on `AgentState`, many waiters — the shared mechanism behind
 * every runtime→GUI pause that parks a `resolve` callback (permission asks,
 * user-input questions).
 *
 * The store exposes a single visible slot per interaction kind. Parallel
 * askers (tool batches, sub-agents, MCP elicitation, skill-hook consent) must
 * never overwrite that slot: an overwritten entry's promise would stay pending
 * forever, and an in-flight answer could land on the wrong question. Waiters
 * queue FIFO here and are promoted when the visible head settles.
 */

import type { AgentStore } from "./store/agent-store.js";

export interface InteractionSlot<T> {
  read: (store: AgentStore) => T | null | undefined;
  write: (store: AgentStore, entry: T) => void;
  clear: (store: AgentStore) => void;
}

export interface QueuedInteraction<T> {
  entry: T;
}

export interface InteractionSlotQueue<T> {
  /** Show `slot` when the slot is free, else queue it. Returns whether it is the visible head. */
  enqueue: (store: AgentStore, slot: QueuedInteraction<T>) => boolean;
  /** The visible head was settled by the caller: show the next waiter, or clear the slot. */
  advance: (store: AgentStore) => void;
  /** Settle the head and every waiter with `settle` (stop / session cancel), then clear. */
  drain: (store: AgentStore, settle: (entry: T) => void) => void;
  /** Queued entries (not yet visible). */
  waiting: (store: AgentStore) => readonly T[];
  /** Visible head + waiters. */
  depth: (store: AgentStore) => number;
}

export function createInteractionSlotQueue<T>(slot: InteractionSlot<T>): InteractionSlotQueue<T> {
  const queues = new WeakMap<AgentStore, QueuedInteraction<T>[]>();
  const waitersOf = (store: AgentStore): QueuedInteraction<T>[] => {
    let waiting = queues.get(store);
    if (!waiting) {
      waiting = [];
      queues.set(store, waiting);
    }
    return waiting;
  };
  const show = (store: AgentStore, next: QueuedInteraction<T>): void => {
    slot.write(store, next.entry);
  };

  return {
    enqueue(store, next) {
      if (slot.read(store) == null) {
        show(store, next);
        return true;
      }
      waitersOf(store).push(next);
      return false;
    },
    advance(store) {
      const next = waitersOf(store).shift();
      if (next) show(store, next);
      else slot.clear(store);
    },
    drain(store, settle) {
      const head = slot.read(store);
      const waiting = waitersOf(store).splice(0);
      if (head != null) settle(head);
      for (const queued of waiting) settle(queued.entry);
      slot.clear(store);
    },
    waiting(store) {
      return waitersOf(store).map((queued) => queued.entry);
    },
    depth(store) {
      return waitersOf(store).length + (slot.read(store) == null ? 0 : 1);
    }
  };
}
