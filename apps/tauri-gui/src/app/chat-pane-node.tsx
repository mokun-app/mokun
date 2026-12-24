/**
 * The chat column: `ChatView` wired to the app commands, plus the composer's
 * blocking asks (permission and ask-user render in the composer dock, not as
 * a modal). Extracted from `App.tsx` so the
 * root stays a layout composition.
 */

import { readImportApp } from "../domain/import-preview.js";
import type { ImportedChatPort } from "../features/chat/ImportedChatBar.js";
import { importAppName } from "../features/import/import-labels.js";
import { openProviderPane } from "../features/providers/provider-pane-intent.js";
import type { ComponentProps, ReactNode } from "react";
import type { ChatProjectSummary } from "../application/session-store.js";
import {
  composerQueueActionsFor,
  selectGenerating,
  useChatStoreView,
  type ChatStore,
  type ChatStoreView
} from "../application/chat-store.js";
import { requireDone } from "../application/command-outcome.js";
import { showToast } from "../application/toast-store.js";
import { tabOfSection } from "../application/project-home.js";
import { uiText } from "../i18n/ui-text.js";
import { useWorkingFolderOrigin, type WorkingFolderOrigin } from "./use-working-folder-origin.js";
import type { ChatDestinationCommands } from "./use-chat-destination.js";
import { composerTagProject } from "../features/chat/composer-project-tag.js";
import type { ComposerProjectTagProps } from "../features/chat/ComposerProjectTag.js";
import { composerSurfaceControls } from "../domain/composer-affordances.js";
import { composerSendOptions, type ComposerCommandView } from "../domain/composer-commands.js";
import type { ClientCapabilities } from "../domain/capabilities.js";
import type { FolderTranscriptionPort } from "../domain/folder-transcription.js";
import type { CustomizePaneId } from "../application/shell-modal.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { ChatView } from "../features/chat/ChatView.js";
import { readHarnessInlineNotice } from "../features/chat/HarnessInlineNotice.js";
import { IncognitoChip } from "../features/chat/IncognitoChip.js";
import type { ComposerProps } from "../features/chat/composer-types.js";
import { SubAgentInspectorProvider } from "../features/chat/sub-agent-inspector.js";
import { StepImageHostProvider } from "../features/chat/step-image-host.js";
import { BrowserStepHostProvider } from "../features/chat/browser-step-host.js";
import type { BrowserPanePort } from "../features/browser/browser-pane-port.js";
import { readBrowserPane, type BrowserPaneTabView } from "../domain/browser-pane.js";
import type { ArtifactPreviewLoader } from "../features/inspector/ArtifactPreview.js";
import { planApprovalActions } from "../features/chat/PlanApprovalCard.js";
import { composerPrompts } from "../features/interactions/ComposerPromptCards.js";
import { TerminalPanel } from "../features/inspector/TerminalPanel.js";
import { readDesignPreviews } from "../domain/design-catalog.js";
import { saveArtifactExport } from "../infrastructure/tauri/design-bridge.js";
import {
  openDeliverable,
  openManagedPath,
  openPageInBrowser,
  saveManagedFileCopy
} from "../infrastructure/tauri/desktop-bridge.js";
import type { OpenInDesignPort } from "../features/chat/OpenInDesignPanel.js";
import type { RunTriggerPort } from "../features/chat/RunTriggerRow.js";
import type { CreatedFilesPort } from "../features/chat/TurnCreatedFileCards.js";
import { AgentStartedCard } from "../features/chat/AgentStartedCard.js";
import { editorRunPort } from "./editor-run-banner-port.js";
import { runTriggerPort } from "./run-trigger-port.js";
import { useChatAgentMentions, type ChatAgentMentions } from "./use-chat-agent-mentions.js";
import { createInlineWidgetActions } from "./inline-widget-actions.js";
import { createMcpAppHostActions } from "./mcp-app-host-actions.js";
import { createChatCardActions, createGitStripPort } from "./workbench-actions.js";
import { pickChatWorkingFolder } from "./chat-working-folder.js";
import type { AppCommands } from "./use-app-commands.js";
import type { ComposerAppState } from "./use-composer-app-state.js";
import type { InspectorCommands } from "./use-inspector-commands.js";
import type { InteractionResolve } from "./use-interaction-resolve.js";
import type { UtilityActions } from "./use-ipc-actions.js";
import type { WorkspaceFiles } from "./use-workspace-files.js";
import type { ConfirmFolderIndex } from "./use-folder-index-confirm.js";
import { SandboxSetupNotice } from "../features/chat/SandboxSetupNotice.js";

