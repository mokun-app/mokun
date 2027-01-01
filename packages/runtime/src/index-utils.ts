// ---------------------------------------------------------------------------
// Shared utilities — shared between CLI and GUI
// ---------------------------------------------------------------------------
export {
  ImagePasteManager,
  type ClipboardImageAttachment,
  type PasteResult
} from "./image/image-paste-manager.js";
export { readPidStartTime, readPidStartTimeAsync } from "./utils/process-identity.js";
export { MediaService } from "./image/media-service.js";
export { foldLatinDiacritics } from "./utils/text-segmentation.js";
export { trimEnds, trimLeading, trimTrailing } from "./utils/char-trim.js";
export { AttachmentRegistry } from "./attachments/attachment-registry.js";
export {
  toStoreAttachment,
  type AttachmentOrigin,
  type AttachmentRegistryDeps,
  type AttachmentSummary,
  type ReadmitFailure,
  type ReadmitResult,
  type ResolvedAttachmentSet
} from "./attachments/attachment-types.js";
export {
  createAttachmentStoreLayout,
  CODE_ATTACHMENT_DIR
} from "./attachments/attachment-layout.js";
export { isToolScreenshotPath } from "./tools/browser-verify/verify-screenshots.js";
export type { AttachmentStoreLayout } from "./attachments/attachment-durable-store.js";
export { ATTACHMENT_LIMITS, AttachmentAdmissionError } from "./attachments/attachment-limits.js";
export {
  noteSuppressedError,
  toError,
  unknownErrorCode,
  unknownErrorMessage,
  unknownErrorStderr
} from "./utils/unknown-error.js";
export { asRecord, isRecord } from "./utils/unknown-record.js";
export { startEventLoopLagMonitor } from "./utils/event-loop-lag.js";
export { opClass, recordDuration, resolveDeadline } from "./utils/learned-deadline.js";
export { sessionTimingEnabled, timeSessionOp, timeSessionOpAsync } from "./utils/session-timing.js";
export type { SessionTimingContext } from "./utils/session-timing.js";
export {
  formatRuntimeLogLine,
  installRuntimeLogStamp,
  logRuntimeEvent,
  resolveRuntimeLogFormat
} from "./utils/runtime-log.js";
export type {
  RuntimeLogFields,
  RuntimeLogFormat,
  RuntimeLogRecord,
  RuntimeLogStampOptions,
  RuntimeLogStream
} from "./utils/runtime-log.js";
export {
  loadProjectSettings,
  saveProjectSettings,
  saveProjectSettingsOrThrow,
  saveProjectScopedSettingsOrThrow,
  clearProjectScopedSettingsOrThrow,
  loadStoredProjectScopedSettings,
  projectSettingsStamp,
  PROJECT_SCOPED_SETTING_KEYS,
  getProjectSettingsPath
} from "./settings/settings-persistence.js";
export {
  LEGACY_CUSTOM_SLOT_ID,
  CUSTOM_PROVIDER_PREFIX,
  customProviderWireId,
  parseCustomSlotId,
  isCustomProviderId
} from "./models/custom-provider-id.js";
export {
  GLOBAL_PROVIDER_SETTINGS_FILE,
  getGlobalProviderSettingsPath,
  hasGlobalProviderSettings,
  pickGlobalProviderSettings,
  stripGlobalProviderSettings,
  mergeGlobalProviderSettings,
  loadGlobalProviderSettings,
  saveGlobalProviderSettings,
  resolveSettingsWithGlobalProvider
} from "./settings/global-provider-settings.js";
export {
  createProviderKeyVault,
  providerKeyChanges,
  withStoredProviderKeys
} from "./settings/provider-key-vault.js";
export type { SealedValueVault } from "./utils/sealed-value-vault.js";
export {
  GLOBAL_PROVIDER_SETTING_KEYS,
  APP_CONSENT_DEFAULT_KEYS,
  GLOBAL_PROJECT_DEFAULT_KEYS
} from "./settings/global-setting-keys.js";
export {
  listCustomProviderSlots,
  resolveCustomSlot,
  declareEnabledModelOverrides,
  enabledModelsForPicker,
  migrateProviderCatalog
} from "./settings/provider-catalog-settings.js";
export {
  loadGlobalProjectDefaults,
  pickGlobalProjectDefaults,
  resolveGlobalProjectDefaults,
  updateGlobalProjectDefaults,
  type GlobalProjectDefaultKey
} from "./settings/global-project-defaults.js";
export {
  API_KEY_FIELDS,
  redactSessionRecordForPersistence,
  redactSettingsForPersistence
} from "./settings/settings-redaction.js";
export {
  readLocalKeySecretConsent,
  writeLocalKeySecretConsent,
  localKeySecretsAllowed
} from "./utils/secret-store-consent.js";
export { homeIsRedirected, sharedSealingStore } from "./utils/os-secret-store.js";
export { secretStoreStatus, type SecretStoreStatus } from "./utils/secret-store-status.js";
export {
  exportMokunBackup,
  importMokunBackup,
  type ExportMokunBackupInput,
  type ExportMokunBackupResult,
  type ImportMokunBackupInput,
  type ImportMokunBackupResult
} from "./backup/mokun-backup.js";
export { recoverInterruptedRestore } from "./backup/backup-restore-journal.js";
export {
  exportSetupBundle,
  listSetupExportCandidates,
  type SetupExportCandidates,
  type SetupSkillCandidate
} from "./backup/setup-bundle-export.js";
export { importSetupBundle } from "./backup/setup-bundle-import.js";
export { previewSetupBundle } from "./backup/setup-bundle-preview.js";
export type { SetupMcpServer } from "./backup/setup-bundle-format.js";
export type { ClaudePluginPort, SetupSharePort } from "./backup/setup-share-port.js";
export {
  BACKUP_MANIFEST_NAME,
  BACKUP_SCHEMA_VERSION,
  redactBackupJsonValue,
  shouldSkipBackupExport,
  type BackupIncludeOptions,
  type MokunBackupManifest
} from "./backup/backup-include.js";
export {
  settingsAreEquivalent,
  providerConnectionChanged,
  normalizeSettingsForCompare
} from "./settings/settings-equivalence.js";
export { updateFileAtomic, writeFileAtomic } from "./utils/atomic-write.js";
export {
  SQLITE_BUSY_TIMEOUT_MS,
  isReadOnlyHandle,
  openGuardedSqlite
} from "./utils/sqlite-file.js";
export { recordStorageEvent } from "./utils/sqlite-storage-events.js";
export {
  readJsonStore,
  writeJsonStore,
  quarantineFile,
  capLog,
  type VersionedDoc,
  type JsonStoreOptions,
  type JsonStoreReadResult
} from "./utils/json-store.js";
export {
  CheckpointManager,
  type CheckpointRunInfo,
  type RewindResult
} from "./checkpoints/checkpoint-manager.js";
export { recentCheckpointWrites } from "./checkpoints/checkpoint-recent-writes.js";
export { loadProjectInstructions, type ProjectInstructions } from "./tools/project-instructions.js";
export {
  runPostEditDiagnostics,
  analyzeSourceDiagnostics,
  isDiagnosable,
  type PostEditDiagnosticResult
} from "./diagnostics/post-edit-diagnostics.js";
export { CodeRepairSession } from "./diagnostics/code-repair-session.js";
export {
  initializeSymbolIndex,
  getIndexedSymbols,
  reindexSymbolFile,
  getSymbolRange,
  applySymbolReplacements,
  applySymbolRename,
  isSupportedSymbolExtension
} from "./symbols/index.js";
export {
  INVALID_REPAIR_ATTEMPTS_BEFORE_STALL,
  MAX_BEST_CANDIDATE_BYTES,
  MAX_BEST_CANDIDATE_FILES
} from "./diagnostics/code-repair-policy.js";
export { extractDocumentText, type ExtractedDocument } from "./tools/document-extractor.js";
export {
  extractDocumentArtifact,
  discloseDocumentArtifact,
  renderDocumentVisionPages,
  DOCUMENT_VISION_LONG_EDGE,
  DOCUMENT_VISION_MAX_IMAGES,
  type DocumentArtifact,
  type DocumentDisclosure,
  type DocumentKind,
  type DocumentUnit
} from "./tools/document/index.js";
export { copyFileWithUniqueName, safeUploadFilename } from "./chat/upload-files.js";
export { exportDiagnosticsBundle } from "./backup/diagnostics-export.js";
export { IpcRequestError } from "./ipc/ipc-request-error.js";
export type { IpcErrorReason } from "./ipc/browser.js";
export type { IpcClientIdentity } from "./ipc/companion-access.js";
export type { IpcRouteExtension, IpcRouteServer } from "./ipc/route-extension.js";
export { readIpcActionBody } from "./ipc/ipc-http.js";
export { plainFileReferences } from "./agent/presentation/formatters/file-reference-links.js";
export { authoredAnswerText } from "./utils/authored-answer-text.js";
export { promptWithInput } from "./utils/piped-input.js";
export { COMPANION_GATEWAY_METHODS } from "./ipc/method-risk-map.js";
export { COMPANION_APPROVAL_METHODS, approvalAuditDetail } from "./ipc/companion-access.js";
export { isSamePath } from "./utils/path-identity.js";
