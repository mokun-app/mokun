/**
 * The Design tab's folders (UI: "Projects") composed for the sidebar: the
 * tree model, the open-folder view state, the commands, the menus and the
 * folder a "New design here" start page is preselected to. `use-design-tab.tsx`
 * hands the result to `use-design-sidebar.ts`; every rule lives in the runtime.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { DesignPackView } from "../domain/design-catalog.js";
import type { DesignFolderView } from "../domain/design-folder.js";
import {
  buildDesignSidebarModel,
  folderIdContaining,
  moveTargets,
  type DesignSidebarModel
} from "../features/design/design-folder-tree.js";
import {
  useDesignFolderMenus,
  type DesignFolderMenus
} from "../features/design/DesignFolderActions.js";
import type { DesignProjectActionHandlers } from "../features/design/DesignProjectActions.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { useDesignFolderCommands } from "./use-design-folder-commands.js";
import { useDesignFolderViewState, type DesignFolderViewState } from "./use-design-folder-view.js";

export interface DesignFolders {
  model: DesignSidebarModel;
  view: DesignFolderViewState;
  menus: DesignFolderMenus;
  /** The folder the start page creates its next design in (a removable chip); null = loose. */
  startFolder: DesignFolderView | null;
  /** Bumps on "New design here": the start page focuses its brief. */
  focusRequest: number;
  clearStartFolder: () => void;
  /** "New design" / "+" on a folder: the start page, with the folder preselected (null = none). */
  newDesign: (folderId: string | null) => void;
  moveDesign: (designId: string, folderId: string | null) => void;
  /** The folder-aware entries of a design's menu. */
  designMenu: Pick<
    DesignProjectActionHandlers,
    "moveTo" | "useFolderSystem" | "canUseFolderSystem"
  >;
}

export function useDesignFolders(input: {
  chatStore: ChatStore;
  theme: ThemeMode;
  pack: DesignPackView;
  designProjects: ChatProjectSummary[];
  designFolders: DesignFolderView[];
  openProjectId: string | null;
  refreshProjects: () => Promise<void>;
  setError: (error: string | null) => void;
  openProject: (projectId: string | null) => void;
}): DesignFolders {
  const { pack, designProjects, designFolders, openProjectId, openProject } = input;
  const model = useMemo(
    () => buildDesignSidebarModel(designFolders, designProjects),
    [designFolders, designProjects]
  );
  const view = useDesignFolderViewState();
  const { setExpanded } = view;
  const commands = useDesignFolderCommands(input);

  // The design that opens (here, from the start page, after a relaunch) is never hidden in a closed folder.
  const containing = folderIdContaining(model, openProjectId);
  useEffect(() => {
    if (containing) setExpanded(containing, true);
  }, [containing, openProjectId, setExpanded]);

  const [start, setStart] = useState<{ folderId: string | null; nonce: number }>({
    folderId: null,
    nonce: 0
  });
  const startFolder = designFolders.find((folder) => folder.id === start.folderId) ?? null;
  const newDesign = useCallback(
    (folderId: string | null): void => {
      setStart((prev) => ({ folderId, nonce: prev.nonce + 1 }));
      openProject(null);
    },
    [openProject]
  );
  const clearStartFolder = useCallback(
    (): void => setStart((prev) => ({ ...prev, folderId: null })),
    []
  );

  const moveDesign = useCallback(
    (designId: string, folderId: string | null): void => {
      void commands.moveDesign(designId, folderId).then((moved) => {
        if (moved && folderId) setExpanded(folderId, true);
      });
    },
    [commands, setExpanded]
  );

  const menus = useDesignFolderMenus(input.theme, {
    systems: pack.designSystems,
    isExpanded: (folderId) => view.expanded.has(folderId),
    toggle: (folderId) => setExpanded(folderId),
    newDesign,
    create: async (name) => {
      const id = await commands.create({ name });
      if (id) setExpanded(id, true);
    },
    rename: async (folder, name) => void (await commands.rename(folder.id, name)),
    setPinned: async (folder, pinned) => void (await commands.setPinned(folder.id, pinned)),
    setDesignSystem: async (folder, systemId) =>
      void (await commands.setDesignSystem(folder.id, systemId)),
    remove: async (folder) => void (await commands.remove(folder.id)),
    move: async (design, folderId) => moveDesign(design.id, folderId),
    moveTargets: (designId) => moveTargets(model, designId)
  });

  const designMenu = useMemo(
    () => ({
      moveTo: menus.openMoveMenu,
      canUseFolderSystem: (project: ChatProjectSummary) =>
        project.design?.ownDesignSystem === true && folderIdContaining(model, project.id) !== null,
      useFolderSystem: async (project: ChatProjectSummary) =>
        void (await commands.useFolderSystem(project))
    }),
    [menus.openMoveMenu, model, commands]
  );

  return {
    model,
    view,
    menus,
    startFolder,
    focusRequest: start.nonce,
    clearStartFolder,
    newDesign,
    moveDesign,
    designMenu
  };
}
