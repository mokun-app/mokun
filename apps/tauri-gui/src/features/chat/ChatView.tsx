/**
 * Chat feature composition: timeline read path plus composer write path.
 * Takes the immutable store view and command callbacks — wiring
 * `useChatStoreView` and the store's send commands into these props happens
 * at the app boundary, not inside this view. An invalidated stream shows a
 * reconnect notice above the preserved transcript, never a blank fallback;
 * the welcome state shows only when there is genuinely nothing to render.
 */

import type { CSSProperties, JSX, ReactNode, RefObject } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { selectGenerating, type ChatStoreView } from "../../application/chat-store.js";
import { type ThemeMode, composerWashLayer } from "../../ui/theme/tokens.js";
import { ComposerSlot, type ImportedChatPort } from "./ImportedChatBar.js";
import type { AttachmentDraft } from "../../application/attachment-store.js";
import { ResumeButton } from "./ResumeButton.js";
import { EmptyConversationHead, EmptyConversationStarters } from "./ChatEmptyState.js";
import { useFirstSendGlide } from "./use-first-send-glide.js";
import { ChatTranscriptStage } from "./ChatTranscriptStage.js";
import { RuntimeConnectionState, useConnectionNotice } from "./RuntimeConnectionState.js";
import type { MessageActionHandlers } from "./MessageRows.js";
import type { StreamRevealMode } from "./StreamingAnswer.js";
import { useChatAppearancePrefs } from "./use-chat-appearance-prefs.js";
import { DeskPet } from "./DeskPet.js";
import { contextMeterProps } from "./ContextMeter.js";
import { liveSkillNames } from "./composer-skills.js";
import { readActiveSubAgents } from "../../domain/sub-agents.js";
import type { FolderTranscriptionPort } from "../../domain/folder-transcription.js";
import type { ChatAttachmentActions } from "./Attachments.js";
import { useChatFileDrop } from "./use-chat-file-drop.js";
import { useMessageEdit } from "./use-message-edit.js";
import { useFailureRemedy } from "./use-failure-remedy.js";
import { Composer, type ComposerProps, type ComposerSendResult } from "./Composer.js";
import type { ProviderModelOption } from "../providers/model-catalog.js";
import type { ComposerQueueActions } from "../../application/composer-queue.js";
import { type ApprovalMode, type ApprovalModeResult } from "../../domain/approval-mode.js";
import type { ComposerCommandView } from "../../domain/composer-commands.js";
import { useTranscriptFind } from "./use-transcript-find.js";
import { GenerationTelemetryBar } from "./GenerationTelemetryBar.js";
import { useLiveRail } from "./use-live-rail.js";
import { DropFilesOverlay } from "./DropFilesOverlay.js";
import type { EditorRunBannerPort } from "./EditorRunBanner.js";
import { ChatBanners } from "./ChatBanners.js";
import { BottomTerminalDrawer, useBottomTerminalHeight } from "./BottomTerminalDrawer.js";
import { GitStripSlot, type GitStripPort } from "./GitStrip.js";
import { uiText } from "../../i18n/ui-text.js";
import { readSubmitTopic } from "../../domain/submit-topic.js";
import { useTalkActive } from "../../application/speech/use-talk-mode.js";
import { TalkStage } from "../talk/TalkStage.js";
import { TalkFooter } from "../talk/TalkFooter.js";
import { ComposerModelThinkingPicker, type ThinkingChoice } from "./ComposerModelThinkingPicker.js";

/** The column's box: the conversation sits on the sheet, with or without messages, and the composer's wash behind it. */
function chatSectionStyle(mode: ThemeMode): CSSProperties {
  return {
    height: "100%",
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    position: "relative",
    backgroundImage: composerWashLayer(mode)
  };
}

