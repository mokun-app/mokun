/**
 * Native shell integration plus the surfaces that hang off it: attention
 * notifications, IPC actions, composer commands, the Settings
 * window and the Projects / Library destination pages.
 *
 * The native wiring and the destinations share one hook because the native
 * menu's search-palette command reads the destination surface built after it.
 */

import { useMemo } from "react";
import { showToast } from "../application/toast-store.js";
import {
  availableSettingsCategories,
  type SettingsCategoryId
} from "../features/settings/settings-categories.js";
import { uiText } from "../i18n/ui-text.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { AppShellState } from "../application/app-shell-store.js";
import type { ClientCapabilities } from "../domain/capabilities.js";
import { shellSettingsPresented } from "../application/settings-shell.js";
import { clientSurfaceOf } from "../application/design-shell.js";
import { surfaceTransitionKey } from "../features/shell/surface-transition-key.js";
import type { ArtifactPreviewLoader } from "../features/inspector/ArtifactPreview.js";
import type { ProjectGrantActions } from "./project-grant-actions.js";
import type { AppWorkspaceProps } from "./use-app-model.js";
import type { AppShellStateModel } from "./use-app-shell-state.js";
import type { ExportFormat } from "./export-session-command.js";
import type { AppCommands } from "./use-app-commands.js";
import { useAppDialogs } from "./use-app-dialogs.js";
import type { useAppWorkbench } from "./use-app-workbench.js";
import { useComposerCommands } from "./use-chat-runtime.js";
import { openComposerPage } from "./open-composer-page.js";
import { useStartComposerPort } from "./start-composer-port.js";
import { useDestinationSurface } from "./use-destination-surface.js";
import type { DesignSurface } from "./use-design-surface.js";
import { useIpcActions } from "./use-ipc-actions.js";
import { useNativeShellWiring } from "./use-native-shell-wiring.js";
import { useAgentShell } from "./use-agent-shell.js";
import { useAgentRunNotifications } from "./use-agent-run-ends.js";
import { useCodeKeepAlive } from "./use-code-keep-alive.js";
import { useChatProjectFollow } from "./use-chat-project-follow.js";
import type { ShellLayoutWiring } from "./use-shell-layout.js";

export interface AppSurfacesInput {
  props: AppWorkspaceProps;
  chatStore: ChatStore;
  view: ShellChatView;
  ui: AppShellStateModel;
  commands: AppCommands;
  shellLayout: ShellLayoutWiring;
  workbench: ReturnType<typeof useAppWorkbench>;
  designSurface: DesignSurface;
  projectGrants: ProjectGrantActions;
  previewLoader: ArtifactPreviewLoader | null;
}

function stopGenerating(chatStore: ChatStore): void {
  void chatStore.command("cancel").then((outcome) => {
    if (outcome.kind === "refused") {
      showToast(outcome.reason || uiText("chat.composer.stopFailed"), { isError: true });
    }
  });
}

async function exportAndReport(commands: AppCommands, format: ExportFormat): Promise<void> {
  const result = await commands.exportSession(format);
  if (!result.ok && result.error) showToast(result.error, { isError: true });
}

/** A picked folder is Code's: show its chat, not Chat, Design or the home of the folder before. */
export function folderIntoCode(
  openFolder: (() => Promise<boolean>) | undefined,
  designSurface: Pick<DesignSurface, "showSurface">,
  leaveDestination: () => void
): (() => Promise<void>) | undefined {
  return (
    openFolder &&
    (async () => {
      if (!(await openFolder())) return;
      leaveDestination();
      designSurface.showSurface("code");
    })
  );
}

/** Tab + project (+ page) the content column shows (`surfaceTransitionKey`). */
function contentSurfaceKey(
  shell: AppShellState,
  workspaceRoot: string,
  designSurface: DesignSurface,
  page: string | null
): string {
  return surfaceTransitionKey({
    surface: clientSurfaceOf(shell),
    codeWorkspaceRoot: workspaceRoot,
    chatProjectRoot: shell.chatProjectRoot,
    designProjectId: designSurface.design.project?.id ?? null,
    page
  });
}

/** The Settings categories this build offers, stable while the capabilities are. */
function useSettingsCategoryIds(capabilities: ClientCapabilities): SettingsCategoryId[] {
  return useMemo(
    () => availableSettingsCategories(capabilities).map((entry) => entry.id),
    [capabilities]
  );
}

/** Scheduled code projects kept running, and the notices their runs end with. */
function useBackgroundRuns(input: {
  chatStore: ChatStore;
  view: ShellChatView;
  workspaceRoot: string;
  commands: AppCommands;
  capabilities: ClientCapabilities;
}) {
  const { chatStore, view, workspaceRoot, commands, capabilities } = input;
  const keepAlive = useCodeKeepAlive({
    enabled: capabilities.platform !== "macos",
    chatStore,
    view,
    workspaceRoot
  });
  useAgentRunNotifications(
    view,
    capabilities.systemNotifications,
    commands.sessions.sessions,
    keepAlive.chatRunEnds
  );
  return keepAlive;
}

