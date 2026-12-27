import {
  noteSuppressedError,
  planFolderTranscription,
  setMediaTranscription,
  getLocalEmbeddingProvider,
  planFolderIndex,
  type IpcServerDeps
} from "@mokun/runtime";
import { CHAT_KNOWLEDGE_MAX_FILES } from "@mokun/runtime";
import { projectKnowledgeSources } from "./knowledge-roots.js";
import { namedProject, refreshedProject } from "@mokun/runtime";
import { focusedProjectOf, hostFocusCell, type FocusCell } from "./focus-cell.js";
import { notifyProjectFilesChanged } from "./project-feed.js";
import { projectSettingsFor } from "@mokun/runtime";
import {
  attachChatProjectReadOnlyPath,
  chatProjectSummary,
  createChatProject,
  getChatProject,
  listChatProjects,
  reorderChatProjects,
  removeChatProjectReadOnlyPath,
  updateChatProject
} from "@mokun/runtime";
import {
  findChatProject,
  markChatProjectViewed,
  readChatProjectIndex,
  rebuildChatProjectIndex
} from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { attachChatProjectDocument, removeChatProjectDocument } from "@mokun/runtime";
import { addChatProjectLibraryFile } from "@mokun/runtime";
import { setChatProjectWorkingFolder } from "@mokun/runtime";
import { grantedFoldersChanged } from "./granted-folders.js";
import { addPendingBriefFile } from "./design-brief-delivery.js";
import { purgeOrphanProjectChats } from "./orphan-project-chats.js";
import { duplicateChatProject } from "@mokun/runtime";
import { createDesignSystemSetupProject } from "./design-system-setup.js";

/** The project records themselves: create, change, order, duplicate and look up. */
function projectRecordIpcDeps(
  ctx: GuiRuntimeContext
): Required<
  Pick<
    IpcServerDeps,
    | "createChatProject"
    | "updateChatProject"
    | "getChatProject"
    | "markChatProjectViewed"
    | "reorderChatProjects"
    | "addChatProjectBriefFile"
    | "createDesignSystemSetupProject"
    | "duplicateChatProject"
    | "resolveChatProjectRootById"
    | "listProjects"
    | "listChatProjectRecords"
    | "rebuildChatProjectIndex"
  >
