/**
 * The app root's render tree, drawn from `useAppModel`: layout slots behind
 * `MainShell`, the chat column with the companion beside it, and the shell
 * dialogs. Plain functions over the model — no state or effects here.
 */

import type { JSX } from "react";
import { selectGenerating } from "../application/chat-store.js";
import { shellDesignPreviewOpen } from "../application/design-shell.js";
import { settingsProjectName } from "../application/settings-destination.js";
import { AgentLinkDialog } from "../features/agents/AgentLinkDialog.js";
import { CompanionSplit } from "../features/shell/CompanionSplit.js";
import { BACK_CARD_PADDING, MainShell, shellCardStyle } from "../features/shell/MainShell.js";
import { PromptSurface } from "../features/interactions/inline-prompt-chrome.js";
import { ProviderWarningProvider } from "../features/chat/provider-warning.js";
import { openProviderPane } from "../features/providers/provider-pane-intent.js";
import {
  providerWarningProvider,
  providerWarningText
} from "../features/providers/provider-status-presentation.js";
import { uiText } from "../i18n/ui-text.js";
import { AlertDialog } from "../ui/primitives/AlertDialog.js";
import { SurfaceTransition } from "../features/shell/SurfaceTransition.js";
import { WindowTitleBar } from "../features/shell/WindowTitleBar.js";
import { AppDialogs } from "./AppDialogs.js";
import { QuitDialog } from "./QuitDialog.js";
import { UnsavedQuitDialog } from "./UnsavedQuitDialog.js";
import { settingsSurfaceOf } from "../application/shell-modal.js";
import { AppShellModal } from "./AppShellModal.js";
import { chatCanvasNode } from "./chat-canvas-node.js";
import { chatPaneNode } from "./chat-pane-node.js";
import { TakeOverDialog } from "../features/design/TakeOverDialog.js";
import { ProvenanceProvider } from "./provenance-context.js";
import { ProjectDialogs } from "./ProjectDialogs.js";
import { CodeHomeHost } from "./CodeHomeHost.js";
import { EditorHost } from "./EditorHost.js";
import { LazyBrowserPane, LazyDesignPreviewPane } from "./lazy-panes.js";
import type { AppModel, AppWorkspaceProps } from "./use-app-model.js";

/** A code workspace's home: it reads the tree's routing, which the sidebar owns. */
function codeHomeNode(model: AppModel, workspaceRoot: string): JSX.Element | null {
  const { surfaces, ui, view, chatStore, commands, chrome } = model;
  const destination = surfaces.destinations.commands.destination;
  if (destination?.page !== "codeHome") return null;
  const { capabilities, dialogs } = surfaces;
  return (
    <CodeHomeHost
      theme={ui.shell.theme}
      root={destination.root}
      tab={destination.tab}
      sectionMemory={ui.shell.projectHomeSections}
      chatStore={chatStore}
      view={view}
      commands={commands}
      support={chrome.codeHome}
      workspaceRoot={workspaceRoot}
      customize={dialogs.customizeSurface.content}
      startComposer={surfaces.startComposer}
      destinations={surfaces.destinations.commands}
      platform={capabilities.platform}
      revealLabel={capabilities.revealInFileManagerLabel}
      homeDir={capabilities.homeDir}
      openEditorFile={model.workbench.workspaceFiles.openEditorFile}
      onOpenInDesign={
        model.designSurface.openWorkspaceInDesign
          ? () => model.designSurface.openWorkspaceInDesign?.()
          : undefined
      }
    />
  );
}

