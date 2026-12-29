/**
 * Container orchestration for the App shell: composes the session, project,
 * attachment, model / settings and transcript command groups with the boot
 * connection. Layout composition stays in `use-app-model.ts`; view-local UI
 * state (theme, dialogs, filters) stays in `use-app-shell-state.ts`.
 * All mutations go through `ChatStore` facades against the injected
 * transport; snapshots remain the source of truth.
 */

import type { SettingsRecordPort } from "../features/settings/save-settings-patch.js";
import type { AskAboutChangedFiles } from "./use-changed-files-prompt.js";
import { useCallback, useRef } from "react";
import type { ExportFormat } from "./export-session-command.js";
import type { AttachmentState } from "../application/attachment-store.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { MokunSurfaceMode } from "@mokun/runtime/ipc/browser";
import type { AppShellState } from "../application/app-shell-store.js";
import { deliverCodeStartMessage } from "../application/code-start.js";
import { handBackDraft, handBackUnconfirmed } from "../application/composer-drafts.js";
import { runStart, type StartRequest } from "../application/start-chat.js";
import { chatProjectToServe } from "../application/design-shell.js";
import type { ChatProjectSummary, SessionStoreState } from "../application/session-store.js";
import type { SessionMoveOutcome } from "../application/session-move.js";
import { createAgentsApi } from "../application/agents-api.js";
import { agentPrefillFromSeed } from "../domain/agent-run-chat.js";
import type { AgentPrefill } from "../domain/agent-editor.js";
import type { ComposerCommandView } from "../domain/composer-commands.js";
import type { TurnPresentationView } from "../domain/presentation.js";
import { type ProjectDocument, type ProjectReadOnlyPath } from "../domain/project-assets.js";
import { useProjectCommands } from "./use-project-commands.js";
import { useRuntimeConnection } from "./use-runtime-connection.js";
import {
  useSettingsExtrasCommands,
  type SettingsExtrasCommands
} from "./use-settings-extras-commands.js";
import type { SettingsState } from "../application/settings-store.js";
import type { ChatAttachmentActions } from "../features/chat/Attachments.js";
import { useAttachmentCommands, type AttachmentCommands } from "./use-attachment-commands.js";
import type { ComposerSendResult } from "../features/chat/Composer.js";
import type { ProviderModelOption } from "../features/providers/model-catalog.js";
import { isRecord } from "../domain/is-record.js";
import { showToast } from "../application/toast-store.js";
import type { DesignSystemView } from "../domain/design-catalog.js";
import type { DesignFolderView } from "../domain/design-folder.js";
import { useModelSettingsCommands } from "./use-model-settings-commands.js";
import { useSessionCommands } from "./use-session-commands.js";
import { useSessionWorktreeCommands } from "./use-session-worktree-commands.js";
import type { DiscardOptions, DiscardOutcome } from "../domain/session-worktree.js";
import { useTranscriptCommands } from "./use-transcript-commands.js";

