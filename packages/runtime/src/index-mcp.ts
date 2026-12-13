// Public exports of the MCP plane: config, client, bridge, OAuth, preflight, allowlist, elicitation.
export { buildEffectiveMcpConfig } from "./mcp/merger.js";
export { writeEffectiveMcpConfig } from "./mcp/effective-config-writer.js";
export {
  McpAutoOnboardingService,
  type McpAutoOnboardingPaths
} from "./mcp/auto-onboarding-service.js";
export { expandMcpLaunchPath, resolveMcpLaunchCwd } from "./mcp/launch-path.js";
export {
  applyProjectTrustGate,
  blockProjectMcpServer,
  findPendingServer,
  mcpServerLaunchDigest,
  readProjectMcpTrust,
  trustProjectMcpServer,
  workspaceTrustKey,
  summarizeMcpServerCommand,
  toPendingMcpServerWire,
  type PendingMcpServerWire
} from "./mcp/project-trust.js";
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
} from "./mcp/types.js";
export { StdioMcpClient, HttpMcpClient, DEFAULT_MCP_TIMEOUT_MS } from "./mcp/mcp-client.js";
export { McpClientPool } from "./mcp/mcp-client-pool.js";
export { McpToolBridge, type SharedMcpClientHandle } from "./mcp/mcp-tool-bridge.js";
export type { ToolImageDeps } from "./tools/tool-result-vision.js";
export type { McpAppHost, McpAppToolPolicy } from "./mcp/mcp-app-view.js";
export { isModelVisibleMcpTool, isAppCallableMcpTool } from "./mcp/mcp-app-meta.js";
export {
  createMcpToolOwnership,
  type McpOwnedTool,
  type McpToolOwnership
} from "./mcp/mcp-tool-ownership.js";
export { McpServerHealth, isMcpInfrastructureError } from "./mcp/mcp-server-health.js";
export {
  formatMcpToolResult,
  formatMcpSdkCallResult,
  formatMcpCircuitOpenError,
  unwrapMcpContentEnvelope
} from "./mcp/mcp-result.js";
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
} from "./mcp/oauth-provider.js";
export { sharedOsSecretStore, type OsSecretStore } from "./utils/os-secret-store.js";
export { adoptLegacyMcpOAuthFile, nameKeyedCandidates } from "./mcp/mcp-oauth-store.js";
export {
  probeMcpServer,
  type McpProbeReport,
  type McpProbeTarget,
  type McpStdioProbeTarget
} from "./mcp/mcp-preflight.js";
export {
  attachMcpToolInventory,
  bridgedMcpToolName,
  buildMcpToolInventory,
  type McpToolInventoryEntry
} from "./tools/mcp-tool-policy.js";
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
