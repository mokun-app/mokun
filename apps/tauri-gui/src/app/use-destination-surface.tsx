/**
 * The destination pages (Library, Automations, Skills, Connectors — sidebar rows below
 * "New chat") wired out of `App.tsx`: the destination state
 * (`useChatDestination`), the Library page's IO (`useLibraryCommands`) and the
 * page node that takes the chat column's place. `App.tsx` renders `page`
 * instead of the chat when it is non-null and feeds `pageKey` to the surface
 * transition. Swift twin: `ChatDestinationPage` (ProjectsView.swift). The
 * ⌘K palette (`useSearchPalette`) rides along: it opens these pages and the
 * Library's artifacts the same way, from every tab.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type Dispatch,
  type ReactNode,
  type SetStateAction
} from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import type { SettingsCategoryId } from "../features/settings/settings-categories.js";
import type { LeaveGuard } from "../application/leave-guard.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { ArtifactPreviewLoader } from "../features/inspector/ArtifactPreview.js";
import { AgentsPage } from "../features/agents/AgentsPage.js";
import { useAgentsWorkspace } from "../features/agents/use-agents-workspace.js";
import { AppResourcePage, type AppResourcePageId } from "./AppResourcePage.js";
import { LibraryPage } from "../features/library/LibraryPage.js";
import { ArchivePage } from "../features/sessions/ArchivePage.js";
import {
  openDeliverable,
  openManagedPath,
  pickDirectory
} from "../infrastructure/tauri/desktop-bridge.js";
import { agentsBadgeCount } from "../domain/agent-inbox.js";
import { uiText } from "../i18n/ui-text.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { ProjectGrantActions } from "./project-grant-actions.js";
import type { useAppDialogs } from "./use-app-dialogs.js";
import type { AppCommands } from "./use-app-commands.js";
import { useChatDestination, type ChatDestinationCommands } from "./use-chat-destination.js";
import type { OpenInDesignPort } from "../features/chat/OpenInDesignPanel.js";
import { useAgentsCommands } from "./use-agents-commands.js";
import { useArchiveSurface } from "./use-archive-surface.js";
import { useLibraryCommands } from "./use-library-commands.js";
import type { StartComposerPort } from "../features/chat/StartComposer.js";
import { useProjectHomePage } from "./use-project-home-page.js";
import {
  useSearchPalette,
  type SearchPaletteInput,
  type SearchPaletteSurface
} from "./use-search-palette.js";

export interface DestinationSurfaceInput {
  theme: ThemeMode;
  shell: Pick<AppShellState, "surface" | "designTab" | "chatDestination" | "projectHomeSections">;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  /** The Agents editor registers its unsaved edits here (`use-guarded-shell.ts`). */
  leaveGuard?: LeaveGuard | undefined;
  chatStore: ChatStore;
  view: ShellChatView;
  commands: AppCommands;
  workspaceRoot: string;
  /** The name the palette's workspace scope chip carries (the sidebar header's); null: none served. */
  workspaceLabel: string | null;
  /** The Settings categories this build offers (the ⌘K palette's Settings group). */
  settingsCategories: readonly SettingsCategoryId[];
  /** Native platform for shortcut labels. */
  platform?: DesktopPlatform | undefined;
  grants: ProjectGrantActions;
  /** Serve a chat project in the Chat tab (the sidebar switcher's path). */
  openChatProject: (root: string, name: string) => void;
  /** The Canvas and the workspace editor beside the displayed chat. */
  workbench: SearchPaletteInput["workbench"];
  loader: ArtifactPreviewLoader | null;
  /** Open in Design for the Library's pages. */
  openInDesign: OpenInDesignPort;
  revealLabel?: string | undefined;
  /** The pickers a project home's start composer shares with the chat's composer. */
  startComposer: StartComposerPort;
  /** The ⌘K palette's Settings and Customize commands. */
  dialogs: Pick<
    ReturnType<typeof useAppDialogs>,
    "presentSettings" | "presentCustomize" | "dismissModal" | "projectPaneEnv" | "appPageOpener"
  >;
  /** Scheduled code projects the shell could not keep running in the background (the Agents page says so). */
  keepAliveSkipped?: number;
  /** Code workspaces whose background runtime the shell gave up on after repeated crashes. */
  keepAliveFailed?: number;
}

