// ---------------------------------------------------------------------------
// Agent tools: filesystem, search, shell, web, browser pane, grants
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
export { DebugSessionHost } from "./debugger/debug-session-host.js";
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
  anyShellTaskRunning,
  killAllShellTasks,
  killAllShellTasksForWorkspace
} from "./tools/shell/shell-task-registry.js";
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
export { suggestShellCommandAllowPrefixes } from "./tools/shell/shell-allow-prefix-policy.js";
export {
  normalizeAllowedCommands,
  mergeAllowedCommands,
  resolveAllowedCommandsForSettingsUpdate,
  isShellCommandAllowed
} from "./tools/shell/shell-allowlist-policy.js";
export {
  allowShippedEverywhere,
  allowedCommandsFor,
  changeProjectCommands,
  keepShippedInside,
  loadAllowedCommands,
  loadShippedEverywhere,
  updateAllowedCommands
} from "./tools/shell/shell-allowlist-store.js";
export {
  buildShellSafetyWarning,
  classifyShellSafety,
  isPermanentlyAllowable,
  isShellSafetyFlagged,
  isShellSafetyPromptRequired,
  type ShellSafetyLevel,
  type ShellSafetyVerdict
} from "./tools/shell/shell-safety-policy.js";
export type { ShellSafetyScope } from "./tools/shell/shell-target-scope.js";
export { looksLikeSecretAssignment } from "./tools/shell/shell-secret-exposure.js";
export {
  applyShellSandboxSettings,
  isOsShellSandboxActive,
  prepareShellSandboxForWorkspace,
  protectSandboxLoopbackPort,
  protectSandboxLoopbackUrl,
  resolveSandboxFloor,
  resolveSandboxSecretDenyPaths,
  type OsSandboxReadiness,
  type OsShellSandboxMode,
  type SandboxSecretDenyPaths,
  type ShellSandboxConfig
} from "./sandbox/index.js";
export { awaitSandboxForToolCall } from "./tools/tool-effects-read-only.js";
export { handleSynthesizeSkill } from "./tools/skill-synthesis.js";
export type {
  InstallSynthesizedSkill,
  SynthesizedSkillInstallResult
} from "./tools/skill-synthesis.js";
export {
  CHAT_TOOL_GROUP_ORDER,
  CHAT_TOOL_GROUP_LABELS,
  buildChatToolCatalog,
  type ChatToolCatalogGroup
} from "./tools/chat-tool-profiles.js";
export { extractWebCitations } from "./agent/presentation/formatters/citations.js";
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
  createSessionWorktree,
  resolveSessionEffectiveWorkspace,
  resolveSessionRepoRoot,
  type SessionWorktreeBinding
} from "./tools/session-worktree.js";
export {
  registerActiveSessionWriteScope,
  unregisterActiveSessionWriteScope
} from "./tools/workspace-write/session-write-conflict.js";
export {
  refreshWorkspaceSummaryFn,
  releaseWorkspaceReadState
} from "./tools/workspace/workspace-tools.js";
export { executeBuiltinTool } from "./tools/definitions/handlers/builtin-tool-executor.js";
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
export { BrowserPaneHost } from "./tools/browser-pane/browser-pane-host.js";
export type { BrowserPaneState } from "./tools/browser-pane/browser-pane-types.js";
export { chromeEngineOptionsFor } from "./tools/browser-pane/chrome-extension/extension-engine.js";
export { sharedExtensionProbe } from "./tools/browser-pane/chrome-extension/extension-probe.js";
export { browserPaneDownloadFolder } from "./tools/browser-pane/browser-pane-downloads.js";
export { resolveBrowserSearchTemplate } from "./tools/browser-pane/browser-pane-search-engines.js";
export {
  BrowserPaneCookieJar,
  browserPaneCookieJarPath
} from "./tools/browser-pane/browser-pane-cookie-jar.js";
export { BrowserPaneBaselines } from "./tools/browser-pane/browser-pane-baselines.js";
export { refreshPageAfterRuns } from "./tools/browser-pane/browser-pane-edit-refresh.js";
export { captureBaselinesOnFirstWrite } from "./tools/browser-pane/browser-pane-baseline-trigger.js";
export { createRecentPagesStore } from "./tools/browser-pane/browser-pane-recent-pages.js";
export { devServerOriginsOfSession } from "./tools/browser-pane/browser-pane-dev-origins.js";
export { ownedResourcesOfSession } from "./tools/approval/session-owned-resources.js";
export { sessionScratchRel } from "./sessions/session-scratch.js";
