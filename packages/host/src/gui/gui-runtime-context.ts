// ── Mutable runtime context bag ──────────────────────────────────────────────
// `runGuiServer` composes dozens of services/closures that all read and mutate
// a shared pool of process-lifetime state (settings, session id, live MCP
// tools, the active provider gateway, ...). Before this module existed, every
// extracted helper had to close over `runGuiServer`'s locals directly, which
// meant an extraction could only ever peel code that didn't need to observe a
// LATER mutation (e.g. `settings = merged` inside `applySettingsUpdate`).
//
// `GuiRuntimeContext` is a single mutable object created once per process and
// threaded through every `gui/*.ts` factory. Extracted modules read/write
// `ctx.field` instead of closing over a local — so "settings changed" is
// visible everywhere without re-wiring callbacks, exactly like the original
// single-function closure did.
//
// Fields are grouped by the domain that owns writing them; most callers only
// ever read. This is intentionally a plain bag (no getters/setters) to match
// the zero-ceremony style of the rest of `packages/host/src/gui/*`.
import type {
  AgentController,
  AgentStore,
  AppSettings,
  AttachmentRegistry,
  LocalLibrary,
  SpeechHost,
  CheckpointManager,
  CodeRepairSession,
  ContextWindowCache,
  DocSyncController,
  MediaService,
  MemoryContextInjector,
  MemoryService,
  ModelDiscoveryService,
  ModelEndpoints,
  ModelSelectionStore,
  ProjectHookRunner,
  KnowledgeIndex,
  ProjectKnowledgeFreshnessService,
  PermissionPolicyEngine,
  ProviderGateway,
  ReasoningCapabilityCache,
  RoleGatewayRegistry,
  RunSessions,
  GlobalSearchService,
  SessionSearchService,
  SkillService,
  WebSearch,
  WebSearchOptions,
  SessionComposerPins,
  RuntimeLifecyclePort
} from "@mokun/runtime";
import type { IpcServer } from "@mokun/runtime";

import type { McpStacks } from "./mcp-lifecycle.js";
import type { FolderManifestCache } from "@mokun/runtime";
import type { SessionHost } from "./session-host.js";
import type { SessionScope } from "./session-scope.js";
import type { UnsavedSessionStash } from "./unsaved-session-stash.js";
import type { McpServerManager } from "@mokun/runtime";
import type { CodeActivityFeed } from "./code-session-activity.js";
import type { ProjectContexts } from "@mokun/runtime";
import type { HeadlessRunPolicy } from "./shell-sandbox-wiring.js";

/** What the composition root uses of the IPC server; a headless run supplies no-ops. */
export type IpcPort = Pick<
  IpcServer,
  | "broadcastState"
  | "scheduleStateBroadcast"
  | "broadcastError"
  | "broadcastSessionListUpdated"
  | "refocusSession"
  | "getAuthToken"
  | "stop"
>;

export interface GuiRuntimeContext {
  // ── Boot identity (immutable for the process lifetime) ──────────────────
  workspaceRoot: string;
  configDir: string;
  guiMode: "chat" | "code";
  isChatMode: boolean;
  /** The chat runtime's view of its Mac's code chats' activity, for its phone listener (`code-session-activity.ts`). */
  codeActivity: CodeActivityFeed | undefined;
  bootStartedAt: number;
  workspaceHash: string;
  buildHash: string;
  /** Set only by a headless boot (`mokun exec`): run-level overrides, never persisted. */
  headlessRun?: HeadlessRunPolicy;

  // ── Settings (mutated in place by settings-apply.ts) ─────────────────────
  settings: AppSettings;
  persistProjectSettings: (next: AppSettings) => void;
  persistProjectSettingsOrThrow: (next: AppSettings) => void;
  syncNpmIgnoreScriptsEnv: (current: AppSettings) => void;
  /** Stores the provider keys a settings write brought or removed (`provider-keys-wiring.ts`). */
  keepProviderKeys?: (previous: AppSettings, next: AppSettings) => void;
  /** Takes the user's stored keys when this runtime has none for `provider` (empty: the default one). */
  ensureProviderKey?: (provider: string) => Promise<void>;

