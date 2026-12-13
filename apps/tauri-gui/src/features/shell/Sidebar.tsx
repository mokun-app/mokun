/**
 * Navigation sidebar: the design-project switcher header (the Design tab only; the Chat and Code
 * tabs list their own project tree), the session list, and one footer row. Mirrors `ContentViewSidebar.swift` — a switcher card
 * (project badge + name + subtitle + chevron + connection dot, chromeRaised
 * fill), hairline dividers, the scrolling session list, then a single footer
 * on the dimmed shelf fill: one Settings row in the nav-row form, opening the window on its last page; the open project's
 * own panes are "Project Settings…" in the switcher popover. One row leaves
 * the height to the session list. A `body` replaces the session list (the Design tab's
 * overview lists design projects there).
 */

import { memo, type JSX } from "react";
import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import { paletteFor, sidebarDerivedColors, type ThemeMode } from "../../ui/theme/tokens.js";
import type { StoreConnectionStatus } from "../../application/chat-store-view.js";
import type { SessionActivityMap } from "../../application/session-activity.js";
import type { ShellModal } from "../../application/shell-modal.js";
import { DRAG_REGION_ATTRIBUTE } from "../../infrastructure/tauri/window-chrome.js";
import { SidebarNavRow } from "../sessions/SidebarNavRow.js";
import { SessionList } from "../sessions/SessionList.js";
import type { ChatTreeConfig } from "../sessions/ChatProjectTree.js";
import type { CodeTreeConfig } from "../sessions/CodeProjectTree.js";
import type { CreateWorktreeChat } from "../sessions/NewWorktreeChat.js";
import type { DiscardSend } from "../sessions/use-worktree-discard.js";
import type { SidebarDestinations } from "../sessions/SidebarDestinationRows.js";
import type { SessionListState } from "../sessions/session-list-state.js";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher.js";
import { uiText } from "../../i18n/ui-text.js";
import { APP_SHORTCUTS, shortcutLabel } from "../../application/app-menu-model.js";
import { useUiPlatform } from "../../ui/ui-platform.js";

/**
 * Air above the project switcher: the card starts below the shared titlebar band.
 * @provenance design
 */
const SIDEBAR_TOP_INSET = 12;

export interface SidebarProps {
  mode: ThemeMode;
  workspaceName: string;
  sessions: SessionSummary[];
  /** Chat projects (chat surface); omitted/empty in code surface. */
  projects?: ChatProjectSummary[];
  onSelectProject?: (id: string) => void;
  onDeleteProject?: (id: string, workspaceRoot: string) => void;
  selectedSessionId: string | null;
  onSelectSession: (id: string) => void;
  onRenameSession: (id: string, title: string) => void;
  onDeleteSession: (id: string) => void;
  /** Runtime-owned filing; resolves true when the runtime applied it. */
  onArchiveSession?: ((id: string, archived: boolean) => Promise<boolean>) | undefined;
  onPinSession?: ((id: string, pinned: boolean) => void) | undefined;
  onMakeAgentSession?: ((session: SessionSummary) => void) | undefined;
  onCreateSession: () => void;
  /** Chat tab: starts an incognito chat from the "New chat" row. */
  onCreateIncognitoSession?: (() => void) | undefined;
  /** Code surface: starts a chat in its own git worktree; resolves to why the worktree is missing, or null. */
  onCreateWorktreeSession?: CreateWorktreeChat | undefined;
  /** Removes a chat's own worktree (the row's "Discard worktree"). */
  onDiscardWorktree?: DiscardSend | undefined;
  /** Opens the new-project dialog (chat surface). */
  onNewProject?: (() => void) | undefined;
  /** Opens the Projects dialog (chat surface). */
  onOpenProjects?: (() => void) | undefined;
  /** Opens the app-wide Settings dialog. */
  onOpenSettings: () => void;
  /** Opens Settings on the project group's first pane ("Project Settings…" in the switcher). */
  onOpenCustomize: () => void;
  /** Active chat project's appearance (chat surface). */
  activeProjectIcon?: string | undefined;
  activeProjectColor?: string | undefined;
  /** Swift `chatProjectSubtitle`: summary, or context counts when present. */
  activeProjectSubtitle?: string | undefined;
  /** Workspace root path for the switcher subtitle. */
  workspacePath?: string | undefined;
  /** Runtime connection state for the switcher status dot. */
  connection?: StoreConnectionStatus;
  onCopyWorkspacePath?: (() => void) | undefined;
  onRevealWorkspace?: (() => void) | undefined;
  /** Runtime `sessionActivity` (status badge per live chat row). */
  sessionActivity?: SessionActivityMap | undefined;
  /** Open dialog kind (Swift `presentedModal`) for the footer's active chrome. */
  activeModal: ShellModal["kind"] | null;
  /** Replaces the session list (Design tab overview: its design projects). */
  body?: JSX.Element | null;
  /** Rows below "New chat": Projects / Library / Agents in the Chat tab, Agents in the Code tab, none in Design. */
  destinations?: SidebarDestinations | undefined;
  /** The Search row's opener. */
  onSearch?: (() => void) | undefined;
  /** The list's last row: opens the Archive page (omitted while disconnected). */
  onOpenArchive?: (() => void) | undefined;
  /** Chat tab: every chat project as a tree under the top rows, no project switcher card. */
  chatTree?: ChatTreeConfig | undefined;
  /** Code tab: every code folder as a tree under the top rows; its rows carry the switcher's actions. */
  codeTree?: CodeTreeConfig | undefined;
  /** The list before its first answer / with no runtime to answer (`session-list-state.ts`). */
  listState?: SessionListState | undefined;
  onRetryLoad?: (() => void) | undefined;
}

