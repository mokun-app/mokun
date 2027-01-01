// Public exports of the MCP plane: config, client, bridge, OAuth, preflight, allowlist, elicitation.
export { buildEffectiveMcpConfig } from "./mcp/merger.js";
export { writeEffectiveMcpConfig } from "./mcp/effective-config-writer.js";
export {
  McpAutoOnboardingService,
  type McpAutoOnboardingPaths
} from "./mcp/auto-onboarding-service.js";
export {
  FOREIGN_MCP_CONFIG_FILES,
  readForeignMcpConfigs,
  type ForeignMcpConfigRead
} from "./mcp/foreign-repo-config.js";
export { expandMcpLaunchPath, resolveMcpLaunchCwd } from "./mcp/launch-path.js";
export {
  applyProjectTrustGate,
  blockProjectMcpServer,
  findPendingServer,
  mcpServerLaunchDigest,
  readProjectMcpTrust,
  trustProjectMcpServer,
  unblockProjectMcpServer,
  summarizeMcpServerCommand,
  toPendingMcpServerWire,
  withGlobalSwitches,
  type PendingMcpServerWire
} from "./mcp/project-trust.js";
export { workspaceTrustKey } from "./utils/trust-store-file.js";
export {
  approvePendingToolSurface,
  createToolSurfaceTrust,
  pendingToolSurfaces
} from "./mcp/mcp-tool-surface-trust.js";
export {
  type EffectiveMcpConfig,
  type McpBuildResult,
  type McpConfigFile,
  type McpMergeWarning,
  type McpOAuthConfig,
  type PendingMcpServer,
  type McpSourceConfig,
  type McpSourceKind,
  type McpTransport,
  type McpValidationIssue
} from "./contracts/mcp-types.js";
export { StdioMcpClient, HttpMcpClient, DEFAULT_MCP_TIMEOUT_MS } from "./mcp/mcp-client.js";
export { McpClientPool } from "./mcp/mcp-client-pool.js";
export { McpToolBridge, type SharedMcpClientHandle } from "./mcp/mcp-tool-bridge.js";
export type { ToolImageDeps } from "./tools/tool-result-vision.js";
export type { McpAppHost, McpAppToolPolicy } from "./mcp/mcp-app-view.js";
export { isModelVisibleMcpTool, isAppCallableMcpTool } from "./contracts/mcp-app-meta.js";
export {
  createMcpToolOwnership,
  type McpOwnedTool,
  type McpToolOwnership,
  type McpToolFacts
} from "./mcp/mcp-tool-ownership.js";
export { McpServerHealth, isMcpInfrastructureError } from "./mcp/mcp-server-health.js";
export { mcpToolSentenceStore } from "./agent/presentation/mcp-tool-sentence-store.js";
export { mcpToolSentenceKey } from "./agent/presentation/mcp-tool-sentences.js";
export { runMcpToolSentencePass, toolsWantingSentences } from "./agent/mcp-tool-sentence-pass.js";
export {
  formatMcpToolResult,
  formatMcpSdkCallResult,
  formatMcpCircuitOpenError
} from "./mcp/mcp-result.js";
export { unwrapMcpContentEnvelope } from "./utils/mcp-content-envelope.js";
export {
  createMcpClient,
  buildClientCapabilities,
  resolveMcpVersionNegotiation,
  type McpClientHandlers,
  type McpClientTransportKind,
  type McpListKind,
  type McpRoot
} from "./mcp/mcp-capabilities.js";
export {
  mirrorMcpServerSkills,
  removeMcpSkillMirror,
  type McpSkillMirrorReport,
  type McpSkillServer
} from "./mcp/mcp-skill-mirror.js";
export {
  type McpOAuthNotice,
  type McpOAuthOptions,
  mcpOAuthStoragePath,
  canonicalMcpEndpoint,
  clearPersistedMcpOAuth,
  OAuthAuthorizationIncompleteError
} from "./provider/oauth/oauth-provider.js";
export { sharedOsSecretStore, type OsSecretStore } from "./utils/os-secret-store.js";
export {
  probeMcpServer,
  type McpProbeReport,
  type McpProbeTarget,
  type McpStdioProbeTarget
} from "./mcp/mcp-preflight.js";
export {
  attachMcpToolInventory,
  buildMcpToolInventory,
  type McpToolInventoryEntry
} from "./tools/mcp-tool-policy.js";
export { bridgedMcpToolName } from "./tools/mcp-tool-names.js";
export {
  linkedResultsOf,
  type ResearchSearchHit,
  type ResearchSearchSource
} from "./tools/research-search-source.js";
export {
  loadMcpAllowedTools,
  saveMcpAllowedTools,
  mergeMcpAllowedTools
} from "./tools/mcp-allowlist-policy.js";
export {
  elicitViaParkedUserInput,
  elicitationConversationFor,
  elicitationToUserInputSteps,
  userInputAnswersToElicitResult,
  type ParkUserInput
} from "./mcp/mcp-elicitation.js";
export {
  McpSecretMissingError,
  hasSecretToken,
  isMcpCredentialEntry,
  mcpSecretRefIds,
  mintMcpSecretId,
  sealMcpServerSecrets,
  type McpSecretBearing,
  type SealMcpSecretsOptions
} from "./mcp/mcp-secret-refs.js";
export {
  createMcpSecretVault,
  sharedMcpSecretVault,
  type McpSecretPersistence,
  type McpSecretVault,
  type McpSecretVaultOptions
} from "./mcp/mcp-secret-vault.js";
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