export interface ChatViewProps {
  mode: ThemeMode;
  view: ChatStoreView;
  /** Transport ready. False leaves history visible but disables the composer. */
  composerReady: boolean;
  onSend: (
    text: string,
    options?: {
      commandHint?: ComposerCommandView;
      chatMcpServers?: string[];
    }
  ) => Promise<ComposerSendResult>;
  onCancel: () => Promise<void>;
  /** Queued follow-ups: Steer / edit / remove (runtime `composerQueue`). */
  queueActions: ComposerQueueActions;
  /** Switches the chat's approval mode (runtime `setApprovalMode`); absent hides the menu. */
  onSetApprovalMode?: ((mode: ApprovalMode) => Promise<ApprovalModeResult>) | undefined;
  attachments: AttachmentDraft[];
  /** Picker, paste and drop sources all dispatch here (runtime `attach`). */
  attachmentActions: ChatAttachmentActions;
  onDismissError: () => void;
  /** Per-message actions; absent in tests that do not exercise them. */
  actions?: MessageActionHandlers;
  /** Slash-command palette source. */
  commands?: ComposerCommandView[];
  surface?: "chat" | "code";
  /** The chip above an incognito chat (Chat tab); its click leaves the chat. */
  incognitoChip?: ReactNode;
  /** Model catalog for the composer pill dropdown. */
  availableModels?: ReadonlyArray<string>;
  modelOptions?: ReadonlyArray<ProviderModelOption>;
  /** Settings/session active model — composer pill (falls back to stream models). */
  activeModel?: string | null;
  activeProvider?: string | null | undefined;
  /** Selects the live model from the composer pill (Swift chat dropdown). */
  onSelectModel?: ((model: string, provider?: string) => void) | undefined;
  /** Code-mode git strip above the composer (runtime `gitStrip` + `runGitStripAction`). */
  gitStrip?: GitStripPort | undefined;
  /** Bottom terminal drawer (toggled from the titlebar / Mod+`). */
  bottomTerminalOpen?: boolean;
  bottomTerminal?: ReactNode;
  /** Session MCP pins (Swift MCP picker). */
  sessionChatMcpServers?: ReadonlyArray<string>;
  onPatchPins?: ComposerProps["onPatchPins"];
  /** Skills + MCP catalog loaders for the composer popovers. */
  onLoadSkills?: ComposerProps["onLoadSkills"];
  onLoadMcpServers?: (() => Promise<Array<{ name: string; enabled: boolean }>>) | undefined;
  /** Attaches a chat working folder (Swift chat composer folder affordance). */
  onPickWorkingFolder?: (() => Promise<boolean>) | undefined;
  /** Clears the chat working folder (Swift chip ×). */
  onClearWorkingFolder?: (() => Promise<boolean>) | undefined;
  workingFolder?: string | null;
  /** Pause / resume the working-folder index (runtime owns the state). */
  onSetFolderIndexPaused?: ((paused: boolean) => void) | undefined;
  /** Open a file of the working folder (managed-path opener). */
  onOpenFolderFile?: ((absolutePath: string) => void) | undefined;
  /** The working folder's recordings: transcription plan + opt-in. */
  folderTranscription?: FolderTranscriptionPort | undefined;
  /** Thinking variants + current mode for the Think pill. */
  thinkingVariants?: ReadonlyArray<{ id: string; label: string }>;
  thinkingMode?: string | null;
  onSelectThinkingMode?: ((mode: string) => void) | undefined;
  /** Swift Appearance `showTokenCounts` — gates the composer context meter. */
  showTokenCounts?: boolean;
  /** Opens Providers from the composer model menu (Swift Manage models…). */
  onOpenProviders?: (() => void) | undefined;
  /** Resume affordance (Swift resume chip when a generation can resume). */
  resumeUnavailableReason?: string | null;
  onResume?: (() => Promise<void>) | undefined;
  /** Loads one older-transcript page (scroll-to-top affordance). */
  onLoadOlder?: (() => Promise<void>) | undefined;
  /** Appearance `chatStreamRevealMode` override — defaults to live prefs. */
  streamRevealMode?: StreamRevealMode;
  /** Capability-gated read-aloud (macOS speech synthesis). */
  readAloudAvailable?: boolean;
  /** Replaces the welcome card of an empty chat (an open design: "Start with context"). */
  emptyState?: ReactNode;
  /** This chat was imported from another assistant: read-only, the composer gives way to a way on. */
  importedChat?: ImportedChatPort | null | undefined;
  /** This chat is a run started from the Agents editor: a strip above the transcript leads back. */
  editorRun?: EditorRunBannerPort | null | undefined;
  /** A one-time setup the surface needs before it can run commands, offered in place. */
  setupNotice?: ReactNode;
  /**
   * A draft handed to this chat from elsewhere (Design → Continue in Code):
   * filled into the composer once, then `onComposerSeedTaken` clears it.
   */
  composerSeed?: { text: string; nonce: number } | null;
  onComposerSeedTaken?: (() => void) | undefined;
  /** Re-runs the runtime connect — the Retry of the connection state. */
  onRetryConnection?: (() => void) | undefined;
  /** Code: the project whose runtime a pending connect opens ("Opening <name>…"). */
  openingProject?: string | undefined;
  /** Composer-only wiring (capability gating, picker footers). */
  composerExtras?: Pick<
    ComposerProps,
    | "capabilities"
    | "onOpenSkills"
    | "onOpenMcp"
    | "onSearchFiles"
    | "prompts"
    | "modeSlot"
    | "suggestions"
    | "onShowWorkingFolder"
    | "projectTag"
    | "workingFolderOrigin"
    | "onOpenProjectSettings"
    | "agents"
    | "agentCard"
  >;
}

