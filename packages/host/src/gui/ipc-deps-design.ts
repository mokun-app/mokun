// ── Design folders, handoffs and the design system library ─────────────────
import {
  createDesignImportProgressSlot,
  designSystemLibraryDir,
  importDesignSystemToLibrary,
  readDesignCatalog,
  readDesignSystemPreview,
  removeDesignSystemFromLibrary,
  renameDesignSystemInLibrary,
  warningsResult,
  warmDesignCatalogPreview,
  handOffDesignToChatProject,
  openInDesign,
  openRepoInDesign,
  attachDesignFolderReadOnlyPath,
  createDesignFolder,
  deleteDesignFolder,
  listDesignFolders,
  moveDesignToFolder,
  updateDesignFolder,
  refreshedProject,
  refreshedProjects,
  type IpcServerDeps
} from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/** A folder operation's result for the wire: the designs it changed rebuild their context first. */
function folderResultForWire<R extends { affectedDesignIds: string[] }>(
  ctx: GuiRuntimeContext,
  { affectedDesignIds, ...wire }: R
): Omit<R, "affectedDesignIds"> {
  return refreshedProjects(ctx, affectedDesignIds, wire);
}

/** Design folders and moving a design between Design and a chat project. */
export function designFolderIpcDeps(
  ctx: GuiRuntimeContext
): Required<
  Pick<
    IpcServerDeps,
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
