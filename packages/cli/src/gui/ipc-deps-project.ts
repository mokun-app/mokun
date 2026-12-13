import {
  noteSuppressedError,
  createDesignImportProgressSlot,
  planFolderTranscription,
  setMediaTranscription,
  designSystemLibraryDir,
  getLocalEmbeddingProvider,
  importDesignSystemToLibrary,
  planFolderIndex,
  readDesignCatalog,
  readDesignSystemPreview,
  removeDesignSystemFromLibrary,
  renameDesignSystemInLibrary,
  warningsResult,
  warmDesignCatalogPreview,
  type IpcServerDeps
} from "@mokun/runtime";
import { CHAT_KNOWLEDGE_MAX_FILES } from "./project-knowledge-config.js";
import { projectKnowledgeSources } from "./knowledge-roots.js";
import {
  addressedProject,
  namedProject,
  refreshedProject,
  refreshedProjects
} from "./project-context.js";
import { notifyProjectFilesChanged } from "./project-feed.js";
import { projectSettingsFor } from "./provider-bootstrap.js";
import {
  attachChatProjectReadOnlyPath,
  chatProjectSummary,
  createChatProject,
  getChatProject,
  listChatProjects,
  reorderChatProjects,
  removeChatProjectReadOnlyPath,
  updateChatProject
} from "./chat-project-admin.js";
import {
  findChatProject,
  markChatProjectViewed,
  readChatProjectIndex,
  rebuildChatProjectIndex
} from "./chat-project-index.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { attachChatProjectDocument, removeChatProjectDocument } from "./chat-project-documents.js";
import { addChatProjectLibraryFile } from "./chat-project-library-file.js";
import { setChatProjectWorkingFolder } from "./chat-project-working-folder.js";
import { grantedFoldersChanged } from "./granted-folders.js";
import { addPendingBriefFile } from "./design-brief-delivery.js";
import { handOffDesignToChatProject, openInDesign, openRepoInDesign } from "./design-to-chat.js";
import { purgeOrphanProjectChats } from "./orphan-project-chats.js";
import { duplicateChatProject } from "./chat-project-duplicate.js";
import { createDesignSystemSetupProject } from "./design-system-setup.js";
import {
  attachDesignFolderReadOnlyPath,
  createDesignFolder,
  deleteDesignFolder,
  listDesignFolders,
  moveDesignToFolder,
  updateDesignFolder
} from "./design-folders.js";

/** A folder operation's result for the wire: the designs it changed rebuild their context first. */
function folderResultForWire<R extends { affectedDesignIds: string[] }>(
  ctx: GuiRuntimeContext,
  { affectedDesignIds, ...wire }: R
): Omit<R, "affectedDesignIds"> {
  return refreshedProjects(ctx, affectedDesignIds, wire);
}

/** Chat project admin: manifest + folders + the shared index.json, for desktop and companion. */
export function chatProjectIpcDeps(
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
    | "attachChatProjectDocument"
    | "removeChatProjectDocument"
    | "attachChatProjectReadOnlyPath"
    | "removeChatProjectReadOnlyPath"
    | "setChatProjectWorkingFolder"
    | "addChatProjectLibraryFile"
    | "listDesignFolders"
    | "createDesignFolder"
    | "updateDesignFolder"
    | "deleteDesignFolder"
    | "moveDesignToFolder"
    | "attachDesignFolderReadOnlyPath"
    | "handOffDesignToChatProject"
    | "openInDesign"
    | "openRepoInDesign"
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
    rebuildChatProjectIndex: () => rebuildChatProjectIndex(ctx.configDir),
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
    },
    listDesignFolders: () => listDesignFolders(ctx.configDir),
    createDesignFolder: (input) =>
      folderResultForWire(ctx, createDesignFolder(ctx.configDir, input)),
    updateDesignFolder: (input) =>
      folderResultForWire(ctx, updateDesignFolder(ctx.configDir, input)),
    deleteDesignFolder: (input) =>
      folderResultForWire(ctx, deleteDesignFolder(ctx.configDir, input.id)),
    moveDesignToFolder: (input) =>
      refreshedProject(ctx, input.id, moveDesignToFolder(ctx.configDir, input)),
    attachDesignFolderReadOnlyPath: (input) =>
      folderResultForWire(
        ctx,
        attachDesignFolderReadOnlyPath(ctx.configDir, input.id, input.path, input.label)
      ),
    handOffDesignToChatProject: (input) =>
      refreshedProject(
        ctx,
        input.targetProjectId,
        handOffDesignToChatProject(ctx.configDir, input)
      ),
    openInDesign: (input) => openInDesign(ctx.configDir, input),
    openRepoInDesign: (input) => openRepoInDesign(ctx.configDir, input)
  };
}