/** Settings-extras members come from `SettingsExtrasCommands` (one declaration). */
export interface AppCommands extends SettingsExtrasCommands {
  sessions: SessionStoreState;
  projects: ChatProjectSummary[];
  /** Archived chat projects, newest archive first. */
  archivedProjects: ChatProjectSummary[];
  /** The Design tab's folders, listed with the projects. */
  designFolders: DesignFolderView[];
  attachments: AttachmentState;
  settings: SettingsState;
  modelOptions: ProviderModelOption[];
  activeProvider: string | null;
  view: ShellChatView;
  ready: boolean;
  /** Re-runs the runtime connect (the chat's Retry, `use-runtime-connection.ts`). */
  retryConnection: () => void;
  refreshSessions: () => Promise<void>;
  /**
   * The editor pre-fill for "Make an agent from this chat": the runtime reads the
   * chat's true first user message and tools; null while the chat has no user message.
   */
  agentPrefillFor: (sessionId: string, title: string | null) => Promise<AgentPrefill | null>;
  /** The composer's attachment drafts, for an `@agent` start that carries them. */
  prepareSend: AttachmentCommands["prepareSend"];
  settleSend: AttachmentCommands["settleSend"];
  selectSession: (id: string) => Promise<void>;
  /**
   * Start a chat and focus it. `incognito` (chat mode) starts one that is
   * never saved — it gets no sidebar row, and leaving it deletes it.
   */
  createSession: (options?: { incognito?: boolean; chatProjectId?: string }) => Promise<void>;
  /** The chat a start screen's message goes into: its id, or a rejection with the reason. */
  createStartSession: (options?: { chatProjectId?: string }) => Promise<string>;
  /** Moves a chat to another chat project; the runtime decides and the outcome words a refusal. */
  moveSession: (
    sessionId: string,
    projectId: string,
    copyMemories: boolean
  ) => Promise<SessionMoveOutcome>;
  /**
   * Start a chat the runtime binds to its own git worktree (code surface; an
   * empty name lets it propose the branch). Resolves to why the worktree is
   * missing when the chat was created without one, else null.
   */
  createWorktreeSession: (branchName: string) => Promise<string | null>;
  /** Remove a chat's own worktree; the chat continues in the project folder. */
  discardSessionWorktree: (sessionId: string, options: DiscardOptions) => Promise<DiscardOutcome>;
  renameSession: (id: string, title: string) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  /** Runtime-owned filing (non-destructive; a running chat keeps running). */
  setSessionArchived: (id: string, archived: boolean) => Promise<boolean>;
  setSessionPinned: (id: string, pinned: boolean) => Promise<boolean>;
  refreshProjects: () => Promise<void>;
  createProject: (input: {
    name: string;
    icon?: string;
    color?: string;
    summary?: string;
  }) => Promise<string | null>;
  getProject: (id: string) => Promise<{
    name: string;
    summary: string;
    instructions: string;
    icon?: string;
    color?: string;
    pinned?: boolean;
    readOnlyPaths: ProjectReadOnlyPath[];
    documents: ProjectDocument[];
    memoryLinks: string[];
  } | null>;
  updateProject: (input: {
    id: string;
    name?: string;
    instructions?: string;
    icon?: string | null;
    color?: string | null;
    pinned?: boolean;
    /** `true` archives the project, `false` brings it back. */
    archived?: boolean;
    memoryLinks?: string[];
    summary?: string;
    designSystem?: string | null;
  }) => Promise<void>;
  /** Places the tree's projects in this order; rejects with the runtime's refusal. */
  reorderProjects: (ids: string[]) => Promise<void>;
  loadDesignSystems: () => Promise<DesignSystemView[]>;
  deleteProject: (id: string, workspaceRoot: string) => Promise<void>;
  removeProjectDocument: (id: string, storedPath: string) => Promise<boolean>;
  removeProjectReadOnlyPath: (id: string, path: string) => Promise<boolean>;
  refreshWorkspaceSummary: () => Promise<boolean>;
  refreshRuntimeIfActiveProject: (projectId: string) => void;
  loadSettings: () => Promise<Record<string, unknown> | null>;
  saveSettings: SettingsRecordPort["save"];
  loadThinkingVariants: (target: { modelId?: string; provider?: string }) => Promise<{
    controllable: boolean;
    levels: Array<{ id: string; label: string }>;
    helpText: string;
    /** The level a design on that model runs at. */
    designLevelId: string | null;
  } | null>;
  setThinkingMode: (mode: string) => Promise<void>;
  /** The level new designs on a model start with; no chat is touched. */
  setDesignThinkingMode: (
    mode: string,
    target: { modelId: string; provider?: string }
  ) => Promise<void>;
  attachmentActions: ChatAttachmentActions;
  /** Starts a chat from a start screen (in a project, when named) with what was typed, picked and staged. */
  startChat: (request: StartRequest, target?: { chatProjectId?: string }) => Promise<void>;
  sendMessage: (
    text: string,
    options?: {
      commandHint?: ComposerCommandView;
      chatMcpServers?: string[];
    }
  ) => Promise<ComposerSendResult>;
  /** A message that is not the composer's: no staged attachments, no draft settle (follow-up chips). */
  sendDirect: (
    text: string,
    options?: {
      commandHint?: ComposerCommandView;
      chatMcpServers?: string[];
    }
  ) => Promise<ComposerSendResult>;
  loadComposerCommands: () => Promise<ComposerCommandView[]>;
  exportSession: (
    format: ExportFormat
  ) => Promise<{ ok: boolean; filename?: string; error?: string }>;
  /** Resolves to why the runtime did not take the model, null when it did. */
  selectModel: (model: string, provider?: string) => Promise<string | null>;
  /** Resolves to the refusal reason, null when the runtime took it. */
  regenerateResponse: (userMessageId: string, assistantMessageId: string) => Promise<string | null>;
  editUserMessage: (messageId: string, text: string) => Promise<string | null>;
  rewindTo: (runId: string) => Promise<void>;
  /** Null: the user kept the file after all. */
  revertCheckpointFile: (runId: string, path: string) => Promise<boolean | null>;
  fetchMessageDetailsBody: (messageId: string) => Promise<{
    text?: string | null;
    diff?: string | null;
    fileDiffs?: ReadonlyArray<{ path: string; diff: string }> | null;
    output?: string | null;
    failure?: string | null;
  } | null>;
  fetchTurnDetails: (turnId: string) => Promise<TurnPresentationView | null>;
  forkSession: (userMessageId: string) => Promise<void>;
  copyText: (text: string) => void;
  copyRich: (markdown: string) => void;
}

