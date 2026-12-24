/**
 * App-wide settings slice (Settings window) vs per-workspace settings
 * (Customize window).
 *
 * Provider identity, credentials-adjacent fields, the default model and the
 * app preferences (appearance, context window, web search, output style,
 * sessions, the on-device search models) live in Application Support so chat
 * projects, code workspaces and mode switches share one value. Project
 * `.mokun/settings.json` keeps what a project decides for itself: memory /
 * sub-agent / MCP / skills / DocSync toggles, shell sandbox, supply-chain limits.
 *
 * API key *values* stay in the macOS Keychain (Swift); disk stores empty strings.
 */

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  type AppSettings,
  type CustomProviderSlot,
  type EnabledProviderModel
} from "./app-settings.js";
import { withNormalizedPersonalization } from "../agent/personalization.js";
import { defaultProviderId } from "../models/role-provider-policy.js";
import {
  declaredOverrideKey,
  setDeclaredModelOverrides,
  type DeclaredModelOverride
} from "../models/model-identity.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { API_KEY_FIELDS, redactSettingsForPersistence } from "./settings-redaction.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export const LEGACY_CUSTOM_SLOT_ID = "default";
export const CUSTOM_PROVIDER_PREFIX = "custom:";

/** Wire id for a custom slot (`default` stays the legacy `custom` provider). */
export function customProviderWireId(slotId: string): string {
  const id = slotId.trim();
  if (!id || id === LEGACY_CUSTOM_SLOT_ID) return "custom";
  return id.startsWith(CUSTOM_PROVIDER_PREFIX) ? id : `${CUSTOM_PROVIDER_PREFIX}${id}`;
}

/** Slot id for `custom` / `custom:<id>`, or undefined when not a custom provider. */
export function parseCustomSlotId(provider: string): string | undefined {
  const id = provider.trim();
  if (!id) return undefined;
  if (id === "custom") return LEGACY_CUSTOM_SLOT_ID;
  if (id.startsWith(CUSTOM_PROVIDER_PREFIX)) {
    return id.slice(CUSTOM_PROVIDER_PREFIX.length).trim() || LEGACY_CUSTOM_SLOT_ID;
  }
  return undefined;
}

export function isCustomProviderId(provider: string): boolean {
  return parseCustomSlotId(provider) !== undefined;
}

function normalizeSlot(raw: CustomProviderSlot): CustomProviderSlot | undefined {
  const id = String(raw.id ?? "").trim() || LEGACY_CUSTOM_SLOT_ID;
  const name =
    String(raw.name ?? "").trim() || (id === LEGACY_CUSTOM_SLOT_ID ? "Custom" : "Custom");
  const baseUrl = String(raw.baseUrl ?? "").trim();
  const apiKey = String(raw.apiKey ?? "").trim();
  return {
    id,
    name,
    baseUrl,
    ...(apiKey ? { apiKey } : {})
  };
}

export function listCustomProviderSlots(settings: Partial<AppSettings>): CustomProviderSlot[] {
  const raw = Array.isArray(settings.customProviders) ? settings.customProviders : [];
  const seen = new Set<string>();
  const slots: CustomProviderSlot[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const slot = normalizeSlot(entry);
    if (!slot || seen.has(slot.id)) continue;
    seen.add(slot.id);
    slots.push(slot);
  }
  return slots;
}

/** Resolve the custom slot for `custom` or `custom:<id>`. */
export function resolveCustomSlot(
  settings: Partial<AppSettings>,
  provider: string
): CustomProviderSlot | undefined {
  const slotId = parseCustomSlotId(provider);
  if (!slotId) return undefined;
  const slots = listCustomProviderSlots(settings);
  const match = slots.find((slot) => slot.id === slotId);
  if (match) return match;
  if (slotId === LEGACY_CUSTOM_SLOT_ID) {
    const baseUrl = String(settings.customProviderBaseUrl ?? settings.providerUrl ?? "").trim();
    const apiKey = String(settings.customProviderApiKey ?? settings.providerApiKey ?? "").trim();
    return {
      id: LEGACY_CUSTOM_SLOT_ID,
      name: "Custom",
      baseUrl,
      ...(apiKey ? { apiKey } : {})
    };
  }
  return undefined;
}

