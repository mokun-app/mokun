/** The chat project methods: listing, creating, editing and filling projects. */

export interface IpcChatProjectMethods {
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
   * `detail: true` adds the full records (documents, paths, instructions) the Mac edits.
   * `designFolders`: the Design tab's folders (`DesignFolderSummary`), pinned first;
   * a design's `design.folderId` names its folder, absent = loose.
   * Archived projects (`updateChatProject` `archived`) are left out unless
   * `includeArchivedProjects` is true; their rows (and records) then carry `archived: true`
   * (`archivedAt`). A project addressed by id stays reachable either way.
   * `projects` come in display order (pinned first, then the user's `reorderChatProjects`
   * order, then recency); each row's `order` is its 0-based position in that list.
   * `records` come in the same order with the same `order`.
   */
  listProjects: {
    params: { detail?: boolean; includeArchivedProjects?: boolean } | undefined;
    result: { projects: unknown[]; designFolders: unknown[]; records?: unknown[] };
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
}