/** The chat column: the open design or page, else the chat (kept mounted under a page). */
function chatColumnNode(
  model: AppModel,
  workspaceName: string,
  workspaceRoot: string
): JSX.Element {
  const {
    chatStore,
    view,
    ui,
    commands,
    inspectorCommands,
    designSurface,
    workbench,
    surfaces,
    shellLayout
  } = model;
  const { shell } = ui;
  const { design } = designSurface;
  const { destinations, capabilities, dialogs } = surfaces;
  const page = destinations.page ?? codeHomeNode(model, workspaceRoot);
  // Only the content column fades: sidebar, titlebar and the companion slot
  // (live web views) stay put.
  return (
    <ProviderWarningProvider
      warning={providerWarningText(view.stream.providerCatalogStatus)}
      open={openWarnedProvider(
        providerWarningProvider(view.stream.providerCatalogStatus),
        dialogs.presentSettings
      )}
      revalidateCatalogs={surfaces.ipcActions.providersActions.revalidateCatalogs}
    >
      <SurfaceTransition transitionKey={surfaces.surfaceKey}>
        {design.overview ? (
          design.overview
        ) : (
          <>
            {page}
            {/* The chat stays mounted under a page so its draft survives. */}
            <div
              style={{ display: page ? "none" : "contents" }}
              aria-hidden={page ? true : undefined}
            >
              <PromptSurface hidden={Boolean(page)}>
                {designSurface.chatColumn(
                  chatPaneNode({
                    emptyState: designSurface.emptyState,
                    leaveIncognito:
                      shell.surface === "chat" && !shell.designTab
                        ? () => commands.createSession()
                        : undefined,
                    composerModeSlot: designSurface.composerModeSlot,
                    composerSuggestions: designSurface.composerSuggestions,
                    ...designSurface.composerSeed,
                    theme: shell.theme,
                    surface: shell.surface,
                    openingProject:
                      shell.surface === "code" && !shell.designTab && workspaceName
                        ? workspaceName
                        : undefined,
                    chatStore,
                    commands,
                    composerCommands: surfaces.composerCommands,
                    composerState: workbench.composerState,
                    capabilities,
                    actions: surfaces.ipcActions,
                    inspectorCommands,
                    workspaceFiles: workbench.workspaceFiles,
                    openFileLink: workbench.openFileLink,
                    previewLoader: model.previewLoader,
                    browser: { port: ui.browserPort, reveal: ui.revealBrowser },
                    openCanvas: workbench.openCanvasArtifact,
                    revealLabel: capabilities.revealInFileManagerLabel,
                    openInDesign: designSurface.openInDesign,
                    folderTranscription: workbench.folderTranscription,
                    confirmFolderIndex: model.folderIndexConfirm.confirm,
                    interaction: workbench.interaction,
                    bottomTerminalOpen: ui.bottomTerminalOpen,
                    closeBottomTerminal: () => ui.setBottomTerminalOpen(false),
                    openChatProject: designSurface.openChatProject,
                    openAgentEditor: destinations.commands.openAgentEditor,
                    openProjectHome: destinations.commands.openProjectHome,
                    presentSettings: dialogs.presentSettings,
                    presentCustomize: dialogs.presentCustomize,
                    subAgentInspector: {
                      shown: shellLayout.layout.showsRightInspector,
                      open: (agentId) => {
                        inspectorCommands.openSubAgent(agentId);
                        shellLayout.panels.revealInspector();
                      }
                    },
                    showWorkingFolder: () => {
                      inspectorCommands.selectPanel("folder");
                      shellLayout.panels.revealInspector();
                    }
                  })
                )}
              </PromptSurface>
            </div>
          </>
        )}
        {/* The design and folder menus, dialogs and the hand-off belong to the sidebar tree too. */}
        {design.projectActionsLayer}
      </SurfaceTransition>
    </ProviderWarningProvider>
  );
}

/** "Open provider" on the pill's warning: Settings › Providers with the unreachable provider selected. */
function openWarnedProvider(
  providerId: string | undefined,
  presentSettings: (category?: string) => void
): (() => void) | undefined {
  return providerId
    ? () => openProviderPane(presentSettings, { kind: "provider", providerId })
    : undefined;
}

/** Design preview or browser pane, whichever the browser slot shows. */
function browserSlotNode(model: AppModel): JSX.Element | null {
  const { view, ui, commands, designSurface, shellLayout } = model;
  const { shell } = ui;
  const { design } = designSurface;
  const { layout, companion } = shellLayout;
  if (shellDesignPreviewOpen(shell)) {
    if (!design.project) return null;
    // Kept mounted under an opened canvas, so closing it returns to the same page.
    return (
      <div style={{ display: companion === "browser" ? "contents" : "none" }}>
        <LazyDesignPreviewPane
          mode={shell.theme}
          bar={design.previewBar}
          {...design.pane}
          expanded={shell.browserExpanded}
          onToggleExpanded={ui.toggleBrowserExpanded}
        />
      </div>
    );
  }
  if (!shell.browserOpen) return null;
  return (
    <LazyBrowserPane
      mode={shell.theme}
      state={view.stream.scalars.browserPane}
      port={ui.browserPort}
      visible={companion === "browser" && layout.companion.showsCompanion}
      sessionId={view.focusedSessionId}
      onClose={ui.toggleBrowser}
      expanded={shell.browserExpanded}
      allowsSplit={layout.companion.allowsSplit}
      onToggleExpanded={ui.toggleBrowserExpanded}
      onElementPicked={commands.attachmentActions.adoptAdmitted}
      platform={model.surfaces.capabilities.platform}
    />
  );
}

