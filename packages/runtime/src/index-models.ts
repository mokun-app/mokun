// ---------------------------------------------------------------------------
// Models: discovery, capabilities, serving, choices, connected providers
// ---------------------------------------------------------------------------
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
  shouldEnableThinkingForModel,
  resolveMaxContextMessages,
  LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES,
  HOSTED_MIN_CONTEXT_MESSAGES,
  type ModelRuntimeProfile,
  type ReasoningRequestMode
} from "./models/model-runtime-profile.js";
export { type AnswerChannelDiscipline } from "./models/model-adaptivity.js";
export { type ResultRendering } from "./models/model-adaptivity.js";
export { type VerificationEagerness } from "./models/model-adaptivity.js";
export { type SteeringVerbosity } from "./models/model-adaptivity.js";
export { type NormalizationAggressiveness } from "./models/model-adaptivity.js";
export { type ModelReliabilityTier } from "./models/model-adaptivity.js";
export { type ModelAdaptivity } from "./models/model-adaptivity.js";
export { resolveEffectiveReliabilityTier } from "./models/model-adaptivity.js";
export { reliabilityTierFromProfile } from "./models/model-adaptivity.js";
export { deriveModelAdaptivity } from "./models/model-adaptivity.js";
export {
  cachedModelsDevModel,
  getModelsDevModel,
  modelsDevNeedsPriming,
  primeModelsDevModel,
  resetModelsDevCatalogCache,
  type ModelsDevCatalogOptions
} from "./models/models-dev-catalog.js";
export { type ModelsDevModel } from "./models/models-dev-record.js";
export { type ModelsDevModalities } from "./models/models-dev-record.js";
export { type ModelsDevLimits } from "./models/models-dev-record.js";
export { type ModelsDevCapabilities } from "./models/models-dev-record.js";
export { parseModelsDevCatalog } from "./models/models-dev-record.js";
export {
  parseOpenAIModelServingCatalog,
  type ServingConfidence,
  type ServingDiscoverySource,
  type ServingEvidence,
  type ServingFingerprintEvidence,
  type ServingModelDescriptor
} from "./models/serving-model-discovery.js";
export { parseOllamaServingShow } from "./models/local-serving-model-discovery.js";
export { parseLmStudioServingModels } from "./models/local-serving-model-discovery.js";
export { parseLlamaCppServingProps } from "./models/local-serving-model-discovery.js";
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
export {
  appThinkingModeForModel,
  resolveEffectiveThinkingLevel,
  type ThinkingSurface
} from "./agent/thinking-mode-config.js";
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
