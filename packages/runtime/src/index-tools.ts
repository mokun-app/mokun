// ---------------------------------------------------------------------------
// Agent tools — filesystem, git, web search, sub-agent, ripgrep, fs-watcher
// ---------------------------------------------------------------------------
export {
  WorkspaceRead,
  type ReadResult,
  type ReadMode,
  type IndentationParams
} from "./tools/workspace/workspace-read.js";
export {
  WorkspaceWriteTools,
  ReadStateTracker,
  type EditFileResult,
  type WriteFileResult,
  type CreateFileResult,
  type AppendFileResult,
  type WorkspaceWriteOptions
} from "./tools/workspace/workspace-write.js";
export { rgSearch, rgGlob } from "./tools/ripgrep.js";
export { AnalysisKernelHost } from "./tools/run-analysis/run-analysis-kernel.js";
export {
  astGrepSearch,
  formatAstGrepMatches,
  inferAstGrepLanguage,
  type AstGrepMatch,
  type AstGrepSearchOptions,
  type AstGrepSearchResult
} from "./tools/ast-grep.js";
export {
  findScipSymbolSites,
  isScipIndexAvailable,
  scipIndexPath,
  scipIndexStatus,
  SCIP_INDEX_RELATIVE_PATH
} from "./scip/scip-index.js";
export { buildScipIndex, resolveScipIndexerEntry } from "./scip/scip-indexer.js";
export { resolveSymbolSites, type ResolvedSymbolSites } from "./navigation/resolve-symbol-sites.js";
export { createWorkspaceWatcher, type FsChangeEvent } from "./tools/fs-watcher.js";
export {
  workspaceChangeFeed,
  stopAllWorkspaceChangeFeeds,
  type WorkspaceChangeBatch
} from "./tools/workspace/workspace-change-feed.js";
export { expandHome } from "./workspace/workspace-path-resolve.js";
export { isWatchNoisePath, WATCH_NOISE_DIRECTORY_NAMES } from "./workspace/watch-noise-path.js";
export {
  getLoginShellEnv,
  resetLoginShellEnvCache,
  isLaunchdBaselinePath,
  mergePathValues,
  discoverUserToolPathPrefixes
} from "./platform/login-shell-env.js";
export {
  killProcessGroup,
  signalProcessGroup,
  trackProcessGroup
} from "./platform/process-group.js";
export { stopAllFileContextWatchers } from "./tools/file-context-watcher.js";
export {
  killAllShellTasks,
  killAllShellTasksForWorkspace
} from "./tools/shell/shell-task-manager.js";
export { endShellSessionWork } from "./tools/definitions/handlers/shell/shell-task-settle-notify.js";
export {
  disposeRuntimeProcessResources,
  WARM_BROWSER_DISPOSE_TIMEOUT_MS,
  type DisposeRuntimeProcessResourcesOptions
} from "./tools/process-resources.js";
export {
  WebSearch,
  type WebSearchOptions,
  type WebSearchResult,
  type SearchCallOptions,
  type SearchResult as WebSearchResultItem,
  createWebSearchToolDefinitions
} from "./tools/web/web-search.js";
export {
  splitShellCommandSegments,
  splitShellCommandDisplaySteps,
  segmentContainsNestedShellExecution,
  commandContainsNestedShellExecution,
  resolveShellCommandCwd,
  stripLeadingEnvAssignments
} from "./sandbox/shell/shell-command-segments.js";
export {
  suggestShellAllowRules,
  suggestShellCommandAllowPrefixes,
  type ShellAllowRuleSuggestion,
  type ShellAllowRuleKind
} from "./tools/shell/shell-allow-prefix-policy.js";
export {
  normalizeAllowedCommands,
  mergeAllowedCommands,
  loadGlobalAllowedCommands,
  saveGlobalAllowedCommands,
  resolveAllowedCommandsForSettingsUpdate,
  isShellCommandAllowed
} from "./tools/shell/shell-allowlist-policy.js";
export {
  buildShellSafetyWarning,
  classifyShellSafety,
  isPermanentlyAllowable,
  isShellSafetyFlagged,
  isShellSafetyPromptRequired,
  looksLikeSecretAssignment,
  type ShellSafetyLevel,
  type ShellSafetyScope,
  type ShellSafetyVerdict
} from "./tools/shell/shell-safety-policy.js";
export {
  applyShellSandboxSettings,
  isOsShellSandboxActive,
  prepareShellSandboxForWorkspace,
  protectSandboxLoopbackPort,
  protectSandboxLoopbackUrl,
  resolveSandboxSecretDenyPaths,
  type OsSandboxReadiness,
  type OsShellSandboxMode,
  type SandboxSecretDenyPaths,
  type ShellSandboxConfig
} from "./sandbox/index.js";
export { handleSynthesizeSkill } from "./tools/skill-synthesis.js";
export type {
  InstallSynthesizedSkill,
  SynthesizedSkillInstallResult
} from "./tools/skill-synthesis.js";
export {
  AgentOrchestrator,
  type OrchestratorStatus,
  type AgentOrchestratorConfig
} from "./agent/orchestrator/orchestrator.js";
export { createSubAgentToolDescriptors } from "./agent/spawn-sub-agent-tool.js";
export type {
  SubAgentModelChoice,
  SubAgentModelServing
} from "./agent/sub-agent/sub-agent-model-pick.js";
export { loadCommandFiles, type CommandFile } from "./agent/command-files.js";
export {
  loadAgentCatalog,
  loadSubAgentDefinitions,
  isValidAgentName,
  isWritableAgentSource,
  readAgentDefinition,
  type AgentCatalog,
  type AgentCatalogEntry,
  type AgentDefinitionDiagnostic,
  type SubAgentDefinition,
  type SubAgentDefinitionPaths,
  type SubAgentDefinitionSource
} from "./agent/sub-agent/agent-definitions.js";
export {
  AgentDefinitionWriteError,
  deleteAgentDefinition,
  findAgentDefinitionFile,
  inlineAgentEntry,
  moveAgentDefinition,
  saveAgentDefinition,
  type AgentDefinitionInput,
  type AgentWritePaths
} from "./agent/sub-agent/agent-definition-writer.js";
export type {
  AgentModelRef,
  AgentNotify,
  AgentTrigger,
  FolderTrigger,
  ScheduleTrigger
} from "./agent/sub-agent/agent-definition-fields.js";
export {
  createSubAgent,
  createSubAgentSession,
  runSubAgentSession,
  getStaticSubAgentPrompt,
  getDynamicSubAgentContext,
  type SubAgentConfig,
  type SubAgentState,
  type SubAgentType,
  type ModelSelectionResult,
  type ToolDescriptor,
  type SubAgentEventHandler
} from "./agent/sub-agent.js";
export {
  MemoryContextInjector,
  type MemoryInjectionConfig,
  type MemoryInjectionResult,
  type MemoryProjectScope
} from "./memory/memory-context-injector.js";
export {
  normalizeMemoryLinkIds,
  selectMemoriesPreferringPrimary,
  isForeignMemoryWorkspace,
  MAX_MEMORY_LINKS
} from "./memory/memory-link-scope.js";
export { LEGACY_UNSCOPED_WORKSPACE_HASH } from "./memory/workspace-scope.js";
export {
  CHAT_TOOL_GROUP_ORDER,
  CHAT_TOOL_GROUP_LABELS,
  buildChatToolCatalog,
  type ChatToolCatalogGroup
} from "./tools/chat-tool-profiles.js";
export type { ForkServing } from "./agent/warm-side-call-run.js";
export { MemoryConsolidator } from "./memory/memory-consolidator.js";
export { runSessionTitleFork, sessionTitlePending } from "./agent/session/session-title-fork.js";
export {
  pendingRequestTitles,
  runRequestTitleFork
} from "./agent/session/session-request-titles.js";
export {
  MEMORY_NEAR_DUPLICATE_SIMILARITY,
  MEMORY_RELATED_SIMILARITY
} from "./memory/memory-embedding-service.js";
export { IdlePromptForkGate } from "./agent/orchestrator/idle-prompt-fork.js";
export { endpointBusyInOtherProcess } from "./models/kv-slot-endpoint-presence.js";

