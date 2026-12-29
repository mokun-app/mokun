/**
 * The Design tab's composition root, kept out of `App.tsx`: the start page (`DesignOverview`), the open
 * project's pages (`use-design-previews.ts`) and preview (`use-design-preview.tsx`),
 * new designs (`use-design-create.ts`) and the project actions. Every rule
 * lives in the runtime; this only wires the owners together.
 */

import type { ProvisionalReference } from "../application/attachment-controller.js";
import {
  useCallback,
  useEffect,
  type Dispatch,
  type JSX,
  type ReactNode,
  type SetStateAction
} from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import { persistDesignProject } from "../application/app-shell-store.js";
import type { ChatStore } from "../application/chat-store.js";
import type { LeaveGuard } from "../application/leave-guard.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import { servesRoot, shellDesignProjectOpened } from "../application/design-shell.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { type DesignPreviewUnit, type PickedDesignSystem } from "../domain/design-catalog.js";
import type { DesignExportArtifact } from "../domain/design-export.js";
import type { DesignSystemImportOutcome } from "../domain/design-import-notes.js";
import type { DesignContextActions } from "../features/design/DesignContextStart.js";
import type { BriefFile } from "../features/design/DesignOverview.js";
import type { DesignFolderView } from "../domain/design-folder.js";
import type { DesignSidebar } from "../features/design/DesignSidebarTree.js";
import { useDesignSidebar } from "./use-design-chat-catalog.js";
import { useDesignCatalog } from "./use-design-catalog.js";
import { useDesignSetup, type DesignSetupPort } from "./use-design-setup.js";
import { useDesignCatalogPreviews } from "./use-design-catalog-previews.js";
import { designPendingBrief, designProjectPage } from "./design-project-page.js";
import { useDesignCreate } from "./use-design-create.js";
import { useDesignFolders } from "./use-design-folders.js";
import { useDesignOverview } from "./use-design-overview.js";
import type { DesignHandoffPort, DesignHandoffWorkspace } from "./use-design-handoff.js";
import { useDesignTabHandOff } from "./use-design-hand-off-chat.js";
import type { DesignFramePort } from "./use-design-frame.js";
import {
  useDesignPreview,
  type DesignPaneExtras,
  type DesignPreview
} from "./use-design-preview.js";
import { useDesignPreviews } from "./use-design-previews.js";
import { useDesignProjectActions } from "./use-design-project-actions.js";
import { useDesignBackShortcut } from "./use-design-shortcuts.js";
import { uiText } from "../i18n/ui-text.js";

export { designNameFromBrief } from "./use-design-create.js";

export interface DesignTabInput {
  chatStore: ChatStore;
  view: ShellChatView;
  shell: AppShellState;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  projects: ChatProjectSummary[];
  /** The Design tab's folders (UI: "Projects"); absent = none. */
  designFolders?: DesignFolderView[];
  refreshProjects: () => Promise<void>;
  /** Native export (Tauri: save dialog over `?export=`); where it was saved, null when cancelled. */
  exportArtifact: DesignExportArtifact;
  /** Native design-system import (Tauri: the picker grant is consumed in Rust); absent without one. */
  designSystemImport?: DesignSystemImportPort;
  /** Native picker + grant hand-off for files sent with a new design's brief. */
  briefFiles?: BriefFilesPort;
  /** Rust's page staging for the native preview frame; absent without a desktop bridge. */
  framePort?: DesignFramePort;
  /** The window's full screen for Present; absent without a desktop bridge. */
  fullscreen?: (on: boolean) => void;
  /** Focus a chat (a request goes to the chat that wrote a page). */
  selectSession?: (id: string) => Promise<void>;
  /** The start page composer's model chip (the chat's own picker). */
  modelPicker?: JSX.Element;
  /** The composer's adopter for a picked element ("Ask in chat"). */
  adoptReference?: (result: unknown) => { ok: true } | { ok: false; reason: string };
  /** The composer's provisional chip for the picked element; absent: the pick shows none. */
  setProvisional?: ((entry: ProvisionalReference | null) => void) | undefined;
  /** "Set up your design system" sources (native picker grants); absent without a desktop bridge. */
  designSetup?: DesignSetupPort;
  /** Continue in Code's native half (recents, folder picker, hand-off); absent without a bridge. */
  handoff?: DesignHandoffPort;
  /** The shell's leave guard: a quit writes the pending element edit first. */
  leaveGuard?: LeaveGuard;
  /** The Code tab's open workspace and how to open another. */
  handoffWorkspace?: DesignHandoffWorkspace;
}