export interface ChatPaneInput {
  theme: ThemeMode;
  surface: "chat" | "code";
  /** Code: the folder in front, named while its runtime is being opened. */
  openingProject?: string | undefined;
  /** Supplied by `chatPaneNode`'s own subscription, never by the caller. */
  view: ChatStoreView;
  /** Whose working folder the open chat has (`workingFolderStatus`), read beside the subscription. */
  workingFolderOrigin: WorkingFolderOrigin | null;
  /** The `@agent` catalog and starts, built beside the subscription. */
  mentions: ChatAgentMentions;
  chatStore: ChatStore;
  commands: AppCommands;
  composerCommands: ComposerCommandView[];
  composerState: ComposerAppState;
  capabilities: ClientCapabilities;
  actions: UtilityActions;
  inspectorCommands: InspectorCommands;
  workspaceFiles: WorkspaceFiles;
  /** Answer file links (`file://…#L42`) → editor / Canvas / native opener (`use-file-link-opener.ts`). */
  openFileLink: (href: string) => void;
  /** Native bytes bridge for images under expanded rail steps; null without the desktop shell. */
  previewLoader: ArtifactPreviewLoader | null;
  /** The browser pane for step cards ("Show in the pane") and dev-server links. */
  browser: { port: BrowserPanePort; reveal: () => void };
  /** Pins a chat HTML file in the Canvas (created-file cards' Open). */
  openCanvas: (ref: string) => void;
  /** Capability-plane reveal verb (Show in Finder / Explorer / Files). */
  revealLabel: string;
  /** Open in Design for the transcript's created-file cards. */
  openInDesign: OpenInDesignPort;
  folderTranscription: FolderTranscriptionPort;
  /** The plan confirmation before a picked working folder is set (and indexed). */
  confirmFolderIndex: ConfirmFolderIndex;
  interaction: InteractionResolve;
  bottomTerminalOpen: boolean;
  closeBottomTerminal: () => void;
  presentSettings: (category?: string) => void;
  presentCustomize: (pane?: CustomizePaneId | null) => void;
  /** Serve a chat project (an `@agent` run chat can live in another one). */
  openChatProject: (root: string, name: string) => void;
  /** Opens an agent's editor on the Agents page (a run chat's trigger link). */
  openAgentEditor: (name: string) => void;
  /** Opens a sub-agent in the inspector; `shown`: the inspector is on screen with an Agents tab. */
  subAgentInspector: { shown: boolean; open: (agentId: string) => void };
  /** A chat project's home on a tab and section (the composer's project tag leads there). */
  openProjectHome?: ChatDestinationCommands["openProjectHome"] | undefined;
  /** Selects the inspector's Folder tab (opening the inspector when it is hidden). */
  showWorkingFolder: () => void;
  /** Replaces the empty chat's welcome card (an open design's "Start with context"). */
  emptyState?: ReactNode;
  /** Sits in the composer bar's mode slot (an open design's system chip). */
  composerModeSlot?: ReactNode;
  /** Sits above the composer's field while it is empty (an open design's jobs). */
  composerSuggestions?: ReactNode;
  /** A draft handed over from another tab (shell `composerSeed`), and its consumer. */
  composerSeed?: { text: string; nonce: number } | null;
  /** Chat tab: leaving an incognito chat starts a normal one. Absent elsewhere (no chip). */
  leaveIncognito?: (() => Promise<void>) | undefined;
  onComposerSeedTaken?: () => void;
}

