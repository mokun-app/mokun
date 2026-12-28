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
 * API key *values* are blank here; the clients' own stores and the sealed vault
 * (`provider-key-vault.ts`) hold them.
 */

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { AppSettings } from "./app-settings.js";
import type { CustomProviderSlot } from "./provider-entry-types.js";
import { withNormalizedPersonalization } from "./personalization.js";
import { listCustomProviderSlots, migrateProviderCatalog } from "./provider-catalog-settings.js";
import {
  GLOBAL_PROJECT_DEFAULT_KEYS,
  GLOBAL_PROVIDER_SETTING_KEYS
} from "./global-setting-keys.js";
import { defaultProviderId } from "../models/role-provider-policy.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { API_KEY_FIELDS, redactSettingsForPersistence } from "./settings-redaction.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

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
