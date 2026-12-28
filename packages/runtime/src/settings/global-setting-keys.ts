/** Which settings keys are app-wide, and which of them a project file may seed. */

import type { AppSettings } from "./app-settings.js";

/** Fields owned by the app-wide slice — never per workspace. */
export const GLOBAL_PROVIDER_SETTING_KEYS = [
  "provider",
  "providerUrl",
  "providerApiKey",
  "defaultModel",
  "requestTimeoutMs",
  "maxRetries",
  "anthropicApiKey",
  "anthropicBaseUrl",
  "openRouterApiKey",
  "openRouterBaseUrl",
  "openRouterProviderOrder",
  "providerApiKeys",
  "providerBaseUrls",
  "localEngine",
  "openAiApiKey",
  "azureApiKey",
  "azureEndpoint",
  "azureDeployments",
  "geminiApiKey",
  "deepSeekApiKey",
  "mistralApiKey",
  "xAiApiKey",
  "groqApiKey",
  "togetherApiKey",
  "fireworksApiKey",
  "ollamaBaseUrl",
  "lmStudioBaseUrl",
  "customProviderBaseUrl",
  "customProviderApiKey",
  "customProviders",
  "enabledModels",
  "providerOrder",
  // App preferences
  "themeId",
  "showTokenCounts",
  "chatStreamRevealMode",
  "companionPetEnabled",
  "speechTermsAcceptedVersion",
  "speechVoiceId",
  "speechSpeed",
  "mapLookupOnline",
  "notificationLevel",
  "maxContextMessages",
  "autoDetectContextLength",
  "maxContextTokens",
  "safetyBufferPercent",
  "cavemanLevel",
  // Personalization: the user's own style and context, the same in every project
  "answerLength",
  "answerTone",
  "answerStructure",
  "answerEmoji",
  "answerLanguage",
  "preferredName",
  "aboutUser",
  "responseInstructions",
  "toonOutput",
  "toonDelimiter",
  "sessionAutoSave",
  "sessionPath",
  "maxImageSizeMb",
  // On-device search models: a machine's RAM budget, not a project decision
  "semanticMemoryEnabled",
  // Web search
  "exaEnabled",
  "exaApiKey",
  "searchBackend",
  "braveApiKey",
  "searxngBaseUrl",
  "webFetchEngine",
  "donsetchSearch",
  // Browser pane: what the agent may read from the page is the user's own trust call
  "browserDeveloperMode",
  // What the address bar searches with: one pick for every project
  "browserSearchEngine",
  "browserSearchEngineCustomUrl",
  // Design medium entry for plain chats: one switch for every project
  "designEverywhere",
  // Which chat tools sit on the wire: one choice for every chat
  "chatDisabledTools",
  "chatEnabledTools",
  // One switch for every agent trigger of the app
  "agentsPaused",
  // The default design system is one pick for the whole app
  "defaultDesignSystem"
] as const satisfies ReadonlyArray<keyof AppSettings>;

/**
 * App-wide keys a project file may still seed into the global file (first run,
 * or a key the global file lacks): harmless preferences only.
 */
export const GLOBAL_SEEDABLE_KEYS = [
  "themeId",
  "showTokenCounts",
  "chatStreamRevealMode",
  "companionPetEnabled",
  "speechVoiceId",
  "speechSpeed",
  "notificationLevel",
  "maxContextMessages",
  "autoDetectContextLength",
  "maxContextTokens",
  "safetyBufferPercent",
  "cavemanLevel",
  "answerLength",
  "answerTone",
  "answerStructure",
  "answerEmoji",
  "answerLanguage",
  "toonOutput",
  "toonDelimiter",
  "sessionAutoSave",
  "maxImageSizeMb",
  "semanticMemoryEnabled",
  "designEverywhere",
  "chatDisabledTools",
  "chatEnabledTools",
  "agentsPaused",
  "defaultDesignSystem",
  "requestTimeoutMs",
  "maxRetries"
] as const satisfies ReadonlyArray<(typeof GLOBAL_PROVIDER_SETTING_KEYS)[number]>;

/**
 * App-wide keys only Mokun-written global settings may set: they name a
 * provider, model, endpoint, credential, storage path or egress switch, or
 * carry free text that steers every project. A project file's value is ignored.
 */
export const GLOBAL_UNSEEDABLE_KEYS = [
  "provider",
  "providerUrl",
  "providerApiKey",
  "defaultModel",
  "anthropicApiKey",
  "anthropicBaseUrl",
  "openRouterApiKey",
  "openRouterBaseUrl",
  "openRouterProviderOrder",
  "providerApiKeys",
  "providerBaseUrls",
  "localEngine",
  "openAiApiKey",
  "azureApiKey",
  "azureEndpoint",
  "azureDeployments",
  "geminiApiKey",
  "deepSeekApiKey",
  "mistralApiKey",
  "xAiApiKey",
  "groqApiKey",
  "togetherApiKey",
  "fireworksApiKey",
  "ollamaBaseUrl",
  "lmStudioBaseUrl",
  "customProviderBaseUrl",
  "customProviderApiKey",
  "customProviders",
  "enabledModels",
  "providerOrder",
  "speechTermsAcceptedVersion",
  "mapLookupOnline",
  "preferredName",
  "aboutUser",
  "responseInstructions",
  "sessionPath",
  "exaEnabled",
  "exaApiKey",
  "searchBackend",
  "braveApiKey",
  "searxngBaseUrl",
  "webFetchEngine",
  "donsetchSearch",
  "browserDeveloperMode",
  "browserSearchEngine",
  "browserSearchEngineCustomUrl"
] as const satisfies ReadonlyArray<(typeof GLOBAL_PROVIDER_SETTING_KEYS)[number]>;

/**
 * Project-scoped switches whose default is the app's own value: a project
 * stores one only to deviate (`global-project-defaults.ts`), the app value
 * lives in this file beside the provider slice.
 */
export const GLOBAL_PROJECT_DEFAULT_KEYS = [
  "mcpEnabled",
  "skillsEnabled",
  "shellAutoApprove",
  "shellOsSandboxMode",
  "shellSandboxFullNetwork",
  "shellSandboxLocalServers"
] as const satisfies ReadonlyArray<keyof AppSettings>;

/**
 * The app defaults one runtime process has a single value of: a chat runtime
 * serves several projects with one sandbox, so there only the app decides.
 */
export const SANDBOX_DEFAULT_KEYS = [
  "shellOsSandboxMode",
  "shellSandboxFullNetwork",
  "shellSandboxLocalServers"
] as const satisfies ReadonlyArray<(typeof GLOBAL_PROJECT_DEFAULT_KEYS)[number]>;

/**
 * The app defaults that loosen what commands may do in every project: only a
 * write that names the app for it moves them.
 */
export const APP_CONSENT_DEFAULT_KEYS = [
  "shellAutoApprove",
  ...SANDBOX_DEFAULT_KEYS
] as const satisfies ReadonlyArray<(typeof GLOBAL_PROJECT_DEFAULT_KEYS)[number]>;