/** Created-file cards (chat surface): the session catalog + Canvas / OS / save actions. */
function createdFilesPort(input: ChatPaneInput): CreatedFilesPort | undefined {
  if (input.surface !== "chat") return undefined;
  const sessionId = input.view.focusedSessionId;
  return {
    artifacts: input.inspectorCommands.inspector.artifacts,
    roots: input.inspectorCommands.chatFileRoots,
    revealLabel: input.revealLabel,
    openInCanvas: input.openCanvas,
    openWithSystem: (diskPath) => openDeliverable(diskPath),
    openInBrowser: (diskPath, ref) => {
      const connectionId = input.view.stream.connectionId;
      return openPageInBrowser(
        diskPath,
        ref !== undefined && sessionId && connectionId
          ? { connectionId, sessionId, relativePath: ref }
          : undefined
      );
    },
    reveal: (diskPath) => openManagedPath(diskPath, true),
    download: (diskPath, displayName) => saveManagedFileCopy(diskPath, displayName),
    ...(sessionId ? { openInDesign: { port: input.openInDesign, sessionId } } : {}),
    ...(sessionId
      ? {
          share: {
            sessionId,
            connectionId: input.view.stream.connectionId ?? null,
            exportArtifact: saveArtifactExport,
            listUnits: async (id: string) => {
              const outcome = await input.chatStore.executeRaw("listChatArtifactPreviews", {
                sessionId: id
              });
              return outcome.kind === "ok" ? readDesignPreviews(outcome.result) : [];
            }
          }
        }
      : {})
  };
}

/**
 * Card ports for the transcript. The follow-up chips send through the
 * `commands.sendDirect` (never the composer's staged attachments or draft) with
 * the same slash-command / MCP-pin extras, and exist only while the chat is idle and connected.
 */
function chatCardPorts(input: ChatPaneInput): ReturnType<typeof createChatCardActions> {
  const { view, chatStore, commands } = input;
  const pins = composerSurfaceControls(input.surface).skillsAndMcp
    ? view.stream.sessionChatMcpServers
    : [];
  const followUps =
    commands.ready && !selectGenerating(view)
      ? {
          send: (text: string) => {
            const extras = composerSendOptions(text, input.composerCommands, pins);
            return extras ? commands.sendDirect(text, extras) : commands.sendDirect(text);
          }
        }
      : undefined;
  return createChatCardActions(
    chatStore,
    view.focusedSessionId,
    (sessionId) => {
      void commands.selectSession(sessionId);
    },
    followUps,
    () => input.presentSettings("appearance")
  );
}

/** What the transcript rows read of the run: in flight (no edit/regenerate), and the note under the newest answer. */
function runStateActions(view: ChatStoreView): {
  generating: boolean;
  harnessInlineNotice: string | null;
} {
  return {
    generating: selectGenerating(view),
    harnessInlineNotice: readHarnessInlineNotice(view.stream.scalars.harnessInlineNotice)
  };
}

/** The Resume control of a suspended generation; a refusal says why. */
function resumePort(chatStore: ChatStore, canResume: boolean): { onResume?: () => Promise<void> } {
  if (!canResume) return {};
  return {
    onResume: async () => {
      const outcome = await chatStore.resumeGeneration();
      if (!outcome.success) {
        showToast(outcome.reason || uiText("chat.view.resumeFailed"), { isError: true });
      }
    }
  };
}

/** The composer "+" menu's skill rows. */
export async function loadSkillChoices(skills: UtilityActions["skillsActions"]) {
  const entries = await skills.list();
  return entries.map((entry) => ({
    id: entry.id,
    name: entry.name,
    description: entry.description
  }));
}

/** The composer "+" menu's MCP rows: the user's own servers, not the bundled ones. */
export async function loadMcpChoices(mcp: UtilityActions["mcpActions"]) {
  const servers = await mcp.list();
  return servers
    .filter((server) => !server.bundled)
    .map((server) => ({ name: server.name, enabled: server.enabled }));
}

/**
 * The chat column. It subscribes to the full store view itself: the transcript
 * and composer render the stream, the app root does not (`useShellView`).
 */
export function chatPaneNode(
  input: Omit<ChatPaneInput, "view" | "mentions" | "workingFolderOrigin">
): ReactNode {
  return <LiveChatPane input={input} />;
}

function LiveChatPane({
  input
}: {
  input: Omit<ChatPaneInput, "view" | "mentions" | "workingFolderOrigin">;
}): ReactNode {
  const view = useChatStoreView(input.chatStore);
  const { commands } = input;
  const mentions = useChatAgentMentions({
    chatStore: input.chatStore,
    ready: commands.ready,
    statusValue: view.stream.scalars.agentsStatus,
    focusedSessionId: view.focusedSessionId,
    activeProjectId:
      commands.projects.find((project) => project.workspaceRoot === view.stream.workspaceRoot)
        ?.id ?? null,
    projects: commands.projects,
    selectSession: commands.selectSession,
    openChatProject: input.openChatProject
  });
  const workingFolderOrigin = useWorkingFolderOrigin(
    input.chatStore,
    view.focusedSessionId,
    input.composerState.workingFolderPath
  );
  return renderChatPane({ ...input, view, mentions, workingFolderOrigin });
}