export function useAppSurfaces(input: AppSurfacesInput) {
  const {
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
  } = input;
  const { shell, setShell, setSettingsCategory } = ui;
  const { workspaceName, workspaceRoot, workspaceLeaseId, onOpenFolder, onOpenWorkspace } = props;
  const native = useNativeShellWiring({
    chatStore,
    setShell,
    createSession: () => commands.createSession().then(() => undefined),
    createIncognitoSession:
      shell.surface === "chat" && !shell.designTab
        ? async () => {
            await commands.createSession({ incognito: true });
          }
        : undefined,
    stopGeneration: () => stopGenerating(chatStore),
    toggleTerminal: shell.surface === "code" ? ui.toggleTerminal : undefined,
    toggleChanges: shell.surface === "code" ? ui.changes.toggle : undefined,
    closeCanvas: ui.canvas.closeCanvas,
    toggleCanvasExpanded: ui.canvas.toggleCanvasExpanded,
    revealActiveFile: workbench.workspaceFiles.revealActiveFile,
    exportSession: (format) => exportAndReport(commands, format),
    onOpenFolder: folderIntoCode(onOpenFolder, designSurface, () => destinations.commands.leave()),
    onOpenWorkspace,
    initialRecentSpaces: props.initialRecentSpaces,
    initialPlatform: props.initialPlatform,
    toggleSidebar: shellLayout.panels.toggleSidebar,
    toggleInspector: shellLayout.panels.toggleInspector,
    openKeyboardSettings: () => {
      setSettingsCategory("keyboard");
      setShell((prev) => shellSettingsPresented(prev));
    },
    showAbout: () => ui.setAboutOpen(true),
    openQuickOpen: workbench.workspaceFiles.openQuickOpen,
    selectSurface: designSurface.selectSurface,
    openSearchPalette: () => destinations.searchPalette.toggle(),
    openChatSearch: () => destinations.searchPalette.openFind(),
    leaveDestination: () => destinations.commands.leave(),
    workspaceLeaseId,
    workspaceRoot,
    view
  });
  const { capabilities } = native;
  const codeKeepAlive = useBackgroundRuns({
    chatStore,
    view,
    workspaceRoot,
    commands,
    capabilities
  });

  const ipcActions = useIpcActions(chatStore);
  const composerCommands = useComposerCommands(commands, shell.surface, view);
  const dialogs = useAppDialogs({
    chatStore,
    view,
    shell,
    setShell,
    commands,
    ipcActions,
    projectTrust: workbench.projectTrust,
    capabilities,
    prefersDark: ui.prefersDark,
    shellLayout,
    setSettingsCategory,
    workspaceRoot
  });
  const startComposer = useStartComposerPort({
    commands,
    composerState: workbench.composerState,
    actions: ipcActions,
    composerCommands,
    capabilities,
    presentSettings: dialogs.presentSettings,
    openPage: (page) => openComposerPage(page, { commands, dialogs, destinations })
  });
  // Projects / Library pages in the chat column's place (Chat tab only).
  const settingsCategories = useSettingsCategoryIds(capabilities);
  const destinations = useDestinationSurface({
    keepAliveSkipped: codeKeepAlive.skipped,
    keepAliveFailed: codeKeepAlive.failed,
    theme: shell.theme,
    shell,
    setShell,
    leaveGuard: ui.leaveGuard.guard,
    chatStore,
    view,
    commands,
    workspaceRoot,
    // The sidebar header's own name: the open design in the Design tab, else the served project / workspace.
    workspaceLabel:
      (designSurface.design.sidebar ? designSurface.design.sidebar.header.title : workspaceName) ||
      null,
    settingsCategories,
    platform: capabilities.platform,
    grants: projectGrants,
    openChatProject: designSurface.openChatProject,
    workbench,
    loader: previewLoader,
    openInDesign: designSurface.openInDesign,
    revealLabel: capabilities.revealInFileManagerLabel,
    dialogs,
    startComposer
  });
  useChatProjectFollow({
    enabled: shell.surface === "chat" && !shell.designTab && commands.ready,
    selectedSessionId: commands.sessions.selectedSessionId,
    sessions: commands.sessions.sessions,
    projects: commands.projects,
    workspaceRoot,
    openChatProject: designSurface.openChatProject
  });
  const { agentLink, quitPrompt } = useAgentShell({
    enabled: capabilities.platform !== "macos",
    chatStore,
    view,
    workspaceRoot,
    projects: commands.projects,
    codeInFront: shell.surface === "code",
    selectSession: commands.selectSession,
    openChatProject: designSurface.openChatProject,
    destinations: destinations.commands,
    codeKeepAlive
  });
  const surfaceKey = contentSurfaceKey(shell, workspaceRoot, designSurface, destinations.pageKey);
  return {
    native,
    capabilities,
    ipcActions,
    composerCommands,
    dialogs,
    destinations,
    startComposer,
    surfaceKey,
    agentLink,
    quitPrompt
  };
}
