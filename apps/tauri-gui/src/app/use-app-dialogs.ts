/**
 * Settings window assembly: the credential bridge, the settings sections, the
 * app and project surfaces and the present / dismiss commands of the shell
 * modal.
 */

import {
  useCallback,
  useMemo,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction
} from "react";
import {
  persistTheme,
  shellModalDismissed,
  shellThemeSet,
  type AppShellState
} from "../application/app-shell-store.js";
import {
  shellProjectPresented,
  shellSettingsLanded,
  shellSettingsPresented
} from "../application/settings-shell.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { useChatSelector } from "../application/chat-store-hooks.js";
import type { ChatStoreView } from "../application/chat-store-view.js";
import { shellPanelModes } from "../application/design-shell.js";
import { appLanding, type SettingsLanding } from "../application/settings-destination.js";
import { settingsSurfaceOf, type CustomizePaneId } from "../application/shell-modal.js";
import type { ChatStreamState } from "../application/chat-stream-reducer.js";
import type { ClientCapabilities, DesktopPlatform } from "../domain/capabilities.js";
import type { ProviderName } from "../features/providers/provider-search.js";
import {
  createCredentialBridge,
  credentialsAvailable
} from "../infrastructure/tauri/credential-bridge.js";
import { requestOnboarding } from "../application/onboarding-store.js";
import { openManagedPath } from "../infrastructure/tauri/desktop-bridge.js";
import type { AppCommands } from "./use-app-commands.js";
import { useCustomizeSurface } from "./use-customize-surface.js";
import { projectScopedPort, type RuntimePort } from "../application/project-port.js";
import { usePortPanes, type ProjectPaneEnv } from "./use-project-panes.js";
import { projectHooksPane } from "./ProjectHooksPane.js";
import { shellSecurityPane } from "./ShellSecurityPane.js";
import type { UtilityActions } from "./use-ipc-actions.js";
import type { ProjectTrustQueue } from "./use-project-trust.js";
import { useSettingsSections } from "./use-settings-sections.js";
import { useSettingsSurface, type SchemaPaneDeps } from "./use-settings-surface.js";
import type { ShellLayoutWiring } from "./use-shell-layout.js";
import { useSecretSync } from "./sync-settings-secrets.js";
import {
  customizeResourceNodes,
  providersPaneNode,
  type UtilityPanesInput
} from "./utility-panes.js";

export interface AppDialogsInput {
  chatStore: ChatStore;
  view: ShellChatView;
  shell: AppShellState;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  commands: AppCommands;
  ipcActions: UtilityActions;
  projectTrust: ProjectTrustQueue;
  capabilities: ClientCapabilities;
  prefersDark: boolean;
  shellLayout: Pick<ShellLayoutWiring, "setInspectorMode">;
  setSettingsCategory: (category: string) => void;
  workspaceRoot: string;
}

/** What the Providers pane reads from the runtime's snapshot. */
function providerPaneFacts(
  stream: Pick<ChatStreamState, "connectedProviders" | "modelChoices" | "localEngine">,
  platform: DesktopPlatform
): Pick<UtilityPanesInput, "connectedProviders" | "modelChoices" | "localEngine" | "platform"> {
  return {
    connectedProviders: stream.connectedProviders,
    modelChoices: stream.modelChoices,
    localEngine: stream.localEngine,
    platform
  };
}

/** The connected providers as names settings search can list. */
function providerNamesOf(rows: ChatStreamState["connectedProviders"]): ProviderName[] {
  return (rows ?? []).map((row) => ({ id: row.provider, name: row.label }));
}

const useCredentialBridge = () =>
  useMemo(() => (credentialsAvailable() ? createCredentialBridge() : null), []);

