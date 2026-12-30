import { AsyncLocalStorage } from "node:async_hooks";

import type { SandboxWideningStore } from "../../sandbox/types.js";

/**
 * A plain yes to an ask that named a file or host opens it for the approved
 * call alone: the permission middleware runs that call inside
 * {@link withOneRunWidening}, and the shell starts its process under this store
 * instead of the chat's. Ambient, never a tool argument, so a model cannot
 * widen its own sandbox.
 */
const oneRun = new AsyncLocalStorage<SandboxWideningStore>();

export function withOneRunWidening<T>(
  store: SandboxWideningStore | undefined,
  fn: () => Promise<T>
): Promise<T> {
  return store ? oneRun.run(store, fn) : fn();
}

/** The widening the running call starts its processes under: its own, else the chat's. */
export function wideningOfCall(
  chat: SandboxWideningStore | undefined
): SandboxWideningStore | undefined {
  return oneRun.getStore() ?? chat;
}