  // ── Provider gateway (hot-swappable; activeGateway is reassigned on
  //    provider/credential changes, `gateway` is the stable proxy of the
  //    SETTINGS provider). A session's `main` role runs its own pick:
  //    `mainGatewayOf(ctx, store)` in wire-agent-controller-serving.ts. ────
  activeGateway: ProviderGateway;
  /** Root of the project the clients show (`focusedProject`), for code that only needs the folder. */
  focusedProjectRoot: () => string;
  /** One settings change through the settings updater (`settings-apply.ts`), for code that has no updater of its own. */
  changeSettings: (change: (current: AppSettings) => AppSettings) => Promise<unknown>;
  /** The session operations agent runs ask (`run-sessions.ts`). */
  runSessions: RunSessions<SessionScope>;
  /** The model-server questions agent runs ask (`model-endpoints.ts`). */
  modelEndpoints: ModelEndpoints;
  gateway: ProviderGateway;
  roleGateways: RoleGatewayRegistry;
  modelDiscovery: ModelDiscoveryService;
  selectionStore: ModelSelectionStore;
  reasoningCapabilityCache: ReasoningCapabilityCache;
  contextWindowCache: ContextWindowCache;
  availableModels: string[];
  webSearchInstance: WebSearch;
  webSearchOptionsFromSettings: () => WebSearchOptions;

  // ── Sessions ──────────────────────────────────────────────────────────────
  /** The one owner of this runtime's live conversations (`session-host.ts`). */
  readonly sessionHost: SessionHost;
  // Read-only views of the FOCUSED conversation, for focus-level code only
  // (IPC defaults, boot, settings fan-out). Per-session closures capture their
  // own `SessionScope` instead (`installFocusedSessionView`).
  readonly sessionId: string;
  readonly store: AgentStore;
  readonly agentController: AgentController;
  readonly sessionWorkspaceOverride: string | null;
  /** Chat-mode Cowork folder of the focused chat (extra read/write root). */
  readonly chatWorkingFolder: string | null;
  /** Composer pins (chat MCP) of the focused chat. Not AppSettings. */
  readonly sessionChatPins: SessionComposerPins;
  readonly checkpointManager: CheckpointManager;
  readonly codeRepairSession: CodeRepairSession;
  /** Project, folder and pins of chats disposed before their first message. */
  unsavedSessions: UnsavedSessionStash;
  /** WS-K — worktree binds awaiting first save (sessionId → binding). */
  pendingWorktreeBySession: Map<
    string,
    {
      repoRoot: string;
      worktreePath: string;
      gitBranch: string;
      worktreeSlot: string;
    }
  >;
  provisionSessionWorktree: (
    sessionId: string,
    options?: { branchName?: string; repoRoot?: string }
  ) => Promise<{ worktreePath: string; gitBranch: string } | { error: string }>;
  sessionsDir: string;

  // ── Workspace / project-knowledge context ────────────────────────────────
  /** Code mode: the scanned workspace summary. Chat reads `getWorkspaceSummary()`. */
  workspaceSummary: string;
  /**
   * Per-project context (summary parts, grants, knowledge sources, memory
   * scope, design fact), one per project root this runtime served — a chat
   * runtime serves several projects (`project-context.ts`).
   */
  projects: ProjectContexts;
  /** The model-facing workspace summary of a conversation (default: the focused one). */
  getWorkspaceSummary: (scope?: SessionScope) => string;
  projectKnowledgeIndex: KnowledgeIndex | undefined;
  /** Keeps the knowledge index current from FS events (see freshness service). */
  projectKnowledgeFreshness: ProjectKnowledgeFreshnessService | undefined;
  designSourceSync?: { syncing(): boolean };
  /** Rebuild the summary context — one project's (`root`) or every known one. */
  refreshWorkspaceSummary: (root?: string) => Promise<void>;
  ensureWorkspaceBoundaryReady: () => Promise<void>;