> {
  return {
    createChatProject: (input: {
      name: string;
      icon?: string;
      color?: string;
      summary?: string;
      design?: unknown;
      brief?: string;
    }) => createChatProject(ctx.configDir, input),
    updateChatProject: (input: {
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
      const updated = updateChatProject(ctx.configDir, input);
      // Archiving a project that is already gone settles its leftover chats.
      if (!updated && input.archived !== undefined) {
        void purgeOrphanProjectChats(ctx).catch((error: unknown) => {
          noteSuppressedError("ipc-deps-project.purgeOrphanProjectChats", error, "best-effort");
        });
      }
      return refreshedProject(ctx, input.id, updated);
    },
    getChatProject: (id: string) => getChatProject(ctx.configDir, id),
    markChatProjectViewed: (id: string) => {
      const record = markChatProjectViewed(ctx.configDir, id);
      return record ? chatProjectSummary(record) : null;
    },
    reorderChatProjects: (ids: string[]) => reorderChatProjects(ctx.configDir, ids),
    addChatProjectBriefFile: (input) => addPendingBriefFile(ctx.configDir, input.id, input),
    createDesignSystemSetupProject: (input) => createDesignSystemSetupProject(ctx.configDir, input),
    duplicateChatProject: (input: { id: string }) =>
      duplicateChatProject(
        ctx.configDir,
        input.id,
        new Set(listChatProjects(ctx.configDir).map((project) => project.name))
      ),
    resolveChatProjectRootById: (id: string) =>
      findChatProject(ctx.configDir, id)?.rootPath ?? null,
    listProjects: () => listChatProjects(ctx.configDir),
    listChatProjectRecords: () => readChatProjectIndex(ctx.configDir).projects,
    rebuildChatProjectIndex: () => rebuildChatProjectIndex(ctx.configDir)
  };
}

/** What a project reads and writes: documents, read-only folders, working folder, library. */
function projectSourceIpcDeps(
  ctx: GuiRuntimeContext
): Required<
  Pick<
    IpcServerDeps,
    | "attachChatProjectDocument"
    | "removeChatProjectDocument"
    | "attachChatProjectReadOnlyPath"
    | "removeChatProjectReadOnlyPath"
    | "setChatProjectWorkingFolder"
    | "addChatProjectLibraryFile"
  >
> {
  return {
    attachChatProjectDocument: (input) =>
      refreshedProject(
        ctx,
        input.id,
        attachChatProjectDocument(ctx.configDir, input.id, input.path, input.filename)
      ),
    removeChatProjectDocument: (input) =>
      refreshedProject(
        ctx,
        input.id,
        removeChatProjectDocument(ctx.configDir, input.id, input.storedPath)
      ),
    attachChatProjectReadOnlyPath: (input) =>
      refreshedProject(
        ctx,
        input.id,
        attachChatProjectReadOnlyPath(ctx.configDir, input.id, input.path, input.label)
      ),
    removeChatProjectReadOnlyPath: (input) =>
      refreshedProject(
        ctx,
        input.id,
        removeChatProjectReadOnlyPath(ctx.configDir, input.id, input.path)
      ),
    addChatProjectLibraryFile: (input) => {
      const result = addChatProjectLibraryFile(ctx.configDir, input.id, input.path, input.filename);
      if (result.success) notifyProjectFilesChanged(ctx, [result.absolutePath]);
      return result;
    },
    setChatProjectWorkingFolder: (input) => {
      const result = setChatProjectWorkingFolder(ctx.configDir, input.id, input.path);
      const root = findChatProject(ctx.configDir, input.id)?.rootPath;
      if (result.success && root && ctx.projects.has(root)) {
        // Sync first: a clear revokes the grant before the context rebuild lands.
        ctx.projects.reloadWorkingFolder(root);
        grantedFoldersChanged(ctx);
      }
      return refreshedProject(ctx, input.id, result);
    }
  };
}

/** Chat project admin: manifest + folders + the shared index.json, for desktop and companion. */
export function chatProjectIpcDeps(ctx: GuiRuntimeContext) {
  return { ...projectRecordIpcDeps(ctx), ...projectSourceIpcDeps(ctx) };
}

function knowledgeEnabledOf(ctx: GuiRuntimeContext, root: string): boolean {
  return projectSettingsFor(ctx, root).projectKnowledgeEnabled !== false;
}

/** Working-folder index state and the opt-in recording transcription of a chat's folder. */
export function workingFolderIpcDeps(
  ctx: GuiRuntimeContext,
  cell: FocusCell = hostFocusCell(ctx)
): Required<
  Pick<
    IpcServerDeps,
    | "getFolderIndexProgress"
    | "getProjectKnowledgeSources"
    | "getProjectKnowledgeEnabled"
    | "setFolderIndexPaused"
    | "clearProjectKnowledgeIndex"
    | "getFolderIndexPlan"
    | "getFolderTranscriptionPlan"
    | "setFolderTranscription"
  >
> {
  return {
    getFolderIndexProgress: () => ctx.projectKnowledgeFreshness?.progress() ?? null,
    // The shared index keeps every served project's folders; a named project reports its own.
    getProjectKnowledgeSources: async (workspaceRoot) => {
      const named = namedProject(ctx, workspaceRoot);
      if (!named) return ctx.projectKnowledgeFreshness?.sources() ?? [];
      await ctx.projects.ready(named.root);
      return knowledgeEnabledOf(ctx, named.root) ? projectKnowledgeSources(named) : [];
    },
    // The switch is the project's own: the named one, else the chat on screen.
    getProjectKnowledgeEnabled: (workspaceRoot) =>
      knowledgeEnabledOf(
        ctx,
        (namedProject(ctx, workspaceRoot) ?? focusedProjectOf(ctx, cell)).root
      ),
    setFolderIndexPaused: (paused: boolean) => {
      ctx.projectKnowledgeFreshness?.setPaused(paused);
      return {
        success: Boolean(ctx.projectKnowledgeFreshness),
        paused: ctx.projectKnowledgeFreshness?.isPaused() ?? false
      };
    },
    clearProjectKnowledgeIndex: async ({ rebuild }) => {
      const index = ctx.projectKnowledgeIndex;
      const freshness = ctx.projectKnowledgeFreshness;
      if (!index) return { success: false, storageBytes: 0, paused: false };
      if (freshness) await freshness.clearIndex({ rebuild });
      else await index.clear();
      return {
        success: true,
        storageBytes: (await index.storage()).storageBytes,
        paused: freshness?.isPaused() ?? false
      };
    },
    getFolderIndexPlan: async (folder) =>
      planFolderIndex(folder, {
        ...(ctx.isChatMode ? { maxFiles: CHAT_KNOWLEDGE_MAX_FILES } : {}),
        alreadyIndexedFiles: (await ctx.projectKnowledgeIndex?.countFilesUnder(folder)) ?? 0,
        embedDevice: ctx.projectKnowledgeIndex?.isEmbeddingsEnabled()
          ? getLocalEmbeddingProvider().preferredDevice()
          : null
      }),
    getFolderTranscriptionPlan: async () => {
      const folder = cell.workingFolder();
      return folder ? planFolderTranscription(folder) : null;
    },
    setFolderTranscription: async (enabled: boolean) => {
      const folder = cell.workingFolder();
      if (!folder)
        return { success: false, enabled: false, error: "This chat has no working folder." };
      await setMediaTranscription(folder, enabled);
      // The indexer re-walks the folder: recordings join (or leave) the queue.
      ctx.projectKnowledgeFreshness?.sourcesChanged();
      return { success: true, enabled };
    }
  };
}
