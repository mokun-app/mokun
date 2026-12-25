// What the agent-run code reads of the app that hosts it: the chats it holds
// open and the tools a project has connected. The GUI server passes its own
// session host and MCP stacks; a test passes two small objects.
import type { AgentController } from "../controller/agent-controller.js";
import type { AgentStore } from "../store/agent-store.js";
import type { checkModelReachable } from "../../provider/model-reachability.js";
import type { getProviderConnectionInfo } from "../../provider/provider-factory.js";
import type { resolveModelServingSlots } from "../../provider/serving-slots.js";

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

/** An open chat a run may be queued in. */
export interface LiveRunChat extends LiveChat {
  readonly controller: Pick<AgentController, "flushItems">;
}

/** The open chats, and the signal that one of them changed its activity. */
export interface LiveRunChats {
  get(sessionId: string): LiveRunChat | undefined;
  liveScopes(): readonly LiveRunChat[];
  onActivityChange(listener: () => void): () => void;
}

/** How the run code asks about the model server an agent talks to; the host decides how that is asked. */
export interface ModelEndpoints {
  connectionInfo: typeof getProviderConnectionInfo;
  servingSlots: typeof resolveModelServingSlots;
  reachable: typeof checkModelReachable;
}

/** A project's tool servers: started on first need, then asked which ones answer. */
export interface ProjectToolServers extends ConnectedTools {
  ensure(root: string): Promise<unknown>;
  peek(root: string):
    | {
        readonly tools: readonly { name: string; serverId?: string }[];
        readonly connected: readonly string[];
      }
    | undefined;
}
