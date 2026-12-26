// ---------------------------------------------------------------------------
// Agent sub-package — runtime core (events, streaming, middleware)
// ---------------------------------------------------------------------------
export {
  AgentEventEmitter,
  StreamAccumulator,
  ToolRegistry,
  composeMiddlewares
} from "./agent/index.js";
export type {
  AgentEvent,
  AgentEventHandler,
  AgentStatus,
  AgentEventType,
  AnyAgentEvent,
  ChildAddedAgentEvent,
  ContentAgentEvent,
  EventSubscription,
  OrchestratorId,
  RegisteredTool,
  StatusAgentEvent,
  StreamTelemetryAgentEvent,
  ToolCallAgentEvent,
  ToolResultAgentEvent,
  TurnDiscardedAgentEvent,
  TurnStartedAgentEvent,
  TurnEndedAgentEvent,
  ToolMiddleware,
  ToolRunner
} from "./agent/index.js";

export type { StreamingTelemetryCallbacks } from "./provider/openai-compatible-gateway.js";
export {
  createPermissionMiddleware,
  type PermissionController
} from "./agent/permission/permission-middleware.js";
export {
  createSessionShellGrants,
  type SessionShellGrants,
  type SessionShellGrantsState
} from "./permissions/session-shell-grants.js";
export {
  loadProjectSandboxGrants,
  saveProjectSandboxGrants
} from "./permissions/project-sandbox-grants.js";
export {
  normalizePermissionResolution,
  formatPermissionRejection,
  type PermissionResolution,
  type PermissionRejectCode
} from "./permissions/permission-resolution.js";
export { browserApprovalPageOf } from "./agent/presentation/formatters/tool-labels-browser-approval.js";
export { buildNonCommandPermissionReason } from "./agent/permission/permission-ask-subject.js";
export {
  AUTO_APPROVE_SHELL_CONTROL_TOOLS,
  resolvePermissionAskPreflight,
  type PermissionAskPreflight,
  type PermissionAskPreflightInput,
  type PermissionAskHostContext,
  type PermissionAskPrompt
} from "./agent/permission/permission-ask-policy.js";
export {
  enqueuePermissionAsk,
  completePermissionAsk,
  cancelAllPermissionAsks,
  pendingPermissionQueueDepth,
  type PermissionAskEnqueueSlot,
  type ParkedPermissionAsk
} from "./agent/permission/permission-ask-queue.js";
export {
  parkUserInputAsk,
  completeUserInputAsk,
  cancelAllUserInputAsks,
  pendingUserInputQueueDepth,
  type ParkedUserInput,
  type UserInputAskRequest
} from "./agent/user-input-ask-queue.js";
export {
  DEFAULT_PROJECT_HOOKS_JSON,
  ProjectHookRunner,
  describeProjectHooks,
  getProjectHooksPath,
  loadProjectHooks,
  saveTrustedProjectHooksJson,
  trustImportedHooks,
  type MokunHookEvent,
  type MokunProjectHooksConfig,
  type ProjectHooksPayload
} from "./agent/hooks/project-hooks.js";
export {
  type ProjectHooksTrustState,
  type ProjectHooksTrustStatus
} from "./hooks/project-hooks-trust.js";
export {
  listSkillHookApprovals,
  revokeSkillHookApproval,
  type SkillHookApproval
} from "./skills/skill-hook-consent.js";