function thinkingPickerOf(
  variants: ReadonlyArray<{ id: string; label: string }>,
  mode: ChatViewProps["thinkingMode"],
  onSelect: ChatViewProps["onSelectThinkingMode"]
): ThinkingChoice | undefined {
  return variants.length > 0 ? { variants, mode: mode ?? null, onSelect } : undefined;
}

/** Browser fallback picker; inside Tauri the native multi-file picker keeps paths in Rust (grants) and never reads bytes into the heap. */
function AttachFilesInput(props: {
  inputRef: RefObject<HTMLInputElement | null>;
  onFiles: (files: File[]) => void;
}): JSX.Element {
  return (
    <input
      ref={props.inputRef}
      type="file"
      multiple
      aria-label={uiText("chat.view.attachFiles")}
      style={{ display: "none" }}
      onChange={(event) => {
        const files = event.target.files ? Array.from(event.target.files) : [];
        if (props.inputRef.current) props.inputRef.current.value = "";
        if (files.length > 0) props.onFiles(files);
      }}
    />
  );
}

export function ChatView({
  mode,
  view,
  composerReady,
  onSend,
  onCancel,
  queueActions,
  onSetApprovalMode,
  attachments,
  attachmentActions,
  onDismissError,
  actions,
  commands,
  surface,
  incognitoChip,
  availableModels,
  modelOptions,
  activeModel = null,
  activeProvider,
  onSelectModel,
  gitStrip,
  bottomTerminalOpen = false,
  bottomTerminal,
  sessionChatMcpServers = [],
  onPatchPins,
  onLoadSkills,
  onLoadMcpServers,
  onPickWorkingFolder,
  onClearWorkingFolder,
  onSetFolderIndexPaused,
  onOpenFolderFile,
  folderTranscription,
  workingFolder = null,
  thinkingVariants = [],
  thinkingMode = null,
  onSelectThinkingMode,
  showTokenCounts = true,
  onOpenProviders,
  resumeUnavailableReason = null,
  onResume,
  onLoadOlder,
  streamRevealMode,
  readAloudAvailable = false,
  emptyState,
  editorRun,
  importedChat,
  setupNotice,
  onRetryConnection,
  openingProject,
  composerExtras,
  composerSeed: handedSeed = null,
  onComposerSeedTaken
}: ChatViewProps): JSX.Element {
  const [composerSeed, setComposerSeed] = useState<{ text: string; nonce: number } | null>(null);
  useEffect(() => {
    if (!handedSeed) return;
    setComposerSeed((prev) => ({ text: handedSeed.text, nonce: (prev?.nonce ?? 0) + 1 }));
    onComposerSeedTaken?.();
  }, [handedSeed?.nonce]);
  const edit = useMessageEdit({
    sessionId: view.focusedSessionId,
    actions,
    setSeed: setComposerSeed
  });
  const appearance = useChatAppearancePrefs();
  const revealMode = streamRevealMode ?? appearance.chatStreamRevealMode;
  // Stream frames re-render this view; rows keep one handler identity so they can skip.
  const generating = selectGenerating(view);
  const canResume =
    view.stream.scalars.canResumeGeneration === true && !generating && Boolean(onResume);
  const remedy = useFailureRemedy(
    onOpenProviders,
    edit.actions,
    composerExtras,
    canResume && onResume
  );
  // Talk mode has its own stage and controls; the composer stays mounted (its draft) but hidden.
  const talking = useTalkActive();
  const { prompts: askPrompts, ...composerProps } = remedy.composerProps;
  const subAgentsRaw = view.stream.scalars.activeSubAgents;
  const activeSubAgents = useMemo(() => readActiveSubAgents(subAgentsRaw), [subAgentsRaw]);
  const liveTurn = view.stream.liveTurn;
  const liveRail = useLiveRail(generating, liveTurn, view.stream.streamingReasoning);
  const hasMessages = view.stream.messages.length > 0;
  const submitTopic = readSubmitTopic(view.stream.scalars.submitTopic);
  const liveActive = liveTurn !== null || view.stream.streamingText !== null || generating;
  const showTimeline = hasMessages || liveActive;
  const connectionState = useConnectionNotice(view.connection, onRetryConnection, openingProject);
  const connectionDown = connectionState.notice !== null;
  // Invalidated before the first snapshot: notice only. The welcome state
  // would claim an empty session while the transcript is still loading.
  const showEmpty = !showTimeline && !view.stream.needsFreshSnapshot;
  // The empty conversation's stage: greeting over the composer, starters under it.
  const showStage = showEmpty && !connectionDown && !emptyState && !talking;
  const showLoadOlder = view.stream.transcriptOlderAvailable && Boolean(onLoadOlder);
  const [stripNotice, setStripNotice] = useState<string | null>(null);
  useEffect(() => setStripNotice(null), [view.focusedSessionId]);

  const sectionRef = useRef<HTMLElement | null>(null);
  // Swift `BottomTerminalPanel` @AppStorage height, capped by the column.
  const terminalSize = useBottomTerminalHeight(sectionRef);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const firstSend = useFirstSendGlide(sectionRef, {
    sessionId: view.focusedSessionId,
    empty: showStage,
    timeline: showTimeline
  });
  const openAttachPicker = (): void => {
    if (attachmentActions.native) attachmentActions.native.pick();
    else fileInputRef.current?.click();
  };
  const fileDrop = useChatFileDrop(sectionRef, composerReady, {
    onFiles: attachmentActions.attachFiles,
    onReject: attachmentActions.reject,
    onGrants: attachmentActions.native?.attachGrants
  });
  const attachmentsPending = attachments.some((draft) => draft.status === "uploading");
  const attachmentsReady = attachments.filter((draft) => draft.status === "ready").length;
  const find = useTranscriptFind({
    messages: view.stream.messages,
    sessionId: view.focusedSessionId,
    enabled: showTimeline,
    olderAvailable: Boolean(showLoadOlder),
    onLoadOlder
  });

  return (
    <section
      ref={sectionRef}
      aria-label={uiText("chat.view.chat")}
      data-menu-bound=""
      {...fileDrop.dropProps}
      style={chatSectionStyle(mode)}
    >
      {fileDrop.dragActive ? <DropFilesOverlay mode={mode} /> : null}
      {/* An empty incognito chat explains itself in its empty state at the normal chat's
          position; the chip joins once there is a conversation, so nothing says it twice. */}
      {showTimeline ? incognitoChip : null}
      <ChatBanners
        mode={mode}
        editorRun={editorRun}
        connection={connectionState}
        showTimeline={showTimeline}
        canRetry={Boolean(onRetryConnection)}
        needsFreshSnapshot={view.stream.needsFreshSnapshot}
        setupNotice={setupNotice}
        lastRuntimeError={view.lastRuntimeError}
        onDismissError={onDismissError}
      />
      {talking ? (
        <TalkStage
          mode={mode}
          streamingText={view.stream.streamingText}
          messages={view.stream.messages}
          awaitsAnswer={Boolean(askPrompts?.permission || askPrompts?.userInput)}
        />
      ) : showTimeline ? (
        <ChatTranscriptStage
          mode={mode}
          view={view}
          find={find}
          surface={surface ?? "code"}
          actions={remedy.actions}
          revealMode={revealMode}
          readAloudAvailable={readAloudAvailable}
          activeSubAgents={activeSubAgents}
          onLoadOlder={onLoadOlder}
        />
      ) : connectionDown ? (
        <RuntimeConnectionState
          mode={mode}
          state={connectionState}
          layout="page"
          canRetry={Boolean(onRetryConnection)}
        />
      ) : showEmpty && emptyState ? (
        emptyState
      ) : showStage ? (
        <EmptyConversationHead mode={mode} surface={surface ?? "code"} incognito={view.incognito} />
      ) : null}
      {/* Browser fallback picker; inside Tauri the native multi-file picker
          keeps paths in Rust (grants) and never reads bytes into the heap. */}
      <AttachFilesInput inputRef={fileInputRef} onFiles={attachmentActions.attachFiles} />
      {canResume && onResume ? (
        <ResumeButton mode={mode} unavailableReason={resumeUnavailableReason} onResume={onResume} />
      ) : null}
      <GenerationTelemetryBar
        mode={mode}
        generating={generating}
        scalars={view.stream.scalars}
        loadingText={view.stream.localEngine?.loadingText}
        streamingText={view.stream.streamingText}
        surface={surface ?? "code"}
        railLine={liveRail.hasHeader}
      />
      {talking ? (
        <TalkFooter
          mode={mode}
          prompts={askPrompts}
          modelPick={
            <ComposerModelThinkingPicker
              mode={mode}
              activeModel={activeModel ?? view.models.activeModel}
              activeProvider={activeProvider}
              availableModels={availableModels}
              modelOptions={modelOptions}
              onSelectModel={onSelectModel}
              onOpenProviders={onOpenProviders}
              thinking={thinkingPickerOf(thinkingVariants, thinkingMode, onSelectThinkingMode)}
            />
          }
        />
      ) : null}
      <ComposerSlot mode={mode} hidden={talking} importedChat={importedChat}>
        <Composer
          mode={mode}
          ready={composerReady}
          // Stands on the composer's top-trailing edge; the pet only when enabled in Appearance.
          perch={
            showTimeline || showStage ? (
              <DeskPet mode={mode} pet={appearance.companionPetEnabled} stream={view.stream} />
            ) : null
          }
          topStrip={
            (surface ?? "code") === "code" && gitStrip ? (
              <GitStripSlot
                mode={mode}
                value={view.stream.scalars.gitStrip}
                sessionId={view.focusedSessionId}
                port={gitStrip}
                onNotice={setStripNotice}
              />
            ) : null
          }
          notice={stripNotice}
          onDismissNotice={() => setStripNotice(null)}
          attachments={attachments}
          attachmentActions={attachmentActions}
          generating={generating}
          todos={view.stream.todos}
          railPlanItemId={liveRail.planItemId}
          queue={view.composerQueue}
          seedDraft={composerSeed}
          sessionId={view.focusedSessionId}
          activeModel={activeModel ?? view.models.activeModel}
          activeProvider={activeProvider}
          {...(availableModels ? { availableModels } : {})}
          {...(modelOptions ? { modelOptions } : {})}
          {...(onSelectModel ? { onSelectModel } : {})}
          onAttach={openAttachPicker}
          onPasteFiles={attachmentActions.attachFiles}
          attachmentsPending={attachmentsPending}
          attachmentsReady={attachmentsReady}
          onSend={firstSend.around(edit.wrapSend(onSend))}
          editing={edit.editing}
          onCancel={onCancel}
          queueActions={queueActions}
          approvalMode={view.approvalMode}
          {...(onSetApprovalMode ? { onSetApprovalMode } : {})}
          commands={commands ?? []}
          sessionChatMcpServers={sessionChatMcpServers}
          toolDiagnostics={view.stream.toolDiagnostics}
          {...(onPatchPins ? { onPatchPins } : {})}
          {...(onLoadSkills ? { onLoadSkills } : {})}
          {...(onLoadMcpServers ? { onLoadMcpServers } : {})}
          {...(onPickWorkingFolder ? { onPickWorkingFolder } : {})}
          {...(onClearWorkingFolder ? { onClearWorkingFolder } : {})}
          folderIndexProgress={view.stream.scalars.folderIndexProgress}
          {...(onSetFolderIndexPaused ? { onSetFolderIndexPaused } : {})}
          {...(onOpenFolderFile ? { onOpenFolderFile } : {})}
          {...(folderTranscription ? { folderTranscription } : {})}
          workingFolder={workingFolder}
          {...(thinkingVariants.length > 0 ? { thinkingVariants } : {})}
          thinkingMode={thinkingMode}
          {...(onSelectThinkingMode ? { onSelectThinkingMode } : {})}
          surface={surface ?? "code"}
          submitTopic={submitTopic}
          showTokenCounts={showTokenCounts}
          {...contextMeterProps(view.stream.scalars)}
          activeSkillNames={liveSkillNames(view.stream.scalars.activeSkills)}
          providerHealth={view.stream.providerHealth}
          {...(onOpenProviders ? { onOpenProviders } : {})}
          {...composerProps}
          {...(askPrompts && !talking ? { prompts: askPrompts } : {})}
        />
      </ComposerSlot>
      {showStage ? (
        <EmptyConversationStarters
          mode={mode}
          surface={surface ?? "code"}
          incognito={view.incognito}
          onFillComposer={(text) =>
            setComposerSeed((prev) => ({ text, nonce: (prev?.nonce ?? 0) + 1 }))
          }
          onAttach={openAttachPicker}
        />
      ) : null}
      {bottomTerminal ? (
        <BottomTerminalDrawer mode={mode} size={terminalSize} open={bottomTerminalOpen}>
          {bottomTerminal}
        </BottomTerminalDrawer>
      ) : null}
    </section>
  );
}
