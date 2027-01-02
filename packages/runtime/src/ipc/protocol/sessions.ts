import type { IpcChatProjectMethods } from "./chat-project-methods.js";
import type { IpcDesignFolderMethods } from "./design-folder-methods.js";
import type { ForkDraft } from "../../sessions/session-fork.js";
import type { FolderTranscriptionPlan } from "../../tools/document/media-transcription.js";
import type { FolderIndexPlan } from "../../project-knowledge/project-knowledge-plan.js";
import type { DiscardSessionWorktreeFailureCode } from "../../sessions/session-worktree-discard.js";
import type {
  MergeSessionWorktreeFailureCode,
  SessionWorktreeSummary
} from "../../sessions/session-worktree-merge.js";
import type { MoveSessionToProjectResult } from "../../agent/session/session-project-move.js";

/** Why `discardSessionWorktree` did nothing (or stopped half-way, see `unbind_failed`). */
export type DiscardSessionWorktreeCode =
  | DiscardSessionWorktreeFailureCode
  | "session_not_found"
  | "no_worktree"
  | "session_running"
  | "unbind_failed";

export type DiscardSessionWorktreeResult =
  | {
      success: true;
      /** False when the checkout was already gone. */
      worktreeRemoved: boolean;
      /** The branch the session's worktree had; it still exists unless `branchDeleted`. */
      branch: string;
      branchDeleted: boolean;
      branchDeleteError?: string;
      /** The model's background tasks (dev servers) that were running inside the checkout. */
      stoppedBackgroundTasks: number;
    }
  | {
      success: false;
      code: DiscardSessionWorktreeCode;
      error: string;
      /** `worktree_dirty`: changed or untracked paths — ask, then resend with `forceDirty`. */
      dirtyFiles?: number;
      /** `branch_unmerged`: commits only on the branch — ask, then resend with `forceUnmerged`. */
      unmergedCommits?: number;
      stoppedBackgroundTasks?: number;
    };

/** Why `mergeSessionWorktree` merged nothing. The project folder is unchanged in every case. */
export type MergeSessionWorktreeCode =
  | MergeSessionWorktreeFailureCode
  | "session_not_found"
  | "no_worktree"
  | "session_running"
  /** The worktree has uncommitted paths and no `message` came to commit them with. */
  | "uncommitted"
  | "commit_failed";

export type MergeSessionWorktreeResult =
  | {
      success: true;
      branch: string;
      base: string;
      commits: number;
      files: number;
      /** False when files stayed uncommitted (credentials): the chat keeps its worktree. */
      worktreeRemoved: boolean;
    }
  | {
      success: false;
      code: MergeSessionWorktreeCode;
      error: string;
      /** `conflict`: files both sides changed. `project_changes`: the project's own files in the way. */
      files?: string[];
    };

/** The code projects a phone may open: names and ids, never paths. */
export interface CodeProjectsWire {
  enabled: boolean;
  projects: Array<{ projectId: string; name: string; live: boolean }>;
}

/**
 * `listSessions` without params lists the focused project's chats (code runtime:
 * the served workspace's). `scope: "all"` — a host client only; a companion's
 * list is unchanged — lists every project's rows in one call: a chat runtime
 * every chat project's chats (the shared space included, design projects only
 * with `includeDesigns`), a code runtime the code sessions of every workspace
 * whose folder still exists. Each row carries its `workspaceRoot`, `projectId`,
 * `projectName`, `kind` and, for a chat project, `projectIcon` / `projectColor` /
 * `projectPinned` / `projectDesign`. Listing opens no scope and writes nothing.
 * A row carries `preview` when its chat has an answer saved since previews existed: the
 * start of the newest assistant message as one plain line (markup, code and tool output
 * left out; at most ~200 Latin-equivalent characters, cut at a grapheme). It is stored when
 * the chat is saved, so a listing reads no transcript; an incognito chat is never stored.
 * A companion's answer also carries `unlisted`: ids of chats that exist although they are not
 * in `sessions` (an empty chat not on screen, an agent's run chat that does not matter right
 * now). A row that left both is gone; absent from an older runtime.
 */