/** The composer's `@agent` completion and the link card of the last start. */
function agentComposerExtras(
  theme: ThemeMode,
  mentions: ChatAgentMentions
): Pick<ComposerProps, "agents" | "agentCard"> {
  const { starting } = mentions;
  return {
    agents: mentions.agents,
    agentCard: starting ? <AgentStartedCard mode={theme} title={starting.title} /> : null
  };
}

/** The trigger bubble of the open chat when it is an agent's run. */
function openRunTrigger(input: ChatPaneInput): { runTrigger?: RunTriggerPort } {
  const { view, mentions, commands } = input;
  const origin = commands.sessions.sessions.find(
    (session) => session.id === view.focusedSessionId
  )?.origin;
  const runTrigger = runTriggerPort({
    origin,
    messages: view.stream.messages,
    olderAvailable: view.stream.transcriptOlderAvailable,
    agent: mentions.agents.find((agent) => agent.name === origin?.agent),
    onOpenAgent: input.openAgentEditor
  });
  return runTrigger ? { runTrigger } : {};
}

/** The read-only bar in the composer's place when the open chat was imported from another assistant. */
function openImportedChat(input: ChatPaneInput): ImportedChatPort | null {
  const row = input.commands.sessions.sessions.find(
    (session) => session.id === input.view.focusedSessionId
  );
  if (!row?.importedFrom) return null;
  const { projectId } = row;
  return {
    appName: importAppName(readImportApp(row.importedFrom.app)),
    onContinue: () =>
      void input.commands.createSession(projectId ? { chatProjectId: projectId } : undefined)
  };
}

/** The strip above the open chat when the Agents editor started it. */
function openEditorRun(input: ChatPaneInput): ReturnType<typeof editorRunPort> {
  const { view, mentions, commands } = input;
  const origin = commands.sessions.sessions.find(
    (session) => session.id === view.focusedSessionId
  )?.origin;
  return editorRunPort({
    origin,
    agentTitle: mentions.agents.find((agent) => agent.name === origin?.agent)?.title,
    openAgentEditor: input.openAgentEditor
  });
}

function renderChatPane(input: ChatPaneInput): ReactNode {
  return (
    <BrowserStepHostProvider
      port={input.browser.port}
      reveal={input.browser.reveal}
      tabs={readBrowserPane(input.view.stream.scalars.browserPane)?.tabs ?? NO_TABS}
    >
      {renderImageHost(input)}
    </BrowserStepHostProvider>
  );
}

const NO_TABS: BrowserPaneTabView[] = [];

function renderImageHost(input: ChatPaneInput): ReactNode {
  return (
    <StepImageHostProvider
      loader={input.previewLoader}
      sessionId={input.view.focusedSessionId}
      workspaceRoot={input.view.stream.workspaceRoot ?? null}
    >
      <SubAgentInspectorProvider
        shown={input.subAgentInspector.shown}
        open={input.subAgentInspector.open}
      >
        {renderChatView(input)}
      </SubAgentInspectorProvider>
    </StepImageHostProvider>
  );
}

/** The chat project the open chat sits in (`offered`: the surface shows a tag at all). */
function openChatProject(input: ChatPaneInput, offered: boolean): ChatProjectSummary | null {
  const row = input.commands.sessions.sessions.find(
    (session) => session.id === input.view.focusedSessionId
  );
  return composerTagProject({
    offered: offered && input.surface === "chat",
    incognito: input.view.incognito,
    projectId: row?.projectId ?? null,
    workspaceRoot: input.view.stream.workspaceRoot,
    projects: input.commands.projects
  });
}

/** The project of the open chat as the strip's first chip (Chat tab only: no design, no incognito). */
function composerProjectTag(input: ChatPaneInput): ComposerProjectTagProps | null {
  const project = openChatProject(input, input.leaveIncognito !== undefined);
  const open = input.openProjectHome;
  if (!project || !open) return null;
  return {
    mode: input.theme,
    project,
    loadInstructions: async () =>
      (await input.commands.getProject(project.id))?.instructions ?? null,
    onOpen: (section) => open(project.id, { tab: tabOfSection(section), section })
  };
}

