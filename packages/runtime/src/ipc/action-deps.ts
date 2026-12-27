/** Which conversation's deps an IPC action runs against. */

import type { IpcServerDeps } from "./ipc-server-deps.js";
import { IpcRequestError } from "./ipc-request-error.js";
import {
  IPC_CANVAS_METHODS,
  IPC_DESIGN_HISTORY_METHODS,
  IPC_DESIGN_REQUEST_METHODS,
  IPC_SESSION_SCOPED_METHODS
} from "./protocol.js";

/**
 * The deps an action runs against, resolved ONCE per action: the envelope's
 * conversation, or the focused one when `bindFocused` (an action on ONE chat
 * that names none). The conversation's store, controller, checkpoints, folder
 * and pins are then fixed for the whole action — the shared deps expose the
 * focused chat through getters, so an `await` followed by a focus change would
 * otherwise retarget the rest of the action into another chat.
 */
export function resolveActionDeps(
  deps: IpcServerDeps,
  sessionId?: string,
  bindFocused = false
): IpcServerDeps {
  const named = sessionId?.trim();
  if (!named && !bindFocused) return deps;
  const focusedId = deps.store.getState().sessionId;
  const target = named || focusedId;
  const scoped = deps.sessionDeps?.(target);
  if (!scoped) {
    if (target === focusedId) return deps;
    const message = `Session ${target} is not open in this runtime`;
    throw new IpcRequestError(404, message, "session_not_open");
  }
  // Own properties over the shared deps — `defineProperty`, not assignment:
  // the host's deps expose the focused conversation through getters.
  return Object.create(deps, Object.getOwnPropertyDescriptors(scoped)) as IpcServerDeps;
}

/**
 * Methods that may make a saved, not-live chat live for themselves (never
 * focus it): a send, the Design tab's page methods — its `?view=design`
 * route opens the owning chat the same way, so a page of a released chat
 * works in every view — and the saves an editor hands over as its chat leaves
 * the screen, which arrive once the chat is released.
 */
const SESSION_OPENING_METHODS = new Set<string>([
  "sendMessage",
  "updateEmailDraft",
  ...IPC_CANVAS_METHODS,
  ...IPC_DESIGN_REQUEST_METHODS,
  ...IPC_DESIGN_HISTORY_METHODS
]);

/**
 * `resolveActionDeps`, except that a send addressed to a saved chat that is
 * not live opens it in the background — the window keeps its chat (headless
 * session control, e.g. `mokun mcp`). `release` hands the chat back to the
 * host's idle policy once the action is done.
 */
export function acquireActionDeps(
  deps: IpcServerDeps,
  method: string,
  sessionId?: string
): { deps: IpcServerDeps; release: () => void } {
  const target = sessionId?.trim();
  if (
    target &&
    SESSION_OPENING_METHODS.has(method) &&
    target !== deps.store.getState().sessionId &&
    !deps.sessionDeps?.(target)
  ) {
    const opened = deps.openSessionDeps?.(target);
    if (opened) {
      const scoped = Object.create(
        deps,
        Object.getOwnPropertyDescriptors(opened.deps)
      ) as IpcServerDeps;
      return { deps: scoped, release: opened.release };
    }
  }
  const bindFocused = (IPC_SESSION_SCOPED_METHODS as ReadonlySet<string>).has(method);
  return { deps: resolveActionDeps(deps, sessionId, bindFocused), release: () => {} };
}