  // ── Memory / skills ────────────────────────────────────────────────
  memoryService: MemoryService | undefined;
  memoryInjector: MemoryContextInjector | undefined;
  applySemanticMemorySetting: () => void;
  /** Re-read the Mokun Chat space's memory opt-in and apply it live (`memory-feature-gate.ts`). */
  applyMemoryFeatureSetting: () => void;
  docsyncController: DocSyncController;
  hookRunner: ProjectHookRunner | null;
  skillService: SkillService;
  /** Re-apply the skill switches of project `root` (every known project without one). */
  applySkillFilter: (root?: string) => void;
  bumpSkillsVersion: () => void;
  /** Debounced idle fork pass for the focused chat (fires once the model goes quiet). */
  debounceIdleForkPass: (scope: SessionScope) => void;
  /** One exclusive idle lane: model titles, shared warm prefix. */
  scheduleIdleForkPass: (scope: SessionScope) => void;
  /** Abort the in-flight idle fork pass when the user submits again. */
  abortIdlePromptFork: () => void;
  /** Alien consolidator — session-switch / true idle only (not after fork). */
  scheduleMemoryConsolidation: () => void;

  // ── Media / document attachments ─────────────────────────────────────────
  /** Pixel ingestion engine (user lane via `attachments`, tool lane direct). */
  mediaService: MediaService;
  /** The one admission owner for user attachments. */
  attachments: AttachmentRegistry;
  /** Read-aloud streams and the talk sessions of the live conversations (`@mokun/runtime` speech plane). */
  speech?: SpeechHost;
  /** Mokun's own engine and its models, one for every listener of this runtime. */
  localLibrary?: LocalLibrary;

  toonDelimiterChar: () => string;

  // ── Shared controller services (wire-agent-controller.ts) ─────────────────
  /** Permission rules every conversation shares ("always allow" applies to all). */
  permissionPolicy: PermissionPolicyEngine;
  folderManifestCache: FolderManifestCache;

  // ── MCP ───────────────────────────────────────────────────────────────────
  /** One MCP stack per project the runtime serves (`mcp-lifecycle.ts`). */
  mcpStacks: McpStacks;
  /** Persistent MCP tool always-allow list — tools here skip permission dialog. */
  mcpAllowedTools: string[];
  mcpServerManager: McpServerManager;

  // ── Search ────────────────────────────────────────────────────────────────
  sessionSearchService: SessionSearchService;
  /** ⌘K palette: chats, chat projects and artifacts of every project. */
  globalSearchService: GlobalSearchService;

  // ── IPC / error reporting (assigned once the IpcServer is constructed) ──
  ipcServer: IpcPort;
  /** Identity and lifetime of a GUI runtime; absent in headless runs. */
  runtimeLifecycle?: RuntimeLifecyclePort;
  reportError: (category: string, err: unknown) => void;

  // ── Session lifecycle (assigned by session-lifecycle.ts) ────────────────
  /** Persist the focused conversation (no-op until it has a user message). */
  saveCurrentSession: () => void;
  /** Focus a conversation; never cancels the one that loses focus. */
  doSwitchSession: (id: string) => void;
  /**
   * Serve a chat project without a restart (`openChatProject`): focus its
   * chat `sessionId`, else its last chat, else a new one. Chat mode only.
   */
  doOpenChatProject: (input: {
    projectRoot: string;
    sessionId?: string;
  }) => { success: true; sessionId: string } | { success: false; error: string };
  doCreateSession: (
    skipSave?: boolean,
    targetWorkspace?: string,
    /**
     * `background`: create without making it live or focused (headless session control).
     * `unfocused`: make it live without focus and in exactly `targetWorkspace` (a phone's view).
     * `incognito`: chat mode — never saved, purged when it ends.
     */
    options?: {
      useWorktree?: boolean;
      branchName?: string;
      background?: boolean;
      unfocused?: boolean;
      incognito?: boolean;
    }
  ) => {
    sessionId: string;
    worktreePath?: string;
    gitBranch?: string;
    worktreeError?: string;
  };
  doForkSession: (userMessageId: string, sessionId?: string) => { sessionId: string };
  /** Remove a deleted conversation's live scope (its run is cancelled). */
  disposeSession: (id: string) => void;
}

/** Create an empty context to be filled in progressively during boot. Cast is
 *  intentional: fields are assigned in the exact dependency order boot needs,
 *  mirroring the original single-function closure's initialization order. */
export function createEmptyGuiRuntimeContext(): GuiRuntimeContext {
  return {} as GuiRuntimeContext;
}