export interface DestinationSurface {
  /** Sidebar rows + open / leave (`useShellNodes` `chatDestination`). */
  commands: ChatDestinationCommands;
  /** The page in the chat column's place; null = the chat. */
  page: ReactNode | null;
  /** `surfaceTransitionKey` `page`: a new page fades in. */
  pageKey: string | null;
  /** The ⌘K search palette (chats, projects, files, commands) — every tab. */
  searchPalette: SearchPaletteSurface;
  /** Opens the Archive page; from the Design tab the Chat tab comes first. */
  showArchive: () => void;
  /** Switches the window to the Chat tab. */
  toChatTab: () => void;
  /** The Agents editor's runs, for the banner above their chats. */
}

/**
 * The folder trigger's picker: the shell's native dialog (`show_file_picker`);
 * its `workingFolder` purpose answers with the absolute path, which a trigger
 * stores as text. The grant it creates is never consumed and expires.
 */
async function pickTriggerFolder(): Promise<string | null> {
  const picked = await pickDirectory({
    purpose: "workingFolder",
    title: uiText("agents.trigger.folderLabel")
  });
  return picked?.displayPath ?? null;
}

function openPath(absolutePath: string, reveal = false): void {
  const opened = reveal ? openManagedPath(absolutePath, true) : openDeliverable(absolutePath);
  void opened.catch(() => {});
}