export function enabledModelsForPicker(settings: Partial<AppSettings>): EnabledProviderModel[] {
  const raw = Array.isArray(settings.enabledModels) ? settings.enabledModels : [];
  const seen = new Set<string>();
  const catalog: EnabledProviderModel[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const provider = String(entry.provider ?? "").trim();
    const model = String(entry.model ?? "").trim();
    if (!provider || !model) continue;
    const key = `${provider}\0${model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const contextTokens = overrideTokens(entry.contextTokens);
    const outputTokens = overrideTokens(entry.outputTokens);
    const ref = typeof entry.ref === "string" ? entry.ref.trim() : "";
    const label = typeof entry.label === "string" ? entry.label.trim() : "";
    catalog.push({
      provider,
      model,
      ...(contextTokens ? { contextTokens } : {}),
      ...(outputTokens ? { outputTokens } : {}),
      ...(ref && ref !== model ? { ref } : {}),
      ...(label && label !== model ? { label } : {})
    });
  }
  return catalog;
}

function overrideTokens(value: unknown): number | undefined {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) && parsed >= 1_024
    ? Math.floor(parsed)
    : undefined;
}

/**
 * Hand the per-model overrides of the checked models to the model identity
 * owner — bound to their provider, and by bare id for lookups that do not
 * know the provider (the first checked entry of an id wins there).
 */
export function declareEnabledModelOverrides(settings: Partial<AppSettings>): void {
  const table: Record<string, DeclaredModelOverride> = {};
  for (const entry of enabledModelsForPicker(settings)) {
    const override: DeclaredModelOverride = {
      ...(entry.contextTokens ? { contextTokens: entry.contextTokens } : {}),
      ...(entry.outputTokens ? { outputTokens: entry.outputTokens } : {}),
      ...(entry.ref ? { ref: entry.ref } : {})
    };
    if (Object.keys(override).length === 0) continue;
    table[declaredOverrideKey(entry.provider, entry.model)] = override;
    table[entry.model] ??= override;
  }
  setDeclaredModelOverrides("settings", table);
}

/**
 * The Providers list's order of a settings file that predates it: providers by
 * first appearance among the checked models, then the custom slots. A list
 * that exists is kept as it is.
 */
function migratedProviderOrder(settings: AppSettings): string[] {
  const existing = Array.isArray(settings.providerOrder)
    ? settings.providerOrder.filter(
        (id): id is string => typeof id === "string" && id.trim() !== ""
      )
    : [];
  if (existing.length > 0) return existing;
  const order = new Set<string>(enabledModelsForPicker(settings).map((entry) => entry.provider));
  for (const slot of listCustomProviderSlots(settings)) {
    if (slot.id !== LEGACY_CUSTOM_SLOT_ID || slot.baseUrl || slot.apiKey) {
      order.add(customProviderWireId(slot.id));
    }
  }
  return [...order];
}

/**
 * Seed custom slots from legacy URL/key fields and the chat catalog from
 * `defaultModel` so existing setups appear in the picker.
 */
export function migrateProviderCatalog(settings: AppSettings): AppSettings {
  const slots = listCustomProviderSlots(settings);
  const legacyUrl = String(settings.customProviderBaseUrl ?? "").trim();
  const legacyKey = String(settings.customProviderApiKey ?? "").trim();
  const liveProvider = defaultProviderId(settings);
  const hasDefault = slots.some((slot) => slot.id === LEGACY_CUSTOM_SLOT_ID);
  // Only the legacy `custom` card maps to the default slot — extra `custom:<id>`
  // slots must not invent an empty default entry.
  const needsLegacySlot = Boolean(legacyUrl || legacyKey) || liveProvider === "custom";
  if (!hasDefault && needsLegacySlot) {
    slots.unshift({
      id: LEGACY_CUSTOM_SLOT_ID,
      name: "Custom",
      baseUrl: legacyUrl,
      ...(legacyKey ? { apiKey: legacyKey } : {})
    });
  } else if (hasDefault) {
    const index = slots.findIndex((slot) => slot.id === LEGACY_CUSTOM_SLOT_ID);
    const current = slots[index];
    if (current) {
      slots[index] = {
        ...current,
        baseUrl: current.baseUrl || legacyUrl,
        ...(current.apiKey || legacyKey ? { apiKey: current.apiKey || legacyKey } : {})
      };
    }
  }

  const defaultSlot = slots.find((slot) => slot.id === LEGACY_CUSTOM_SLOT_ID);
  const next: AppSettings = {
    ...settings,
    customProviders: slots,
    customProviderBaseUrl: defaultSlot?.baseUrl || legacyUrl,
    customProviderApiKey: defaultSlot?.apiKey || legacyKey
  };

  next.providerOrder = migratedProviderOrder(next);
  const catalog = enabledModelsForPicker(next);
  const liveModel = String(next.defaultModel ?? "").trim();
  if (catalog.length === 0 && liveModel && liveProvider) {
    next.enabledModels = [{ provider: liveProvider, model: liveModel }];
  } else {
    next.enabledModels = catalog;
  }
  return next;
}

export const GLOBAL_PROVIDER_SETTINGS_FILE = "provider-settings.json";

/**
 * Version of the app-wide file. A file below it runs the migrations of every
 * later version once on load ({@link migrateGlobalSlice}).
 * @provenance contract
 */
const GLOBAL_PROVIDER_SCHEMA_VERSION = 3;

/**
 * A file that names `provider: "lmstudio"` with no trace of use (no chosen
 * model, no checked model, no custom URL) never made that choice, so it reads
 * as "not chosen" and nothing local is contacted on its behalf.
 */
export function migrateSeededProvider<T extends Partial<AppSettings>>(settings: T): T {
  if (defaultProviderId(settings as AppSettings) !== "lmstudio") return settings;
  const used =
    String(settings.defaultModel ?? "").trim().length > 0 ||
    (settings.enabledModels?.length ?? 0) > 0 ||
    String(settings.lmStudioBaseUrl ?? "").trim().length > 0;
  return used ? settings : { ...settings, provider: "" };
}

/**
 * The web search choice the app shipped with before built-in multi-search
 * became the default (DuckDuckGo, Exa off, no Brave key or SearXNG URL) moves
 * to built-in multi-search; any other choice is the user's and stays.
 */
export function migrateUntouchedWebSearch<T extends Partial<AppSettings>>(settings: T): T {
  const untouched =
    settings.donsetchSearch !== true &&
    settings.exaEnabled !== true &&
    (settings.searchBackend ?? "duckduckgo") === "duckduckgo" &&
    String(settings.braveApiKey ?? "").trim().length === 0 &&
    String(settings.searxngBaseUrl ?? "").trim().length === 0;
  return untouched ? { ...settings, donsetchSearch: true } : settings;
}

/** The migrations a file written at `fromVersion` has not run yet, in version order. */
export function migrateGlobalSlice<T extends Partial<AppSettings>>(
  settings: T,
  fromVersion: number
): T {
  const seeded = fromVersion < 2 ? migrateSeededProvider(settings) : settings;
  return fromVersion < 3 ? migrateUntouchedWebSearch(seeded) : seeded;
}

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
  "skillsEnabled"
] as const satisfies ReadonlyArray<keyof AppSettings>;

export function getGlobalProviderSettingsPath(configDir: string): string {
  return path.join(configDir, GLOBAL_PROVIDER_SETTINGS_FILE);
}

export function hasGlobalProviderSettings(configDir: string): boolean {
  return existsSync(getGlobalProviderSettingsPath(configDir));
}

/** Pick only the global provider slice from a settings object. */
export function pickGlobalProviderSettings(settings: Partial<AppSettings>): Partial<AppSettings> {
  const picked: Partial<AppSettings> = {};
  for (const key of GLOBAL_PROVIDER_SETTING_KEYS) {
    if (Object.prototype.hasOwnProperty.call(settings, key)) {
      (picked as Record<string, unknown>)[key] = settings[key];
    }
  }
  return picked;
}

/** Remove global provider fields so project settings stay workspace-local. */
export function stripGlobalProviderSettings(settings: AppSettings): AppSettings {
  const next = { ...settings };
  for (const key of GLOBAL_PROVIDER_SETTING_KEYS) {
    delete (next as Record<string, unknown>)[key];
  }
  return next;
}

/** Overlay a global provider slice onto workspace settings (global wins). */
export function mergeGlobalProviderSettings(
  base: AppSettings,
  globalSlice: Partial<AppSettings>,
  options: { preserveNonEmptySecrets?: boolean } = {}
): AppSettings {
  const picked = pickGlobalProviderSettings(globalSlice);
  if (options.preserveNonEmptySecrets) {
    // Disk always stores redacted keys; never wipe Keychain-injected values in memory.
    for (const field of API_KEY_FIELDS) {
      const incoming = picked[field];
      const current = base[field];
      if (
        (incoming === "" || incoming === undefined) &&
        typeof current === "string" &&
        current.length > 0
      ) {
        delete (picked as Record<string, unknown>)[field];
      }
    }
  }
  const merged: AppSettings = { ...base, ...picked };
  if (options.preserveNonEmptySecrets && picked.providerApiKeys) {
    merged.providerApiKeys = mergeKeyedProviderSecrets(
      base.providerApiKeys,
      picked.providerApiKeys
    );
  }
  if (options.preserveNonEmptySecrets && picked.customProviders) {
    merged.customProviders = mergeCustomSlotSecrets(
      listCustomProviderSlots(base),
      listCustomProviderSlots(merged)
    );
  }
  return withNormalizedPersonalization(migrateProviderCatalog(merged));
}

/** Disk stores catalog keys redacted (ids only): an in-memory key survives a blank incoming one. */
function mergeKeyedProviderSecrets(
  current: Record<string, string> | undefined,
  incoming: Record<string, string>
): Record<string, string> {
  const merged = { ...incoming };
  for (const [id, key] of Object.entries(current ?? {})) {
    if (key && !merged[id]) merged[id] = key;
  }
  return merged;
}

function mergeCustomSlotSecrets(
  baseSlots: CustomProviderSlot[],
  incomingSlots: CustomProviderSlot[]
): CustomProviderSlot[] {
  const previous = new Map(baseSlots.map((slot) => [slot.id, slot]));
  return incomingSlots.map((slot) => {
    const prior = previous.get(slot.id);
    if (!slot.apiKey && prior?.apiKey) return { ...slot, apiKey: prior.apiKey };
    return slot;
  });
}

/** Load the app-wide provider slice, or `{}` when missing/corrupt. */
export function loadGlobalProviderSettings(configDir: string): Partial<AppSettings> {
  return pickGlobalProviderSettings(readRawGlobalFile(configDir));
}

/**
 * Persist the provider slice globally. API key fields are redacted like project
 * settings — Swift re-injects Keychain secrets on attach.
 */
export function saveGlobalProviderSettings(
  configDir: string,
  settings: Partial<AppSettings>
): void {
  mkdirSync(configDir, { recursive: true });
  const slice = pickGlobalProviderSettings(settings);
  const safe = redactSettingsForPersistence(slice as AppSettings);
  const payload = {
    schemaVersion: GLOBAL_PROVIDER_SCHEMA_VERSION,
    ...readGlobalProjectSeed(configDir),
    ...pickGlobalProviderSettings(safe)
  };
  writeFileAtomic(getGlobalProviderSettingsPath(configDir), JSON.stringify(payload, null, 2));
}

function globalFileSchemaVersion(configDir: string): number {
  const version = readRawGlobalFile(configDir).schemaVersion;
  return typeof version === "number" ? version : 0;
}

function readRawGlobalFile(configDir: string): Record<string, unknown> {
  const filePath = getGlobalProviderSettingsPath(configDir);
  if (!existsSync(filePath)) return {};
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    return raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  } catch (error) {
    noteSuppressedError("global-provider-settings.readRawGlobalFile", error, "probe");
    return {};
  }
}

function readGlobalProjectSeed(configDir: string): Partial<AppSettings> {
  const raw = readRawGlobalFile(configDir);
  const picked: Record<string, unknown> = {};
  for (const key of GLOBAL_PROJECT_DEFAULT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) picked[key] = raw[key];
  }
  return picked;
}

/**
 * Resolve effective settings: defaults → project → app-wide slice.
 * Seeds the global file from the project on first run, and seeds any app-wide
 * key the global file does not know yet (keys moved into the slice later).
 */
export function resolveSettingsWithGlobalProvider(
  configDir: string,
  projectSettings: AppSettings
): AppSettings {
  if (!hasGlobalProviderSettings(configDir)) {
    const migrated = migrateProviderCatalog(migrateGlobalSlice(projectSettings, 0));
    saveGlobalProviderSettings(configDir, migrated);
    return migrated;
  }
  const fileVersion = globalFileSchemaVersion(configDir);
  const outdated = fileVersion < GLOBAL_PROVIDER_SCHEMA_VERSION;
  const loaded = loadGlobalProviderSettings(configDir);
  const globalSlice = outdated ? migrateGlobalSlice(loaded, fileVersion) : loaded;
  const missing = GLOBAL_PROVIDER_SETTING_KEYS.some(
    (key) => !Object.prototype.hasOwnProperty.call(globalSlice, key)
  );
  if (missing || outdated) {
    saveGlobalProviderSettings(configDir, {
      ...pickGlobalProviderSettings(projectSettings),
      ...globalSlice
    });
  }
  return mergeGlobalProviderSettings(projectSettings, globalSlice);
}
