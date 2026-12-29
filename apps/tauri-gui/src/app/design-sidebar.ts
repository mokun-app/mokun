/**
 * What the Design tab's sidebar shows, assembled from the tab's owners: the
 * folder tree model and its actions (`use-design-folders.ts`), the design
 * menus, the covers and the output-type titles of the runtime's pack. Pure —
 * `use-design-tab.tsx` calls it and `use-shell-nodes.tsx` renders it.
 */

import { sessionRowStatus } from "../application/session-activity.js";
import type { SessionActivityMap } from "../application/session-activity.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { DesignCoverView, DesignPackView } from "../domain/design-catalog.js";
import {
  designSidebarHeader,
  designTypeCaption,
  designTypeIcon
} from "../features/design/design-folder-tree.js";
import type { DesignProjectMenus } from "../features/design/DesignProjectActions.js";
import type { DesignSidebar, DesignSidebarChats } from "../features/design/DesignSidebarTree.js";
import type { AppCommands } from "./use-app-commands.js";
import type { DesignFolders } from "./use-design-folders.js";

export function designSidebar(input: {
  pack: DesignPackView;
  designProjects: ChatProjectSummary[];
  project: ChatProjectSummary | null;
  covers: Readonly<Record<string, DesignCoverView | null>>;
  folders: DesignFolders;
  projectMenus: DesignProjectMenus;
  /** The runtime serves the open design's folder (a project switch is not in flight). */
  chatsReady: boolean;
  /** Every design's chats and their status (`use-design-chat-catalog.ts`). */
  allChats: DesignSidebar["allChats"];
  onOpen: DesignSidebar["onOpen"];
}): DesignSidebar {
  const { pack, project, folders, projectMenus } = input;
  return {
    projects: input.designProjects,
    project,
    model: folders.model,
    header: designSidebarHeader(folders.model, project, pack),
    covers: input.covers,
    caption: (entry) => designTypeCaption(entry, pack),
    typeIcon: (entry) => designTypeIcon(entry, pack),
    expanded: folders.view.expanded,
    setFolderExpanded: folders.view.setExpanded,
    chatsReady: input.chatsReady,
    allChats: input.allChats,
    onOpen: input.onOpen,
    onMenu: projectMenus.openMenu,
    onRenameDesign: projectMenus.startRename,
    onNewDesign: folders.newDesign,
    onNewFolder: folders.menus.startCreate,
    onFolderMenu: folders.menus.openFolderMenu,
    onRenameFolder: folders.menus.startRename,
    onMoveDesign: folders.moveDesign
  };
}

/** The open design's chats as the tree acts on them: the ordinary session commands, a modal dismissed first. */
export function designSidebarChats(
  commands: Pick<
    AppCommands,
    | "sessions"
    | "selectSession"
    | "createSession"
    | "renameSession"
    | "setSessionPinned"
    | "setSessionArchived"
    | "deleteSession"
  >,
  activity: SessionActivityMap,
  dismissModal: () => void
): DesignSidebarChats {
  return {
    sessions: commands.sessions.sessions,
    selectedSessionId: commands.sessions.selectedSessionId,
    statusOf: (id) => sessionRowStatus(activity[id]),
    onSelect: (id) => {
      dismissModal();
      void commands.selectSession(id);
    },
    onCreate: () => {
      dismissModal();
      void commands.createSession();
    },
    onRename: (id, title) => void commands.renameSession(id, title),
    onPin: (id, pinned) => void commands.setSessionPinned(id, pinned),
    onArchive: (id, archived) => void commands.setSessionArchived(id, archived),
    onDelete: (id) => void commands.deleteSession(id)
  };
}
