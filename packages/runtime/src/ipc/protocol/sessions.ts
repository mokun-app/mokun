import type { FolderTranscriptionPlan } from "../../tools/document/media-transcription.js";
import type { FolderIndexPlan } from "../../project-knowledge/project-knowledge-plan.js";
import type { DiscardSessionWorktreeFailureCode } from "../../agent/session/session-worktree-discard.js";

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

/** Why `moveSessionToProject` moved nothing; the client words each in its own language. */
export type MoveSessionToProjectCode =
  | "unavailable"
  | "session_not_found"
  | "not_a_chat"
  | "project_not_found"
  | "session_running"
  | "session_waiting"
  | "session_incognito"
  | "design_project"
  | "same_project"
  | "target_exists"
  | "move_failed";

export type MoveSessionToProjectResult =
  | {
      success: true;
      sessionId: string;
      projectId: string;
      /** The target project's folder (the chat's new `workspaceRoot`). */
      projectRoot: string;
      /** False for a chat that never wrote a file (it had no folder to move). */
      movedFiles: boolean;
      /** Folder grants of the chat that pointed into the source project: dropped, asked again. */
      droppedFolders: string[];
      /**
       * Library entries (`library/<name>`) this chat had kept: they stay with the
       * source project (the chat has no grant there), the chat's record of them is
       * dropped, and the chat no longer finds them under its old paths. Absent when none.
       */
      keptFilesLeft?: string[];
      /** A copy across volumes could not remove the source folder; it is safe to delete. */
      sourceLeftover?: true;
      /** With `copyMemories`: how many of the chat's memories the target project now holds. */
      memoriesCopied?: number;
    }
  | { success: false; code: MoveSessionToProjectCode; error: string };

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

