/**
 * The Design tab in the window, out of `App.tsx`: the tab itself
 * (`useDesignTab`, with the chat's model picker on its start page), the
 * Code / Chat / Design switch that remembers each tab's project, the Chat
 * tab's project pick, and an open design's chat column — the project header
 * above the chat, the slim design composer (C9) with its system chip and the
 * context ring's session facts, and in an empty chat the new design's brief
 * (C6) or "Start with context".
 */

import { openProviderPane } from "../features/providers/provider-pane-intent.js";
import type { Dispatch, JSX, ReactNode, SetStateAction } from "react";
import { useEffect, useRef } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import { persistChatProjectLaunch, persistSurface } from "../application/app-shell-store.js";
import { shellSettingsPresented } from "../application/settings-shell.js";
import type { ChatStore } from "../application/chat-store.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import {
  clientSurfaceOf,
  type ClientSurface,
  shellChatProjectSelected,
  shellClientSurfaceSelected
} from "../application/design-shell.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { DesignChatHeader } from "../features/design/DesignChatHeader.js";
import { ComposerProfileProvider } from "../features/chat/composer-profile.js";
import { DesignBriefEcho } from "../features/design/DesignBriefEcho.js";
import { DesignContextStart } from "../features/design/DesignContextStart.js";
import { DesignSystemPicker } from "../features/design/DesignSystemPicker.js";
import { isCurrentDesignSystem } from "../domain/design-catalog.js";
import { SurfaceModeSwitcher } from "../features/shell/SurfaceModeSwitcher.js";
import { saveArtifactExport } from "../infrastructure/tauri/design-bridge.js";
import { desktopBridgeAvailable } from "../infrastructure/tauri/desktop-bridge.js";
import { DesignModelPicker } from "./design-model-picker.js";
import { desktopDesignPorts } from "./design-ports.js";
import type { ProjectGrantActions } from "./project-grant-actions.js";
import type { AppCommands } from "./use-app-commands.js";
import {
  useOpenInDesignTarget,
  type OpenInDesignPort
} from "../features/chat/OpenInDesignPanel.js";
import { basename } from "../domain/workspace-path.js";
import type { LeaveGuard } from "../application/leave-guard.js";
import { useDesignTab, type DesignTab } from "./use-design-tab.js";
import { useOpenInDesign, type OpenWorkspaceInDesign } from "./use-open-in-design.js";

export interface DesignSurface {
  design: DesignTab;
  /** The window's Code / Chat / Design switch. */
  modeSwitch: JSX.Element;
  /** The same switch as a command (Mod+1/2/3, the View menu). */
  selectSurface: (surface: ClientSurface) => void;
  /** Shows a tab without asking Code for its folder (the caller just opened one). */
  showSurface: (surface: ClientSurface) => void;
  /** The Chat tab's "Open in Design" chip: folders to offer and the runtime call. */
  openInDesign: OpenInDesignPort;
  /** The Code tab's "Open in Design" (workspace popover, explorer): asks the one dialog, whose runtime call the code runtime answers. */
  openWorkspaceInDesign: OpenWorkspaceInDesign;
  /** The dialog `openWorkspaceInDesign` opens; null while none is asked for. */
  openInDesignDialog: JSX.Element | null;
  /** A chat project picked in Chat (sidebar, Projects pane) becomes that tab's own. */
  openChatProject: (root: string, name: string) => void;
  /** An open design's chat column: the header above `chat`; `chat` unchanged otherwise. */
  chatColumn: (chat: ReactNode) => ReactNode;
  /** An open design's empty chat: its brief on its way, else "Start with context"; undefined keeps the welcome card. */
  emptyState: JSX.Element | undefined;
  /** The open design's system chip, in the composer bar's mode slot; undefined elsewhere. */
  composerModeSlot: JSX.Element | undefined;
  /** The open design's jobs on the shown page, above the composer's empty field; undefined elsewhere. */
  composerSuggestions: ReactNode;
  /** The draft a hand-off left for the next composer (C7), and its consumer. */
  composerSeed: {
    composerSeed: { text: string; nonce: number } | null;
    onComposerSeedTaken: () => void;
  };
}

