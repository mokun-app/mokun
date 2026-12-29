/**
 * The sidebar's body on the Design tab, in both states (Swift
 * `DesignSidebarTree`): design folders (UI: "Projects") with their designs
 * nested below, the loose designs after them. The open design unfolds its own
 * chats as a third, compact level. Hairline guides run through the folder
 * badge and the cover thumbnail; a design can be dragged onto a folder row or
 * the loose section to move it ("Move to…" in its menu does the same).
 */

import type { JSX, KeyboardEvent } from "react";
import type { SessionActivityMap } from "../../application/session-activity.js";
import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import type { DesignCoverView } from "../../domain/design-catalog.js";
import type { DesignFolderView } from "../../domain/design-folder.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { ArchiveRow, NewChatRow, SidebarSearchRow } from "../sessions/SidebarNavRow.js";
import { designRunMarks } from "./design-run-marks.js";
import { nextTreeRowIndex } from "./design-folder-tree.js";
import type { DesignSidebarHeader, DesignSidebarModel } from "./design-folder-tree.js";
import { FolderBlock, LooseSection, type TreeContext } from "./DesignSidebarBlocks.js";
import { LIST_STYLE } from "./design-tree-metrics.js";
import { useDesignChatActions, type DesignSidebarChats } from "./use-design-chat-actions.js";
import { useDesignTreeDrag } from "./use-design-tree-drag.js";

export type { DesignSidebarChats } from "./use-design-chat-actions.js";

/** What the sidebar shows while the Design tab is active. */
export interface DesignSidebar {
  /** The designs (the switcher card's popover lists them). */
  projects: ChatProjectSummary[];
  /** The open design project, null on the overview. */
  project: ChatProjectSummary | null;
  model: DesignSidebarModel;
  /** The switcher card's words and look. */
  header: DesignSidebarHeader;
  /** By design id: a cover, null without one, absent while it loads. */
  covers: Readonly<Record<string, DesignCoverView | null | undefined>>;
  /** The output type as the sidebar names it, and its icon for a cover that has not loaded. */
  caption: (project: ChatProjectSummary) => string;
  typeIcon: (project: ChatProjectSummary) => string;
  /** Open folders; `setFolderExpanded` without a state toggles. */
  expanded: ReadonlySet<string>;
  setFolderExpanded: (folderId: string, open?: boolean) => void;
  /** The runtime serves the open design's folder: its session list is the design's chats. */
  chatsReady: boolean;
  /** Every design's chats, with their status, for the marks of designs that are not open. */
  allChats: { sessions: SessionSummary[]; activity: SessionActivityMap };
  /** Opens a design project; null returns to the overview. */
  onOpen: (projectId: string | null) => void;
  /** A design's actions menu (right click, "…", Shift+F10) at viewport coordinates, and its rename from the keyboard. */
  onMenu: (project: ChatProjectSummary, x: number, y: number) => void;
  onRenameDesign: (project: ChatProjectSummary) => void;
  /** The start page, preselected to a folder (null = none). */
  onNewDesign: (folderId: string | null) => void;
  /** "New project": the name dialog. */
  onNewFolder: () => void;
  onFolderMenu: (folder: DesignFolderView, x: number, y: number) => void;
  onRenameFolder: (folder: DesignFolderView) => void;
  onMoveDesign: (designId: string, folderId: string | null) => void;
}

export interface DesignSidebarTreeProps {
  mode: ThemeMode;
  design: DesignSidebar;
  chats: DesignSidebarChats;
  /** The Search row, as in the Chat and Code tabs. */
  onSearch?: (() => void) | undefined;
  /** The last row: the Archive page lives in the Chat tab, so this switches to it. */
  onOpenArchive?: (() => void) | undefined;
}

/** Arrow keys move between rows; Right / Left open and close the folder under focus. */
function onTreeKeyDown(
  event: KeyboardEvent<HTMLElement>,
  design: Pick<DesignSidebar, "expanded" | "setFolderExpanded">
): void {
  const target = event.target as HTMLElement;
  if (!target.hasAttribute("data-tree-row")) return;
  const folderId = target.getAttribute("data-folder-id");
  if (folderId && event.key === "ArrowRight" && !design.expanded.has(folderId)) {
    design.setFolderExpanded(folderId, true);
  } else if (folderId && event.key === "ArrowLeft" && design.expanded.has(folderId)) {
    design.setFolderExpanded(folderId, false);
  } else {
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-tree-row]")];
    const next = nextTreeRowIndex(event.key, rows.indexOf(target), rows.length);
    if (next === null) return;
    rows[next]?.focus();
  }
  event.preventDefault();
}

export function DesignSidebarTree({
  mode,
  design,
  chats,
  onSearch,
  onOpenArchive
}: DesignSidebarTreeProps): JSX.Element {
  const { model } = design;
  const drag = useDesignTreeDrag({
    model,
    expanded: design.expanded,
    onMove: design.onMoveDesign,
    onOpenFolder: (folderId) => design.setFolderExpanded(folderId, true)
  });
  const chatActions = useDesignChatActions(mode, chats);
  const context: TreeContext = {
    mode,
    design,
    chats,
    drag,
    chatActions,
    runMarks: designRunMarks(
      design.allChats.sessions,
      design.allChats.activity,
      chats.selectedSessionId
    ),
    activeChats: chats.sessions.filter((session) => session.archivedAt === undefined)
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: "12px 8px 8px" }}>
        <NewChatRow
          mode={mode}
          label={uiText("designFolders.sidebar.newDesign")}
          onClick={() => design.onNewDesign(null)}
        />
        {onSearch ? <SidebarSearchRow mode={mode} onOpen={onSearch} /> : null}
      </div>
      <div
        onKeyDown={(event) => onTreeKeyDown(event, design)}
        style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 8px 14px" }}
      >
        {model.folders.length > 0 ? (
          <ul aria-label={uiText("designFolders.sidebar.folderList")} style={LIST_STYLE}>
            {model.folders.map((entry) => (
              <FolderBlock key={entry.folder.id} ctx={context} entry={entry} />
            ))}
          </ul>
        ) : null}
        <LooseSection ctx={context} />
        {onOpenArchive ? (
          <div style={{ paddingTop: 8 }}>
            <ArchiveRow mode={mode} active={false} onOpen={onOpenArchive} />
          </div>
        ) : null}
      </div>
      {chatActions.layer}
    </div>
  );
}
