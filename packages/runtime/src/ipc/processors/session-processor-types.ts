import type { IpcServerDeps } from "../ipc-server-deps.js";

export interface SessionProcessorContext {
  deps: IpcServerDeps;
  broadcastSessionListUpdated(): void;
  broadcastState?: () => void;
}

/** One action family member: returns the wire `result` the dispatcher wraps. */
export type SessionHandler = (
  context: SessionProcessorContext,
  params: unknown,
  method: string
) => unknown;