/** Footer: the one Settings row; it opens the window where the user last was. */
function SidebarFooter({
  mode,
  activeModal,
  onOpenSettings
}: {
  mode: ThemeMode;
  activeModal: ShellModal["kind"] | null;
  onOpenSettings: () => void;
}): JSX.Element {
  const derived = sidebarDerivedColors(paletteFor(mode));
  const platform = useUiPlatform();
  return (
    <div
      style={{
        flexShrink: 0,
        padding: "8px 10px",
        borderTop: `1px solid ${derived.shelfHairline}`
      }}
    >
      <SidebarNavRow
        mode={mode}
        glyph="gear"
        label={uiText("nav.sidebar.settings")}
        title={uiText("nav.sidebar.settingsHelp", {
          shortcut: shortcutLabel(APP_SHORTCUTS.settings, platform)
        })}
        active={activeModal === "settings"}
        onClick={onOpenSettings}
      />
    </div>
  );
}

function SidebarView({
  mode,
  workspaceName,
  sessions,
  projects,
  onSelectProject,
  selectedSessionId,
  onSelectSession,
  onRenameSession,
  onDeleteSession,
  onArchiveSession,
  onPinSession,
  onMakeAgentSession,
  onCreateSession,
  onCreateIncognitoSession,
  onCreateWorktreeSession,
  onDiscardWorktree,
  onNewProject,
  onOpenProjects,
  onOpenSettings,
  onOpenCustomize,
  activeProjectIcon,
  activeProjectColor,
  activeProjectSubtitle,
  workspacePath,
  connection,
  onCopyWorkspacePath,
  onRevealWorkspace,
  sessionActivity,
  activeModal,
  body = null,
  destinations,
  onSearch,
  onOpenArchive,
  chatTree,
  codeTree,
  listState,
  onRetryLoad
}: SidebarProps): JSX.Element {
  const palette = paletteFor(mode);
  const derived = sidebarDerivedColors(palette);

  return (
    <nav
      aria-label={uiText("nav.sidebar.sessions")}
      style={{
        color: palette.ink,
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0
      }}
    >
      <div
        {...{ [DRAG_REGION_ATTRIBUTE]: "" }}
        style={{ height: SIDEBAR_TOP_INSET, flexShrink: 0 }}
        aria-hidden="true"
      />

      {chatTree || codeTree ? null : (
        <>
          <WorkspaceSwitcher
            mode={mode}
            workspaceName={workspaceName}
            workspacePath={workspacePath}
            projects={projects}
            activeProjectIcon={activeProjectIcon}
            activeProjectColor={activeProjectColor}
            activeProjectSubtitle={activeProjectSubtitle}
            connection={connection}
            onCopyPath={onCopyWorkspacePath}
            onReveal={onRevealWorkspace}
            onOpenProjects={onOpenProjects}
            onNewProject={onNewProject}
            onOpenProjectSettings={onOpenCustomize}
            onSelectProject={onSelectProject}
          />

          <div style={{ height: 1, background: derived.divider }} aria-hidden="true" />
        </>
      )}

      {body ?? (
        <SessionList
          mode={mode}
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          onSelectSession={onSelectSession}
          onRenameSession={onRenameSession}
          onDeleteSession={onDeleteSession}
          onArchiveSession={onArchiveSession}
          onPinSession={onPinSession}
          onMakeAgentSession={onMakeAgentSession}
          onCreateSession={onCreateSession}
          onCreateIncognitoSession={onCreateIncognitoSession}
          onOpenArchive={onOpenArchive}
          onCreateWorktreeSession={onCreateWorktreeSession}
          onDiscardWorktree={onDiscardWorktree}
          activity={sessionActivity}
          destinations={destinations}
          onSearch={onSearch}
          chatTree={chatTree}
          codeTree={codeTree}
          listState={listState}
          onRetryLoad={onRetryLoad}
        />
      )}

      <SidebarFooter mode={mode} activeModal={activeModal} onOpenSettings={onOpenSettings} />
    </nav>
  );
}

export const Sidebar = memo(SidebarView);