export function useDestinationSurface(input: DestinationSurfaceInput): DestinationSurface {
  const { theme, commands, workspaceRoot, openChatProject } = input;
  const baseDestinations = useChatDestination(input.shell, input.setShell);
  const destination = baseDestinations.destination;
  const activeProjectId =
    commands.projects.find((project) => project.workspaceRoot === workspaceRoot)?.id ?? null;
  const library = useLibraryCommands({
    chatStore: input.chatStore,
    view: input.view,
    active: destination?.page === "library",
    activeProjectId,
    projects: commands.projects,
    setShell: input.setShell,
    selectSession: commands.selectSession,
    openChatProject,
    openCanvas: input.workbench.openCanvasArtifact,
    openPath: (path) => openPath(path),
    revealPath: (path) => openPath(path, true),
    revealLabel: input.revealLabel,
    loader: input.loader,
    leave: baseDestinations.leave
  });

  const projectHome = useProjectHomePage({
    input,
    destinations: baseDestinations,
    destination,
    activeProjectId,
    openPath
  });

  const agents = useAgentsCommands({
    chatStore: input.chatStore,
    view: input.view,
    active: destination?.page === "agents",
    // Schedule and folder triggers are for chat projects and app-wide agents.
    triggersHidden: input.shell.surface === "code",
    activeProjectId,
    workspaceRoot,
    projects: commands.projects,
    selectSession: commands.selectSession,
    openChatProject,
    leave: baseDestinations.leave,
    openLibrary: baseDestinations.openLibrary,
    openConnectors: baseDestinations.openConnectors,
    ...(input.keepAliveSkipped ? { keepAliveSkipped: input.keepAliveSkipped } : {}),
    ...(input.keepAliveFailed ? { keepAliveFailed: input.keepAliveFailed } : {})
  });
  // The editor is kept while other pages show, but not into another tab or project.
  const workspace = useAgentsWorkspace();
  // Registered here, not by the page: an editor parked behind a run chat has no page mounted.
  const { leaveGuard } = input;
  useEffect(() => leaveGuard?.register(workspace.isDirty), [leaveGuard, workspace.isDirty]);
  const placement = `${input.shell.surface}\u0000${workspaceRoot}`;
  const lastPlacement = useRef(placement);
  useEffect(() => {
    if (lastPlacement.current === placement) return;
    lastPlacement.current = placement;
    workspace.show({ kind: "overview" });
  }, [placement, workspace]);
  const searchPaletteRef = useRef<SearchPaletteSurface | null>(null);
  const { archive, showArchive, toChatTab } = useArchiveSurface({
    context: {
      chatStore: input.chatStore,
      view: input.view,
      shell: input.shell,
      activeProjectId,
      commands,
      openChatProject
    },
    destinations: baseDestinations,
    setShell: input.setShell,
    workspaceRoot,
    active: destination?.page === "archive",
    platform: input.platform,
    openSearch: (scope) => searchPaletteRef.current?.open(scope)
  });
  useAppPageOpener(input.dialogs, input.shell.surface, toChatTab, baseDestinations);
  const waitingCount = agentsBadgeCount(agents.status);
  const destinations = useMemo(
    () => ({
      ...baseDestinations,
      sidebar: { ...baseDestinations.sidebar, agentsWaiting: waitingCount }
    }),
    [baseDestinations, waitingCount]
  );
  const defaultModel = commands.settings.activeModel ?? input.view.models.activeModel;
  const defaultProvider = input.view.models.activeProvider ?? commands.activeProvider;

  let page: ReactNode | null = null;
  if (destination?.page === "agents") {
    page = (
      <AgentsPage
        mode={theme}
        commands={agents}
        modelOptions={commands.modelOptions}
        appDefaultModel={
          defaultModel && defaultProvider ? { provider: defaultProvider, id: defaultModel } : null
        }
        onPickFolder={pickTriggerFolder}
        openProviders={input.dialogs.presentCustomize}
        request={destination.request}
        leaveGuard={input.leaveGuard}
        workspace={workspace}
      />
    );
  } else if (destination?.page === "archive") {
    page = <ArchivePage mode={theme} {...archive} />;
  } else if (destination?.page === "library") {
    page = <LibraryPage mode={theme} {...library} openInDesign={input.openInDesign} />;
  } else if (destination?.page === "skills" || destination?.page === "connectors") {
    page = appResourcePage(input, destination.page, commands.projects);
  } else if (projectHome) {
    page = projectHome;
  }
  const searchPalette = useSearchPalette({
    theme,
    chatStore: input.chatStore,
    view: input.view,
    commands,
    shell: input.shell,
    setShell: input.setShell,
    activeProjectId,
    workspaceLabel: input.workspaceLabel,
    openChatProject,
    workbench: input.workbench,
    destinations,
    openArchive: showArchive,
    toChatTab,
    runAutomation: agents.onRunNow,
    settingsCategories: input.settingsCategories,
    presentSettings: input.dialogs.presentSettings,
    presentCustomize: input.dialogs.presentCustomize,
    platform: input.platform
  });
  searchPaletteRef.current = searchPalette;
  return {
    commands: destinations,
    page,
    pageKey: destination?.page ?? null,
    searchPalette,
    showArchive,
    toChatTab
  };
}

/**
 * The Skills or Connectors page with Settings closed; from the Design tab the Chat tab comes first.
 * Bound into the dialogs, whose project panes link to it.
 */
function useAppPageOpener(
  dialogs: Pick<DestinationSurfaceInput["dialogs"], "dismissModal" | "appPageOpener">,
  surfaceKind: DestinationSurfaceInput["shell"]["surface"],
  toChatTab: () => void,
  pages: { openSkills: () => void; openConnectors: () => void }
): void {
  const { dismissModal, appPageOpener } = dialogs;
  const { openSkills, openConnectors } = pages;
  const open = useCallback(
    (page: AppResourcePageId): void => {
      dismissModal();
      if (surfaceKind !== "code") toChatTab();
      (page === "skills" ? openSkills : openConnectors)();
    },
    [dismissModal, surfaceKind, toChatTab, openSkills, openConnectors]
  );
  useEffect(() => {
    appPageOpener.current = open;
  }, [appPageOpener, open]);
}

function appResourcePage(
  input: DestinationSurfaceInput,
  page: AppResourcePageId,
  projects: readonly ChatProjectSummary[]
): ReactNode {
  return (
    <AppResourcePage
      mode={input.theme}
      page={page}
      chatStore={input.chatStore}
      env={input.dialogs.projectPaneEnv}
      projects={projects}
      connected={input.view.connection === "ready"}
    />
  );
}
