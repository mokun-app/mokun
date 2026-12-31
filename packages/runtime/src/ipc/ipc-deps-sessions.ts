import type { AgentController } from "../agent/controller/agent-controller.js";
import type { AgentStore } from "../agent/store/agent-store.js";
import type { SessionActivity } from "../agent/session/session-activity.js";
import type { ForkDraft } from "../sessions/session-fork.js";
import type { StoreMessage } from "../contracts/store-message.js";
import type { SessionData, SessionMeta, DeleteSessionResult } from "../agent/theme.js";
import type { TurnFidelityPlane } from "./turn-fidelity-plane.js";
import type { IpcMethodMap } from "./protocol/method-map.js";
import type { SessionListParams } from "./protocol/sessions.js";

import type { SessionScopedIpcDeps } from "./ipc-server-deps.js";

/** Conversations: the focused store and controller, live sessions, listing, search, create / fork / move, worktrees, working folder and pins. */
export interface IpcSessionDeps {
  /** The focused conversation's store (read at call time — focus moves). */
  store: AgentStore;
  agentController: AgentController;
  /** Conversation-bound deps of a live, non-focused chat; `null` when it is not live. */
  sessionDeps?: (sessionId: string) => SessionScopedIpcDeps | null;
  /**
   * Make a SAVED chat live in the background (never focused) for one action;
   * `null` when no such chat exists. `release` returns it to the host's idle
   * policy (kept while its run is starting / running).
   */
  openSessionDeps?: (
    sessionId: string
  ) => { deps: SessionScopedIpcDeps; release: () => void } | null;
  /** Every live conversation's store (asks resolve where they were asked). */
  liveSessionStores?: () => AgentStore[];
  /** Chats whose run completed while not shown and not opened since (the sidebar's done dot). */
  unseenCompletions?: () => readonly string[];
  /**
   * The roots the background-task panel may show and every shell-task action searches: the focused
   * chat's shell root (session folder, worktree), its project root and the user's terminal root.
   */
  shellTaskRoots?: () => string[];
  /** Notify on any live conversation's state change (activity map). Returns unsubscribe. */
  subscribeSessionActivity?: (listener: () => void) => () => void;
  /** Activity of conversations hosted by another runtime (the chat runtime shows its phone the Mac's code chats); merged into the map. */
  externalSessionActivity?: () => Record<string, SessionActivity>;
  listSessions?: (params?: SessionListParams) => SessionMeta[];
  /**
   * For a phone: ids of chats that exist but are not in `listed`, so it keeps what it stored
   * of them. Undefined for a host client.
   */
  unlistedSessionIds?: (listed: ReadonlyArray<{ id: string }>) => string[] | undefined;
  /**
   * Every saved chat of every project (streaming metadata reader, no
   * transcript parse) — titles for the Library page's "from chat" labels.
   */
  listAllSessions?: () => SessionMeta[];
  /** Read-only session load — no redaction rewrite on disk (peek/browse). */
  readSession?: (id: string) => SessionData | null;
  loadSession?: (id: string) => SessionData | null;
  /** Reuses a file-fresh, safe restored transcript for inactive IPC paging. */
  loadRestoredSessionMessages?: (id: string) => StoreMessage[] | null;
  /** Loads one restored page from an inactive session without materializing its full transcript. */
  loadRestoredSessionMessagePage?: (
    id: string,
    beforeOrder: number,
    limit: number
  ) => { messages: StoreMessage[]; olderAvailable: boolean } | null;
  /** ⌘K palette: chats, chat projects and artifacts of every project (`agent/global-search.ts`). */
  searchEverything?: (
    params: import("../agent/global-search.js").GlobalSearchParams
  ) => Promise<import("../agent/global-search.js").GlobalSearchResult>;
  createSession?: (options?: {
    /** Project-scoped new chat: absolute workspace root to attribute it to. */
    workspaceRoot?: string;
    /** Bind new session to a fresh git worktree of its own. */
    useWorktree?: boolean;
    branchName?: string;
    /** Create without focusing it: the window keeps its chat (headless session control). */
    background?: boolean;
    /** Chat mode: never saved, purged when it ends (`sessions/incognito-sessions.ts`). */
    incognito?: boolean;
    /** A phone on a code listener: a new chat in its own repo. */
    projectId?: string;
  }) => {
    sessionId: string;
    worktreePath?: string;
    gitBranch?: string;
    worktreeError?: string;
  };
  /** Copy messages through a user bubble into a new session id (source unchanged). */
  forkSession?: (input: IpcMethodMap["forkSession"]["params"]) => { sessionId: string } & ForkDraft;
  provisionSessionWorktree?: (
    sessionId: string,
    options?: { branchName?: string; repoRoot?: string }
  ) => Promise<{ worktreePath: string; gitBranch: string } | { error: string }>;
  discardSessionWorktree?: (
    input: IpcMethodMap["discardSessionWorktree"]["params"]
  ) => Promise<IpcMethodMap["discardSessionWorktree"]["result"]>;
  startSessionWorktree?: (
    input: IpcMethodMap["startSessionWorktree"]["params"]
  ) => Promise<IpcMethodMap["startSessionWorktree"]["result"]>;
  loadSessionWorktree?: (
    input: IpcMethodMap["loadSessionWorktree"]["params"]
  ) => Promise<IpcMethodMap["loadSessionWorktree"]["result"]>;
  mergeSessionWorktree?: (
    input: IpcMethodMap["mergeSessionWorktree"]["params"]
  ) => Promise<IpcMethodMap["mergeSessionWorktree"]["result"]>;
  moveSessionToProject?: (
    input: IpcMethodMap["moveSessionToProject"]["params"]
  ) => IpcMethodMap["moveSessionToProject"]["result"];
  switchSession?: (id: string) => void;
  /** The folder a code chat works in when it is not the project folder (its git worktree); null otherwise. */
  getWorkingCopyRoot?: () => string | null;
  /**
   * Live chat working folder (Cowork): the chat's own, else its project's.
   * Null when neither exists.
   */
  getWorkingFolder?: () => string | null;
  /** Whose the folder `getWorkingFolder` returns is; null without one. */
  getWorkingFolderOrigin?: () => "chat" | "project" | null;
  /** Attach or clear the live session's working folder. */
  setChatWorkingFolder?: (path: string | null) => {
    success: boolean;
    path?: string | null;
    error?: string;
  };
  /**
   * Save the conversation now, after an edit that is no new message: a talk-mode barge-in
   * cut, or a restored checkpoint, which may leave a stored chat without messages.
   */
  persistSession?: () => void;
  /**
   * Before a turn starts: take over what another process stored in this chat. False while that
   * process is running a turn in it.
   */
  claimForRun?: () => boolean;
  /** Session-scoped composer MCP pins — never writes AppSettings. */
  patchSessionPins?: (input: { chatMcpServers?: string[] }) => {
    success: boolean;
    chatMcpServers: string[];
  };
  getSessionChatPins?: () => { chatMcpServers: string[] };
  renameSession?: (id: string, title: string) => boolean | void;
  deleteSession?: (id: string) => Promise<DeleteSessionResult>;
  /** Archive / pin a chat (`fileSession`); false when the chat has no saved file. */
  fileSession?: (id: string, change: { archived?: boolean; pinned?: boolean }) => boolean;
  /**
   * Turn-Fidelity Plane — owns the light projection of messages for the wire.
   * Absent = messages are sent verbatim (legacy/full-fidelity fallback).
   */
  turnFidelity?: TurnFidelityPlane;
}