/** Picks a tab; Code opens only once the window's folder can host it. */
function useSurfaceSelect(
  shown: ClientSurface,
  show: (surface: ClientSurface) => void,
  codeEntry: { enter: () => Promise<boolean> } | undefined
): (surface: ClientSurface) => void {
  const shownSurface = useRef(shown);
  shownSurface.current = shown;
  const enteringCode = useRef(false);
  return (surface) => {
    if (surface !== "code" || !codeEntry || shownSurface.current === "code") {
      show(surface);
      return;
    }
    if (enteringCode.current) return;
    enteringCode.current = true;
    const startedOn = shownSurface.current;
    void codeEntry
      .enter()
      .then((ready) => {
        // Another tab picked meanwhile: the answer no longer applies.
        if (ready && shownSurface.current === startedOn) show("code");
      })
      .finally(() => {
        enteringCode.current = false;
      });
  };
}

export function useDesignSurface(input: {
  chatStore: ChatStore;
  view: ShellChatView;
  shell: AppShellState;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  commands: AppCommands;
  workspaceRoot: string;
  projectGrants: ProjectGrantActions;
  openSettings: (category: string) => void;
  onOpenWorkspace?: ((root: string, name: string, recentId?: string) => void) | undefined;
  /** A chat project served in the Chat tab: the window's folder, never Code's. */
  onOpenChatWorkspace?: ((root: string, name: string) => void) | undefined;
  /** Lease of the window's code workspace (Continue in Code marks it). */
  workspaceLeaseId?: string | undefined;
  /** Set while the window's folder cannot host Code: the tab opens only once this resolves true. */
  codeEntry?: { enter: () => Promise<boolean> } | undefined;
  /** The shell's leave guard: a quit writes the pending element edit first. */
  leaveGuard?: LeaveGuard | undefined;
}): DesignSurface {
  const { chatStore, view, shell, setShell, commands } = input;
  const design = useDesignTab({
    chatStore,
    view,
    shell,
    setShell,
    projects: commands.projects,
    designFolders: commands.designFolders,
    refreshProjects: commands.refreshProjects,
    exportArtifact: saveArtifactExport,
    selectSession: commands.selectSession,
    modelPicker: (
      <ComposerProfileProvider profile="design">
        <DesignModelPicker
          theme={shell.theme}
          view={view}
          commands={commands}
          openProviders={() => openProviderPane(input.openSettings, { kind: "allModels" })}
        />
      </ComposerProfileProvider>
    ),
    adoptReference: commands.attachmentActions.adoptAdmitted,
    setProvisional: commands.attachmentActions.setProvisional,
    ...desktopDesignPorts(),
    ...(input.leaveGuard ? { leaveGuard: input.leaveGuard } : {}),
    handoffWorkspace: {
      currentLeaseId: input.workspaceLeaseId,
      open: input.onOpenWorkspace,
      openChat: input.onOpenChatWorkspace
    }
  });

  const openInDesign = useOpenInDesign({
    chatStore,
    folders: commands.designFolders,
    refreshProjects: commands.refreshProjects,
    setShell,
    open: { ...design, designTab: shell.designTab }
  });

  const workspaceDesign = useOpenInDesignTarget(shell.theme, openInDesign);
  const workspaceName = basename(view.stream.workspaceRoot ?? input.workspaceRoot);
  const openWorkspaceInDesign: OpenWorkspaceInDesign = (seedPage) =>
    workspaceDesign.offer({
      workspace: true,
      ...(seedPage ? { seedPage } : {}),
      pageName: seedPage ? basename(seedPage) : workspaceName
    });

  const showSurface = (surface: ClientSurface): void => {
    persistSurface(surface);
    setShell((prev) =>
      shellClientSurfaceSelected(prev, surface, {
        liveRoot: view.stream.workspaceRoot,
        appRoot: input.workspaceRoot,
        projects: commands.projects
      })
    );
  };
  const selectSurface = useSurfaceSelect(clientSurfaceOf(shell), showSurface, input.codeEntry);
  const modeSwitch = (
    <SurfaceModeSwitcher
      mode={shell.theme}
      selected={clientSurfaceOf(shell)}
      onSelect={selectSurface}
    />
  );

  // The start screen's chat project pick seeded `chatProjectRoot` once; a
  // relaunch starts from the runtime's own pick again.
  useEffect(() => persistChatProjectLaunch(null), []);

  const openChatProject = (root: string, name: string): void => {
    setShell((prev) => shellChatProjectSelected(prev, root, commands.projects));
    (input.onOpenChatWorkspace ?? input.onOpenWorkspace)?.(root, name);
  };

  const composerModeSlot = designComposerModeSlot(design, shell.theme);
  const emptyState = designEmptyState(
    design,
    shell.theme,
    commands.attachmentActions.native?.pick,
    input.projectGrants.attachPath
  );
  const chatColumn = (chat: ReactNode): ReactNode =>
    designChatColumn(design, shell.theme, commands, chat);

  const composerSeed = {
    composerSeed: shell.composerSeed,
    onComposerSeedTaken: () => setShell((prev) => ({ ...prev, composerSeed: null }))
  };

  return {
    design,
    modeSwitch,
    selectSurface,
    showSurface,
    openInDesign,
    openWorkspaceInDesign,
    openInDesignDialog: workspaceDesign.dialog,
    openChatProject,
    chatColumn,
    emptyState,
    composerModeSlot,
    composerSuggestions: openDesign(design) ? design.jobChips : undefined,
    composerSeed
  };
}

