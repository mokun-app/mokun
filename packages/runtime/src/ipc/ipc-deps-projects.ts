import type { DesignDepsResult } from "../design/design-error.js";
import type { DesignSystemPreview, LibraryRenameReply } from "../design/design-system-library.js";
import type { DesignSystemSetupInput } from "../design/design-sources-setup.js";

import type { IpcMethodMap } from "./protocol/method-map.js";

/** Chat projects, design projects and design folders. */
export interface IpcProjectDeps {
  /** Create a chat project (manifest + folders + Mac index.json). Companion. */
  createChatProject?: (input: {
    name: string;
    icon?: string;
    color?: string;
    summary?: string;
    design?: unknown;
    /** First message of the project's first chat, sent by the runtime that serves the project. */
    brief?: string;
  }) => { id: string; name: string; workspaceRoot: string; icon?: string; color?: string };
  /** Keep a file to send with a new project's brief. */
  addChatProjectBriefFile?: (input: {
    id: string;
    path?: string;
    data?: string;
    filename?: string;
  }) => DesignDepsResult;
  /** Copy a chat project ("Save as"); null when it does not exist. */
  duplicateChatProject?: (input: { id: string }) => unknown;
  /** Edit a chat project's name/icon/color/instructions/pinned/assets. Companion. */
  updateChatProject?: (input: {
    id: string;
    name?: string;
    icon?: string | null;
    color?: string | null;
    instructions?: string;
    summary?: string;
    pinned?: boolean;
    archived?: boolean;
    memoryLinks?: string[];
    documents?: unknown[];
    readOnlyPaths?: unknown[];
    design?: unknown;
    designSystem?: string | null;
  }) => {
    id: string;
    name: string;
    workspaceRoot: string;
    icon?: string;
    color?: string;
    pinned?: boolean;
  } | null;
  /** A chat project's root folder by id (null when unknown) — Design tab covers. */
  resolveChatProjectRootById?: (id: string) => string | null;
  /** Serve a chat project in this runtime (focus its chat) — `openChatProject`. */
  openChatProject?: (input: {
    projectId: string;
    sessionId?: string;
  }) => Promise<DesignDepsResult & { sessionId?: string; projectRoot?: string }>;
  /** Prepare a design-system setup and create its project host-side (`createDesignSystemSetupProject`). */
  createDesignSystemSetupProject?: (
    input: DesignSystemSetupInput & { icon?: string; color?: string }
  ) => Promise<{ success: boolean; project?: unknown; warnings: string[]; error?: string }>;
  /** Stamp `lastViewedAt` on a chat project record; `null` for an unknown id. */
  markChatProjectViewed?: (id: string) => unknown;
  /** Persist the user's project order; returns the reorderable ids in their new order. */
  reorderChatProjects?: (ids: string[]) => string[];
  /** Read a chat project's editable fields (for the phone's edit sheet). */
  getChatProject?: (id: string) => {
    id: string;
    name: string;
    icon?: string;
    color?: string;
    instructions?: string;
    summary?: string;
    pinned?: boolean;
    memoryLinks?: string[];
    documents?: unknown[];
    readOnlyPaths?: unknown[];
  } | null;
  /** Chat project catalog (pinned first, then recent). */
  listProjects?: () => Array<{
    id: string;
    name: string;
    workspaceRoot: string;
    icon?: string;
    color?: string;
    pinned?: boolean;
    archived?: true;
    design?: unknown;
  }>;
  /** Full chat project records (manifest-folded) for clients that edit them. */
  listChatProjectRecords?: () => unknown[];
  /** Rebuild the chat project index from the manifests; returns the project count. */
  rebuildChatProjectIndex?: () => number;
  /** Add a user-picked file to a chat project's files, marked In context. */
  attachChatProjectDocument?: (input: { id: string; path: string; filename?: string }) => {
    success: boolean;
    document?: unknown;
    error?: string;
  };
  /** Remove a chat project document entry (and its stored file). */
  removeChatProjectDocument?: (input: { id: string; storedPath: string }) => {
    success: boolean;
    error?: string;
  };
  /** Drop a read-only path entry from a chat project; the path itself is untouched. */
  removeChatProjectReadOnlyPath?: (input: { id: string; path: string }) => DesignDepsResult;
  /** The design-system catalog: the pack's systems plus the user's imported library. */
  readDesignCatalog?: () => import("../design/design-pack.js").DesignPackCatalog;
  /**
   * Import a grant-resolved design system (folder / zip / Markdown / Figma /
   * PowerPoint) into the library. `locale` words the catalog picture drawn at
   * the end.
   */
  importDesignSystem?: (input: {
    path: string;
    locale?: string;
  }) => Promise<import("../design/design-system-library.js").ImportDesignSystemResult>;
  /** What the import in flight is doing (`design-system-import-progress.ts`); rides the snapshot + patches. */
  getDesignSystemImportProgress?: () =>
    | import("../design/design-system-import-progress.js").DesignSystemImportProgress
    | null;
  /** A design system's picker preview (pack or library). */
  readDesignSystemPreview?: (id: string) => DesignSystemPreview | null;
  /** Remove or retitle an imported design system in the library. */
  removeDesignSystem?: (input: { id: string }) => DesignDepsResult;
  renameDesignSystem?: (input: { id: string; title: string }) => LibraryRenameReply;
  /** The Design tab's folders, as the listing shows them (`DesignFolderSummary`). */
  listDesignFolders?: () => unknown[];
  createDesignFolder?: (input: {
    name: string;
    icon?: string;
    color?: string;
    designSystem?: string;
  }) => { success: boolean; folder?: unknown; error?: string };
  updateDesignFolder?: (input: {
    id: string;
    name?: string;
    icon?: string | null;
    color?: string | null;
    pinned?: boolean;
    designSystem?: string | null;
  }) => { success: boolean; folder?: unknown; error?: string };
  deleteDesignFolder?: (input: { id: string }) => { success: boolean; error?: string };
  moveDesignToFolder?: (input: { id: string; folderId: string | null }) => DesignDepsResult;
  /** Copy a design into a chat project's library (`design-chat-handoff.ts`); a code makes the failure typed. */
  handOffDesignToChatProject?: (input: {
    id: string;
    targetProjectId: string;
  }) => DesignDepsResult & { path?: string; absolutePath?: string; openRef?: string };
  /** Create a design seeded with a chat's HTML page (`design-to-chat.ts` in the CLI). */
  openInDesign?: (input: {
    sessionId: string;
    /** The roots the chat's project may sit under (a shared session). */
    projectRoots: string[];
    ref: string;
    folderId?: string;
    name?: string;
    brief?: string;
    duplicate?: boolean;
  }) => DesignDepsResult & { project?: unknown; existingDesignId?: string };
  /** A design from the runtime's own code workspace (`design-to-chat.ts` in the CLI); the path is never the client's. */
  openRepoInDesign?: (
    input: IpcMethodMap["openRepoInDesign"]["params"] & { workspaceRoot: string }
  ) => DesignDepsResult & { project?: unknown; existingDesignId?: string };
  attachDesignFolderReadOnlyPath?: (input: { id: string; path: string; label?: string }) => {
    success: boolean;
    path?: string;
    error?: string;
  };
  /** Append a grant-resolved read-only context path to a chat project. */
  attachChatProjectReadOnlyPath?: (input: { id: string; path: string; label?: string }) => {
    success: boolean;
    path?: string;
    error?: string;
  };
  /**
   * Copy a user-chosen file or folder into a chat project's library as a new
   * entry the user added (`chat/library-add.ts`); the source is never changed.
   */
  addChatProjectLibraryFile?: (input: { id: string; path: string; filename?: string }) => {
    success: boolean;
    ref?: string;
    absolutePath?: string;
    name?: string;
    error?: string;
  };
  /**
   * Name (path) or clear (null) the one folder every chat of a chat project
   * may read and write. A grant: host-only, never offered to a companion.
   */
  setChatProjectWorkingFolder?: (input: { id: string; path: string | null }) => {
    success: boolean;
    path?: string | null;
    error?: string;
  };
  /**
   * Delete a chat project's folder (artifacts/uploads/docs/manifest) and every chat
   * session whose workspaceRoot matches it. Returns the IDs of the removed sessions.
   */
  deleteProject?: (params: {
    workspaceRoot: string;
    projectId?: string;
    onSessionDeleted?: (id: string) => void;
  }) => Promise<{ deletedSessionIds: string[] }>;
}
