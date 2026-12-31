/**
 * Window chrome of the app root: the sidebar and inspector nodes and the title bar chrome.
 */

import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { shellBrowserShown } from "../application/shell-changes.js";
import { shellNewProjectSet } from "../application/shell-project-dialogs.js";
import {
  openDeliverable,
  openManagedPath,
  removeRecentWorkspace
} from "../infrastructure/tauri/desktop-bridge.js";
import type { ArtifactPreviewLoader } from "../features/inspector/ArtifactPreview.js";
import { pickChatWorkingFolder } from "./chat-working-folder.js";
import type { ConfirmFolderIndex } from "./use-folder-index-confirm.js";
import type { AppWorkspaceProps } from "./use-app-model.js";
import type { AppShellStateModel } from "./use-app-shell-state.js";
import type { AppCommands } from "./use-app-commands.js";
import type { useAppSurfaces } from "./use-app-surfaces.js";
import type { useAppWorkbench } from "./use-app-workbench.js";
import type { DesignSurface } from "./use-design-surface.js";
import type { useInspectorCommands } from "./use-inspector-commands.js";
import type { ShellLayoutWiring } from "./use-shell-layout.js";
import { useShellNodes } from "./use-shell-nodes.js";
import { useShownUncommittedFile } from "./use-changes-slot.js";
import { useWindowChrome } from "./use-window-chrome.js";
import { useAppUpdate, withUpdateCommands } from "./use-app-update.js";

export interface AppChromeInput {
  chatStore: ChatStore;
  confirmFolderIndex: ConfirmFolderIndex;
  props: AppWorkspaceProps;
  view: ShellChatView;
  ui: AppShellStateModel;
  commands: AppCommands;
  inspectorCommands: ReturnType<typeof useInspectorCommands>;
  previewLoader: ArtifactPreviewLoader | null;
  shellLayout: ShellLayoutWiring;
  workbench: ReturnType<typeof useAppWorkbench>;
  designSurface: DesignSurface;
  surfaces: ReturnType<typeof useAppSurfaces>;
}

export function useAppChrome(input: AppChromeInput) {
  const {
    chatStore,
    confirmFolderIndex,
    props,
    view,
    ui,
    commands,
    inspectorCommands,
    previewLoader,
    shellLayout,
    workbench,
    designSurface,
    surfaces
  } = input;
  const { shell } = ui;
  const { workspaceRoot, workspaceName, onOpenFolder } = props;
  const { native, capabilities, dialogs, destinations } = surfaces;
  const update = useAppUpdate(capabilities.autoUpdate.available);
  const { layout, panels, companion } = shellLayout;
  const shownFile = useShownUncommittedFile(view.focusedSessionId, companion === "changes");

  const { sidebarNode, inspectorNode, inspectorRailNode, codeHome } = useShellNodes({
    theme: shell.theme,
    workspaceName,
    workspaceRoot,
    commands,
    inspectorCommands,
    view,
    listAllSessions: () => chatStore.executeRaw("listSessions", { scope: "all" }),
    chatStore,
    previewLoader,
    surface: shell.surface,
    onOpenFolder,
    onOpenWorkspace: designSurface.openChatProject,
    modal: shell.modal,
    onDismissModal: dialogs.dismissModal,
    onOpenSettings: () => dialogs.presentSettings(),
    onOpenCustomize: () => dialogs.presentCustomize(),
    onNewProject: () => ui.setShell((prev) => shellNewProjectSet(prev, true)),
    onOpenSearch: destinations.searchPalette.open,
    onOpenArchive: destinations.showArchive,
    chatDestination: destinations.commands,
    openEditorFile: workbench.workspaceFiles.openEditorFile,
    uncommitted: { shownFile, column: ui.changes },
    workspaceFiles: workbench.workspaceFiles,
    openCanvas: workbench.openCanvasArtifact,
    canvasPath: companion === "canvas" ? shell.canvasPath : null,
    focusCanvas: () => shellLayout.setCompanionFocus("companion"),
    rail: {
      open: panels.open === "right",
      ref: panels.railRef,
      openPopover: panels.openRail,
      close: panels.close
    },
    inspectorVisible: layout.showsRightInspector || shellLayout.railWidth > 0,
    chatOverview: workbench.chatOverview,
    changeWorkingFolder: () =>
      pickChatWorkingFolder(
        chatStore,
        view.stream.connectionId,
        workbench.composerState.setWorkingFolderPath,
        confirmFolderIndex
      ),
    openUpload: (path) => {
      void openDeliverable(path).catch(() => {});
    },
    revealUpload: (path) => {
      void openManagedPath(path, true).catch(() => {});
    },
    recentSpaces: native.recentSpaces,
    onOpenRecent: (space) => void native.openRecentWorkspaceSpace(space),
    onRemoveRecent: (space) =>
      void removeRecentWorkspace(space.id).finally(() => void native.refreshRecentSpaces()),
    onCopyWorkspacePath: native.copyWorkspacePath,
    onRevealWorkspace: () => void native.revealWorkspace(),
    onStopRuntime: () => {
      void native.stopRuntime();
    },
    homeDir: capabilities.homeDir,
    platform: capabilities.platform,
    revealInFileManagerLabel: capabilities.revealInFileManagerLabel,
    design: designSurface.design.sidebar,
    openInDesign: designSurface.openInDesign,
    openWorkspaceInDesign: designSurface.openWorkspaceInDesign,
    codeEntry:
      props.onEnterCode && props.codeReady === false ? { enter: props.onEnterCode } : undefined
  });
  const chromeNode = useWindowChrome({
    theme: shell.theme,
    platform: capabilities.platform,
    layout,
    panels,
    sidebar: sidebarNode,
    inspector: inspectorNode,
    view,
    surface: shell.surface,
    design: shell.designTab,
    terminalVisible: ui.bottomTerminalOpen,
    toggleTerminal: ui.toggleTerminal,
    browserOpen: shellBrowserShown(shell),
    browserActive: view.stream.scalars.browserPane != null,
    toggleBrowser: ui.toggleBrowser,
    canvasOpen: shell.canvasOpen,
    canvasExpanded: shell.canvasExpanded,
    activeFileRevealable:
      shell.surface === "code" && workbench.workspaceFiles.activeEditorPath !== null,
    sidebarWidth: shellLayout.sidebarWidth,
    inspectorWidth: shellLayout.inspectorWidth,
    railWidth: shellLayout.railWidth,
    companion,
    companionFocus: shell.companionFocus,
    setCompanionFocus: shellLayout.setCompanionFocus,
    // Centered on the window, whatever columns are open.
    modeSwitch: designSurface.modeSwitch,
    dispatchCommand: withUpdateCommands(native.dispatchCommand, update),
    updatesAvailable: capabilities.autoUpdate.available,
    updateReadyVersion: update.ready?.version ?? null,
    updateReadyOpensDialog: Boolean(update.ready?.notes),
    updateNotes:
      update.notesOpen && update.ready?.notes
        ? {
            version: update.ready.version,
            notes: update.ready.notes,
            onRestart: update.restartNow,
            onLater: update.closeNotes
          }
        : null,
    aboutOpen: ui.aboutOpen,
    closeAbout: () => ui.setAboutOpen(false)
  });
  return { sidebarNode, inspectorNode, inspectorRailNode, chromeNode, codeHome };
}
