/**
 * The browser pane's start page over IPC (`browserPaneLaunchpad`,
 * `browserPaneStartScript`, `browserPaneRecentPages`, `browserPaneDevOrigins`,
 * `browserPaneRestartTask`): the projection and the
 * script start live in `tools/definitions/handlers/browser-pane-launchpad.ts`, the
 * visited pages in `BrowserPaneVisits`. The deps are the displayed
 * conversation's, like every `browserPane*` method.
 */

import { redactBrowserPaneUrl } from "../../tools/browser-pane/browser-pane-url-redaction.js";
import type { BrowserPaneHost } from "../../tools/browser-pane/browser-pane-host.js";
import {
  announcedOriginsOfSession,
  isDevServerUrl,
  openableOrigins
} from "../../tools/browser-pane/browser-pane-dev-origins.js";
import {
  buildLaunchpad,
  restartChatTask,
  startProjectScript,
  type LaunchpadScope
} from "../../tools/definitions/handlers/browser-pane-launchpad.js";
import { normalizeBrowserPaneUrl } from "../../tools/browser-pane/browser-pane-url.js";
import { asRecordOrEmpty } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

/**
 * Pages listed by default.
 * @provenance design
 */
const RECENT_PAGES_DEFAULT = 50;
/**
 * Addresses one `add` takes; a compare list is a handful.
 * @provenance cap
 */
const RECENT_PAGES_ADD_MAX = 100;

function scopeOf(deps: Pick<IpcServerDeps, "agentController" | "store">): LaunchpadScope {
  return {
    shellRoot: deps.agentController.workspaceRoot,
    sessionId: deps.store.getState().sessionId
  };
}

export function userLaunchpad(
  deps: Pick<IpcServerDeps, "agentController" | "store">,
  host: BrowserPaneHost
): unknown {
  return { success: true, ...buildLaunchpad(scopeOf(deps), host.visits) };
}

export async function userStartScript(
  deps: Pick<IpcServerDeps, "agentController" | "store">,
  params: unknown,
  remote: boolean
): Promise<unknown> {
  // A script runs a command a cloned repository may have written; only this machine's user starts one.
  if (remote) return { success: false, error: "Scripts start from this computer only." };
  const name = asRecordOrEmpty(params).name;
  if (typeof name !== "string" || !name) return { success: false, error: "name is required" };
  return startProjectScript(scopeOf(deps), name);
}

/** This chat's dev origins without a port probe, and whether `url` is a page of one (`isDevServerUrl`'s alias rules). */
export function userDevOrigins(
  deps: Pick<IpcServerDeps, "agentController" | "store">,
  params: unknown
): unknown {
  const { shellRoot, sessionId } = scopeOf(deps);
  const origins = announcedOriginsOfSession(shellRoot, sessionId);
  const url = asRecordOrEmpty(params).url;
  return {
    success: true,
    origins: openableOrigins(origins),
    ...(typeof url === "string" ? { isDevOrigin: isDevServerUrl(url, origins) } : {})
  };
}

/** Run a task of this chat again (a server that crashed or hangs); the command is the one the chat ran. */
export async function userRestartTask(
  deps: Pick<IpcServerDeps, "agentController" | "store">,
  params: unknown,
  remote: boolean
): Promise<unknown> {
  // It runs a command again that may come from a cloned repository; only this machine's user restarts it.
  if (remote) return { success: false, error: "Tasks restart from this computer only." };
  const taskId = asRecordOrEmpty(params).taskId;
  if (typeof taskId !== "string" || !taskId) return { success: false, error: "taskId is required" };
  return restartChatTask(scopeOf(deps), taskId);
}

/** Addresses of `add` as the pane shows them; what is no web or file address is dropped. */
function addedPages(host: BrowserPaneHost, add: unknown): void {
  if (!Array.isArray(add)) return;
  for (const entry of add.slice(0, RECENT_PAGES_ADD_MAX)) {
    const { url, title } = asRecordOrEmpty(entry);
    if (typeof url !== "string") continue;
    const normalized = normalizeBrowserPaneUrl(url);
    if (!normalized.ok) continue;
    host.visits.add(redactBrowserPaneUrl(normalized.url), typeof title === "string" ? title : "");
  }
}

export function userRecentPages(host: BrowserPaneHost, params: unknown, remote: boolean): unknown {
  if (remote) return { success: false, error: "Recent pages are read from this computer only." };
  const input = asRecordOrEmpty(params);
  addedPages(host, input.add);
  const limit =
    typeof input.limit === "number" && Number.isFinite(input.limit) && input.limit > 0
      ? Math.floor(input.limit)
      : RECENT_PAGES_DEFAULT;
  return { success: true, persisted: host.visits.persists, pages: host.visits.recent(limit) };
}