export {
  ModelDiscoveryService,
  type CatalogRefreshOutcome
} from "./models/model-discovery-service.js";
export {
  listingDecidesAvailability,
  unavailableEnabledModels,
  type ProviderModelRef
} from "./models/model-availability.js";
export { CapabilityRegistry, type CapabilityProbeRunner } from "./models/capability-registry.js";
export {
  resolveModelRuntimeProfile,
  resolveServingModelRuntimeProfile,
  deriveModelAdaptivity,
  reliabilityTierFromProfile,
  resolveEffectiveReliabilityTier,
  shouldEnableThinkingForModel,
  resolveMaxContextMessages,
  LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES,
  HOSTED_MIN_CONTEXT_MESSAGES,
  type ModelRuntimeProfile,
  type ModelAdaptivity,
  type ModelReliabilityTier,
  type NormalizationAggressiveness,
  type SteeringVerbosity,
  type VerificationEagerness,
  type ResultRendering,
  type AnswerChannelDiscipline,
  type ReasoningRequestMode
} from "./models/model-runtime-profile.js";
export {
  cachedModelsDevModel,
  getModelsDevModel,
  modelsDevNeedsPriming,
  parseModelsDevCatalog,
  primeModelsDevModel,
  resetModelsDevCatalogCache,
  type ModelsDevCapabilities,
  type ModelsDevCatalogOptions,
  type ModelsDevLimits,
  type ModelsDevModalities,
  type ModelsDevModel
} from "./models/models-dev-catalog.js";
export {
  parseLlamaCppServingProps,
  parseLmStudioServingModels,
  parseOllamaServingShow,
  parseOpenAIModelServingCatalog,
  type ServingConfidence,
  type ServingDiscoverySource,
  type ServingEvidence,
  type ServingFingerprintEvidence,
  type ServingModelDescriptor
} from "./models/serving-model-discovery.js";
export { isSelfHostedProviderUrl } from "./models/provider-url-utils.js";
export {
  capabilityIdentityFromDescriptor,
  getObservedServedModel,
  getServingModelDescriptor,
  recordObservedServedModel,
  recordServingModelDescriptor,
  resetServingModelDescriptors,
  servingModelIdentityHints
} from "./models/serving-model-registry.js";
export { resolveChatToolSurface } from "./tools/chat-tool-surface.js";
export {
  resolveLiveProviderContext,
  resolveLiveServingClass,
  resolveServingClass
} from "./models/serving-class.js";
export type { ServingClass } from "./contracts/task-shape.js";
export {
  normalizeChatThinkingModeForModel,
  resolveChatThinkingCapabilities,
  type ChatThinkingCapabilities,
  type ThinkingLevel
} from "./models/chat-thinking-capabilities.js";
export { appThinkingModeForModel } from "./agent/thinking-mode-config.js";
export {
  resolveThinkingVariants,
  resolveThinkingWireFromLevel,
  type ThinkingVariants
} from "./models/thinking-variants.js";
export {
  fetchLmStudioReasoningCapabilities,
  type ReasoningCapability
} from "./models/lmstudio-reasoning-capabilities.js";
export { ReasoningCapabilityCache } from "./models/reasoning-capability-cache.js";
export { ModelSelectionStore } from "./models/model-selection-store.js";
export {
  KvCacheReuseTracker,
  ServingAdvisoryReporter,
  evaluateServingSnapshot,
  type ServingAdvisory,
  type ServingSnapshot
} from "./diagnostics/serving-advisor.js";
export { getLearnedProviderContextLimit } from "./agent/turn/history/prompt-compaction-policy.js";
export { ContextWindowCache } from "./models/context-window-cache.js";
export {
  DEFAULT_MAX_CONTEXT_TOKENS,
  applyDiscoveredContextCeiling,
  fetchContextWindow,
  isServedContextWindow,
  parseProviderModelContextWindow,
  type DiscoveredContextWindow
} from "./models/context-window-discovery.js";
export type { ProbeHeaders } from "./models/serving-metadata-probe.js";
export {
  resolveContextWindow,
  promptWindowTokens,
  contextWindowResolveOptions,
  type ContextWindowSource,
  type ResolveContextWindowOptions,
  type ResolvedContextWindow
} from "./models/context-window-resolve.js";
export {
  getContinuationReplayOutcome,
  resolveProviderSupport,
  type ProviderSupport,
  type ProviderSupportLevel
} from "./provider/wire-support-evidence.js";
export {
  canRemediateStrictLeadingSystem,
  getLearnedSystemPlacement,
  isStrictLeadingSystemRejection,
  recordLearnedSystemPlacement,
  resetLearnedSystemPlacement,
  resolveEffectiveSystemPlacement
} from "./models/system-placement-capability.js";
export {
  canRemediateImageInputUnsupported,
  isImageInputUnsupportedRejection,
  isVisionServingUnavailable,
  recordLearnedVisionServingUnavailable,
  resetLearnedVisionServingUnavailable,
  resolveEffectiveVisionSupport,
  stripImageUrlContentBlocks
} from "./models/vision-serving-capability.js";
export { configureConfigDirStores } from "./config-dir-stores.js";
export {
  configureTokenCalibrationStore,
  flushTokenCalibration,
  getCharsPerToken,
  getTokenEstimateCalibration
} from "./models/token-calibration.js";
export {
  type FeatureGateResult,
  type ModelCapability,
  type ModelCatalog,
  type ModelRole,
  type PrepareServingModel,
  type PersistedModelSelection
} from "./models/types.js";
export {
  readAndValidateMcpFile,
  assertSupportedMcpTransport,
  MCP_SSE_UNSUPPORTED
} from "./mcp/validator.js";
export { readMcpConfigDocument, type NormalizedMcpServer } from "./mcp/mcp-config-normalize.js";
export { parsePastedMcpText } from "./mcp/mcp-paste-text.js";
export {
  installMcpBundle,
  mcpBundlesRoot,
  previewMcpBundle,
  removeMcpBundleDir,
  type McpbInstallResult,
  type McpbPreview
} from "./mcp/mcpb-install.js";
export {
  DEFAULT_IMAGE_BUDGET_POLICY,
  type ImageAttachment,
  type ImageBudgetEvaluation,
  type ImageBudgetPolicy,
  type ImageValidationIssue,
  type PreparedMultimodalMessage,
  type VisionGateResult
} from "./image/types.js";
export { IpcServer, type IpcServerDeps } from "./ipc/ipc-server.js";
export {
  STATE_FRAME_HIGH_WATER_BYTES,
  STATE_FRAME_RESYNC_LOW_WATER_BYTES,
  STATE_FRAME_RESYNC_POLL_MS,
  STATE_FRAME_STUCK_EVICT_MS
} from "./ipc/state-frame-backpressure.js";
export type { IpcSwitchScope, IpcSwitchesWire } from "./contracts/switch-wire.js";
export type { CompanionAccess, CompanionDevice } from "./ipc/companion-access.js";
export {
  companionSettingsFile,
  createCompanionAccess,
  followAllowCodeChats
} from "./ipc/companion-registry.js";
export { admitSendOnce } from "./ipc/processors/generation-send.js";
export type { SessionScopedIpcDeps } from "./ipc/ipc-server-deps.js";
export type {
  DiscardSessionWorktreeCode,
  DiscardSessionWorktreeResult,
  SessionListParams
} from "./ipc/protocol/sessions.js";
export type {
  AgentDiagnosticWire,
  AgentGrantLabelWire,
  AgentGrantSuggestionWire,
  AgentInboxFilter,
  AgentInboxRunWire,
  AgentNextRunWire,
  AgentPendingWire,
  AgentStatusEntryWire,
  AgentTriggerDiagnosticWire,
  AgentRunWire,
  AgentSummaryWire,
  AgentsHost,
  AgentsStatusWire,
  AgentWaitingWire,
  AgentWouldDoWire,
  AgentHomeParam,
  AgentHomeRefusal,
  AgentWriteScope,
  ScheduledWorkspaceWire,
  ScheduledWorkspacePlanWire,
  AgentsTrayWire
} from "./agent/agent-runs/agents-wire.js";
export {
  AGENT_RUN_RETENTION,
  decideRunStart,
  isListedInChatList,
  isProblemRun,
  isTerminalStatus,
  isUnreadRun,
  pickRunsToArchive,
  SKIP_REASON_PAUSED,
  type AgentRunRecord,
  agentRunUntrustedInput,
  type AgentRunStartKind,
  type AgentRunStatus,
  type RunStartDecision
} from "./agent/agent-runs/run-policy.js";
export type { SubmitUntrustedInput } from "./agent/provenance/untrusted-content-ledger.js";
export { registerProvenanceEmbeddingProvider } from "./agent/provenance/provenance-embedding-provider.js";
export {
  agentConfigKey,
  blockedReason,
  evaluatePreflight,
  mcpServersOf,
  type PreflightFacts,
  type PreflightProblem
} from "./agent/agent-runs/preflight.js";
export { chatAgentSeedOf, type ChatAgentSeed } from "./agent/agent-runs/chat-seed.js";
export {
  listAgentTemplates,
  type AgentTemplateCategory,
  type AgentTemplateSetup,
  type AgentTemplateWire
} from "./agent/agent-runs/agent-templates.js";
export { runAgentScript, type ScriptRunResult } from "./agent/agent-runs/script-run.js";
export { scriptCoveredByGrants } from "./agent/agent-runs/script-grant.js";
export { writeAgentRunToLibrary } from "./chat/agent-run-library.js";
export { addFileToProjectLibrary, type LibraryAddResult } from "./chat/library-add.js";
export { checkModelReachable } from "./provider/model-reachability.js";
export { grantLabel, grantLabels, toolNameLabel } from "./agent/agent-runs/grant-label.js";
export {
  effectiveNotifyMode,
  finalAnswerOf,
  isNothingNewAnswer,
  NOTHING_NEW_TOKEN,
  QUIET_RUN_INSTRUCTION,
  type NotifyMode
} from "./agent/sub-agent/quiet-run.js";
export { workflowRunInstruction } from "./agent/agent-runs/workflow-step.js";
export {
  missedOccurrence,
  nextOccurrence,
  scheduleTriggerKey,
  slotIsFresh
} from "./agent/sub-agent/schedule.js";
export {
  dueStep,
  expiredSlotReason,
  fileIsStable,
  FILE_STABLE_MS,
  retryDelayMs,
  type DueStep,
  type LookedSignature,
  type StartAnswer
} from "./agent/agent-runs/due-policy.js";
export { validTimeZone } from "./agent/sub-agent/schedule-clock.js";
export {
  HOST_TIME_ZONE_HEADER,
  hostTimeZone,
  noteHostTimeZone,
  onHostTimeZoneChange
} from "./agent/agent-runs/host-time-zone.js";
export { folderTriggerMatcher } from "./agent/agent-runs/folder-pattern.js";
export {
  activityStatusOf,
  chatStatus,
  projectSessionActivity,
  sessionActivityKey,
  sessionActivityOf,
  type ActivityStatus,
  type ChatStatus,
  type SessionActivity
} from "./agent/session/session-activity.js";
export { normalizeComposerQueueItem } from "./agent/composer-queue.js";
export {
  MAX_SESSION_MESSAGE_HOPS,
  listSessionPeers,
  renderSessionMessage,
  sendSessionMessage,
  sessionMessageHop,
  type SessionMessageEndpoint,
  type SessionMessagingHost,
  type SessionPeer,
  type SessionWrites
} from "./agent/session/session-messages.js";
export { sessionMessaging } from "./agent/session/session-messaging-port.js";
export { projectChatHistory } from "./sessions/project-chat-history.js";
export { userAuthoredText, wrapOutsideContent } from "./agent/provenance/user-authored-text.js";
export {
  TurnFidelityPlane,
  projectMessagesLightUncached,
  findTurnInMessages,
  findTurnInSession,
  findMessageReasoningInMessages,
  findMessageReasoningInSession,
  MAX_STEP_ARGS_PREVIEW_CHARS,
  MAX_STEP_REASONING_PREVIEW_CHARS,
  MAX_MESSAGE_REASONING_WIRE_CHARS,
  MAX_PRESENTATION_ARGS_PREVIEW_CHARS,
  MAX_TOOL_TEXT_WIRE_CHARS,
  type HeavyTurnDetails,
  type HeavyMessageDetails
} from "./ipc/turn-fidelity-plane.js";
export {
  diffMessagesDelta,
  diffMessagesDeltaDetailed,
  applyMessagesDelta,
  MAX_MESSAGE_DELTA_UPSERTS,
  type MessagesDelta,
  type MessagesDeltaRefuseReason
} from "./ipc/messages-delta.js";
export {
  diffLiveTurnPresentation,
  applyLiveTurnDelta,
  MAX_LIVE_TURN_STEP_UPSERTS,
  type LiveTurnDelta
} from "./ipc/live-turn-delta.js";
export {
  liveReasoningRailPreview,
  diffStreamingReasoningWire,
  MAX_LIVE_REASONING_RAIL_CHARS,
  type StreamingReasoningWireDiff
} from "./agent/live-reasoning-rail.js";
export {
  applyTranscriptViewport,
  selectOlderMessagePage,
  WIRE_MESSAGE_VIEWPORT,
  WIRE_OLDER_MESSAGES_PAGE
} from "./ipc/transcript-viewport.js";
export { projectToolCallRecordsLight } from "./ipc/tool-call-records-wire.js";
export {
  loadWorkspaceGitChanges,
  discardWorkspaceGitFile,
  discardWorkspaceGitHunk,
  type WorkspaceDiffFile
} from "./ipc/workspace-git-inspector.js";
export { ImageBudgetManager } from "./image/image-budget-manager.js";
export {
  ImageIngestionService,
  type ImageIngestionOptions
} from "./image/image-ingestion-service.js";
export { gateVisionModel } from "./image/vision-gating.js";
export { buildMultimodalPayload, normalizeAttachPath } from "./image/image-payload-builder.js";
export { detectTechStack } from "./docsync/stack-detector.js";
export { getDocSourcesForTech, listAllDocSources } from "./docsync/source-registry.js";
export { HttpDocFetcher, type DocFetcher } from "./docsync/doc-fetcher.js";
export { DocsIndexStore } from "./docsync/docs-index-store.js";
export { DocSnapshotStore, type DocSnapshotStoreOptions } from "./docsync/snapshot-store.js";
export { DocSyncService, type DocSyncServiceOptions } from "./docsync/docsync-service.js";
export {
  compareVersions,
  nearestCompatibleVersion,
  normalizeVersion
} from "./docsync/version-utils.js";
export {
  type DocRegistryEntry,
  type DocRegistryLock,
  type DocSnapshotMetadata,
  type DocSource,
  type DocSyncStatus,
  type DocSyncStatusItem,
  type FetchedDocPage,
  type TechVersion
} from "./docsync/types.js";
export {
  buildRepoContextMap,
  shouldBuildRepoContextMap,
  formatRepoContextMapPrompt
} from "./agent/repo-context-map/index.js";
export type { RepoContextMapInput, RepoContextMapResult } from "./agent/repo-context-map/index.js";
