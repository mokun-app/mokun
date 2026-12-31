import type { PullRequestCareOptions } from "../agent/pull-request-care/pull-request-care.js";
import type { LocalLibrary } from "../local-engine/local-library.js";
import type { SpeechHost } from "../speech/speech-host.js";
import type { AgentsHost } from "../agent/agent-runs/agents-ipc-wire.js";
import type { ChatgptPlanSession } from "../provider/chatgpt-plan/chatgpt-plan-session.js";
import type { CheckpointedMutation } from "../checkpoints/checkpoint-types.js";
import type { RecordBeforeWriteOptions } from "../checkpoints/checkpoint-types.js";
import type { FolderIndexPlan } from "../project-knowledge/project-knowledge-plan.js";
import type { FolderIndexProgress } from "../project-knowledge/project-knowledge-progress-types.js";
import type { KnowledgeIndexStatusReader } from "../project-knowledge/project-knowledge-index-types.js";

import type { WorkspaceGitInspectorDeps } from "./workspace-git-deps.js";
import type { GitStripSnapshot } from "./workspace-git-strip.js";
import type { BrowserPaneHost } from "../tools/browser-pane/browser-pane-host.js";
import type { FolderTranscriptionPlan } from "../tools/document/media-transcription.js";
import type { AppSettings } from "../settings/app-settings.js";
import type { DocSyncController } from "../docsync/docsync-controller.js";
import type { AttachmentPort } from "../attachments/attachment-types.js";
import type { MemoryContextInjector } from "../memory/memory-context-injector.js";
import type { MemoryService } from "../memory/memory-service.js";
import type { ModelSelectionStore } from "../models/model-selection-store.js";
import type { ReasoningCapability } from "../models/lmstudio-reasoning-capabilities.js";
import type { PermissionPolicyEngine } from "../permissions/policy-engine.js";
import type { OpenAICompatibleGateway } from "../provider/openai-compatible-gateway.js";
import type { ProviderGateway, ProviderModel } from "../models/provider-types.js";
import type { CatalogSnapshotSources } from "./catalog-snapshot-fields.js";
import type { IpcSessionDeps } from "./ipc-deps-sessions.js";
import type { IpcProjectDeps } from "./ipc-deps-projects.js";
import type { IpcExtensionDeps } from "./ipc-deps-extensions.js";
import type { IpcProjectAddressedDeps } from "./project-addressed-deps.js";
import type { IpcMethodMap } from "./protocol/method-map.js";
import type { UpdateSettingsOptions } from "./project-op-types.js";
import type { IpcSwitchScope } from "../contracts/switch-wire.js";
import type {
  ProjectOverrides,
  StandingGrantRef,
  StandingGrants
} from "../contracts/standing-grants-wire.js";
import type { RuntimeLifecyclePort } from "./runtime-lifecycle-port.js";

/**
 * The conversation-bound part of the deps. Without an envelope `sessionId`
 * (or with the focused one) actions use the focused conversation's; an action
 * addressed to another live conversation gets its own (`sessionDeps`).
 */
export type SessionScopedIpcDeps = Pick<
  IpcServerDeps,
  | "store"
  | "agentController"
  | "checkpointManager"
  | "workspaceRoot"
  | "getWorkingCopyRoot"
  | "getWorkingFolder"
  | "getWorkingFolderOrigin"
  | "setChatWorkingFolder"
  | "getSessionChatPins"
  | "patchSessionPins"
  | "getBrowserPane"
  | "isDesignChat"
  | "persistSession"
  | "claimForRun"
>;