export function useAppDialogs(input: AppDialogsInput) {
  const {
    chatStore,
    view,
    shell,
    setShell,
    commands,
    ipcActions,
    projectTrust,
    capabilities,
    prefersDark,
    shellLayout,
    setSettingsCategory,
    workspaceRoot
  } = input;
  const credentialBridge = useCredentialBridge();

  // After the keyring changes, push the settings so the native layer injects
  // the stored secrets before the runtime sees them.
  const syncSettingsToRuntime = useSecretSync(chatStore);
  const presentSettings = useCallback((category?: string) => {
    setShell((prev) => shellSettingsPresented(prev, category ? appLanding(category) : undefined));
  }, []);
  // A project's settings: its home's Settings tab (a chat project's, a code workspace's) or the shared
  // space's options; on the Design tab the window's project group.
  const activeProject =
    commands.projects.find((project) => project.workspaceRoot === workspaceRoot) ?? null;
  const activeChat = useMemo(
    () =>
      activeProject
        ? { id: activeProject.id, shared: activeProject.isSharedChatSpace === true }
        : null,
    [activeProject?.id, activeProject?.isSharedChatSpace]
  );
  const presentCustomize = useCallback(
    (pane: CustomizePaneId | null = null) => {
      setShell((prev) => shellProjectPresented(prev, pane, activeChat, workspaceRoot || null));
    },
    [activeChat, workspaceRoot]
  );
  const landSettings = useCallback(
    (landing: SettingsLanding) => setShell((prev) => shellSettingsLanded(prev, landing)),
    []
  );
  const dismissModal = useCallback(() => setShell((prev) => shellModalDismissed(prev)), []);
  // The destination surface, built after the dialogs, binds the Skills / Connectors opener here.
  const appPageOpener: AppPageOpenerRef = useRef(() => {});

  // The shared Mokun Chat space, not `memoryEnabled`, selects the memory section.
  const sharedChatSpace = shell.surface === "chat" && activeProject?.isSharedChatSpace === true;
  const skillsVersion = useChatSelector(chatStore, selectSkillsVersion);
  const mcpServerCounts = useChatSelector(chatStore, selectServerCounts, sameServerCounts);
  // A code project is the runtime's own workspace: `scope: "project"` without a root names it.
  const code = shell.surface === "code";
  const { codePort, codePanes } = useCodeProjectPanes(chatStore, code, skillsVersion);
  const utilityInput = utilityInputOf({
    shell,
    commands,
    ipcActions,
    code,
    codePanes,
    credentialBridge,
    syncSettingsToRuntime,
    view,
    capabilities,
    workspaceRoot,
    projectTrust,
    sharedChatSpace,
    skillsVersion,
    mcpServerCounts
  });
  const settingsSections = useSettingsSections({
    theme: shell.theme,
    commands,
    chatStore,
    platform: capabilities.platform,
    homeDir: capabilities.homeDir
  });
  const shellPage = shellPageOf(input, () => presentSettings("shell"));
  const settingsSurface = useSettingsSurface({
    theme: shell.theme,
    commands,
    sections: settingsSections,
    credentialBridge,
    capabilities,
    themePreference: shell.themePreference,
    onSelectTheme: (preference) => {
      persistTheme(preference);
      setShell((prev) => shellThemeSet(prev, preference, prefersDark));
    },
    inspectorMode: shellPanelModes(shell).inspectorMode,
    onSelectInspectorMode: shellLayout.setInspectorMode,
    providersPane: providersPaneNode(utilityInput),
    shellSecurity: shellSecurityPane({ ...shellPage, level: "app", version: skillsVersion ?? 0 }),
    providerNames: providerNamesOf(view.stream.connectedProviders),
    onSelectCategory: setSettingsCategory,
    onShowWelcome: () => {
      dismissModal();
      requestOnboarding();
    },
    onSecretsChanged: syncSettingsToRuntime
  });
  const customizeEnv = customizeEnvOf(
    shell,
    view,
    ipcActions,
    capabilities,
    presentSettings,
    (page) => appPageOpener.current(page)
  );
  const customizeSurface = useCustomizeSurface({
    ...customizeEnv,
    surface: settingsSurfaceOf(shell),
    sharedChatSpace,
    ...(code
      ? codeSurfaceInput(codePort, codePanes, settingsSurface.deps, shellPage)
      : { chatStore, deps: settingsSurface.deps, memoryFollowsApp: true }),
    sections: settingsSections,
    resources: customizeResourceNodes({
      ...utilityInput,
      gates: code ? codePanes.gates : undefined,
      projectScope: code
    })
  });
  const projectPaneEnv: ProjectPaneEnv = {
    theme: shell.theme,
    customize: customizeEnv,
    schemaDeps: settingsSurface.deps,
    shellSecurity: shellPage.env,
    sections: settingsSections,
    resources: resourceEnvOf(shell, view, projectTrust, skillsVersion, mcpServerCounts)
  };
  return {
    projectPaneEnv,
    settingsSurface,
    codeHome: { customize: customizeSurface, ownSections: codePanes.ownSections },
    customizeSurface,
    presentSettings,
    presentCustomize,
    landSettings,
    dismissModal,
    appPageOpener,
    activeProjectName: activeProject?.name ?? null
  };
}

type ShellPage = Pick<
  Parameters<typeof shellSecurityPane>[0],
  "env" | "mode" | "platform" | "homeDir" | "onOpenAppSettings"
> & { env: { commands: Pick<AppCommands, "projectHooks"> } };

/** What Shell & security needs on every level. */
function shellPageOf(input: AppDialogsInput, onOpenAppSettings: () => void): ShellPage {
  const { chatStore, commands, capabilities, shell } = input;
  return {
    env: { chatStore, commands, sandboxRequired: capabilities.osShellSandboxRequired },
    mode: shell.theme,
    platform: capabilities.platform,
    homeDir: capabilities.homeDir,
    onOpenAppSettings
  };
}