export interface IpcSessionMethods {
  // Sessions
  listSessions: { params: SessionListParams | undefined; result: { sessions: unknown[] } };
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
   */
  searchEverything: {
    params: import("../../agent/global-search.js").GlobalSearchParams | undefined;
    result: import("../../agent/global-search.js").GlobalSearchResult;
  };
  /**
   * `useWorktree` binds the new session to its own git worktree (`provisionSessionWorktree`).
   * `background: true` creates it without focusing it (the window keeps its chat).
   * `incognito: true` (chat mode) starts a chat that is never saved and is
   * purged when the user leaves it (`chat/incognito-sessions.ts`).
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
  /**
   * Serve a chat project in THIS chat runtime without a restart: focus
   * `sessionId` (it must belong to the project), else the project's last
   * chat, else a new one. Each chat keeps its own project (summary, grants,
   * memory, skills); focus never cancels a running chat of another project.
   * Focus-level (not session-scoped); `projectRoot` is what the runtime serves
   * now (`AgentState.workspaceRoot` follows it). A code runtime answers
   * `success: false` — Code ↔ Chat still switches processes.
   */
  openChatProject: {
    params: { projectId: string; sessionId?: string };
    result: { success: boolean; sessionId?: string; projectRoot?: string; error?: string };
  };
  renameSession: { params: { id: string; title: string }; result: { success: boolean } };
  deleteSession: { params: { id: string }; result: { success: boolean } };
  /**
   * Session filing (`agent/session/session-list-filing.ts`): non-destructive, reversible,
   * never cancels a run. `listSessions` rows carry `archivedAt` / `pinnedAt` and
   * arrive in the one sidebar order — clients render, never re-sort.
   */
  setSessionArchived: { params: { id: string; archived: boolean }; result: { success: boolean } };
  setSessionPinned: { params: { id: string; pinned: boolean }; result: { success: boolean } };
  /**
   * `design` makes it a Design tab project (`DesignProjectFact`): validated
   * against the staged pack; its design system's `DESIGN.md` is copied into
   * the project root unless one exists. `design.folderId` creates it inside a
   * design folder (which must exist): it starts with the folder's system
   * unless the fact names its own.
   *
   * `brief`: the first message of the project's first chat. The runtime that
   * serves the new project sends it once at boot (`design-brief-delivery.ts`),
   * so it survives a slow start or a relaunch — clients never hold it.
   */
  createChatProject: {
    params: {
      name: string;
      icon?: string;
      color?: string;
      summary?: string;
      design?: unknown;
      brief?: string;
    };
    result: { project: unknown };
  };
  /**
   * "Save as" for a chat project: same design fact, DESIGN.md, design-system/
   * and every chat's artifacts; conversations stay with the original.
   */
  duplicateChatProject: {
    params: { id: string };
    result: { success: boolean; project?: unknown; error?: string };
  };
  updateChatProject: {
    params: {
      id: string;
      name?: string;
      icon?: string | null;
      color?: string | null;
      instructions?: string;
      summary?: string;
      pinned?: boolean;
      /**
       * `true` archives the project, `false` brings it back (`archivedAt` in its record,
       * kept by an index rebuild). An archived project leaves `listProjects` (unless
       * `includeArchivedProjects`), the all-projects chat tree and the agent triggers
       * this runtime serves; its chats, files and memory stay and its chats still open.
       * Refused for the shared chat space and for a design project. Not the per-chat archive.
       */
      archived?: boolean;
      memoryLinks?: string[];
      documents?: unknown[];
      readOnlyPaths?: unknown[];
      /** `null` clears it; a changed design system replaces the project's `DESIGN.md`. */
      design?: unknown;
      /**
       * A chat (non-design) project's design system: a pack id or a library
       * id (`getDesignPack` / `listDesignSystemLibrary`); `null` clears the
       * one a choice wrote. Choosing writes `DESIGN.md` + `design-system/`
       * into the project root, replacing what is there — a hand-written
       * `DESIGN.md` too — so every chat of the project (HTML pages, Office
       * documents built on an imported template) follows it. The listing and
       * `getChatProject` carry the choice as `designSystem` (pack id) or
       * `importedDesignSystem` (library title). Refused for a design project
       * (its system is `design.designSystem`) and for an unknown id.
       */
      designSystem?: string | null;
    };
    result: { project: unknown };
  };
  getChatProject: { params: { id: string }; result: { project: unknown } };
  /**
   * A client opened the project: the runtime stamps its record's `lastViewedAt`
   * (ms epoch; listings carry it, clients sort by it). Not an edit — `updatedAt`
   * stays.
   */
  markChatProjectViewed: {
    params: { projectId: string };
    result: { success: boolean; project?: unknown; error?: string };
  };
  /**
   * The user dragged chat projects into `ids` order (desktop clients only). The named
   * projects lead in that order, the rest follow in their current relative order; unknown
   * ids, design projects and archived projects are ignored. Pinned projects stay a group
   * on top of `listProjects` whatever the order says (a drag across the boundary is
   * `updateChatProject` `pinned`). A newly created project leads its group. `order` is the
   * stored order of the reorderable projects.
   */
  reorderChatProjects: {
    params: { ids: string[] };
    result: { success: boolean; order?: string[]; error?: string };
  };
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
  /**
   * `detail: true` adds the full records (documents, paths, instructions) the Mac edits.
   * `designFolders`: the Design tab's folders (`DesignFolderSummary`), pinned first;
   * a design's `design.folderId` names its folder, absent = loose.
   * Archived projects (`updateChatProject` `archived`) are left out unless
   * `includeArchivedProjects` is true; their rows (and records) then carry `archived: true`
   * (`archivedAt`). A project addressed by id stays reachable either way.
   * `projects` come in display order (pinned first, then the user's `reorderChatProjects`
   * order, then recency); each row's `order` is its 0-based position in that list.
   */
  listProjects: {
    params: { detail?: boolean; includeArchivedProjects?: boolean } | undefined;
    result: { projects: unknown[]; designFolders: unknown[]; records?: unknown[] };
  };
  /**
   * Design folders (UI: "Project") group designs and own what they share: a
   * design system copied into every member that did not pick its own, and
   * read-only sources every member reads. Not session-scoped. `designSystem`
   * is a pack or library id; `null` on update clears it (members keep their
   * copies).
   */
  createDesignFolder: {
    params: { name: string; icon?: string; color?: string; designSystem?: string };
    result: { success: boolean; folder?: unknown; error?: string };
  };
  updateDesignFolder: {
    params: {
      id: string;
      name?: string;
      icon?: string | null;
      color?: string | null;
      pinned?: boolean;
      designSystem?: string | null;
    };
    result: { success: boolean; folder?: unknown; error?: string };
  };
  /** Members become loose designs (nothing of theirs is deleted); the folder's directory goes. */
  deleteDesignFolder: {
    params: { id: string };
    result: { success: boolean; error?: string };
  };
  /** `folderId: null` makes the design loose; joining copies the folder's system unless the design has its own. */
  moveDesignToFolder: {
    params: { id: string; folderId: string | null };
    result: { success: boolean; error?: string };
  };
  /**
   * Hand a design to a chat project: a copy of the design's newest pages and
   * its design system in the target's `library/<design name>/`, with the
   * design as provenance (`ChatFileEntry.lineage`, with `handedOffFrom`
   * derived from it) — never a live link;
   * handing off again replaces the copy. The target must be a chat project
   * that is not a design. `path` is `library/<name>` in the target project;
   * `openRef` is the copy's first page (`library/<name>/pages/<folder>/<file>`,
   * a ref every chat of that project resolves) — what a client opens in the Canvas.
   * A typed failure: `project_not_found`, `invalid_params` (the target is a
   * design or the design itself), `no_pages`, `save_failed`.
   */
  handOffDesignToChatProject: {
    params: { id: string; targetProjectId: string };
    result: {
      success: boolean;
      path?: string;
      absolutePath?: string;
      openRef?: string;
      error?: string;
      code?: string;
    };
  };
  /**
   * "Open in Design": a new design seeded with the HTML page `ref`
   * (`artifacts/…`) of chat `sessionId` (focus-level, not envelope-scoped).
   * The page is copied into the design's first chat. A `brief` is that chat's
   * first message, delivered like a created design's; without one nothing is
   * sent and the model learns of the page from the design's summary line
   * (`design.origin`). The design starts with the `folderId` folder's system
   * and records `design.origin` (the lineage source: `kind` "chat", `projectId`,
   * `sessionId`, `ref`, `title`) for the hand-off target; the copied folder
   * carries the lineage and the page's open comment pins. `name` defaults to
   * the page's title. A PowerPoint file (`.pptx` under `artifacts/`) is
   * converted to a deck page (`design-office-deck.ts`: one section per shown
   * slide, speaker notes in `[data-notes]`, pictures in `media/`) in a design
   * of output type `deck`; a file that cannot be converted is the typed
   * failure `presentation_not_opened`. A design that already came from the same page
   * (`design.origin.ref`) is answered as `existingDesignId` (with its
   * `project`) and nothing is made, unless `duplicate` is true. A typed
   * failure: `project_not_found`, `page_not_found`, `invalid_params`,
   * `save_failed`.
   */
  openInDesign: {
    params: {
      sessionId: string;
      ref: string;
      folderId?: string;
      name?: string;
      brief?: string;
      duplicate?: boolean;
    };
    result: {
      success: boolean;
      project?: unknown;
      existingDesignId?: string;
      error?: string;
      code?: string;
    };
  };
  /**
   * "Open in Design" from a code workspace (`design-to-chat.ts` `openRepoInDesign`):
   * a new design with the runtime's own workspace attached read-only (a live
   * link that is never written to), the workspace's design system copied in
   * when it has one (root `DESIGN.md` with `design-system/` beside it, else the
   * newest `.mokun/design-handoff/*`), and, with `seedPage` (an HTML page or a
   * `.pptx` inside the workspace, `/`-separated; a PowerPoint file becomes a deck
   * page as for `openInDesign`), that page copied into the design's
   * first chat; nothing is sent on its own, as for `openInDesign` without a `brief`.
   * `outputType` defaults to `auto` (`deck` for a PowerPoint file); `name` to the page's title, else the
   * workspace folder's name; `folderId` puts the design in that Design
   * project. A design already started from the same workspace page (or from
   * the workspace without a page: `design.origin` of kind "workspace", `path`
   * and `ref` = the page) is answered as
   * `existingDesignId` and nothing is made, unless `duplicate` is true. Answered by the runtime serving the workspace
   * (the Code tab's), which writes the shared project store; the client then
   * opens `project` in the Design tab, whose runtime reads it from there.
   * A typed failure: `invalid_params` (unknown outputType), `code_folder_*`
   * (the runtime does not serve a code folder), `page_not_found`,
   * `save_failed`, or the system import's size refusals.
   */
  openRepoInDesign: {
    params: {
      seedPage?: string;
      outputType?: string;
      name?: string;
      folderId?: string;
      duplicate?: boolean;
    };
    result: {
      success: boolean;
      project?: unknown;
      existingDesignId?: string;
      error?: string;
      code?: string;
    };
  };
  attachDesignFolderReadOnlyPath: {
    params: { id: string; path: string; label?: string };
    result: { success: boolean; path?: string; error?: string };
  };
  /** Recovery: rebuild `Chat Projects/index.json` from the project manifests. */
  rebuildChatProjectIndex: {
    params: undefined;
    result: { success: boolean; count?: number; error?: string };
  };
  /**
   * Add a picked file to the project as a document: it joins the project's files
   * (a new `library/<name>/<file>` entry, as `addChatProjectLibraryFile` makes
   * one) and is marked In context (`setChatProjectFileInContext`). `document` is
   * the manifest row (`ref` and `storedPath` both the file's library ref).
   * Refused: a missing or non-file path, a file over 25 MB, a 51st document.
   */
  attachChatProjectDocument: {
    params: { id: string; path: string; filename?: string };
    result: { success: boolean; document?: unknown; error?: string };
  };
  /**
   * Drop a document row by its `storedPath`: an older copy under `documents/`
   * loses its stored file too; a project file marked In context (`storedPath` its
   * library ref) is only taken out of context, the file stays.
   */
  removeChatProjectDocument: {
    params: { id: string; storedPath: string };
    result: { success: boolean; error?: string; fileCleanupError?: string };
  };
  attachChatProjectReadOnlyPath: {
    params: { id: string; path: string; label?: string };
    result: { success: boolean; path?: string; error?: string };
  };
  /**
   * Add a file or folder to the project's files: copied into `library/<name>/`
   * as a new entry whose `origin` is `{ kind: "user" }` (`-N` on a taken
   * name); the source is never moved or changed. Refused: a missing path, one
   * inside the project itself, more than 25 MB or 2000 files. `ref` is the
   * entry's library ref.
   */
  addChatProjectLibraryFile: {
    params: { id: string; path: string; filename?: string };
    result: {
      success: boolean;
      ref?: string;
      absolutePath?: string;
      name?: string;
      error?: string;
    };
  };
  /**
   * Name or clear (`path: null`) the one folder every chat of the project may
   * read and write; a chat's own folder overrides it. Refused for the shared
   * Mokun Chat space and design projects. Attaching asks for no index run by
   * itself beyond what a chat's own folder starts: ask `getFolderIndexPlan`
   * first and confirm.
   */
  setChatProjectWorkingFolder: {
    params: { id: string; path: string | null };
    result: { success: boolean; path?: string | null; error?: string };
  };
  /** Drop one read-only path entry (its folder or file is untouched). */
  removeChatProjectReadOnlyPath: {
    params: { id: string; path: string };
    result: { success: boolean; error?: string };
  };
  deleteProject: {
    params: { projectId?: string; workspaceRoot: string };
    result: { success: boolean; deletedSessionIds: string[] };
  };
  peekSession: {
    params: { id: string };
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
  forkSession: {
    params: { userMessageId: string; sessionId?: string };
    result: { success: boolean; sessionId: string; reason?: string };
  };
  /**
   * Heavy turn detail for a finished turn (the opposite half of the light
   * projection): full step bodies (command/diff/full args preview) keyed by
   * `turnId`. The light `state` snapshot keeps only what the rail renders.
   */
  fetchTurnDetails: {
    params: { id: string; turnId: string };
    result: {
      success: boolean;
      turn: { turnId: string; assistantMessageId: string; turnPresentation: unknown };
    };
  };
  /**
   * Full assistant `reasoning` body when the open snapshot set `reasoningDeferred`.
   * Same plane as `fetchTurnDetails` — light wire, heavy on expand.
   */
  fetchMessageDetails: {
    params: { id: string; messageId: string };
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
   * Older light-projected messages before the client's current window
   * (`transcriptOlderAvailable`). Store stays full; wire is windowed.
   */
  fetchOlderMessages: {
    params: { id: string; beforeOrder: number; limit?: number };
    result: { success: boolean; messages: unknown[]; olderAvailable: boolean };
  };
}
