/**
 * Dependency contract the composition root (`packages/host/src/gui/wire-agent-controller.ts`,
 * headless eval runners, tests) hands to {@link AgentController}. Split from the
 * controller so the contract can grow without growing the façade.
 */
import type { ModelRole, PrepareServingModel } from "../../models/types.js";
import type { MemoryContextInjector } from "../../memory/memory-context-injector.js";
import type { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import type {
  OpenAICompatibleGateway,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { ModelSelectionStore } from "../../models/model-selection-store.js";
import type { ImageAttachment, ImageBudgetPolicy } from "../../image/types.js";
import type { ProjectHookRunner } from "../hooks/project-hooks.js";
import type { ParkUserInput } from "../../mcp/mcp-elicitation.js";
import type { SkillService } from "../../skills/service.js";
import type { ToolDescriptor } from "../sub-agent.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import type { ReplayTraceRecorder } from "../trace/trace-recorder.js";
import type { ReasoningCapability } from "../../models/lmstudio-reasoning-capabilities.js";
import type { CavemanLevel, ChatThinkingMode, PersonalizationSettings } from "../theme.js";
import type { ServingContextInputs } from "../event-bridge/agent-event-bridge.js";
import type { DocSyncController } from "../../docsync/docsync-controller.js";
import type { PermissionController } from "../permission/permission-ask-types.js";
import type { PermissionAskHostContext } from "../permission/permission-ask-policy.js";
import type { AttachmentPort } from "../../attachments/attachment-types.js";
import type { WorkspaceGrant } from "../../tools/sandbox-roots.js";
import type { SessionShellGrants } from "../../permissions/session-shell-grants.js";

export interface AgentControllerDeps {
  gateway: ProviderGateway | OpenAICompatibleGateway;
  /** When set, each role can stream through a different provider. */
  gatewayForRole?: (role: ModelRole) => ProviderGateway | OpenAICompatibleGateway;
  /** Loopback provider base URL for llama-server KV slot erase on session switch. */
  getProviderBaseUrl?: () => string;
  /** API credential for authenticated loopback llama-server slot endpoints. */
  getProviderApiKey?: () => string | undefined;
  /** Settings `provider` id — leftover localhost URLs must not mask a hosted registry. */
  getSettingsProvider?: () => string | undefined;
  selectionStore: ModelSelectionStore;
  workspaceRoot: string;
  /** The session's read/write grants (working folder, library, project context) — answer file links resolve through them. */
  getPathGrants?: () => readonly WorkspaceGrant[];
  /** Creates a local trace sidecar for a session orchestrator. */
  traceRecorderFactory?: (sessionId: string) => ReplayTraceRecorder;
  /**
   * Session store directory. Usage ledger appends to the same events JSONL as
   * traces (`resolveSessionEventsPath`). Omit to use the default sessions dir.
   */
  sessionsDir?: string;
  /**
   * Workspace-code retrieval, wired from the project-knowledge index. Enables
   * deterministic pre-localization: a "where is X" turn starts with the matching
   * symbols already in the prompt instead of the model listing directories.
   */
  searchProjectKnowledge?: import("../code-localization.js").KnowledgeSearchFn;
  /** Pass a getter so the controller always uses the latest summary after refreshes. */
  getWorkspaceSummary: () => string;
  /**
   * Host readiness (MCP spawn, workspace boundary) every submit awaits after
   * admission, bounded — `submit-readiness.ts`. Never awaited before admission.
   */
  submitReadiness?: readonly import("../submit-readiness.js").SubmitReadinessGate[];
  docsyncManager: DocSyncController;
  memoryInjector?: MemoryContextInjector | null;
  /** `spawn_subagent` + `subagent_task` schemas (executed by the orchestrator). */
  subAgentTools?: ToolDescriptor[] | null;
  /** Named sub-agent definitions (`.mokun/agents`, imported `.claude/agents`), read once per scope. */
  subAgentDefinitions?: readonly import("../sub-agent/agent-definitions.js").SubAgentDefinition[];
  /** The model catalog (read once per scope, as listed in the spawn description) and the hands to serve a spawn on one. */
  subAgentModels?: import("../sub-agent/sub-agent-model-pick.js").SubAgentModelServing;
  /**
   * Live read of what the user changed against the default chat tool pool
   * (Settings › Active tools); absent or undefined means no deferral (code
   * mode). A session latches the first reading: the tool block never changes
   * mid-session, a change reaches the next conversation.
   */
  getChatToolOverrides?: () =>
    import("../../tools/chat-tool-surface.js").ChatToolOverrides | undefined;
  /**
   * The live endpoint's serving class, resolved by the host from the
   * provider facts (the controller never classifies serving itself).
   */
  getServingClass?: () => import("../task-harness/task-harness-types.js").ServingClass | undefined;
  /**
   * Live read of the browser Developer mode setting. The controller latches it
   * at the session's first prepare to decide which `browser` actions are offered.
   */
  getBrowserDeveloperMode?: () => boolean;
  /**
   * Whether the Mokun browser extension is installed in one of the user's browsers
   * (a cached probe); latched with the Developer mode at the session's first prepare. Undefined
   * while the probe has no answer yet: nothing is latched and the next prepare asks again.
   */
  getBrowserChromeEngine?: () => boolean | undefined | Promise<boolean | undefined>;
  /** Checkpoint/rewind manager — one checkpoint run per user submit. */
  checkpointManager?: {
    beginRun(label: string): string;
    /** Snapshot a path before a write the executor does not own (sub-agent worktree merge). */
    recordBeforeWrite?(filePath: string): unknown;
    recordAfterWrite?(filePath: string): void;
    recordAfterWriteBatch?(filePaths: string[]): void;
    currentRunId?(): string | undefined;
    /** This submit's pre-images written into another tree (Done-check baseline). */
    materializeCurrentRunPreImages?(targetRoot: string): { restored: number; skipped: string[] };
    /** What a run left behind, against the state before it. */
    netChanges?(
      runId: string,
      listed: readonly string[]
    ): import("../../contracts/run-net-changes.js").RunNetChanges | undefined;
    /** The file before this conversation's newest run that changed it. */
    previousVersion?(filePath: string): {
      runId: string;
      existed: boolean;
      snapshotPath?: string;
    } | null;
    revertCurrentTransaction?(input: {
      runId?: string;
      paths?: string[];
      lastTransaction?: boolean;
      cause: string;
    }): import("../../checkpoints/checkpoint-manager.js").RevertTransactionResult;
    rewindLast(): {
      runId: string;
      label: string;
      restored: string[];
      deleted: string[];
      errors: string[];
      shellRan: boolean;
    } | null;
    listRuns(): Array<{ runId: string; label: string; startedAt: number; fileCount: number }>;
    rewindTo(runId: string): Array<{
      runId: string;
      label: string;
      restored: string[];
      deleted: string[];
      errors: string[];
      shellRan: boolean;
    }>;
  };
  /** Resets per-submit compiler-grounded repair state (stall counters, best snapshots). */
  codeRepairSession?: {
    reset(): void;
    setRecoveryAuthorizer?(
      authorize: (input: { subject: string; cause: string; remedy: string }) => boolean | undefined
    ): void;
    setDiagnosticRollbackArmed?(armed: () => boolean): void;
    setToolOffer?(offers: (name: string) => boolean): void;
  };
  permissionPolicy?: PermissionPolicyEngine;
  /** Required alongside permissionPolicy to actually install the permission middleware. */
  permissionController?: PermissionController;
  /**
   * Live sandbox / allowlist / auto-approve facts so permission middleware can
   * preflight RiskTier "ask" before parking a dialog.
   */
  getPermissionAskContext?: () => PermissionAskHostContext;
  /**
   * "Always allow writes under this folder" came back from the dialog — persist
   * it and add the rule to `permissionPolicy`.
   */
  onRememberPermissionPath?: (pathPrefix: string, access: "read" | "write") => void;
  /**
   * "Always allow" for a settings rule the dialog offered (a browser host):
   * write it as an allow rule into the user's settings.
   */
  onRememberPermissionRule?: (rule: string) => void;
  /** Dynamic write-review mode from settings (default off). */
  getWriteReviewMode?: () => "off" | "risky" | "all";
  /** Override catalog local reliability tier (`auto` = follow model-runtime catalog). */
  getModelReliabilityTierOverride?: () => "auto" | "fragile" | "capable" | undefined;
  skillService?: SkillService | null;
  maxContextMessages?: number;
  /** Dynamic recent-message limit for restoring history into new orchestrators. */
  getMaxContextMessages?: () => number | undefined;
  /** Dynamic max prompt budget after user context-window and safety-buffer settings. */
  getMaxPromptTokens?: () => number | undefined;
  /** Context window the serving stack actually loaded, when known. */
  getServedContextTokens?: (role?: ModelRole, modelId?: string) => number | undefined;
  /**
   * Refresh live model/context metadata (window, declared thinking levels) for the
   * selected role before assembly; a submit reads `getReasoningCapability` after it.
   */
  prepareServingModel?: PrepareServingModel;
  /** Max turns per agent run (always {@link DEFAULT_AGENT_MAX_TURNS} in the GUI). */
  getMaxTurns?: () => number;
  getCavemanLevel?: () => CavemanLevel;
  /** Live answer style + about-you (settings); fed to the `mokun/personalization` source. */
  getPersonalization?: () => PersonalizationSettings;
  /** The app's level, for `model` when given (`appThinkingModeForModel`). */
  getChatThinkingMode?: (model?: {
    modelId: string;
    provider?: string | undefined;
  }) => ChatThinkingMode;
  /** Live provider reasoning capability for the active model (LM Studio probe). */
  getReasoningCapability?: (modelId: string) => ReasoningCapability | undefined;
  /**
   * Standing MCP pins from settings (legacy). Session composer pins ride
   * `sendComposer.chatMcpServers` and `sessionComposerMcpPins` instead —
   * settings-disabled servers must never appear here as a way to bypass the pool.
   */
  getChatMcpServers?: () => string[];
  /**
   * Serving-stack facts for advisory evaluation (configured budget, discovered
   * context window, model profile). Omit to disable serving advisories.
   */
  getServingContext?: () => ServingContextInputs | undefined;
  getImagePolicy?: () => ImageBudgetPolicy;
  mcpTools?: Array<{
    name: string;
    serverId?: string;
    description?: string;
    parameters?: Record<string, unknown>;
    execute: (args: string) => Promise<string>;
    /** Read-only MCP tool (annotation or host declaration) — kept for explore sub-agents. */
    readOnly?: boolean;
  }>;
  /** Markdown slash commands (`.mokun/commands`, imported `.claude/commands`), read per submit. */
  loadCommandFiles?: () => readonly import("../command-files.js").CommandFile[];
  /** The user ran this slash command; absent in an incognito chat, which leaves nothing behind. */
  noteCommandUsed?: (id: string) => void;
  /** Render an MCP prompt the user ran as `/mcp__<server>__<prompt>` (bridge `renderPromptCommand`). */
  renderMcpPrompt?: (server: string, prompt: string, words: string[]) => Promise<string>;
  /** Persistent MCP tool always-allow list (skip permission dialog). */
  getMcpAllowedTools?: () => string[];
  /** Names of MCP tools that should always be included regardless of reranking. */
  pinnedMcpToolNames?: string[];
  mcpConfiguredServerNames?: string[];
  mcpConnectedServerNames?: string[];
  /** Settings-disabled MCP ids — subtracted from the activation pool and catalog. */
  mcpDisabledServerNames?: string[];
  /** Per-server deny list of raw tool names the user turned off in MCP settings. */
  mcpDisabledToolsByServer?: Record<string, string[]>;
  /** Servers that are down / circuit-open — excluded from the model inventory. */
  getMcpUnavailableServers?: () => string[];
  /** Configured servers that failed on their own (not waiting for the user) with their last connect error. */
  getMcpServerFailures?: () => Array<{ server: string; error: string }>;
  /**
   * The embedding model for the submit's contrastive views (run goal, act-class
   * overlay, web intent, deliverable routing — `orchestrator.embedTexts`) and
   * ambiguous MCP tool reranks. Absent, every such view stays off.
   */
  embedTextsForToolRerank?: (
    texts: string[],
    kind?: import("../../embeddings/embedding-provider.js").EmbeddingKind
  ) => Promise<number[][] | null>;
  /**
   * Side effects on Stop / cancel beyond the orchestrator abort + shell sweep
   * (e.g. disconnect MCP clients). Fire-and-forget; must not throw.
   */
  cancelSideEffects?: () => void;
  /** Tool-lane pixel ingestion (document page previews). */
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  /** Tool-lane resolution for workspace_read / browser-verify vision markers. */
  resolveAttachments?: (ids: string[]) => Promise<ImageAttachment[]>;
  /** User attachments: queue flush, resume re-admission. */
  attachments?: AttachmentPort;
  executeBuiltinTool: (toolCall: ProviderToolCall) => Promise<string>;
  /** Per-project code-mode hooks loaded from .mokun/hooks.json. */
  hookRunner?: ProjectHookRunner | null;
  /**
   * The dry run this chat is, if any (read per tool call): write- and
   * delete-class tools are answered with a simulated result instead of running
   * (`agent-runs/dry-run.ts`). Absent or undefined: the chat runs normally.
   */
  getDryRun?: () => import("../agent-runs/dry-run.js").DryRunSession | undefined;
  /**
   * Runtime→GUI question channel (`pendingUserInput`). Used to ask the user
   * before an active skill's hooks run; absent → unapproved skill hooks stay off.
   */
  parkUserInput?: ParkUserInput;
  /**
   * Add a catalog connector the user just approved from a `call_mcp_tool`
   * consent ask — the same global add + background attach (OAuth opens the
   * browser) as the Connectors tile. Absent → the model is told to ask the user.
   */
  connectMcpConnector?: (
    connector: import("../../mcp/connector-catalog.js").McpConnectorCatalogEntry
  ) => Promise<void>;
  /** Session working folder (chat Cowork). */
  getWorkingFolder?: () => string | null;
  /** Every folder a read tool may open without a question (grants + readable skill packages). */
  getReadRoots?: () => string[];
  /** The session grants a write may target without a question (write-access grants only). */
  getWriteRoots?: () => string[];
  /** The chat's session grants (prefixes, sandbox widenings) shared with its shell executor. */
  sessionShellGrants?: SessionShellGrants;
  /** The chat's own folder for the `mokun/chat-folder` source; null in code mode. */
  getChatFolder?: () => import("../context-epoch/sources/chat-folder.js").ChatFolderFacts | null;
  /**
   * Working-folder facts for the `mokun/folder` chat source (manifest +
   * index coverage). Null when no folder is attached.
   */
  getFolderFacts?: () => Promise<{
    root: string;
    manifest: import("../folder-manifest.js").FolderManifest;
    coverage: import("../context-epoch/sources/folder.js").FolderCoverage | null;
  } | null>;
}