export interface BriefFilesPort {
  pick: () => Promise<BriefFile[]>;
  attach: (
    connectionId: string,
    projectId: string,
    grantId: string
  ) => Promise<{ success: boolean; error?: string }>;
}

export interface DesignSystemImportPort {
  pick: (directory: boolean) => Promise<PickedDesignSystem | null>;
  /** Imports into the runtime's design-system library; `systemId` names the new entry. */
  run: (connectionId: string, picked: PickedDesignSystem) => Promise<DesignSystemImportOutcome>;
}

export interface DesignProjectPage {
  typeTitle: string;
  icon: string;
  systems: DesignContextActions["systems"];
  /** A Figma `.fig` imported into the library and made the project's system. */
  onFigma?: () => void;
  /** A repository linked as read-only context; resolves to the reason it failed. */
  onGitHub?: (url: string) => Promise<string | null>;
}

export interface DesignTab {
  /** The overview in place of the chat, or null when no overview is due. */
  overview: JSX.Element | null;
  /** A design's open actions menu / rename dialog / delete confirmation; render once. */
  projectActionsLayer: JSX.Element | null;
  /** Toolbar above the preview while a design project is open. */
  previewBar: JSX.Element | null;
  /** The preview slot: the page's native frame, or what shows instead (no page yet, the board). */
  pane: DesignPaneExtras;
  /** What the sidebar shows while the tab is active; null outside it. */
  sidebar: DesignSidebar | null;
  project: ChatProjectSummary | null;
  /** The open project as its chat column shows it (header, "Start with context"); null without one. */
  projectPage: DesignProjectPage | null;
  units: DesignPreviewUnit[];
  /** `designPageId` of the shown page. */
  selectedPageId: string | null;
  selectPage: (pageId: string) => void;
  closeBoard: () => void;
  closeProject: () => void;
  /** The brief of the open design while its chat has not shown it yet (C6); null otherwise. */
  pendingBrief: string | null;
  /** A run is going in the open design's chat, and the runtime's line for it. */
  working: boolean;
  workingLine: string | null;
  /** The Mokun jobs on the shown page, as chips for the design chat's empty field; null: none. */
  jobChips: ReactNode;
  /** The page panel's state: the composer's design-system chip shows its page view, the inspector toggle opens it. */
  pagePanel: DesignPreview["pagePanel"];
}

const NO_FOLDERS: DesignFolderView[] = [];
const REFUSED_REFERENCE = { ok: false as const, reason: uiText("app.design.noReferences") };

/** What the select mode needs of the composer: the adopter of an admitted reference and the provisional chip. */
function referencePorts(
  input: Pick<DesignTabInput, "adoptReference" | "setProvisional">
): Pick<DesignTabInput, "setProvisional"> & Required<Pick<DesignTabInput, "adoptReference">> {
  return {
    adoptReference: input.adoptReference ?? (() => REFUSED_REFERENCE),
    setProvisional: input.setProvisional
  };
}