export {
  AgentStore,
  type AgentState,
  type StoreMessage,
  type StoreAttachment,
  type MessageCitation,
  type SessionMessageOrigin,
  type SubAgentInfo
} from "./agent/store/agent-store.js";
export {
  APP_SCOPED_STATE_KEYS,
  appScopedState,
  withSessionThinkingState,
  type AppScopedState
} from "./agent/store/agent-store-session-reducers.js";
export { extractWebCitations } from "./agent/presentation/formatters/citations.js";
export { setSessionOrigin, markSessionOpened } from "./sessions/session-run-origin-store.js";
export type { SessionRunOrigin, SessionRunTrigger } from "./sessions/session-run-origin.js";
export { SessionSearchService, type SessionSearchHit } from "./sessions/session-search.js";
export {
  GlobalSearchService,
  type GlobalSearchParams,
  type GlobalSearchResult
} from "./agent/global-search.js";
export { AgentController, type AgentControllerDeps } from "./agent/controller/agent-controller.js";
export { DocSyncController, type DocSyncControllerState } from "./docsync/docsync-controller.js";
export { handleSlashCommand } from "./agent/composer/slash-handlers.js";
export { sessionDbPathFor } from "./sessions/session-db.js";
export { surfaceStorageEvents } from "./agent/storage-notices.js";
export {
  getCavemanSystemPrompt,
  type CavemanLevel,
  type AppearanceThemeId,
  type AppSettings,
  saveSession,
  loadSession,
  loadRestoredSessionMessagePage,
  loadRestoredSessionMessages,
  readSession,
  listSessions,
  getSessionsDir,
  renameSession,
  fileSession,
  deleteSession,
  deleteSessionsForWorkspace,
  sessionStoredExists,
  sessionStoredUpdatedAt,
  onSessionRecordUpdated,
  updateSessionRecord,
  canonicalizeSessionWorkspace,
  type SessionRecordUpdate,
  type SessionData,
  type SessionMeta,
  defaultSettings,
  DEFAULT_AGENT_MAX_TURNS,
  normalizeAppearanceThemeId,
  type ToonOutput,
  type ToonDelimiter
} from "./agent/theme.js";
export {
  PERSONALIZATION_TEXT_MAX_CHARS,
  normalizePersonalization,
  personalizationOf
} from "./settings/personalization.js";
export {
  EMPTY_SESSION_PINS,
  normalizeSessionPins,
  type SessionComposerPins
} from "./sessions/session-pins.js";
export {
  exportSessionTranscript,
  exportSessionJson,
  normalizeExportFormat,
  type SessionExportFormat,
  type SessionExportResult,
  type SessionJsonExportInput
} from "./sessions/session-export.js";
export { sliceMessagesThroughUserMessage } from "./sessions/session-fork.js";
export {
  adoptPeerMainModelPick,
  defaultMainModelPick,
  defaultProviderId,
  hasSelectedProvider,
  resolvePickProvider,
  resolveSessionMainModelPick,
  type MainModelPick
} from "./models/role-provider-policy.js";
export { RoleGatewayRegistry, forwardingGateway } from "./provider/role-gateway-registry.js";
export { buildResetSettings } from "./settings/settings-reset.js";
export { formatToolLabel } from "./agent/presentation/formatters/tool-labels.js";
export { formatToolResult } from "./agent/presentation/formatters/tool-results.js";
export {
  formatToon,
  formatToonTable,
  padToonRows,
  parseToonTables,
  type ToonTable
} from "./agent/presentation/formatters/toon-formatters.js";
export {
  createWebContentDigester,
  createResearchPlanner,
  looksLikeContaminatedWebDigest,
  type WebContentDigester
} from "./tools/definitions/handlers/web-digest.js";
export {
  webFetchErrorPage,
  webFetchPageFromContent,
  prependWebFetchRedirectNotice,
  formatWebFetchRedirectNotice,
  type WebFetchPageResult
} from "./tools/web/web-fetch-result.js";
export { pageFavicon } from "./tools/web/web-page-favicon.js";
export {
  buildWarmSideCall,
  looksLikeInBandToolCall,
  type WarmTurnSurface,
  type WarmSideCall
} from "./agent/side-call/warm-side-call.js";
export { htmlToMarkdown, extractTitle } from "./utils/html-to-markdown.js";
export { formatTodoListForPrompt, type TodoItem } from "./tools/todo.js";
export {
  restoreSessionMessages,
  restoreTodosFromSession,
  parseTodosFromRaw
} from "./sessions/session-restore.js";
export {
  createSessionWorktree,
  resolveSessionEffectiveWorkspace,
  resolveSessionRepoRoot,
  type SessionWorktreeBinding
} from "./tools/session-worktree.js";
export {
  discardSessionWorktree,
  unbindSessionWorktree,
  type DiscardSessionWorktreeFailureCode,
  type DiscardSessionWorktreeOutcome
} from "./sessions/session-worktree-discard.js";
export {
  registerActiveSessionWriteScope,
  unregisterActiveSessionWriteScope
} from "./tools/workspace-write/session-write-conflict.js";
export { removeSessionScratch } from "./sessions/session-scratch.js";
export {
  migrateTurnPresentations,
  type TurnPresentationMigrateResult
} from "./agent/presentation/turn-presentation-migrate.js";
export { toProviderHistoryMessages } from "./agent/history-utils.js";
export {
  refreshWorkspaceSummaryFn,
  releaseWorkspaceReadState
} from "./tools/definitions/workspace-tools.js";
export { executeBuiltinTool } from "./tools/definitions/handlers/builtin-tool-executor.js";
export {
  TOOL_EFFECTS,
  extractWritePathsFromArgs,
  toolWritesFiles,
  FILE_WRITE_TOOLS,
  type ToolEffectSpec
} from "./tools/tool-effects.js";
export {
  type AirlockMode,
  type FidelityReport,
  type ToolOutcome,
  type ToolOutcomePresentation,
  type AirlockInputReport,
  type AirlockExecutionResult
} from "./agent/airlock/types.js";
export {
  AIRLOCK_CONVERTED_TOOLS,
  resolveToolAirlockMode
} from "./agent/airlock/converted-tools.js";
export {
  TurnStateMachine,
  type TurnPhase,
  type TurnTransition
} from "./agent/orchestrator/turn-state-machine.js";
export {
  RecoveryEngine,
  type RecoveryEvent,
  type RecoveryKind,
  type RecoveryScope
} from "./agent/orchestrator/recovery/recovery-engine.js";
export { HarnessPolicyEngine } from "./agent/policy/policy-engine.js";
export { DEFAULT_GUARD_REGISTRY, getGuardDefinition } from "./agent/policy/guard-registry.js";
export type {
  GuardTier,
  GuardVerdict,
  GuardDefinition,
  GuardDecision,
  GuardIncident,
  GuardRemedy,
  PermissionRequest
} from "./agent/policy/types.js";
export {
  EvidenceLedger,
  hashEvidenceSubjects,
  hashEvidenceValue
} from "./agent/evidence/evidence-ledger.js";
export { RequirementStore } from "./agent/evidence/requirement-store.js";
export {
  activeWorkplanEpoch,
  ensureWorkplanForSubmit,
  formatWorkplanPrompt,
  loadWorkplan,
  removeSessionTaskState,
  saveWorkplan,
  upsertWorkplanEpoch
} from "./agent/workplan/index.js";
export { applyToolCallTransition, projectToolCallTransitions } from "./agent/tool-call-record.js";
export type {
  ToolCallRecord,
  ToolCallStatus,
  ToolCallTransition
} from "./agent/tool-call-record.js";
export {
  applyPolicyDecisionToObservability,
  applyRecoveryToObservability,
  applyToolOutcomeToObservability,
  bumpEvidenceRecord,
  emptyHarnessObservability
} from "./agent/harness-observability.js";
export type {
  HarnessObservabilitySnapshot,
  HarnessObservabilityUpdate
} from "./agent/harness-observability.js";
export type {
  Workplan,
  WorkplanEpoch,
  WorkplanLayoutIntent,
  WorkplanStep
} from "./agent/workplan/index.js";
export { WorkspaceEvidenceStore } from "./agent/evidence/workspace-evidence-store.js";
export {
  hasFreshVerificationPass,
  recordVerificationEvidence,
  requirementForVerification,
  verificationCheckSpec
} from "./agent/evidence/verification-evidence.js";
export type {
  CheckSpec,
  EvidenceIdentity,
  EvidenceOutcome,
  EvidenceRecord,
  Requirement
} from "./agent/evidence/types.js";
export {
  REPLAY_TRACE_VERSION,
  INCIDENT_FIXTURE_VERSION,
  type ReplayTraceEventV1,
  type ReplayTraceHeaderV1,
  type ReplayToolCallEventV1,
  type ReplayToolResultEventV1,
  type ReplayPolicyEventV1,
  type ReplayToolMode,
  type IncidentFixtureV1,
  type ReplayCallResult,
  type ReplayReport
} from "./agent/trace/types.js";
export { ReplayRedactor } from "./utils/redaction.js";
export {
  ReplayTraceRecorder,
  hashReplayValue,
  type ReplayTraceSink
} from "./agent/trace/trace-recorder.js";
export { attachOtelTraceSink } from "./replay/otel/otel-attach.js";
export { loadReplayTrace } from "./replay/trace-loader.js";
export {
  aggregateSubmitTelemetry,
  meanTelemetry,
  medianTelemetry,
  type SubmitTelemetrySummary,
  type GuardFireCount,
  type RecoveryEventCount,
  type RecoveryBreakdownCount
} from "./agent/trace/submit-telemetry.js";
export {
  readSubmitTelemetryFromTrace,
  aggregateSubmitTelemetryFromLogLines,
  PARITY_JQ_RECIPES,
  PARITY_SQLITE_TRACE_SCHEMA
} from "./replay/submit-telemetry-queries.js";
export {
  formatDesignMomentReport,
  readDesignMomentEvents,
  summarizeDesignMoments
} from "./replay/design-moment-report.js";
export { classifyReplayTool } from "./agent/trace/tool-mode.js";
export { validateIncidentFixture } from "./replay/fixture-validator.js";
export { runToolArgsReplay } from "./replay/replay-runner.js";
export {
  ScriptedProviderGateway,
  runTranscriptReplay,
  type ScriptedTurn,
  type TranscriptReplayOptions,
  type TranscriptReplayResult
} from "./replay/transcript-replay.js";
export {
  CHATS_DIR,
  CHAT_LIBRARY_DIR,
  CHAT_PROJECT_MANIFEST,
  CHAT_ARTIFACTS_DIR,
  CHAT_SESSION_AREAS,
  artifactsRootOf,
  chatDeliverableScope,
  chatProjectDocumentsRoot,
  chatProjectLibraryRoot,
  chatSessionRoot,
  ensureChatSessionRoot,
  type ChatDeliverableScope
} from "./workspace/chat-session-layout.js";
export {
  listChatFiles,
  listProjectArtifacts,
  resolveChatFileRef,
  type ChatFileArea,
  type ChatFileEntry,
  type ChatFileRef,
  type ChatFilesListing,
  type ProjectArtifactEntry,
  type ProjectArtifactsListing
} from "./chat/chat-files.js";
export {
  companionListRow,
  projectRowFields,
  type SessionProjectClass
} from "./chat/session-list-rows.js";
export { removeChatLibraryEntry } from "./chat/library-remove.js";
export { addProjectContextFile } from "./chat/project-context-files.js";
export {
  MAX_PROJECT_DOCUMENTS,
  MAX_PROJECT_DOCUMENT_BYTES,
  libraryFileSegments,
  resolveLibraryDocument,
  setFileInContext,
  type ProjectDocumentRow
} from "./chat/project-documents.js";
export { keepChatArtifact, type KeepResult } from "./chat/chat-keep.js";
export { dropKeptMoves, listKeptFiles, readKeptMoves } from "./workspace/chat-kept.js";
export {
  isChatReservedWritePath,
  mapPathToWorkingFolder,
  resolveChatDeliverableWritePath,
  shouldRedirectChatDeliverablePath,
  suggestChatArtifactPath,
  type ChatDeliverablePathPolicyOptions,
  type ChatDeliverablePathRedirect
} from "./workspace/chat-deliverable-path-policy.js";
export {
  buildWorkspaceGrants,
  makeWorkspaceGrant,
  mergeGrantKnowledgeSources,
  normalizeWorkspaceGrants,
  primaryWriteGrantPath,
  resolveGrantedReadRoots,
  resolveWorkspaceGrants,
  resolveWriteSandboxRoots,
  WORKSPACE_GRANT_ORIGINS,
  type InContextFile,
  type WorkspaceGrant,
  type WorkspaceGrantAccess,
  type WorkspaceGrantOrigin
} from "./tools/sandbox-roots.js";
export { sessionGrantPaths, sessionWorkingFolder } from "./sessions/session-grants.js";
export { listStoredSessionFolders } from "./sessions/session-list-store.js";
export { configureDocumentArtifactDiskCache } from "./tools/document/artifact-cache.js";
export {
  planFolderTranscription,
  setMediaTranscription,
  type FolderTranscriptionPlan
} from "./tools/document/media-transcription.js";
export { buildFolderManifest, type FolderManifest } from "./agent/folder-manifest.js";
export {
  isInsideWorkingFolder,
  normalizeWorkingFolderPath,
  validateWorkingFolderGrant,
  type WorkingFolderGrantError,
  type WorkingFolderGrantResult
} from "./workspace/chat-working-folder-policy.js";
export {
  applyChatSurfaceToolOverlays,
  applyChatSurfaceControllerOverlays
} from "./tools/chat-surface-tool-overlays.js";
export {
  assertValidSessionId,
  isValidSessionId,
  resolveSessionEventsPath,
  resolveSessionFilePath
} from "./workspace/session-id.js";
export { BrowserPaneHost, type BrowserPaneState } from "./tools/browser-pane/browser-pane-host.js";
export { chromeEngineOptionsFor } from "./tools/browser-pane/chrome-extension/extension-engine.js";
export { sharedExtensionProbe } from "./tools/browser-pane/chrome-extension/extension-probe.js";
export { browserPaneDownloadFolder } from "./tools/browser-pane/browser-pane-downloads.js";
export { resolveBrowserSearchTemplate } from "./tools/browser-pane/browser-pane-search-engines.js";
export {
  BrowserPaneCookieJar,
  browserPaneCookieJarPath
} from "./tools/browser-pane/browser-pane-cookie-jar.js";
export { BrowserPaneBaselines } from "./tools/browser-pane/browser-pane-baselines.js";
export { captureBaselinesOnFirstWrite } from "./tools/browser-pane/browser-pane-baseline-trigger.js";
export { createRecentPagesStore } from "./tools/browser-pane/browser-pane-recent-pages.js";
export { devServerOriginsOfSession } from "./tools/browser-pane/browser-pane-dev-origins.js";
export { ownedResourcesOfSession } from "./tools/approval/session-owned-resources.js";
export { sessionScratchRel } from "./sessions/session-scratch.js";
export {
  GitStripMonitor,
  readGitStripLocal,
  type GitStripSnapshot
} from "./ipc/workspace-git-strip.js";
export { buildModelChoices, type ModelChoice } from "./models/model-choices.js";
export {
  buildConnectedProviders,
  pauseOf,
  providerCredential,
  providerLabelOf,
  reconcileProviderOrder,
  configuredProviders,
  type ConnectedProviderRow,
  type CredentialEvidence,
  type ModelChoicePause,
  type PlanCredential
} from "./settings/connected-providers.js";
export { liveModelCorrection, modelChoiceSuccessor } from "./models/live-model-invariant.js";
export { removeProviderFromSettings } from "./settings/remove-provider.js";
export {
  modelChoiceFactsResolver,
  type ModelChoiceEvidence,
  type ModelChoiceFacts
} from "./models/model-choice-facts.js";
