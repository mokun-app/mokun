/**
 * Chat-project commands (catalog, CRUD, document attach/remove), extracted
 * from `use-app-commands.ts` to keep the container thin. Pure plumbing: the
 * store executes, readers validate.
 */

import { useCallback, useState } from "react";
import type { MokunSurfaceMode } from "@mokun/runtime/ipc/browser";
import type { ChatStore } from "../application/chat-store.js";
import { requireDone } from "../application/command-outcome.js";
import type { StoreConnectionStatus } from "../application/chat-store-view.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import {
  readProjectDocuments,
  readReadOnlyPaths,
  type ProjectDocument,
  type ProjectReadOnlyPath
} from "../domain/project-assets.js";
import { useReorderProjects } from "./use-reorder-projects.js";
import { isRecord } from "../domain/is-record.js";
import { readDesignFact, readDesignPack, type DesignSystemView } from "../domain/design-catalog.js";
import { readDesignFolders, type DesignFolderView } from "../domain/design-folder.js";

function readWorkingFolder(value: unknown): Pick<ChatProjectSummary, "workingFolder"> {
  return isRecord(value) && typeof value.path === "string" && value.path.length > 0
    ? {
        workingFolder: {
          path: value.path,
          label: typeof value.label === "string" && value.label ? value.label : value.path
        }
      }
    : {};
}

function readProjectSummary(value: Record<string, unknown>): ChatProjectSummary {
  return {
    id: typeof value.id === "string" ? value.id : "",
    name: typeof value.name === "string" ? value.name : "",
    ...(typeof value.workspaceRoot === "string" ? { workspaceRoot: value.workspaceRoot } : {}),
    ...(typeof value.icon === "string" ? { icon: value.icon } : {}),
    ...(typeof value.color === "string" ? { color: value.color } : {}),
    ...(value.pinned === true ? { pinned: true } : {}),
    ...(typeof value.order === "number" ? { order: value.order } : {}),
    ...(typeof value.summary === "string" ? { summary: value.summary } : {}),
    ...(typeof value.documentCount === "number" ? { documentCount: value.documentCount } : {}),
    ...(typeof value.readOnlyPathCount === "number"
      ? { readOnlyPathCount: value.readOnlyPathCount }
      : {}),
    ...(typeof value.updatedAt === "number" ? { updatedAt: value.updatedAt } : {}),
    ...(value.isSharedChatSpace === true ? { isSharedChatSpace: true } : {}),
    ...(value.archived === true ? { archived: true } : {}),
    ...(typeof value.archivedAt === "number" && value.archivedAt > 0
      ? { archivedAt: value.archivedAt > 1e12 ? value.archivedAt : value.archivedAt * 1000 }
      : {}),
    ...readWorkingFolder(value.workingFolder),
    ...(readDesignFact(value.design) ? { design: readDesignFact(value.design)! } : {}),
    ...(typeof value.designSystem === "string" ? { designSystem: value.designSystem } : {}),
    ...(typeof value.importedDesignSystem === "string"
      ? { importedDesignSystem: value.importedDesignSystem }
      : {})
  };
}

function readProjectDetail(project: Record<string, unknown>): ProjectDetail {
  return {
    name: typeof project.name === "string" ? project.name : "",
    summary: typeof project.summary === "string" ? project.summary : "",
    instructions: typeof project.instructions === "string" ? project.instructions : "",
    ...(typeof project.icon === "string" ? { icon: project.icon } : {}),
    ...(typeof project.color === "string" ? { color: project.color } : {}),
    ...(project.pinned === true ? { pinned: true } : {}),
    readOnlyPaths: readReadOnlyPaths(project.readOnlyPaths),
    documents: readProjectDocuments(project.documents),
    memoryLinks: Array.isArray(project.memoryLinks)
      ? project.memoryLinks.filter((entry): entry is string => typeof entry === "string")
      : []
  };
}

/** The `listProjects` answer as the listed projects and the archived ones (newest archive first). */
function readProjectListing(
  result: unknown
): { active: ChatProjectSummary[]; archived: ChatProjectSummary[] } | null {
  if (!isRecord(result) || !Array.isArray(result.projects)) return null;
  const listed = result.projects
    .filter(isRecord)
    .map(readProjectSummary)
    .filter((project) => project.id.length > 0);
  return {
    active: listed.filter((project) => project.archived !== true),
    archived: listed
      .filter((project) => project.archived === true)
      .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0))
  };
}

