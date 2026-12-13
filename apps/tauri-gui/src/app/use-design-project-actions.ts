/**
 * Project-level actions of the Design tab (kept out of `use-design-tab.tsx`):
 * rename / duplicate / delete for the overview cards and sidebar rows, and an
 * explicit design-system or template switch in the open project. The runtime
 * owns every change; a failure lands in the tab's one error line.
 */

import { useCallback, useMemo } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import {
  useDesignProjectMenus,
  type DesignProjectActionHandlers,
  type DesignProjectMenus
} from "../features/design/DesignProjectActions.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { designRequest } from "./design-request.js";
import { uiText } from "../i18n/ui-text.js";

export function useDesignProjectActions(input: {
  chatStore: ChatStore;
  theme: ThemeMode;
  projects: ChatProjectSummary[];
  /** The open design project (null on the overview). */
  project: ChatProjectSummary | null;
  openProjectId: string | null;
  refreshProjects: () => Promise<void>;
  setError: (error: string | null) => void;
  openProject: (id: string | null) => void;
  /** Folder-aware menu entries ("Move to…", "Use project system"); absent without folders. */
  folderActions?: Pick<
    DesignProjectActionHandlers,
    "moveTo" | "useFolderSystem" | "canUseFolderSystem"
  >;
  /** The design's "Keep working in Mokun" entries; each absent when that way is not available. */
  toChat?: (project: ChatProjectSummary) => void;
  toCode?: (project: ChatProjectSummary) => void;
}): {
  menus: DesignProjectMenus;
  switchDesign: (change: { designSystem?: string | null; template?: string }) => void;
  /** Star or unstar a design (the project record's `pinned`). */
  toggleStar: (project: ChatProjectSummary) => void;
} {
  const {
    chatStore,
    theme,
    projects,
    project,
    openProjectId,
    refreshProjects,
    setError,
    openProject
  } = input;

  const run = useMemo(
    () => designRequest({ chatStore, refreshProjects, setError }),
    [chatStore, refreshProjects, setError]
  );

  const menus = useDesignProjectMenus(theme, {
    open: (id) => openProject(id),
    rename: async (target, name) => {
      await run("updateChatProject", { id: target.id, name }, uiText("app.design.notRenamed"));
    },
    duplicate: async (target) => {
      await run("duplicateChatProject", { id: target.id }, uiText("app.design.notDuplicated"));
    },
    remove: async (target) => {
      if (openProjectId === target.id) openProject(null);
      await run(
        "deleteProject",
        { projectId: target.id, workspaceRoot: target.workspaceRoot ?? "" },
        uiText("app.design.notDeleted")
      );
    },
    canDelete: () => projects.length > 1,
    ...input.folderActions,
    ...(input.toChat ? { toChat: input.toChat } : {}),
    ...(input.toCode ? { toCode: input.toCode } : {})
  });

  // An explicit design-system / template change in the open project: the runtime rewrites DESIGN.md.
  const switchDesign = useCallback(
    (change: { designSystem?: string | null; template?: string }): void => {
      const fact = project?.design;
      if (!project || !fact) return;
      // null clears the system; absent keeps it.
      const designSystem =
        change.designSystem === undefined ? fact.designSystem : (change.designSystem ?? undefined);
      const template = change.template ?? fact.template;
      void run(
        "updateChatProject",
        {
          id: project.id,
          design: {
            outputType: fact.outputType,
            ...(template ? { template } : {}),
            ...(designSystem ? { designSystem } : {})
          }
        },
        uiText("app.design.notSwitched")
      );
    },
    [project, run]
  );

  const toggleStar = useCallback(
    (target: ChatProjectSummary): void => {
      void run(
        "updateChatProject",
        { id: target.id, pinned: target.pinned !== true },
        target.pinned ? uiText("app.design.starNotRemoved") : uiText("app.design.notStarred")
      );
    },
    [run]
  );

  return { menus, switchDesign, toggleStar };
}
