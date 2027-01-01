// ---------------------------------------------------------------------------
// Agent store, controller, stored sessions and settings
// ---------------------------------------------------------------------------
export { AgentStore } from "./agent/store/agent-store.js";
export type { AgentState, SubAgentInfo } from "./contracts/agent-state.js";
export type { SessionMessageOrigin, StoreMessage } from "./contracts/store-message.js";
export type { MessageCitation } from "./contracts/message-citation.js";
export type { StoreAttachment } from "./contracts/attachment-types.js";
export {
  APP_SCOPED_STATE_KEYS,
  appScopedState,
  withSessionThinkingState,
  type AppScopedState
} from "./agent/store/agent-store-session-reducers.js";
export {
  setSessionOrigin,
  setSessionHeadless,
  markSessionOpened
} from "./sessions/session-run-origin-store.js";
export type { SessionRunOrigin, SessionRunTrigger } from "./sessions/session-run-origin.js";
export { SessionSearchService, type SessionSearchHit } from "./sessions/session-search.js";
export {
  GlobalSearchService,
  type GlobalSearchParams,
  type GlobalSearchResult
} from "./agent/global-search.js";
export { AgentController, type AgentControllerDeps } from "./agent/controller/agent-controller.js";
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
  sessionStoredRevision,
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
export {
  forkedMessages,
  forkFilesNote,
  forkTitle,
  type ForkDraft
} from "./sessions/session-fork.js";
export {
  restoreSessionMessages,
  restoreTodosFromSession,
  parseTodosFromRaw
} from "./sessions/session-restore.js";
export {
  discardSessionWorktree,
  unbindSessionWorktree,
  type DiscardSessionWorktreeFailureCode,
  type DiscardSessionWorktreeOutcome
} from "./sessions/session-worktree-discard.js";
export { withoutCheckpoints, type WorktreeEnd } from "./sessions/session-worktree-release.js";
export {
  mergeSessionWorktree,
  projectChangesInTheWay,
  summarizeSessionWorktree,
  type MergeSessionWorktreeFailureCode,
  type SessionWorktreeSummary
} from "./sessions/session-worktree-merge.js";
export { keepSessionScratch, removeSessionScratch } from "./sessions/session-scratch.js";
export {
  migrateTurnPresentations,
  type TurnPresentationMigrateResult
} from "./agent/presentation/turn-presentation-migrate.js";
export { toProviderHistoryMessages } from "./agent/history-utils.js";
export { importLearningUnderway } from "./import/import-preview.js";
export { writeSessionPullRequestCare } from "./sessions/session-pull-request-care.js";