/** Live-runtime facts the post-mutation refresh is gated on. */
export interface ProjectRuntimeContext {
  surface: MokunSurfaceMode;
  connection: StoreConnectionStatus;
  /** Root the running runtime reports (`view.stream.workspaceRoot`). */
  liveWorkspaceRoot: string | null;
  refreshWorkspaceSummary: () => Promise<boolean>;
}

/**
 * Swift `ProjectsView.refreshRuntimeIfActive`: only the project the running
 * chat runtime serves has a live workspace summary worth refreshing.
 */
export function isLiveRuntimeProject(
  project: ChatProjectSummary | undefined,
  runtime: Pick<ProjectRuntimeContext, "surface" | "connection" | "liveWorkspaceRoot">
): boolean {
  return (
    runtime.surface === "chat" &&
    runtime.connection === "ready" &&
    project?.workspaceRoot !== undefined &&
    project.workspaceRoot === runtime.liveWorkspaceRoot
  );
}

export interface ProjectDetail {
  name: string;
  summary: string;
  instructions: string;
  icon?: string;
  color?: string;
  pinned?: boolean;
  readOnlyPaths: ProjectReadOnlyPath[];
  documents: ProjectDocument[];
  memoryLinks: string[];
}

export interface ProjectCommands {
  projects: ChatProjectSummary[];
  /** Archived chat projects (`listProjects` `includeArchivedProjects`), newest archive first. */
  archivedProjects: ChatProjectSummary[];
  /** The Design tab's folders (`listProjects.designFolders`); empty from an older runtime. */
  designFolders: DesignFolderView[];
  refreshProjects: () => Promise<void>;
  /** Creates a project; resolves to its id (null when the runtime names none). */
  createProject: (input: {
    name: string;
    icon?: string;
    color?: string;
    summary?: string;
  }) => Promise<string | null>;
  getProject: (id: string) => Promise<ProjectDetail | null>;
  updateProject: (input: {
    id: string;
    name?: string;
    instructions?: string;
    icon?: string | null;
    color?: string | null;
    pinned?: boolean;
    /** `true` archives the project, `false` brings it back. */
    archived?: boolean;
    memoryLinks?: string[];
    summary?: string;
    /** A pack or library system id; `null` clears the one a choice wrote. */
    designSystem?: string | null;
  }) => Promise<void>;
  /**
   * Places the tree's projects in `ids` order: shown at once, put back and
   * rejected with the runtime's words when it refuses.
   */
  reorderProjects: (ids: string[]) => Promise<void>;
  /** The Design tab's catalog (pack + library systems), read on demand for a project's picker. */
  loadDesignSystems: () => Promise<DesignSystemView[]>;
  deleteProject: (id: string, workspaceRoot: string) => Promise<void>;
  removeProjectDocument: (id: string, storedPath: string) => Promise<boolean>;
  removeProjectReadOnlyPath: (id: string, path: string) => Promise<boolean>;
  /** Refresh the live runtime after a successful mutation of `projectId`. */
  refreshRuntimeIfActiveProject: (projectId: string) => void;
}