/** The editor companion: a paper shell card. */
function editorCardNode(model: AppModel): JSX.Element {
  const { view, ui, inspectorCommands, workbench, shellLayout, surfaces } = model;
  const { shell } = ui;
  return (
    <div
      style={
        shellLayout.companion === "editor"
          ? {
              flex: 1,
              minHeight: 0,
              minWidth: 0,
              display: "flex",
              padding: BACK_CARD_PADDING
            }
          : { display: "none" }
      }
    >
      <div data-editor-card="" style={shellCardStyle(shell.theme, "paper")}>
        <EditorHost
          root={view.stream.workspaceRoot}
          leaveGuard={ui.leaveGuard.guard}
          projects={model.commands.projects}
          parked={{
            mode: shell.theme,
            fileIO: inspectorCommands.editorFileIO,
            platform: surfaces.capabilities.platform
          }}
          shown={{
            active: shellLayout.companion === "editor",
            mode: shell.theme,
            fileIO: inspectorCommands.editorFileIO,
            platform: surfaces.capabilities.platform,
            ...workbench.workspaceFiles.editorProps
          }}
        />
      </div>
    </div>
  );
}

/** The chat column with the companion (Canvas / browser / editor) beside it. */
function companionSplitNode(
  model: AppModel,
  workspaceName: string,
  workspaceRoot: string
): JSX.Element {
  const {
    chatStore,
    view,
    ui,
    commands,
    designSurface,
    inspectorCommands,
    previewLoader,
    workbench,
    shellLayout
  } = model;
  const { shell } = ui;
  const { layout, companion } = shellLayout;
  return (
    <CompanionSplit
      companion={layout.companion}
      resizeLabel={`Resize ${companion === "editor" ? "editor" : companion === "browser" ? "browser" : "canvas"}`}
      resize={shellLayout.companionResize}
      chat={chatColumnNode(model, workspaceName, workspaceRoot)}
    >
      {chatCanvasNode({
        theme: shell.theme,
        open: shell.canvasOpen,
        surface: shell.surface,
        workspaceFilesRevision: view.stream.workspaceFilesRevision,
        visible: companion === "canvas",
        sessionId: view.focusedSessionId,
        path: shell.canvasPath,
        loader: previewLoader,
        whiteboard: workbench.whiteboardDeps,
        inspectorCommands,
        expanded: shell.canvasExpanded,
        allowsSplit: layout.companion.allowsSplit,
        onToggleExpanded: ui.canvas.toggleCanvasExpanded,
        onClose: ui.canvas.closeCanvas,
        focus: { wish: shell.canvasWantsFocus, onTaken: ui.canvas.canvasFocusTaken },
        openFile: workbench.openCanvasArtifact,
        chatStore,
        adoptReference: commands.attachmentActions.adoptAdmitted,
        generating: selectGenerating(view),
        workspaceRoot: view.stream.workspaceRoot ?? null,
        openInDesign: designSurface.openInDesign
      })}
      {browserSlotNode(model)}
      {editorCardNode(model)}
    </CompanionSplit>
  );
}

