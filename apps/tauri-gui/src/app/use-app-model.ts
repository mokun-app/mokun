/**
 * Everything the app root renders from: stores, commands, shell state and
 * surfaces, composed in one fixed hook order. `app-view.tsx` turns the model
 * into the render tree.
 */

import { useMemo } from "react";
import { useShellView } from "../application/chat-store-hooks.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import { useChatStore } from "./AppProviders.js";
import { projectGrantActions } from "./project-grant-actions.js";
import { useAppChrome } from "./use-app-chrome.js";
import { useAppCommands } from "./use-app-commands.js";
import { useAppShellState } from "./use-app-shell-state.js";
import { useAppSurfaces } from "./use-app-surfaces.js";
import { useAppWorkbench } from "./use-app-workbench.js";
import { useChangedFilesPrompt } from "./use-changed-files-prompt.js";
import { useFolderIndexConfirm } from "./use-folder-index-confirm.js";
import { useArtifactPreviewLoader } from "./use-chat-runtime.js";
import { settingsOpener, useDesignSurface } from "./use-design-surface.js";
import { useInspectorCommands } from "./use-inspector-commands.js";
import { desktopBridgeAvailable } from "../infrastructure/tauri/desktop-bridge.js";
import { useProvenance } from "./use-provenance.js";
import { useTakeOver } from "./use-take-over.js";
import { useShellLayout } from "./use-shell-layout.js";

export interface AppWorkspaceProps {
  workspaceRoot: string;
  workspaceName: string;
  workspaceGrantId?: string;
  /** Durable native workspace lease (recent-workspaces record id). */
  workspaceLeaseId?: string;
  /** Fixture/native recent spaces for the switcher popover (captures + dev). */
  initialRecentSpaces?: WelcomeRecentSpace[];
  /** Dev-only platform override (parity captures of Windows/Linux chrome). */
  initialPlatform?: DesktopPlatform;
  /** Resolves true once a folder was picked and adopted. */
  onOpenFolder?: () => Promise<boolean>;
  onOpenWorkspace?: (root: string, name: string, recentId?: string) => void;
  /** A chat project switch: moves the window's folder without becoming Code's remembered one. */
  onOpenChatWorkspace?: (root: string, name: string) => void;
  /** False while the window's folder is the Chat Workspace or a chat project: Code needs its own. */
  codeReady?: boolean;
  /** Brings Code's own folder forward (remembered, else the picker); false keeps the current tab. */
  onEnterCode?: () => Promise<boolean>;
  /** The window's folder was put to sleep: the root shows the start page over this shell. */
  onFrontSlept?: () => void;
  startPageShown?: boolean;
}

export function useAppModel(props: AppWorkspaceProps) {
  const { workspaceRoot, workspaceGrantId, workspaceLeaseId, onOpenWorkspace } = props;
  const chatStore = useChatStore();
  const view = useShellView(chatStore);
  const ui = useAppShellState(chatStore, view);
  const { shell, setShell } = ui;
  const changedFilesPrompt = useChangedFilesPrompt(shell.theme);
  const commands = useAppCommands(
    chatStore,
    view,
    workspaceRoot,
    shell.surface,
    changedFilesPrompt.ask,
    workspaceGrantId,
    workspaceLeaseId,
    shell
  );
  const inspectorCommands = useInspectorCommands(chatStore, view, shell.surface);
  const previewLoader = useArtifactPreviewLoader(view);
  const folderIndexConfirm = useFolderIndexConfirm(view.stream.connectionId, shell.theme);
  const confirmFolderIndex = folderIndexConfirm.confirm;
  const projectGrants = useMemo(
    () =>
      projectGrantActions(
        view.stream.connectionId,
        commands.refreshRuntimeIfActiveProject,
        confirmFolderIndex
      ),
    [view.stream.connectionId, commands.refreshRuntimeIfActiveProject, confirmFolderIndex]
  );
  const openSettings = settingsOpener(setShell, ui.setSettingsCategory);
  const designSurface = useDesignSurface({
    chatStore,
    view,
    shell,
    setShell,
    commands,
    workspaceRoot,
    projectGrants,
    openSettings,
    onOpenWorkspace,
    onOpenChatWorkspace: props.onOpenChatWorkspace,
    workspaceLeaseId,
    leaveGuard: ui.leaveGuard.guard,
    codeEntry:
      props.onEnterCode && props.codeReady === false ? { enter: props.onEnterCode } : undefined
  });
  const workbench = useAppWorkbench({
    chatStore,
    view,
    shell,
    setShell,
    canvas: ui.canvas,
    commands,
    inspectorCommands,
    openSettings
  });
  const shellLayout = useShellLayout(
    shell,
    setShell,
    ui.windowWidth,
    workbench.chatOverview.hasContent,
    shell.designTab
      ? {
          available: designSurface.design.project !== null,
          shown: designSurface.design.pagePanel.shown,
          toggle: designSurface.design.pagePanel.toggle
        }
      : null,
    view.focusedSessionId ?? ""
  );
  const surfaces = useAppSurfaces({
    props,
    chatStore,
    view,
    ui,
    commands,
    shellLayout,
    workbench,
    designSurface,
    projectGrants,
    previewLoader
  });
  const takeOver = useTakeOver(chatStore);
  const provenance = useProvenance({
    takeOver: takeOver.open,
    chatStore,
    view,
    shell,
    setShell,
    projects: commands.projects,
    workspaceRoot,
    selectSession: commands.selectSession,
    openChatProject: designSurface.openChatProject,
    // Without the native shell there is no list of folders to open: another folder is then "not open here".
    recents:
      desktopBridgeAvailable() || surfaces.native.recentSpaces.length > 0
        ? {
            spaces: surfaces.native.recentSpaces,
            open: surfaces.native.openRecentWorkspaceSpace
          }
        : undefined
  });
  const chrome = useAppChrome({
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
  });
  return {
    chatStore,
    view,
    ui,
    commands,
    inspectorCommands,
    previewLoader,
    designSurface,
    workbench,
    shellLayout,
    surfaces,
    chrome,
    folderIndexConfirm,
    changedFilesPrompt,
    provenance,
    takeOver
  };
}

export type AppModel = ReturnType<typeof useAppModel>;
