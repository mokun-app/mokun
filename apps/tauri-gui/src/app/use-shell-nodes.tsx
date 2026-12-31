/**
 * Shell node composition extracted from `App.tsx`: the navigation sidebar and
 * the right inspector. Keeps the app container orchestration-only and under
 * the structural-debt threshold.
 */

import type { ChatStore } from "../application/chat-store.js";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import type { JSX, RefObject } from "react";
import { useMemo } from "react";
import type { AppCommands } from "./use-app-commands.js";
import type { InspectorCommands } from "./use-inspector-commands.js";
import type { WorkspaceFiles } from "./use-workspace-files.js";
import type { ShellChatView } from "../application/chat-store.js";
import type { MokunSurfaceMode } from "@mokun/runtime/ipc/browser";
import type { ShellModal } from "../application/shell-modal.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import {
  chatOverviewHasContent,
  collectOverviewSources,
  type OverviewSource
} from "../features/inspector/chat-overview-model.js";
import type { ArtifactPreviewLoader } from "../features/inspector/ArtifactPreview.js";
import type { InspectorState } from "../application/inspector-store.js";
import { sessionHasShellWork } from "../application/inspector-slots.js";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import type { DesignSidebar } from "../features/design/DesignSidebarTree.js";
import type { ChatDestinationCommands } from "./use-chat-destination.js";
import type { OpenInDesignPort } from "../features/chat/OpenInDesignPanel.js";
import type { OpenWorkspaceInDesign } from "./use-open-in-design.js";
import type { SubAgentRun } from "../domain/sub-agent-runs.js";
import { useSubAgentRuns } from "../features/chat/use-sub-agent-runs.js";
import { useInspectorNode } from "./use-inspector-node.js";
import type { CodeHomeSupport } from "./use-code-tree-config.js";
import { useSidebarNode } from "./use-sidebar-node.js";
import type { SearchScope } from "../features/search/search-palette-model.js";
import type { ChangesSlot } from "./use-changes-slot.js";

/** Chat Overview facts shared by the inspector panel and the shell layout. */
export interface ChatOverviewFacts {
  sources: OverviewSource[];
  /** The displayed chat's working folder, null when none (the inspector's Folder tab). */
  workingFolder: string | null;
  /** The session's sub-agents (the Sub-Agents tab). */
  subAgentRuns: SubAgentRun[];
  /** Feeds `inspectorHasContent`: an empty chat keeps the auto inspector closed. */
  hasContent: boolean;
}

export function useChatOverviewFacts(
  isChat: boolean,
  view: ShellChatView,
  inspector: Pick<InspectorState, "artifacts">,
  workingFolder: string | null
): ChatOverviewFacts {
  const { messages, todos } = view.stream;
  const { artifacts } = inspector;
  const scalars: Record<string, unknown> = view.stream.scalars;
  const subAgentRuns = useSubAgentRuns(messages, scalars.activeSubAgents);
  return useMemo(() => {
    const sources = collectOverviewSources(messages);
    const folder =
      isChat && workingFolder !== null && workingFolder.trim().length > 0 ? workingFolder : null;
    const hasContent = chatOverviewHasContent({
      todos,
      artifacts,
      sourceCount: sources.length,
      runLogAvailable: sessionHasShellWork(messages),
      agentCount: subAgentRuns.length
    });
    return { sources, workingFolder: folder, subAgentRuns, hasContent };
  }, [isChat, messages, todos, artifacts, workingFolder, subAgentRuns]);
}