type OpenDesignPage = NonNullable<DesignTab["projectPage"]>;
type OpenDesignProject = NonNullable<DesignTab["project"]>;

/** The open design's page and project, or null while no design is open. */
function openDesign(
  design: DesignTab
): { page: OpenDesignPage; project: OpenDesignProject } | null {
  const { projectPage: page, project } = design;
  return page && project ? { page, project } : null;
}

/** The brief is on its way, or a run is going: no "Start with context" (C6). */
function designEmptyState(
  design: DesignTab,
  mode: ThemeMode,
  pickScreenshot: (() => void) | undefined,
  attachCodebase: (projectId: string) => Promise<void>
): JSX.Element | undefined {
  const open = openDesign(design);
  if (!open) return undefined;
  if (design.pendingBrief) {
    return <DesignBriefEcho mode={mode} brief={design.pendingBrief} step={design.workingLine} />;
  }
  if (design.working) return <span />;
  const { page, project } = open;
  return (
    <DesignContextStart
      mode={mode}
      actions={{
        ...(page.systems ? { systems: page.systems } : {}),
        ...(page.onFigma ? { onFigma: page.onFigma } : {}),
        ...(page.onGitHub ? { onGitHub: page.onGitHub } : {}),
        ...(pickScreenshot ? { onScreenshot: pickScreenshot } : {}),
        ...(desktopBridgeAvailable() ? { onCodebase: () => void attachCodebase(project.id) } : {})
      }}
    />
  );
}

/** The open design's system chip, until it has a page: then the page panel's design-system row replaces it. */
function designComposerModeSlot(design: DesignTab, mode: ThemeMode): JSX.Element | undefined {
  const systems = openDesign(design)?.page.systems;
  if (!systems || design.selectedPageId !== null) return undefined;
  return (
    <DesignSystemPicker
      variant="chip"
      mode={mode}
      systems={systems.list}
      selected={
        systems.list.find((system) => isCurrentDesignSystem(system, systems.design))?.id ?? null
      }
      onSelect={systems.onPick}
      importing={false}
    />
  );
}

function designChatColumn(
  design: DesignTab,
  mode: ThemeMode,
  commands: AppCommands,
  chat: ReactNode
): ReactNode {
  const open = openDesign(design);
  if (!open) return chat;
  return (
    <ComposerProfileProvider profile="design">
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <DesignChatHeader
          mode={mode}
          projectName={open.project.name}
          typeTitle={open.page.typeTitle}
          icon={open.page.icon}
          sessions={commands.sessions.sessions}
          selectedSessionId={commands.sessions.selectedSessionId}
          onSelectSession={(id) => void commands.selectSession(id)}
          onNewChat={() => void commands.createSession()}
          onAllDesigns={design.closeProject}
        />
        {chat}
      </div>
    </ComposerProfileProvider>
  );
}

/** Settings opened on one category (the start page's "Manage models…"). */
export function settingsOpener(
  setShell: Dispatch<SetStateAction<AppShellState>>,
  setCategory: (category: string) => void
): (category: string) => void {
  return (category) => {
    setCategory(category);
    setShell((prev) => shellSettingsPresented(prev));
  };
}
