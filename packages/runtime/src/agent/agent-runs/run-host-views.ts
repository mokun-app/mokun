// What the agent-run code reads of the app that hosts it: the chats it holds
// open and the tools a project has connected. The GUI server passes its own
// session host and MCP stacks; a test passes two small objects.
import type { AgentController } from "../controller/agent-controller.js";
import type { AgentStore } from "../store/agent-store.js";
import type { AttachmentRegistry } from "../../attachments/attachment-registry.js";
import type { renameSession } from "../../sessions/session-store.js";
import type { setSessionOrigin } from "../../sessions/session-run-origin-store.js";
import type { SkillService } from "../../skills/service.js";
import type { WorktreeStart } from "../../tools/git/git-pr-branch.js";
import type { runAgentScript } from "./script-run.js";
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

/** One connected tool, by what the run code reads of it. */
export interface ConnectedTool {
  name: string;
  serverId?: string;
  readOnly?: boolean;
  destructiveHint?: boolean;
}

/** A project's connected tools, when its servers were ever started. */
export interface ConnectedTools {
  rootFor(scope: { workspaceOverride: string | null }): string;
  peek(root: string): { readonly tools: readonly ConnectedTool[] } | undefined;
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
        readonly tools: readonly ConnectedTool[];
        readonly connected: readonly string[];
      }
    | undefined;
}

/** The chat a run lives in, as the run code drives it. */
export interface RunChatScope {
  readonly sessionId: string;
  readonly disposed?: boolean;
  readonly workspaceOverride: string | null;
  readonly store: AgentStore;
  readonly controller: AgentController;
  readonly skillService: SkillService;
}

/**
 * The session operations a run needs of its host. `S` is the host's own chat
 * type: the run code hands back the scopes it was given.
 */
export interface RunSessions<S extends RunChatScope = RunChatScope> {
  /** Open a stored or not yet saved chat in the background; null when there is none. */
  open(sessionId: string): { deps: { store: AgentStore }; release(): void } | null;
  save(scope: S): void;
  setOrigin: typeof setSessionOrigin;
  rename: typeof renameSession;
  runScript: typeof runAgentScript;
  /** Give the chat a worktree of its own that starts at `start`; throws when git cannot. */
  provisionWorktree(sessionId: string, branch: string, start: WorktreeStart): Promise<string>;
  /** Remove a chat's worktree unless it holds uncommitted work; its branch stays. */
  releaseWorktree(sessionId: string): Promise<void>;
}

/** What starting a run in a chat reads of its host. */
export interface RunChatHost<S extends RunChatScope = RunChatScope> {
  sessionHost: {
    get(sessionId: string): S | undefined;
    liveScopes(): readonly S[];
    onActivityChange(listener: () => void): () => void;
  };
  runSessions: RunSessions<S>;
  doCreateSession(
    skipSave?: boolean,
    targetWorkspace?: string,
    options?: { background?: boolean }
  ): { sessionId: string };
  attachments: AttachmentRegistry;
  ipcServer: { broadcastSessionListUpdated(): void };
}
