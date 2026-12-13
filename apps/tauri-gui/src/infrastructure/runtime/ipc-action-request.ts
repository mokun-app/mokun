/**
 * The one action-envelope builder. One runtime hosts
 * several live chats; a method that acts on ONE conversation carries the
 * displayed chat's id as the envelope `sessionId`, so a focus change racing
 * the request can never route it into another chat. No other method carries
 * it (absent = the runtime's focused chat).
 *
 * `SESSION_SCOPED_METHODS` is the runtime's own list (browser entry
 * `IPC_SESSION_SCOPED_METHOD_NAMES`, contract
 * `contracts/ipc-session-scoped-methods.json`) — never a client copy.
 */

import { IPC_SESSION_SCOPED_METHOD_NAMES, type IpcRequest } from "@mokun/runtime/ipc/browser";

export const SESSION_SCOPED_METHODS: ReadonlySet<string> = new Set(IPC_SESSION_SCOPED_METHOD_NAMES);

/** The envelope `sessionId` for `method`, or undefined when it must be absent. */
export function envelopeSessionId(
  method: string,
  displayedSessionId: string | null | undefined
): string | undefined {
  if (!SESSION_SCOPED_METHODS.has(method)) return undefined;
  return displayedSessionId ? displayedSessionId : undefined;
}

/** `{ id, method, params?, sessionId? }` with absent fields omitted (not `undefined`). */
export function buildIpcActionRequest(
  id: string,
  method: string,
  params: unknown,
  displayedSessionId: string | null | undefined
): IpcRequest {
  const sessionId = envelopeSessionId(method, displayedSessionId);
  return {
    id,
    method,
    ...(params === undefined ? {} : { params }),
    ...(sessionId === undefined ? {} : { sessionId })
  };
}
