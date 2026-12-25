// What the agent-run code reads of the app that hosts it: the chats it holds
// open and the tools a project has connected. The GUI server passes its own
// session host and MCP stacks; a test passes two small objects.
import type { AgentStore } from "../store/agent-store.js";

/** An open chat. */
export interface LiveChat {
  readonly sessionId: string;
  readonly store: Pick<AgentStore, "getState">;
}

/** The chats the app holds open. */
export interface LiveChats {
  get(sessionId: string): LiveChat | undefined;
  liveScopes(): readonly LiveChat[];
}

/** A project's connected tools, when its servers were ever started. */
export interface ConnectedTools {
  rootFor(scope: { workspaceOverride: string | null }): string;
  peek(
    root: string
  ): { readonly tools: readonly { name: string; serverId?: string }[] } | undefined;
}