function mainNode(model: AppModel, workspaceName: string, workspaceRoot: string): JSX.Element {
  const { ui, workbench, surfaces } = model;
  return (
    <div
      style={{
        position: "relative",
        height: "100%",
        minHeight: 0,
        display: "flex",
        flexDirection: "column"
      }}
    >
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "row",
          boxSizing: "border-box"
        }}
      >
        <div
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            position: "relative"
          }}
        >
          {/* The chat stays mounted under every dialog; the companion
                  (Canvas / editor) sits beside it, sized by the shell resolver. */}
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            {companionSplitNode(model, workspaceName, workspaceRoot)}
          </div>
        </div>
      </div>
      {workbench.workspaceFiles.quickOpenNode}
      {surfaces.destinations.searchPalette.node}
      {ui.leaveGuard.held === "agents" ? (
        <AlertDialog
          mode={ui.shell.theme}
          title={uiText("agents.editor.discardTitle")}
          message={uiText("agents.editor.discardMessage")}
          onDismiss={ui.leaveGuard.keepEditing}
          actions={[
            {
              label: uiText("agents.editor.keepEditing"),
              role: "cancel",
              onSelect: ui.leaveGuard.keepEditing
            },
            {
              label: uiText("agents.editor.discard"),
              role: "destructive",
              actionId: "agent.edits.discard",
              onSelect: ui.leaveGuard.discard
            }
          ]}
        />
      ) : null}
      <AppDialogs
        mode={ui.shell.theme}
        mcpQueue={workbench.mcpQueue}
        platform={surfaces.capabilities.platform}
      />
    </div>
  );
}

function shellModalNode(model: AppModel, props: AppWorkspaceProps): JSX.Element | null {
  const { ui, surfaces } = model;
  const { shell } = ui;
  const { dialogs } = surfaces;
  if (!shell.modal) return null;
  const projectName = settingsProjectName({
    design: model.designSurface.design.sidebar?.header.title,
    project: dialogs.activeProjectName,
    workspace: props.workspaceName
  });
  return (
    <AppShellModal
      mode={shell.theme}
      modal={shell.modal}
      surface={settingsSurfaceOf(shell)}
      onDismiss={dialogs.dismissModal}
      settings={{
        surface: dialogs.settingsSurface,
        landing: shell.settingsLanding,
        query: ui.settingsQuery,
        onQueryChange: ui.setSettingsQuery,
        onLand: dialogs.landSettings
      }}
      sharedSpace={{
        chatStore: model.chatStore,
        env: dialogs.projectPaneEnv,
        projects: model.commands.projects,
        settingsActions: {
          load: model.commands.loadSettings,
          save: model.commands.saveSettings
        },
        connected: model.view.connection === "ready",
        onOpenChatTab: surfaces.destinations.toChatTab,
        onOpenProjectMemory: projectName !== null ? () => dialogs.presentCustomize("memory") : null
      }}
      project={{
        surface: dialogs.customizeSurface,
        onOpenHomePane: dialogs.presentCustomize,
        name: projectName
      }}
    />
  );
}

export function appView(model: AppModel, props: AppWorkspaceProps): JSX.Element {
  const { ui, shellLayout, chrome } = model;
  return (
    <ProvenanceProvider chip={model.provenance}>
      <MainShell
        mode={ui.shell.theme}
        layout={shellLayout.layout}
        sidebar={chrome.sidebarNode}
        titleBar={<WindowTitleBar mode={ui.shell.theme} />}
        chrome={chrome.chromeNode}
        main={mainNode(model, props.workspaceName, props.workspaceRoot)}
        inspector={chrome.inspectorNode}
        rail={chrome.inspectorRailNode}
        railWidth={shellLayout.railWidth}
        sidebarResize={shellLayout.sidebarResize}
        inspectorResize={shellLayout.inspectorResize}
        translucentGround={model.surfaces.capabilities.translucentGround}
      />
      {shellModalNode(model, props)}
      <ProjectDialogs shell={ui.shell} setShell={ui.setShell} commands={model.commands} />
      {model.folderIndexConfirm.dialog}
      {model.changedFilesPrompt.dialog}
      {model.designSurface.openInDesignDialog}
      {model.takeOver.request ? (
        <TakeOverDialog
          mode={ui.shell.theme}
          phase={model.takeOver.phase}
          from={model.takeOver.request.from}
          onPick={model.takeOver.pick}
          onAnswer={model.takeOver.answer}
          onClose={model.takeOver.close}
        />
      ) : null}
      <AgentLinkDialog mode={ui.shell.theme} link={model.surfaces.agentLink} />
      <UnsavedQuitDialog mode={ui.shell.theme} unsaved={ui.leaveGuard.unsaved} />
      <QuitDialog mode={ui.shell.theme} prompt={model.surfaces.quitPrompt} />
    </ProvenanceProvider>
  );
}