export function useAppCommands(
  chatStore: ChatStore,
  view: ShellChatView,
  workspaceRoot: string,
  surface: MokunSurfaceMode,
  askAboutChangedFiles: AskAboutChangedFiles,
  workspaceGrantId?: string,
  workspaceLeaseId?: string,
  /**
   * Which folder the chat runtime serves (`design-shell.ts`): an open design
   * project in the Design tab, the Chat tab's own project in Chat.
   */
  design: Pick<AppShellState, "designTab" | "designProjectId" | "chatProjectRoot"> = {
    designTab: false,
    designProjectId: null,
    chatProjectRoot: null
  }
): AppCommands {
  const sessionCommands = useSessionCommands(
    chatStore,
    view,
    surface === "chat" && !design.designTab
  );
  const { refreshSessions } = sessionCommands;
  const worktreeCommands = useSessionWorktreeCommands(chatStore, refreshSessions);
  const refreshWorkspaceSummary = useCallback(async (): Promise<boolean> => {
    const outcome = await chatStore.executeRaw("refreshWorkspaceSummary", undefined);
    return outcome.kind === "ok" && isRecord(outcome.result) && outcome.result.success === true;
  }, [chatStore]);
  const projectCommands = useProjectCommands(chatStore, {
    surface,
    connection: view.connection,
    liveWorkspaceRoot: view.stream.workspaceRoot,
    refreshWorkspaceSummary
  });
  const {
    attachments,
    attachmentActions,
    prepareSend,
    settleSend,
    attachStaged,
    returnFiles,
    holdAcrossSwitch
  } = useAttachmentCommands(chatStore, view.stream.connectionId, view.focusedSessionId);

  // The project the chat runtime serves (an open design, the Chat tab's own):
  // a switch is `openChatProject` on the live connection, never a reconnect.
  const chatProject = chatProjectToServe(design, projectCommands.projects);

  // The Code start view's first message goes out once its folder's runtime is up; read through a
  // ref so a new surface or lease never re-creates `onConnected` (that would reconnect).
  const startTarget = useRef({ surface, workspaceLeaseId });
  startTarget.current = { surface, workspaceLeaseId };
  const startRef = useRef<(request: StartRequest) => Promise<void>>(() => Promise.resolve());
  const onConnected = useCallback(async (): Promise<void> => {
    await refreshSessions();
    await projectCommands.refreshProjects();
    const { surface: current, workspaceLeaseId: lease } = startTarget.current;
    await deliverCodeStartMessage({
      surface: current,
      workspaceLeaseId: lease,
      start: (request) => startRef.current(request),
      report: (reason) => showToast(reason, { isError: true })
    });
  }, [refreshSessions, projectCommands.refreshProjects]);
  const { retryConnection } = useRuntimeConnection(
    chatStore,
    {
      surface,
      workspaceRoot,
      chatProject,
      workspaceGrantId,
      workspaceLeaseId,
      connectionId: view.connection === "ready" ? view.stream.connectionId : null
    },
    onConnected
  );

  // Lazy git loading lives in `useInspectorCommands`; this hook keeps the
  // session/attachment/settings planes plus boot.
  const ready = view.connection === "ready";
  const modelSettings = useModelSettingsCommands(chatStore, view, ready);
  const transcriptCommands = useTranscriptCommands(
    chatStore,
    view,
    { prepareSend, settleSend },
    askAboutChangedFiles
  );
  const settingsExtrasCommands = useSettingsExtrasCommands(chatStore);
  const startChat = (request: StartRequest, target?: { chatProjectId?: string }): Promise<void> =>
    runStart(
      {
        createSession: () => sessionCommands.createStartSession(target),
        selectModel: async (model, provider, sessionId) => {
          const reason = await modelSettings.selectModel(model, provider, sessionId);
          if (reason !== null) throw new Error(reason);
        },
        setThinkingMode: modelSettings.setThinkingMode,
        attachStaged,
        send: transcriptCommands.sendMessage,
        hold: holdAcrossSwitch,
        returnText: (sessionId, text) =>
          handBackDraft(sessionId ?? chatStore.getSnapshot().focusedSessionId, text),
        returnUnconfirmed: handBackUnconfirmed,
        returnFiles,
        report: (reason) => showToast(reason, { isError: true })
      },
      request
    );
  startRef.current = (request) => startChat(request);

  const agentPrefillFor = useCallback(
    async (sessionId: string, title: string | null): Promise<AgentPrefill | null> => {
      const api = createAgentsApi((method, params, options) =>
        chatStore.executeRaw(method, params, options)
      );
      // The runtime reads the whole transcript; a page of loaded rows would seed the wrong message.
      const seed = await api.chatSeed(sessionId);
      return seed.ok ? agentPrefillFromSeed(seed.value, title) : null;
    },
    [chatStore]
  );

  return {
    ...sessionCommands,
    ...worktreeCommands,
    ...projectCommands,
    ...modelSettings,
    ...settingsExtrasCommands,
    ...transcriptCommands,
    startChat,
    attachments,
    attachmentActions,
    prepareSend,
    settleSend,
    view,
    ready,
    retryConnection,
    refreshWorkspaceSummary,
    agentPrefillFor
  };
}