/** Opens the settings of the open chat's project; absent when the chat has none. */
function projectSettingsOpener(input: ChatPaneInput): (() => void) | undefined {
  const project = openChatProject(input, true);
  const open = input.openProjectHome;
  return project && open
    ? () => open(project.id, { tab: "settings", section: "general" })
    : undefined;
}

/** The chip above an incognito chat; only where leaving is offered (the Chat tab). */
function incognitoChipOf(input: ChatPaneInput): ReactNode {
  const { leaveIncognito } = input;
  return input.view.incognito && leaveIncognito ? (
    <IncognitoChip mode={input.theme} onLeave={leaveIncognito} />
  ) : undefined;
}

/** The composer's wiring beyond the chat's own: pickers, the folder and project chips, `@agent` completion. */
function composerExtrasOf(
  input: ChatPaneInput,
  prompts: NonNullable<ComposerProps["prompts"]>
): NonNullable<ComponentProps<typeof ChatView>["composerExtras"]> {
  return {
    prompts,
    modeSlot: input.composerModeSlot,
    suggestions: input.composerSuggestions,
    capabilities: input.capabilities,
    onOpenSkills: () => input.presentCustomize("skills"),
    onOpenMcp: () => input.presentCustomize("mcp"),
    // `#file` references: code workspaces only (Swift reads the
    // workspace tree, which chat projects do not have).
    onSearchFiles: input.surface === "code" ? input.workspaceFiles.searchMentions : undefined,
    // The folder control shows the attached folder's files in the inspector (chat only).
    onShowWorkingFolder: input.surface === "chat" ? input.showWorkingFolder : undefined,
    projectTag: composerProjectTag(input),
    workingFolderOrigin: input.workingFolderOrigin ?? undefined,
    onOpenProjectSettings: projectSettingsOpener(input),
    ...agentComposerExtras(input.theme, input.mentions)
  };
}

/** Code: the Windows sandbox setup, offered over the conversation (`SandboxSetupNotice`). */
function sandboxSetupNoticeOf(input: ChatPaneInput): ReactNode {
  if (input.surface !== "code") return null;
  return (
    <SandboxSetupNotice
      mode={input.theme}
      connectionId={input.view.stream.connectionId}
      load={input.commands.loadOsSandboxStatus}
      setUp={input.commands.setupOsSandbox}
    />
  );
}