export function useDesignTab(input: DesignTabInput): DesignTab {
  const { chatStore, view, shell, setShell, projects, refreshProjects } = input;
  const designProjects = projects.filter((project) => project.design !== undefined);
  // The open design project survives a relaunch.
  useEffect(() => persistDesignProject(shell.designProjectId ?? null), [shell.designProjectId]);
  // The preview belongs to the Design tab: in Chat the browser stays the user's own.
  const project = shell.designTab
    ? (designProjects.find((entry) => entry.id === shell.designProjectId) ?? null)
    : null;
  const showOverview = shell.designTab && !project;
  const { pack, reloadPack, covers } = useDesignCatalog({
    chatStore,
    view,
    active: shell.designTab,
    showOverview,
    designProjects,
    openProjectId: project?.id ?? null,
    refreshProjects
  });
  const catalogPreviews = useDesignCatalogPreviews({ chatStore, view, active: shell.designTab });

  const openProject = useCallback(
    (projectId: string | null) => setShell((prev) => shellDesignProjectOpened(prev, projectId)),
    [setShell]
  );
  const closeProject = useCallback(() => openProject(null), [openProject]);
  useDesignBackShortcut(project !== null && shell.modal === null, closeProject);
  const created = useDesignCreate({
    chatStore,
    connectionId: view.stream.connectionId ?? null,
    openProjectId: project?.id ?? null,
    refreshProjects,
    reloadPack,
    openProject,
    designSystemImport: input.designSystemImport,
    briefFiles: input.briefFiles,
    forgetSystemPictures: catalogPreviews.preview.forgetSystem
  });

  // A project switch in flight: the runtime still serves the previous folder, whose pages are not this project's.
  const servesProject = servesRoot(view.stream.workspaceRoot, project?.workspaceRoot);
  const previews = useDesignPreviews({
    chatStore,
    view,
    active: project !== null && servesProject,
    projectId: project?.id ?? null
  });

  const pendingBrief = designPendingBrief(project, servesProject, view.stream.messages);

  const setup = useDesignSetup({
    connectionId: view.stream.connectionId ?? null,
    port: input.designSetup,
    adopt: created.adopt,
    refreshProjects
  });

  const folders = useDesignFolders({
    chatStore,
    theme: shell.theme,
    pack,
    designProjects,
    designFolders: input.designFolders ?? NO_FOLDERS,
    openProjectId: project?.id ?? null,
    refreshProjects,
    setError: created.setError,
    openProject
  });

  // A sidebar row or card names its design; the open design's preview bar has its own entry.
  const { handoff, handoffWorkspace } = useDesignTabHandOff(
    input,
    view.stream.connectionId ?? null
  );

  const projectActions = useDesignProjectActions({
    chatStore,
    theme: shell.theme,
    projects,
    project,
    openProjectId: shell.designProjectId ?? null,
    refreshProjects,
    setError: created.setError,
    openProject,
    folderActions: folders.designMenu,
    ...(handoff.toChatFor ? { toChat: (design) => handoff.toChatFor?.(design.id) } : {}),
    ...(handoff.toCodeFor ? { toCode: (design) => handoff.toCodeFor?.(design.id) } : {})
  });
  const { switchDesign } = projectActions;

  const preview = useDesignPreview({
    chatStore,
    view,
    theme: shell.theme,
    browserExpanded: shell.browserExpanded,
    setShell,
    project,
    previews,
    tabError: created.error,
    setTabError: created.setError,
    exportArtifact: input.exportArtifact,
    framePort: input.framePort,
    fullscreen: input.fullscreen,
    ...referencePorts(input),
    selectSession: input.selectSession,
    reloadPack,
    chatProjectRoots: projects.map((entry) => entry.workspaceRoot),
    handoffPort: input.handoff,
    handoffWorkspace,
    leaveGuard: input.leaveGuard
  });

  const overview = useDesignOverview({
    chatStore,
    shell,
    setShell,
    show: showOverview,
    pack,
    designProjects,
    covers,
    catalogPreview: catalogPreviews.preview,
    created,
    setup,
    canPickSetupFiles: input.designSetup !== undefined,
    folders,
    menus: projectActions.menus,
    onToggleStar: projectActions.toggleStar,
    openProject,
    designSystemImport: input.designSystemImport,
    briefFiles: input.briefFiles,
    modelPicker: input.modelPicker
  });

  const sidebar = useDesignSidebar(chatStore, view, shell.designTab, {
    pack,
    designProjects,
    project,
    covers,
    folders,
    projectMenus: projectActions.menus,
    chatsReady: servesProject,
    onOpen: openProject
  });

  const projectPage = designProjectPage({
    project,
    pack,
    switchSystem: (designSystem) => switchDesign({ designSystem }),
    created,
    setup,
    designSystemImport: input.designSystemImport,
    designSetup: input.designSetup
  });

  const { panelDock, ...shownPreview } = preview;
  return {
    overview,
    projectPage,
    projectActionsLayer: (
      <>
        {projectActions.menus.layer}
        {folders.menus.layer}
        {handoff.dialog}
      </>
    ),
    ...shownPreview,
    pane: { ...preview.pane, panel: panelDock(projectPage?.systems, catalogPreviews.preview) },
    sidebar,
    project,
    units: previews.units,
    selectedPageId: previews.selectedPageId,
    selectPage: previews.selectPage,
    closeProject,
    pendingBrief
  };
}
