/**
 * Which running Mokun runtime owns a chat. The Mac app runs one runtime per
 * open surface (the chat space, each code project); a chat is served by the
 * runtime it is live in, else the one of its project folder, else the chat
 * runtime.
 */
import type { SessionActivity } from "../agent/session/session-activity.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import {
  LiveRuntimeClient,
  type FetchLike,
  type LiveRuntimeEndpoint,
  type LiveRuntimeStateView
} from "./live-runtime-client.js";

export interface LiveRuntimeView {
  client: LiveRuntimeClient;
  state: LiveRuntimeStateView;
}

/** Every reachable runtime with its current state; unreachable ones are skipped. */
export async function loadLiveRuntimes(
  endpoints: readonly LiveRuntimeEndpoint[],
  fetchImpl?: FetchLike
): Promise<LiveRuntimeView[]> {
  const views = await Promise.all(
    endpoints.map(async (endpoint) => {
      const client = new LiveRuntimeClient(endpoint, fetchImpl);
      try {
        return { client, state: await client.state() };
      } catch (error) {
        // A runtime that stopped between lease read and request is simply not live.
        console.error(`[mokun mcp] runtime skipped: ${unknownErrorMessage(error)}`);
        return null;
      }
    })
  );
  return views.filter((view): view is LiveRuntimeView => view !== null);
}

/** The runtime a chat is live in, with its status. */
export function findLiveChat(
  views: readonly LiveRuntimeView[],
  sessionId: string
): { view: LiveRuntimeView; activity: SessionActivity } | undefined {
  for (const view of views) {
    const activity = view.state.sessionActivity[sessionId];
    if (activity) return { view, activity };
  }
  return undefined;
}

/** The runtime opened on this folder (a code project, or the chat space itself). */
export function runtimeForWorkspace(
  views: readonly LiveRuntimeView[],
  workspaceRoot: string,
  hashWorkspace: (root: string) => string
): LiveRuntimeView | undefined {
  const hash = hashWorkspace(workspaceRoot);
  return views.find(
    (view) => view.client.workspaceHash === hash || view.state.workspaceRoot === workspaceRoot
  );
}

export function chatRuntime(views: readonly LiveRuntimeView[]): LiveRuntimeView | undefined {
  return views.find((view) => view.client.mode === "chat") ?? views[0];
}

export function runtimeForChat(
  views: readonly LiveRuntimeView[],
  chat: { sessionId: string; workspaceRoot?: string | undefined },
  hashWorkspace: (root: string) => string
): LiveRuntimeView | undefined {
  return (
    findLiveChat(views, chat.sessionId)?.view ??
    (chat.workspaceRoot
      ? runtimeForWorkspace(views, chat.workspaceRoot, hashWorkspace)
      : undefined) ??
    chatRuntime(views)
  );
}