export function useProjectCommands(
  chatStore: ChatStore,
  runtime: ProjectRuntimeContext
): ProjectCommands {
  const [projects, setProjects] = useState<ChatProjectSummary[]>([]);
  const [archivedProjects, setArchivedProjects] = useState<ChatProjectSummary[]>([]);
  const [designFolders, setDesignFolders] = useState<DesignFolderView[]>([]);
  const { surface, connection, liveWorkspaceRoot, refreshWorkspaceSummary } = runtime;

  // The runtime handler rescans and broadcasts state itself; the stream
  // delivers the rest, so this fires and forgets like the Swift client.
  const refreshRuntimeIfActiveProject = useCallback(
    (projectId: string): void => {
      const project = projects.find((candidate) => candidate.id === projectId);
      if (!isLiveRuntimeProject(project, { surface, connection, liveWorkspaceRoot })) return;
      void refreshWorkspaceSummary();
    },
    [projects, surface, connection, liveWorkspaceRoot, refreshWorkspaceSummary]
  );

  const refreshProjects = useCallback(async (): Promise<void> => {
    const outcome = await chatStore.executeRaw("listProjects", { includeArchivedProjects: true });
    if (outcome.kind !== "ok") return;
    const listing = readProjectListing(outcome.result);
    if (!listing || !isRecord(outcome.result)) return;
    setProjects(listing.active);
    setArchivedProjects(listing.archived);
    setDesignFolders(readDesignFolders(outcome.result.designFolders));
  }, [chatStore]);

  const createProject = useCallback(
    async (input: {
      name: string;
      icon?: string;
      color?: string;
      summary?: string;
    }): Promise<string | null> => {
      const created = requireDone(await chatStore.command("createChatProject", input));
      await refreshProjects();
      const project = isRecord(created) ? created.project : null;
      return isRecord(project) && typeof project.id === "string" ? project.id : null;
    },
    [chatStore, refreshProjects]
  );

  const getProject = useCallback(
    async (id: string): Promise<ProjectDetail | null> => {
      const outcome = await chatStore.executeRaw("getChatProject", { id });
      if (outcome.kind !== "ok" || !isRecord(outcome.result) || !isRecord(outcome.result.project)) {
        return null;
      }
      return readProjectDetail(outcome.result.project);
    },
    [chatStore]
  );

  const updateProject = useCallback(
    async (input: {
      id: string;
      name?: string;
      instructions?: string;
      icon?: string | null;
      color?: string | null;
      pinned?: boolean;
      archived?: boolean;
      memoryLinks?: string[];
      summary?: string;
      designSystem?: string | null;
    }): Promise<void> => {
      const outcome = await chatStore.executeRaw("updateChatProject", input);
      if (outcome.kind !== "ok") throw new Error(outcome.message);
      if (
        isRecord(outcome.result) &&
        "project" in outcome.result &&
        outcome.result.project === null
      ) {
        throw new Error(`Project not found: ${input.id}`);
      }
      await refreshProjects();
      refreshRuntimeIfActiveProject(input.id);
    },
    [chatStore, refreshProjects, refreshRuntimeIfActiveProject]
  );

  const reorderProjects = useReorderProjects({ chatStore, projects, setProjects, refreshProjects });

  const loadDesignSystems = useCallback(async (): Promise<DesignSystemView[]> => {
    const outcome = await chatStore.executeRaw("getDesignPack", undefined);
    return outcome.kind === "ok" ? readDesignPack(outcome.result).designSystems : [];
  }, [chatStore]);

  const deleteProject = useCallback(
    async (id: string, workspaceRoot: string): Promise<void> => {
      requireDone(await chatStore.command("deleteProject", { projectId: id, workspaceRoot }));
      await refreshProjects();
    },
    [chatStore, refreshProjects]
  );

  const removeProjectDocument = useCallback(
    async (id: string, storedPath: string): Promise<boolean> => {
      const outcome = await chatStore.executeRaw("removeChatProjectDocument", { id, storedPath });
      if (outcome.kind === "ok" && isRecord(outcome.result) && outcome.result.success === true) {
        await refreshProjects();
        refreshRuntimeIfActiveProject(id);
        return true;
      }
      return false;
    },
    [chatStore, refreshProjects, refreshRuntimeIfActiveProject]
  );

  const removeProjectReadOnlyPath = useCallback(
    async (id: string, path: string): Promise<boolean> => {
      const outcome = await chatStore.executeRaw("removeChatProjectReadOnlyPath", { id, path });
      if (outcome.kind === "ok" && isRecord(outcome.result) && outcome.result.success === true) {
        await refreshProjects();
        refreshRuntimeIfActiveProject(id);
        return true;
      }
      return false;
    },
    [chatStore, refreshProjects, refreshRuntimeIfActiveProject]
  );

  return {
    projects,
    archivedProjects,
    designFolders,
    refreshProjects,
    createProject,
    getProject,
    updateProject,
    reorderProjects,
    loadDesignSystems,
    deleteProject,
    removeProjectDocument,
    removeProjectReadOnlyPath,
    refreshRuntimeIfActiveProject
  };
}