export interface ShellNodesInput {
  theme: ThemeMode;
  workspaceName: string;
  workspaceRoot: string;
  commands: AppCommands;
  /** For a node that follows the open chat by itself (the file tree's branch row). */
  chatStore: ChatStore;
  inspectorCommands: InspectorCommands;
  view: ShellChatView;
  /** The runtime's every-project chat rows (`listSessions({ scope: "all" })`): the Code tree's other folders. */
  listAllSessions?: (() => Promise<ExecuteOutcome>) | undefined;
  previewLoader: ArtifactPreviewLoader | null;
  surface: MokunSurfaceMode;
  onOpenFolder?: (() => void) | undefined;
  onOpenWorkspace?: ((root: string, name: string, recentId?: string) => void) | undefined;
  /** Open dialog (Swift `presentedModal`) — drives the footer's selected chrome. */
  modal: ShellModal | null;
  /** Closes any dialog so the chat shows (Swift `dismissModal`). */
  onDismissModal: () => void;
  onOpenSettings: () => void;
  onOpenCustomize: () => void;
  /** The New-project dialog (the Chat tree's "+"). */
  onNewProject: () => void;
  /** The ⌘K search palette; the sidebar's Search row opens it on "Everywhere". */
  onOpenSearch?: ((scope: SearchScope) => void) | undefined;
  /** Opens the Archive page (from the Design tab it switches to the Chat tab first). */
  onOpenArchive?: (() => void) | undefined;
  /** The uncommitted-files list: which file the column beside the chat stands at, and showing one or the commits there. */
  uncommitted: {
    shownFile: string | null;
    column: Pick<ChangesSlot, "openUncommitted" | "openCommits">;
  };
  /** Opens a workspace file through the editor owner, matching Swift Files. */
  openEditorFile: (path: string) => void;
  /** Explorer ⇄ editor wiring (open requests, active file, reveal, file events). */
  workspaceFiles: WorkspaceFiles;
  /** Opens an artifact in the chat Canvas (selects it too). */
  openCanvas: (path: string) => void;
  /** Artifact the visible Canvas shows (null when no canvas is on screen). */
  canvasPath: string | null;
  /** Brings the Canvas to the front of an exclusive companion layout. */
  focusCanvas: () => void;
  /** The rail's popover: open state, the rail element (outside clicks), open and close. */
  rail: {
    open: boolean;
    ref: RefObject<HTMLDivElement | null>;
    openPopover: () => void;
    close: () => void;
  };
  /** The inspector column or its rail is on screen: only then its live facts (Background) are polled. */
  inspectorVisible: boolean;
  /** Overview sources and folder (`useChatOverviewFacts`). */
  chatOverview: ChatOverviewFacts;
  /** The composer's working-folder picker (also the Folder tab's Change folder); true when one was chosen. */
  changeWorkingFolder: () => Promise<boolean>;
  /** Opens a displayed upload / workspace path with the OS default app (Rust containment-validated). */
  openUpload: (path: string) => void;
  /** Reveals a displayed upload / workspace path in the OS file manager (Rust containment-validated). */
  revealUpload: (path: string) => void;
  /** User home for Media `friendlyPath` abbreviation. */
  homeDir?: string | undefined;
  /** Native recent spaces for the code-surface switcher popover. */
  recentSpaces?: WelcomeRecentSpace[] | undefined;
  /** Opens a recent space through the durable native lease. */
  onOpenRecent?: ((space: WelcomeRecentSpace) => void) | undefined;
  /** Removes a recent space from the native list (the Code tree's "Remove from list"). */
  onRemoveRecent?: ((space: WelcomeRecentSpace) => void) | undefined;
  /** Copies the current workspace path (display-only). */
  onCopyWorkspacePath?: (() => void) | undefined;
  /** Reveals the current workspace in the OS file manager (lease-resolved). */
  onRevealWorkspace?: (() => void) | undefined;
  /** Stops the owned runtime + sidecar descendants. */
  onStopRuntime?: (() => void) | undefined;
  /** Capability-plane platform for platform-specific shell copy. */
  platform?: DesktopPlatform | undefined;
  /** Capability-plane `revealInFileManagerLabel` (Finder / Explorer / Files). */
  revealInFileManagerLabel?: string | undefined;
  /** The Design tab's sidebar (design projects instead of chat projects); null outside it. */
  design?: DesignSidebar | null | undefined;
  /** Open in Design for the Overview's pages; the Design tab's folders and the one runtime call. */
  openInDesign: OpenInDesignPort;
  /** Code tab with no Code folder open: "New chat" brings Code's own folder forward, else its start page. */
  codeEntry?: { enter: () => Promise<boolean> } | undefined;
  /** The Code tab's "Open in Design" (workspace menu, `.html` rows of the explorer). */
  openWorkspaceInDesign?: OpenWorkspaceInDesign | undefined;
  /** Chat-tab Projects / Library pages (`useChatDestination`); picking a chat returns to it. */
  chatDestination?: ChatDestinationCommands | undefined;
}

export interface ShellNodes {
  sidebarNode: JSX.Element;
  inspectorNode: JSX.Element;
  /** The inspector's 48 pt rail, shown where the column has no room. */
  inspectorRailNode: JSX.Element;
  /** What a code folder's home reads and does beyond the tree (the Code tab's routing). */
  codeHome: CodeHomeSupport;
}

export function useShellNodes(input: ShellNodesInput): ShellNodes {
  const inspector = useInspectorNode(input);
  const sidebar = useSidebarNode(input);
  return {
    sidebarNode: sidebar.node,
    codeHome: sidebar.codeHome,
    inspectorNode: inspector.inspector,
    inspectorRailNode: inspector.rail
  };
}
