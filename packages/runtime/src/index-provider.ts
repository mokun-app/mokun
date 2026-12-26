export { hubAccount } from "./local-engine/hub-account-registry.js";
export { LocalLibrary, type LocalLibraryDeps } from "./local-engine/local-library.js";
export { withOfferedModel, withoutOfferedModel } from "./local-engine/offered-models.js";
export { UnselectedProviderGateway } from "./models/unselected-provider-gateway.js";
export {
  OpenAICompatibleGateway,
  CircuitOpenError,
  ProviderNetworkError,
  ProviderRequestLayoutError,
  type ChatCompletionChunk,
  type ChatCompletionRequest,
  type ChatCompletionResponse,
  type ProviderConfig,
  type ProviderMessage,
  type ProviderModel,
  type ProviderToolCall,
  type ProviderToolDefinition,
  type ProviderSystemPlacement
} from "./provider/openai-compatible-gateway.js";
export {
  renderProviderRequest,
  type ProviderPayloadTarget,
  type ProviderRequestLayoutDiagnostic,
  type RenderedProviderRequest
} from "./provider/openai-request-build.js";
export type { ProviderRequestComponentBreakdown } from "./provider/openai-request-breakdown.js";
export {
  validateProviderRequest,
  type ProviderRequestValidationOptions,
  type ProviderRequestWire
} from "./provider/openai-request-validate.js";
export {
  fetchLmStudioReasoningCapabilities,
  type ReasoningCapability
} from "./models/lmstudio-reasoning-capabilities.js";
export { ReasoningCapabilityCache } from "./models/reasoning-capability-cache.js";
export {
  cachedModelsDevModel,
  getModelsDevModel,
  modelsDevNeedsPriming,
  primeModelsDevModel,
  resetModelsDevCatalogCache,
  type ModelsDevCatalogOptions
} from "./models/models-dev-catalog.js";
export {
  parseModelsDevCatalog,
  type ModelsDevCapabilities,
  type ModelsDevLimits,
  type ModelsDevModalities,
  type ModelsDevModel
} from "./models/models-dev-record.js";
export {
  providerFieldLayout,
  type ProviderCredentialField,
  type ProviderFieldLayout
} from "./models/provider-credential-fields.js";
export {
  type ProviderGateway,
  type ProviderMeta,
  type ProviderType
} from "./models/provider-types.js";
export { PROVIDER_REGISTRY } from "./models/provider-registry.js";
export {
  configuredModelEndpointUrls,
  createGateway,
  getProviderConnectionInfo,
  providerApiKeyOf
} from "./provider/provider-factory.js";
export { onProviderAuthRejected } from "./provider/auth-rejection-report.js";
export { hostKeyHandoff } from "./provider/host-key-handoff.js";
export {
  renderOpenAiResponsesRequest,
  type OpenAiResponsesRenderedRequest,
  type OpenAiResponsesRequest,
  type OpenAiResponsesTool,
  type ResponsesInputItem
} from "./provider/openai-responses-adapter.js";
export { parseOpenAiResponsesResponse } from "./provider/openai-responses-response.js";
export {
  requestContextIdentityKey,
  resolveEndpointDialect,
  type RequestContextIdentity
} from "./models/request-context-identity.js";
export { AnthropicGateway } from "./provider/anthropic-gateway.js";
export { GeminiGateway } from "./provider/gemini-gateway.js";
export {
  resolveHostedTransportPolicy,
  type HostedTransportPolicy
} from "./provider/hosted-transport-policy.js";
export {
  PermissionPolicyEngine,
  type PolicyAction,
  type PolicyDecision,
  type PolicyEvaluation,
  type PolicyRule,
  type RiskTier
} from "./permissions/policy-engine.js";
export {
  APPROVAL_MODES,
  DEFAULT_APPROVAL_MODE,
  parseApprovalMode,
  planModeRefusal,
  type ApprovalMode
} from "./permissions/approval-mode.js";
export {
  EDITABLE_PERMISSION_LAYERS,
  describePermissionSettings,
  loadPermissionSettings,
  permissionSettingsFiles,
  type EditablePermissionLayer,
  type LoadedPermissionSettings,
  type PermissionRulesPayload
} from "./permissions/permission-settings.js";
export {
  PermissionRuleFloor,
  permissionRuleMemoryPath
} from "./permissions/permission-rule-floor.js";
export {
  editPermissionSettingsRule,
  isEditablePermissionLayer,
  type PermissionRuleEdit,
  type PermissionRuleEditOp
} from "./permissions/permission-settings-writer.js";
export {
  exactShellRule,
  parsePermissionRule,
  permissionRuleIdentity,
  type ParsedPermissionRule
} from "./permissions/permission-rules.js";
export {
  allowedPathEntriesForProject,
  buildPathAllowRules,
  loadAllowedPathEntries,
  pathAllowRuleId,
  rememberedProjectFor,
  saveAllowedPathEntries,
  type AllowedPathEntry
} from "./permissions/path-allowlist.js";

export { chatgptPlanSession } from "./provider/chatgpt-plan/chatgpt-plan-registry.js";
export type {
  ChatgptPlanSession,
  ChatgptPlanStatus
} from "./provider/chatgpt-plan/chatgpt-plan-session.js";