export interface SessionListParams {
  scope?: "focused" | "all";
  includeDesigns?: boolean;
  /**
   * With `scope: "all"`: also list the chats of archived chat projects (`updateChatProject`
   * `archived`); their rows carry `projectArchived: true`. Unrelated to the per-chat
   * archive (`setSessionArchived`), which this never touches.
   */
  includeArchivedProjects?: boolean;
}

export interface IpcSessionMethods extends IpcChatProjectMethods, IpcDesignFolderMethods {
  // Sessions
  listSessions: {
    params: SessionListParams | undefined;
    result: { sessions: unknown[]; unlisted?: string[] };
  };
  /**
   * The ⌘K palette (`agent/global-search.ts`): chats of every chat project
   * (plus the served code workspace's), chat projects and artifacts, each
   * group ranked and capped at `limit` (default 8, max 50); an empty query
   * lists the recent items. `fresh: true` re-lists before searching (sent
   * when the palette opens; keystrokes reuse that listing). Not session-scoped.
   * `scope` (`all` | `workspace` | `archived`, default `all`) narrows the chats
   * to the served workspace's or to the archive; `kinds` (`chat` | `project` |
   * `artifact`, default all) picks the groups, an unrequested group is empty
   * and costs no work. Chat hits of archived chats carry `archivedAt` (ms).
   * `workspaceFiles: true` adds the served code workspace's own files to the
   * artifacts (`area: "workspace"`, `path` relative to it), for a client with an editor.
   */
  searchEverything: {
    params: import("../../agent/global-search.js").GlobalSearchParams | undefined;
    result: import("../../agent/global-search.js").GlobalSearchResult;
  };
  /**
   * `useWorktree` binds the new session to its own git worktree (`provisionSessionWorktree`).
   * `background: true` creates it without focusing it (the window keeps its chat).
   * `incognito: true` (chat mode) starts a chat that is never saved and is
   * purged when the user leaves it (`sessions/incognito-sessions.ts`).
   * `projectId` (a phone on a code runtime's listener, alone): a new chat in that runtime's
   * own repo, shown in the phone's view and never in the window's.
   */
  createSession: {
    params:
      | {
          workspaceRoot?: string;
          useWorktree?: boolean;
          branchName?: string;
          background?: boolean;
          incognito?: boolean;
          projectId?: string;
        }
      | undefined;
    result: {
      sessionId: string;
      worktreePath?: string;
      gitBranch?: string;
      worktreeError?: string;
    };
  };
  /**
   * Remove the git worktree `createSession({ useWorktree })` made for a session
   * and unbind it: the chat stays and continues in its project folder. Acts on
   * `sessionId` whether or not it is focused (not session-scoped). Refused —
   * nothing stopped or deleted — for a session without a worktree, one that is
   * mid-run, a folder that is not that session's own slot, a worktree with
   * uncommitted paths (`worktree_dirty`) and, with `deleteBranch`, a branch with
   * commits the project's HEAD lacks (`branch_unmerged`) or one checked out
   * elsewhere. `forceDirty` overrides the dirty refusal only and `forceUnmerged` the
   * unmerged-branch refusal only; the client asks the user before sending either. The branch is kept unless `deleteBranch`.
   * Local-only (not a companion method).
   */
  discardSessionWorktree: {
    params: {
      sessionId: string;
      deleteBranch?: boolean;
      forceDirty?: boolean;
      forceUnmerged?: boolean;
    };
    result: DiscardSessionWorktreeResult;
  };
  /**
   * Give a new chat its own git worktree before its first message: the start
   * picker's choice, made on the send. Refused once the chat has messages or a
   * worktree. Local-only, acts on `sessionId` (not session-scoped).
   */
  startSessionWorktree: {
    params: { sessionId: string; branchName?: string };
    result: { success: true; branch: string } | { success: false; error: string };
  };
  /** What merging a chat's worktree would bring into the project's branch. Local-only, not session-scoped. */
  loadSessionWorktree: {
    params: { sessionId: string };
    result: ({ success: true } & SessionWorktreeSummary) | { success: false; error: string };
  };
  /**
   * Merge the branch of a chat's worktree into the branch the project folder has
   * checked out, then remove the worktree and its merged branch; the chat goes on
   * in the project folder. `message` commits what is still uncommitted first.
   * A conflict, or the project's own changes in the way, is refused with the
   * files and nothing merged. Local-only, not session-scoped.
   */
  mergeSessionWorktree: {
    params: { sessionId: string; message?: string };
    result: MergeSessionWorktreeResult;
  };
  /**
   * Move one chat to another chat project (`projectId`: a project id or the
   * shared space `default-chat`). The chat's folder `chats/<id>/` and its record
   * move; the source project keeps its library, documents, read-only paths and
   * memories, and the chat's folder grants that point into it are dropped. With
   * `copyMemories` the memories this chat wrote are copied to the target project
   * (when it keeps memory). Refused for a running or waiting chat, an incognito
   * one, designs, the same project and a target that holds the chat's folder.
   * A live chat is saved first and, when it was focused, focused again. Acts on
   * `sessionId` whether or not it is focused (not session-scoped); host only,
   * not a companion method.
   */
  moveSessionToProject: {
    params: { sessionId: string; projectId: string; copyMemories?: boolean };
    result: MoveSessionToProjectResult;
  };
  switchSession: { params: { id: string }; result: { success: boolean } };
  renameSession: { params: { id: string; title: string }; result: { success: boolean } };
  deleteSession: { params: { id: string }; result: { success: boolean } };
  /**
   * Session filing (`sessions/session-list-filing.ts`): non-destructive, reversible,
   * never cancels a run. `listSessions` rows carry `archivedAt` / `pinnedAt` and
   * arrive in the one sidebar order — clients render, never re-sort.
   */
  setSessionArchived: { params: { id: string; archived: boolean }; result: { success: boolean } };
  setSessionPinned: { params: { id: string; pinned: boolean }; result: { success: boolean } };
  /**
   * The code projects the phone may open (companion runtime): a name, the stable
   * `projectId` its `/code/<projectId>/` base path carries, and whether the Mac's code
   * runtime for it is up. Never a path. `enabled` is the Mac's "Allow code chats from your phone".
   */
  listCodeProjects: {
    params: undefined;
    result: CodeProjectsWire;
  };
  /**
   * Ask the Mac to start the code runtime of a code project (companion runtime, chat surface
   * only). `live`: its runtime is up; `waking`: the request waits for the Mac app (poll
   * `listCodeProjects` for `live`); `disabled`: "Allow code chats from your phone" is off;
   * `unknown`: not a project `listCodeProjects` lists.
   */
  wakeCodeProject: {
    params: { projectId: string };
    result: { status: "live" | "waking" | "disabled" | "unknown" };
  };
  /**
   * The calling phone signs itself out: its token stops working and its open sockets close
   * (companion runtime, chat surface only). The device is the one behind the request's
   * token; the method takes no parameter that could name another.
   */
  revokeOwnDevice: {
    params: undefined;
    result: { revoked: boolean };
  };
  peekSession: {
    /** `authored`: answers without their citation links, for a model to read. */
    params: { id: string; authored?: boolean };
    result: { success: boolean; messages: unknown[]; olderAvailable?: boolean };
  };
  loadSession: { params: { id: string }; result: { success: boolean } };
  /**
   * Attach or clear this chat's working folder (Cowork-style). `path: null`
   * detaches. One folder per session; the runtime mounts it live (no copy).
   */
  setChatWorkingFolder: {
    params: { path: string | null };
    result: { success: boolean; path?: string | null; error?: string };
  };
  /** Pause / resume folder indexing (progress rides `folderIndexProgress`). */
  setFolderIndexPaused: {
    params: { paused: boolean };
    result: { success: boolean; paused: boolean };
  };
  /**
   * What indexing `path` would involve before it is attached: files, size,
   * rough time and index size, online-only files that stay un-downloaded, the
   * file cap. Read-only; a failure answers `{ error }` and never blocks adding.
   */
  getFolderIndexPlan: {
    params: { path: string };
    result: FolderIndexPlan | { error: string };
  };
  /**
   * What transcribing the working folder's recordings would cost (count,
   * length, estimated time, engine) — shown before the opt-in. `plan: null`
   * without a working folder.
   */
  getFolderTranscriptionPlan: {
    params: Record<string, never>;
    result: { success: boolean; plan: FolderTranscriptionPlan | null };
  };
  /** Opt the working folder's recordings in / out of transcription for search (indexed in the background). */
  setFolderTranscription: {
    params: { enabled: boolean };
    result: { success: boolean; enabled: boolean; error?: string };
  };
  /**
   * Persist composer MCP pins on the **session** (not AppSettings);
   * an omitted list keeps its pins. Chat builtins are a fixed surface — there
   * are no tool-group pins. An MCP pin-on may grow the schema once, a pin-off
   * waits for compaction.
   */
  patchSessionPins: {
    params: { chatMcpServers?: string[] };
    result: { success: boolean; chatMcpServers: string[] };
  };
  exportSession: {
    params: { id?: string; format?: "markdown" | "html" };
    result: {
      success: boolean;
      filename: string;
      content: string;
      mimeType: string;
    };
  };
  /** From an answer: a copy through it. From a user message: a copy up to it, its text as `draft`, its files left out. */
  forkSession: {
    params: { messageId: string; sessionId?: string };
    result: { success: boolean; sessionId: string; reason?: string } & ForkDraft;
  };
  /**
   * Heavy turn detail for a finished turn (the opposite half of the light
   * projection): full step bodies (command/diff/full args preview) keyed by
   * `turnId`. The light `state` snapshot keeps only what the rail renders.
   * `agentId` reads a turn of that sub-agent's own chat (`fetchSubAgentChat`).
   */
  fetchTurnDetails: {
    params: { id: string; turnId: string; agentId?: string };
    result: {
      success: boolean;
      turn: { turnId: string; assistantMessageId: string; turnPresentation: unknown };
    };
  };
  /**
   * Full assistant `reasoning` body when the open snapshot set `reasoningDeferred`.
   * Same plane as `fetchTurnDetails` — light wire, heavy on expand; `agentId` as there.
   */
  fetchMessageDetails: {
    params: { id: string; messageId: string; agentId?: string };
    result: {
      success: boolean;
      message: {
        messageId: string;
        reasoning?: string;
        text?: string;
        diff?: string;
        /** A tool row's whole output when `presentation.detail.output.truncated`. */
        output?: string;
        /** A tool row's whole failure text when `presentation.detail.failureTruncated`. */
        failure?: string;
      };
    };
  };
  /**
   * A sub-agent's own chat: all its runs in the chat `id` as light rows, and
   * while one goes on its live rail and streamed text. `messages` is empty for
   * a run stored without its chat; its record on the start notice still says
   * what it did.
   */
  fetchSubAgentChat: {
    params: { id: string; agentId: string };
    result: {
      success: boolean;
      agentId: string;
      messages: unknown[];
      /** The oldest rows were left out: the chat is over the wire's byte budget. */
      olderAvailable: boolean;
      /** A run goes on. */
      generating: boolean;
      liveTurnPresentation: unknown;
      streamingText: string | null;
      streamingReasoning: string | null;
    };
  };
  /** The user's stop of one running sub-agent; the answer that started it goes on. */
  stopSubAgent: {
    params: { id: string; agentId: string };
    /** False when it had ended already. */
    result: { success: boolean };
  };
  /**
   * Older light-projected messages before the client's current window
   * (`transcriptOlderAvailable`). Store stays full; wire is windowed.
   */
  fetchOlderMessages: {
    params: { id: string; beforeOrder: number; limit?: number };
    result: { success: boolean; messages: unknown[]; olderAvailable: boolean };
  };
}