export interface IpcServerDeps
  extends
    CatalogSnapshotSources,
    WorkspaceGitInspectorDeps,
    IpcProjectAddressedDeps,
    IpcSessionDeps,
    IpcProjectDeps,
    IpcExtensionDeps {
  /** Read-aloud streams and the conversations' talk sessions (`speech/speech-host.ts`). */
  speech?: SpeechHost;
  /** Mokun's own engine and its models. */
  localLibrary?: LocalLibrary;
  docsyncController: DocSyncController;
  selectionStore: ModelSelectionStore;
  gateway: ProviderGateway | OpenAICompatibleGateway;
  memoryInjector?: MemoryContextInjector | null;
  memoryService?: MemoryService | null;
  /**
   * Invoked whenever a UI client connects over WebSocket. Lets the host defer
   * provider-touching startup work (model catalog probe) on PRELOADED runtimes
   * that have no UI attached yet — otherwise a warm pool spams the LLM server.
   * MCP/CodeGraph stay deferred until a submit's readiness gates (AgentController
   * `submitReadiness`, awaited inside the run) or an MCP settings edit.
   */
  onClientConnected?: () => void;
  /** The conversation belongs to a design project: its thinking level is the designs' own. */
  isDesignChat?: () => boolean;
  /** Live provider reasoning capability for the active model (LM Studio probe). */
  getReasoningCapability?: (modelId: string) => ReasoningCapability | undefined;
  /**
   * Checkpoint/rewind manager — enables per-message "Restore checkpoint" from the GUI.
   * A stable handle, not a snapshot: the host re-roots this one instance on a
   * session/worktree switch (`CheckpointManager.retarget`) instead of replacing it.
   */
  checkpointManager?: {
    /** The folder the runs' paths are relative to. */
    readonly workspaceRoot: string;
    /** What a rewind (or the undo of one file) would overwrite although something else wrote it last. */
    changedSince(runId: string, relPath?: string): string[];
    rewindTo(
      runId: string,
      keep?: readonly string[]
    ): Array<{
      runId: string;
      label: string;
      restored: string[];
      deleted: string[];
      errors: string[];
      kept: string[];
      shellRan: boolean;
      undoable: boolean;
    }>;
    previewRewind(runId: string): { files: string[]; undoable: boolean };
    /** What `undoRewind` would overwrite although something wrote it after the rewind. */
    changedSinceRewind(): string[];
    /** Puts the last `rewindTo` back; null once it can no longer be. */
    undoRewind(): { restored: string[]; errors: string[] } | null;
    listRuns(): Array<{ runId: string; label: string; startedAt: number; fileCount: number }>;
    /**
     * A change of the user's own (editor save, explorer operation, Design tab
     * edit): recorded in a run that is never the agent's (`checkpoint-user-runs.ts`).
     */
    userChange(
      intent: import("../checkpoints/checkpoint-types.js").UserWriteIntent,
      options?: { writeRoots?: readonly string[] }
    ): import("../checkpoints/checkpoint-user-runs.js").UserChangeRecorder;
    /** Relocating delete of a chat file (see CheckpointManager.removeSubject). */
    removeSubject?(filePath: string, options?: RecordBeforeWriteOptions): CheckpointedMutation;
    /** Recorded move of a chat file (see CheckpointManager.moveSubject). */
    moveSubject?(
      from: string,
      to: string,
      options?: RecordBeforeWriteOptions
    ): CheckpointedMutation;
    listRunFiles?(runId: string): Array<{ relPath: string; existed: boolean; restorable: boolean }>;
    /** The run writes are recorded into right now. */
    currentRunId?(): string | undefined;
    /** The file before this conversation's newest run that changed it — Canvas "Changes". */
    previousVersion?(filePath: string): {
      runId: string;
      label: string;
      startedAt: number;
      existed: boolean;
      snapshotPath?: string;
    } | null;
    /** The file before and after one run — the review of an answer's changes. */
    runFileChange?(
      runId: string,
      filePath: string
    ): import("./file-change-preview.js").RunFileSides | null;
    /** Every earlier state of a file this conversation kept, newest first — Design versions. */
    fileVersions?(filePath: string): Array<{
      runId: string;
      label: string;
      startedAt: number;
      existed: boolean;
      snapshotPath?: string;
      /** The user's own change, not the agent's; with `change`, what `runAuthor` reads. */
      user?: true;
      change?: import("../checkpoints/checkpoint-types.js").UserChangeKind;
    }>;
    fileHistory?(filePath: string): import("../checkpoints/checkpoint-file-history.js").FileHistory;
    /** Open a run of its own (a user change in the Design tab while the chat is idle). */
    beginRun?(label: string): string;
    /** Per-file undo for the Files Changed review — leaves the transcript alone. */
    revertFile(
      runId: string,
      relPath: string
    ):
      | {
          runId: string;
          relPath: string;
          outcome: "restored" | "deleted";
          /** Every path the undo touched (a move / tree is undone as a unit). */
          paths?: string[];
          remainingFiles: number;
          redoable: boolean;
        }
      | { error: string };
    /** Puts back what `revertFile` undid, addressed by the same path. */
    redoFile(
      runId: string,
      relPath: string
    ): import("../checkpoints/checkpoint-types.js").RevertFileResult | { error: string };
    /** What `redoFile` would overwrite although something wrote it after the undo. */
    changedSinceUndo(runId: string, relPath: string): string[];
    /** The undone files of a run that `redoFile` can put back. */
    undoneFiles(runId: string): { paths: string[]; discarded: string[] };
    /** The user's changes to the file (absolute) were discarded. */
    noteDiscarded(filePath: string): void;
  } | null;
  permissionPolicy?: PermissionPolicyEngine | null;
  workspaceRoot: string;
  /** Settled change revision (`workspace-change-feed.ts`), sent as `workspaceFilesRevision` once per disk burst. */
  getWorkspaceFilesRevision?: () => number;
  /** Folder index progress (runtime-owned scalar; rides the snapshot + patches). */
  getFolderIndexProgress?: () => FolderIndexProgress | null;
  /** Pause / resume the folder indexer. */
  setFolderIndexPaused?: (paused: boolean) => { success: boolean; paused: boolean };
  /** Plan indexing `path` (the walk without reading content); rejects for a path that is not readable. */
  getFolderIndexPlan?: (path: string) => Promise<FolderIndexPlan>;
  /** Empty the shared document index (`rebuild` resumes and re-indexes at once). */
  clearProjectKnowledgeIndex?: (input: {
    rebuild: boolean;
  }) => Promise<{ success: boolean; storageBytes: number; paused: boolean }>;
  /** Cost of transcribing the working folder's recordings (null without a working folder). */
  getFolderTranscriptionPlan?: () => Promise<FolderTranscriptionPlan | null>;
  /** Opt the working folder's recordings in / out of transcription; the indexer picks them up. */
  setFolderTranscription?: (
    enabled: boolean
  ) => Promise<{ success: boolean; enabled: boolean; error?: string }>;
  /** The folders of `sessionId` (default: focused) and the home, so a companion reads relative paths (`companion-path-scrub.ts`). */
  companionPathRoots?: (sessionId?: string) => { roots: string[]; home?: string };
  /** `code` on a code runtime's phone listener (`companionMethodsFor`); absent = chat. */
  companionSurface?: "chat" | "code";
  /** Phone runtime: the code projects the phone may open, and the request to start one's runtime. */
  listCodeProjects?: () => Promise<IpcMethodMap["listCodeProjects"]["result"]>;
  wakeCodeProject?: (projectId: string) => Promise<IpcMethodMap["wakeCodeProject"]["result"]>;
  /** Subscribe to settled change bursts; returns the unsubscribe. */
  subscribeWorkspaceFileChanges?: (listener: () => void) => () => void;
  /** Git strip of the focused code session (`workspace-git-strip.ts`); null outside a git work tree. */
  getGitStrip?: () => GitStripSnapshot | null;
  /** Re-read the focused strip's pull request now (after a strip action, a push or a PR create). */
  refreshGitStripPullRequest?: () => void;
  /** Lets the chat look after the shown pull request, or (`null`) ends that. */
  setPullRequestCare?: (
    sessionId: string,
    options: PullRequestCareOptions | null
  ) => Promise<{ success: boolean; reason?: string }>;
  /** Re-reads the strip's local half: a commit changes no file. */
  refreshGitStrip?: () => void;
  /** Host-side state changed (git strip, a browser pane, the agents status). Returns unsubscribe. */
  subscribeWorkbenchState?: (listener: () => void) => () => void;
  /** Agents + triggers: definitions, runs, grants and the pushed `agentsStatus`. */
  agents?: AgentsHost;
  /** This conversation's persistent browser (the browser pane; `tools/browser-pane/`). */
  getBrowserPane?: () => BrowserPaneHost | undefined;
  /** Start a suggested side task as a new background conversation beside `fromSessionId`'s. */
  startSideTask?: (input: {
    prompt: string;
    fromSessionId: string;
  }) => Promise<{ sessionId: string }>;
  /** Report paths this process just changed (explorer operations) without waiting for the watcher. */
  notifyWorkspaceFilesChanged?: (paths: string[]) => void;
  /** Application Support/mokun (or test override). Backup zip source/target. */
  configDir?: string;
  workspaceHash?: string;
  /** Runtime build hash — surfaced on /health for the boot drift handshake. */
  buildHash?: string;
  /** Identity and lifetime of a runtime clients can share; absent = neither is offered. */
  runtimeLifecycle?: RuntimeLifecyclePort;
  /**
   * Host values that change after deps are built are getters, never snapshots: the model
   * catalog is discovered once a client connects and the boot scan finishes late, so a captured
   * value would pin clients to the boot-time placeholder.
   */
  getAvailableModels: () => string[];
  discoverProviderModels?: (provider: string) => Promise<ProviderModel[]>;
  /** A client opened the Providers page or the model picker: start the due catalog re-lists; never awaited. */
  revalidateProviderCatalogs?: () => void;
  getWorkspaceSummary: () => string;
  /**
   * Chat mode: candidate project roots of a session, canonical first — its
   * files live in `<root>/chats/<sessionId>/`, the project library in
   * `<root>/library/` (`chat-session-layout.ts`). More than one when another
   * runtime process shares the session. Absent = not a chat runtime: chat
   * file serving and the chat file actions are disabled, the canvas resolves
   * against `workspaceRoot`.
   */
  resolveChatProjectRoots?: (sessionId: string) => string[];
  /**
   * Roots an inline document preview may read for a session: its own
   * workspace root and granted folders (the process root is always allowed).
   */
  getPreviewRoots?: (sessionId?: string) => string[];
  /** The one admission owner for user attachments (all kinds, all clients). */
  attachments?: AttachmentPort;
  getSettings?: (options?: { workspaceRoot?: string; scope?: IpcSwitchScope }) => AppSettings;
  updateSettings?: (settings: AppSettings, options?: UpdateSettingsOptions) => Promise<void> | void;
  /**
   * How a route that moves a few keys writes: `change` derives the app settings from what they are
   * once every earlier write is done. `chatStore` is the chat a model or thinking pick answers for.
   */
  changeSettings?: (
    change: (current: AppSettings) => AppSettings,
    options?: { replaceAllowedCommands?: boolean; chatStore?: IpcServerDeps["store"] }
  ) => Promise<void>;
  /** The "always" answers behind the settings pages and the permission dialog. */
  standingGrants?: {
    /** The project a call means; undefined = the app. Throws when a named one does not resolve. */
    projectOf: (call: {
      scope?: "global" | "project";
      workspaceRoot?: string;
      /** The ask the answer belongs to: its chat's project. */
      toolCallId?: string;
    }) => string | undefined;
    allowInProject: (project: string, prefixes: readonly string[]) => void;
    list: (project: string | undefined) => StandingGrants;
    revoke: (project: string | undefined, grants: readonly StandingGrantRef[]) => Promise<void>;
    /** The folder general chats run in; absent on a code runtime. */
    generalChatsRoot?: string | undefined;
    projectOverrides: () => ProjectOverrides[];
  };
  /** Shipped commands among `prefixes` answer outside the project too: the user named them. */
  allowShippedEverywhere?: (prefixes: readonly string[]) => void;
  /**
   * `updateSettings` for a few keys, in the same queue and scope: `change` gets the scope's
   * settings as they are once every earlier write is done.
   */
  patchSettings?: (
    change: (current: AppSettings) => AppSettings,
    options?: UpdateSettingsOptions & { chatStore?: IpcServerDeps["store"] }
  ) => Promise<void>;
  /** Drop a provider and everything checked under it; reports the live pick it moved, if any. */
  removeProvider?: (
    provider: string
  ) => Promise<{ switchedTo: { provider: string; model: string } | null }>;
  /** Reset prefs to defaults (keeps API keys). Returns the applied settings. */
  resetSettings?: () => Promise<AppSettings> | AppSettings;
  /** Gateway of a non-active provider without flipping the default (submit-time model preflight). */
  gatewayForProvider?: (provider: string) => ProviderGateway | OpenAICompatibleGateway;
  /** The workspace's layered permission rules, read-only (`describePermissionSettings`). */
  getPermissionRules?: () => import("../permissions/permission-settings.js").PermissionRulesPayload;
  /**
   * Add / remove one rule in a layer the user owns (`permission-settings-writer.ts`),
   * reload the engine, and return the refreshed view. Throws a user-facing refusal.
   */
  editPermissionRule?: (
    edit: import("../permissions/permission-settings-writer.js").PermissionRuleEdit
  ) => import("../permissions/permission-settings.js").PermissionRulesPayload;
  listProviders?: () => { providers: unknown[] };
  /** Secret-store situation and the user's consent to local sealing. */
  secretStore?: {
    status(): import("../utils/secret-store-status.js").SecretStoreStatus;
    setLocalKeyConsent(localKey: boolean): void;
  };
  chatgptPlan?: Pick<ChatgptPlanSession, "status" | "startSignIn" | "cancelSignIn" | "signOut">;
  /**
   * The live document index (absent while "Search documents" is off). A getter:
   * the switch closes and rebuilds the index, so a captured handle goes stale.
   */
  getProjectKnowledgeIndex?: () => KnowledgeIndexStatusReader | undefined;
}