/** The open code project's side of the project pages: its own port, switches and shell page. */
function codeSurfaceInput(
  chatStore: RuntimePort,
  panes: ReturnType<typeof usePortPanes>,
  appDeps: SchemaPaneDeps,
  shellPage: ShellPage
) {
  const { settings, own, settingsVersion } = panes;
  return {
    chatStore,
    deps: { ...appDeps, actions: settings },
    own,
    settingsVersion,
    memoryFollowsApp: false,
    hooks: projectHooksPane(shellPage),
    security: shellSecurityPane({
      ...shellPage,
      level: "code",
      version: settingsVersion,
      settings,
      own: own ?? undefined
    })
  };
}

/** Opens the app's Skills or Connectors page. */
export type AppPageOpenerRef = MutableRefObject<(page: "skills" | "connectors") => void>;

const openPath = (path: string, reveal: boolean): void => {
  void openManagedPath(path, reveal).catch(() => {});
};

interface UtilityInputFacts {
  shell: AppShellState;
  commands: AppCommands;
  ipcActions: UtilityActions;
  code: boolean;
  codePanes: ReturnType<typeof usePortPanes>;
  credentialBridge: UtilityPanesInput["credentialBridge"];
  syncSettingsToRuntime: UtilityPanesInput["syncSettingsToRuntime"];
  view: ShellChatView;
  capabilities: ClientCapabilities;
  workspaceRoot: string;
  projectTrust: ProjectTrustQueue;
  sharedChatSpace: boolean;
  skillsVersion: number | undefined;
  mcpServerCounts: ServerCounts;
}

function utilityInputOf(facts: UtilityInputFacts): UtilityPanesInput {
  const { shell, view, code, codePanes } = facts;
  return {
    theme: shell.theme,
    commands: facts.commands,
    actions: code ? codePanes.actions : facts.ipcActions,
    credentialBridge: facts.credentialBridge,
    syncSettingsToRuntime: facts.syncSettingsToRuntime,
    connectionId: view.stream.connectionId,
    memoryEnabled: view.stream.memoryEnabled,
    workspaceRoot: facts.workspaceRoot,
    providerCatalogStatus: view.stream.providerCatalogStatus,
    ...providerPaneFacts(view.stream, facts.capabilities.platform),
    projectTrust: facts.projectTrust,
    sharedChatSpace: facts.sharedChatSpace,
    chatRunning: view.stream.scalars.generating === true,
    skillsVersion: facts.skillsVersion,
    mcpServerCounts: facts.mcpServerCounts
  };
}

/** What every project's panes read besides the project: the Settings window's own inputs. */
function customizeEnvOf(
  shell: AppShellState,
  view: ShellChatView,
  ipcActions: UtilityActions,
  capabilities: ClientCapabilities,
  onOpenSettings: (category?: string) => void,
  onOpenAppPage: (page: "skills" | "connectors") => void
): ProjectPaneEnv["customize"] {
  return {
    theme: shell.theme,
    platform: capabilities.platform,
    providers: ipcActions.providersActions,
    unavailableModels: view.stream.unavailableModels,
    onOpenSettings,
    onOpenAppPage,
    folderIndexProgress: view.stream.scalars.folderIndexProgress,
    homeDir: capabilities.homeDir,
    onOpenPath: openPath,
    revealLabel: capabilities.revealInFileManagerLabel
  };
}

function resourceEnvOf(
  shell: AppShellState,
  view: ShellChatView,
  projectTrust: ProjectTrustQueue,
  skillsVersion: number | undefined,
  mcpServerCounts: ServerCounts
): ProjectPaneEnv["resources"] {
  return {
    theme: shell.theme,
    connectionId: view.stream.connectionId,
    projectTrust,
    chatRunning: view.stream.scalars.generating === true,
    skillsVersion,
    mcpServerCounts
  };
}

function useCodeProjectPanes(
  chatStore: ChatStore,
  code: boolean,
  skillsVersion: number | undefined
) {
  const codePort = useMemo(() => projectScopedPort(chatStore, null, "project"), [chatStore]);
  const codePanes = usePortPanes(codePort, { overrides: code, gates: code, skillsVersion });
  return { codePort, codePanes };
}

type ServerCounts = { connected: number; total: number } | undefined;

const selectSkillsVersion = (view: ChatStoreView): number | undefined => {
  const version = view.stream.scalars.skillsVersion;
  return typeof version === "number" ? version : undefined;
};

const selectServerCounts = (view: ChatStoreView): ServerCounts => {
  const { mcpConnected, mcpTotal } = view.stream.scalars;
  return typeof mcpConnected === "number" && typeof mcpTotal === "number"
    ? { connected: mcpConnected, total: mcpTotal }
    : undefined;
};

const sameServerCounts = (a: ServerCounts, b: ServerCounts): boolean =>
  a?.connected === b?.connected && a?.total === b?.total;
