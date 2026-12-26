import type { DesignProjectFact } from "../tools/artifact/design-project.js";

export interface ProjectRecord {
  id: string;
  name: string;
  summary: string;
  instructions?: string | null;
  pinned?: boolean | null;
  icon?: string | null;
  color?: string | null;
  rootPath: string;
  createdAt: number;
  updatedAt: number;
  documents: unknown[];
  readOnlyPaths: unknown[];
  /** Other chat-project IDs whose memories are readable (not writable). */
  memoryLinks?: string[] | null;
  /** Design tab projects only: what the user designs here (`@mokun/runtime` `DesignProjectFact`). */
  design?: DesignProjectFact | null;
  /**
   * Chat (non-design) projects: the pack system id or the library system's
   * title whose `DESIGN.md` + `design-system/` sit in `rootPath`
   * (`design-folder-system.ts` writes them; never both).
   */
  designSystem?: string;
  importedDesignSystem?: string;
  /**
   * Where the system in `rootPath` came from (`design-folder-system.ts`):
   * `true` — copied from the app default, replaced when the default changes;
   * `false` — a chat project the user cleared on purpose, which the default
   * never fills again; absent — a pick, a folder's system, or none yet.
   */
  followsDefaultDesignSystem?: boolean;
  /**
   * The first message of the project's first chat, waiting for the runtime that
   * serves the project (`design-brief-delivery.ts`); cleared once admitted.
   */
  pendingBrief?: string | null;
  /** Files sent with the brief (copies under `<root>/.mokun/brief/`), admitted at delivery. */
  pendingBriefFiles?: string[] | null;
  /**
   * The chat that already holds the project's seeded page (`openInDesign`):
   * the project's first chat opens under this id, so the page sits in its own
   * artifacts. Server-set.
   */
  seedSessionId?: string | null;
  /** When a client last opened the project (ms epoch; `markChatProjectViewed`). */
  lastViewedAt?: number | null;
  /**
   * Seconds since the epoch when the user archived the project (`chat-project-archive.ts`);
   * absent or null = active. Lists, the all-projects chat tree and agent triggers leave an
   * archived project out; its chats and files stay.
   */
  archivedAt?: number | null;
  /**
   * The one folder every chat of the project may read and write
   * (`chat-project-working-folder.ts`). A write grant, so it lives in the
   * index only: the manifest sits in the agent-writable project folder and is
   * never read back for it.
   */
  workingFolder?: ProjectWorkingFolder | null;
}

export interface ProjectWorkingFolder {
  path: string;
  label: string;
  /** Seconds, like the record's own stamps. */
  createdAt: number;
}

/**
 * A design folder (UI: "Project"): groups designs and owns what they share —
 * the design system (`DESIGN.md` + `design-system/` in `rootPath`) and the
 * sources every member design reads. Members point at it with
 * `design.folderId`.
 */
export interface DesignFolderRecord {
  id: string;
  name: string;
  icon?: string | null;
  color?: string | null;
  pinned?: boolean | null;
  /** `Chat Projects/Design Folders/<id>/`, derived from the id on every read. */
  rootPath: string;
  createdAt: number;
  updatedAt: number;
  /** Pack design-system id whose files sit in `rootPath`. */
  designSystem?: string;
  /** Title of a library system copied into `rootPath` (never with `designSystem`). */
  importedDesignSystem?: string;
  /** Files copied into `<rootPath>/documents/`, stored paths relative to `rootPath`. */
  documents: unknown[];
  readOnlyPaths: unknown[];
}

export interface ChatProjectIndex {
  schemaVersion?: number;
  activeProjectId?: string | null;
  projects: ProjectRecord[];
  /** The user's own project order, ids (`chat-project-order.ts`); absent = by recency. */
  projectOrder?: string[];
  /** Absent = no design folders. */
  designFolders?: DesignFolderRecord[];
  /**
   * Ids of deleted projects. A chat still stored under one of them is an orphan
   * the startup sweep and a repeated delete purge; an id never listed here is
   * never purged.
   */
  deletedProjectIds?: string[];
}