function renderChatView(input: ChatPaneInput): ReactNode {
  const { theme, view, chatStore, commands, composerState, inspectorCommands, interaction } = input;
  const { skillsActions, mcpActions } = input.actions;
  const createdFiles = createdFilesPort(input);
  const prompts = composerPrompts({
    mode: theme,
    permission: view.pendingPermission,
    userInput: view.pendingUserInput,
    busy: interaction.busy,
    error: interaction.error,
    onAllow: () => interaction.resolvePermission(true),
    onAllowAlways: interaction.resolvePermissionAlways,
    onDeny: () => interaction.resolvePermission(false),
    onSubmitAnswer: interaction.submitUserInput,
    onBackAnswer: interaction.stepBackUserInput,
    onCancelInput: interaction.cancelUserInput
  });
  return (
    <ChatView
      mode={theme}
      view={view}
      emptyState={input.emptyState}
      incognitoChip={incognitoChipOf(input)}
      editorRun={openEditorRun(input)}
      importedChat={openImportedChat(input)}
      setupNotice={sandboxSetupNoticeOf(input)}
      composerSeed={input.composerSeed ?? null}
      onComposerSeedTaken={input.onComposerSeedTaken}
      onRetryConnection={commands.retryConnection}
      openingProject={input.openingProject}
      composerReady={commands.ready}
      readAloudAvailable={input.capabilities.readAloud.available}
      composerExtras={composerExtrasOf(input, prompts)}
      onSend={(text, options) =>
        input.mentions.intercept(text, commands) ?? commands.sendMessage(text, options)
      }
      onCancel={async () => {
        requireDone(await chatStore.command("cancel"));
      }}
      queueActions={composerQueueActionsFor(chatStore)}
      onSetApprovalMode={(mode) => chatStore.setApprovalMode(mode)}
      onDismissError={() => chatStore.dismissRuntimeError()}
      attachments={commands.attachments.drafts}
      attachmentActions={commands.attachmentActions}
      commands={input.composerCommands}
      surface={input.surface}
      availableModels={commands.settings.availableModels}
      modelOptions={commands.modelOptions}
      activeModel={commands.settings.activeModel ?? view.models.activeModel}
      activeProvider={view.models.activeProvider ?? commands.activeProvider}
      onSelectModel={(model, provider) => void commands.selectModel(model, provider)}
      gitStrip={createGitStripPort(chatStore)}
      bottomTerminalOpen={input.bottomTerminalOpen && input.surface === "code"}
      bottomTerminal={
        <TerminalPanel
          mode={theme}
          onClose={input.closeBottomTerminal}
          store={inspectorCommands.terminalTabs}
          project={
            input.surface === "code" && view.connection === "ready"
              ? view.stream.workspaceRoot || null
              : null
          }
          visible={input.bottomTerminalOpen && input.surface === "code"}
        />
      }
      actions={{
        onCopy: commands.copyText,
        onCopyRich: commands.copyRich,
        ...runStateActions(view),
        onRegenerate: (userMessageId, assistantMessageId) =>
          void commands.regenerateResponse(userMessageId, assistantMessageId).then((reason) => {
            if (reason !== null) showToast(reason, { isError: true });
          }),
        onEdit: (messageId, text) => commands.editUserMessage(messageId, text),
        onRewind: (runId) => void commands.rewindTo(runId),
        onFork: (userMessageId) => void commands.forkSession(userMessageId),
        revertCheckpointFile: (runId, path) => commands.revertCheckpointFile(runId, path),
        openEditorFile: input.workspaceFiles.openEditorFile,
        openFileLink: input.openFileLink,
        workspaceRoot: view.stream.workspaceRoot,
        fetchMessageDetails: (messageId) => commands.fetchMessageDetailsBody(messageId),
        fetchTurnDetails: (turnId) => commands.fetchTurnDetails(turnId),
        mcpApp: createMcpAppHostActions(chatStore),
        inlineWidget: createInlineWidgetActions(chatStore),
        ...planApprovalActions(chatStore, view.approvalMode),
        ...chatCardPorts(input),
        ...openRunTrigger(input),
        openAgentRun: input.mentions.openStarted,
        openSession: (sessionId) => void commands.selectSession(sessionId),
        ...(createdFiles ? { createdFiles } : {})
      }}
      sessionChatMcpServers={view.stream.sessionChatMcpServers}
      onPatchPins={(patch) => {
        void chatStore.patchSessionPins(patch);
      }}
      onLoadSkills={() => loadSkillChoices(skillsActions)}
      onLoadMcpServers={() => loadMcpChoices(mcpActions)}
      onPickWorkingFolder={() =>
        pickChatWorkingFolder(
          chatStore,
          view.stream.connectionId,
          composerState.setWorkingFolderPath,
          input.confirmFolderIndex
        )
      }
      onClearWorkingFolder={async () => {
        return chatStore.execute("setChatWorkingFolder", { path: null });
      }}
      onSetFolderIndexPaused={(paused) => {
        void chatStore.execute("setFolderIndexPaused", { paused });
      }}
      folderTranscription={input.folderTranscription}
      onOpenFolderFile={(absolutePath) => {
        void openManagedPath(absolutePath).catch(() => {});
      }}
      workingFolder={composerState.workingFolderPath}
      thinkingVariants={composerState.thinkingVariants}
      thinkingMode={composerState.thinkingMode}
      showTokenCounts={composerState.showTokenCounts}
      onSelectThinkingMode={(mode) => {
        commands.setThinkingMode(mode).catch((error: unknown) => {
          showToast(
            error instanceof Error && error.message
              ? error.message
              : uiText("chat.composer.thinkingFailed"),
            {
              isError: true
            }
          );
        });
      }}
      onOpenProviders={() => openProviderPane(input.presentSettings, { kind: "allModels" })}
      {...resumePort(chatStore, view.stream.scalars.canResumeGeneration === true)}
      {...(view.stream.transcriptOlderAvailable
        ? {
            onLoadOlder: async () => {
              await chatStore.loadOlderMessages();
            }
          }
        : {})}
    />
  );
}