/** The Design tab's system library: the catalog, previews, import, rename and removal. */
export function designLibraryIpcDeps(
  ctx: GuiRuntimeContext
): Required<
  Pick<
    IpcServerDeps,
    | "readDesignCatalog"
    | "readDesignSystemPreview"
    | "importDesignSystem"
    | "getDesignSystemImportProgress"
    | "removeDesignSystem"
    | "renameDesignSystem"
  >
> {
  // A phase ends in work that blocks the loop for a while, so each change goes
  // out at once instead of waiting behind the coalescer.
  const importProgress = createDesignImportProgressSlot(() => ctx.ipcServer?.broadcastState());
  return {
    readDesignCatalog: () => readDesignCatalog(designSystemLibraryDir(ctx.configDir)),
    readDesignSystemPreview: (id: string) =>
      readDesignSystemPreview(designSystemLibraryDir(ctx.configDir), id),
    getDesignSystemImportProgress: () => importProgress.current(),
    importDesignSystem: async (input) => {
      const result = await importProgress.run(
        (report) =>
          importDesignSystemToLibrary(
            input.path,
            designSystemLibraryDir(ctx.configDir),
            undefined,
            {
              report,
              preview: (system) =>
                warmDesignCatalogPreview(
                  {
                    kind: "system",
                    id: system.id,
                    ...(input.locale ? { locale: input.locale } : {})
                  },
                  { configDir: ctx.configDir }
                )
            }
          ),
        { preview: true }
      );
      return result.ok
        ? { success: true, system: result.system, ...warningsResult(result.warnings) }
        : {
            success: false,
            error: result.error,
            code: result.code,
            ...(result.args ? { args: result.args } : {})
          };
    },
    removeDesignSystem: (input) =>
      removeDesignSystemFromLibrary(designSystemLibraryDir(ctx.configDir), input.id)
        ? { success: true }
        : { success: false, code: "unknown_design_system" },
    renameDesignSystem: (input) => {
      const renamed = renameDesignSystemInLibrary(
        designSystemLibraryDir(ctx.configDir),
        input.id,
        input.title
      );
      return renamed.ok
        ? { success: true, system: renamed.system }
        : {
            success: false,
            error: renamed.error,
            code: renamed.code,
            ...(renamed.args ? { args: renamed.args } : {})
          };
    }
  };
}

function knowledgeEnabledOf(ctx: GuiRuntimeContext, root: string): boolean {
  return projectSettingsFor(ctx, root).projectKnowledgeEnabled !== false;
}

/** Working-folder index state and the opt-in recording transcription of a chat's folder. */
export function workingFolderIpcDeps(
  ctx: GuiRuntimeContext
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
      knowledgeEnabledOf(ctx, addressedProject(ctx, workspaceRoot).root),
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
    getFolderTranscriptionPlan: async () =>
      ctx.chatWorkingFolder ? planFolderTranscription(ctx.chatWorkingFolder) : null,
    setFolderTranscription: async (enabled: boolean) => {
      const folder = ctx.chatWorkingFolder;
      if (!folder)
        return { success: false, enabled: false, error: "This chat has no working folder." };
      await setMediaTranscription(folder, enabled);
      // The indexer re-walks the folder: recordings join (or leave) the queue.
      ctx.projectKnowledgeFreshness?.sourcesChanged();
      return { success: true, enabled };
    }
  };
}
