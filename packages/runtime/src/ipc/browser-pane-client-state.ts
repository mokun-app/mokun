/**
 * The pane state as a client reads it: the host's own state, with what only
 * the chat knows joined on: the shell task of this chat that serves a failed
 * address (`loadError.task`) and whether a "before" of the active page was
 * kept (`baseline`). The host knows pages, not the chat's tasks or its
 * folder, so the join happens where the conversation is known — the state
 * snapshot and the frame answer.
 */

import { BrowserPaneBaselines, baselineKey } from "../tools/browser-pane/browser-pane-baselines.js";
import { paneDeviceOf } from "../tools/browser-pane/browser-pane-capture.js";
import { devTaskOfUrl } from "../tools/browser-pane/browser-pane-dev-task.js";
import type { BrowserPaneHost } from "../tools/browser-pane/browser-pane-host.js";
import type { BrowserPaneState } from "../tools/browser-pane/browser-pane-types.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

type ClientStateDeps = {
  store: Pick<IpcServerDeps["store"], "getState">;
  agentController: Pick<IpcServerDeps["agentController"], "workspaceRoot">;
};

/** The chat's "before" of the page `state` shows, when the chat keeps one. */
export function baselineOfState(
  deps: ClientStateDeps,
  state: BrowserPaneState
): BrowserPaneState["baseline"] {
  const device = paneDeviceOf(state.emulation);
  const key = baselineKey(state.url, device);
  if (!key) return undefined;
  const held = new BrowserPaneBaselines(
    deps.agentController.workspaceRoot,
    deps.store.getState().sessionId
  ).peek(key);
  return held ? { at: held.at, device: held.device } : undefined;
}

export function browserPaneClientState(
  deps: ClientStateDeps,
  host: BrowserPaneHost | undefined
): BrowserPaneState | null {
  const state = host?.state() ?? null;
  if (!state) return state;
  const baseline = baselineOfState(deps, state);
  const task = state.loadError
    ? devTaskOfUrl(
        {
          shellRoot: deps.agentController.workspaceRoot,
          sessionId: deps.store.getState().sessionId
        },
        state.loadError.url
      )
    : undefined;
  if (!baseline && !task) return state;
  return {
    ...state,
    ...(task && state.loadError ? { loadError: { ...state.loadError, task } } : {}),
    ...(baseline ? { baseline } : {})
  };
}
