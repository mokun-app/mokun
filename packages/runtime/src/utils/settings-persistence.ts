import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, realpathSync, statSync } from "node:fs";
import { defaultSettings, normalizeAppearanceThemeId, type AppSettings } from "../agent/theme.js";
import {
  readTrustStoreFile,
  workspaceTrustKey,
  writeTrustStoreFile
} from "../mcp/project-trust.js";
import { writeFileAtomic } from "./atomic-write.js";
import { canonicalJson } from "./canonical-json.js";
import {
  GLOBAL_PROJECT_DEFAULT_KEYS,
  GLOBAL_PROVIDER_SETTING_KEYS,
  GLOBAL_UNSEEDABLE_KEYS
} from "./global-provider-settings.js";
import { PROJECT_SAFE_SETTING_KEYS, USER_CONSENT_SETTING_KEYS } from "./project-setting-keys.js";
import { API_KEY_FIELDS, redactSettingsForPersistence } from "./settings-redaction.js";
import { noteSuppressedError } from "./unknown-error.js";

const MOKUN_DIR = ".mokun";

const SETTINGS_FILE = "settings.json";

export function getProjectSettingsPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, MOKUN_DIR, SETTINGS_FILE);
}

/**
 * The keys a chat project decides for itself (Customize › "This project"). A
 * chat runtime serves several projects, so each has its own value in its own
 * `.mokun/settings.json`; a project that stores none inherits the process
 * root's. Every key belongs to one of the layers above.
 */
export const PROJECT_SCOPED_SETTING_KEYS = [
  "mcpEnabled",
  "skillsEnabled",
  "autoMemoryEnabled",
  "projectKnowledgeEnabled",
  "projectRerankerEnabled"
] as const satisfies ReadonlyArray<keyof AppSettings>;

const SEAL_FILE = "project-settings-seal.json";
const UNSEEDABLE_KEYS: ReadonlySet<string> = new Set(GLOBAL_UNSEEDABLE_KEYS);
const KNOWN_KEYS: ReadonlySet<string> = new Set(
  [
    ...GLOBAL_PROVIDER_SETTING_KEYS,
    ...PROJECT_SAFE_SETTING_KEYS,
    ...USER_CONSENT_SETTING_KEYS
  ].filter((key) => !UNSEEDABLE_KEYS.has(key))
);

/** Workspace seal key → consent key → digest of the value Mokun wrote. */
type SealStore = Record<string, Record<string, string>>;

function sealKey(workspaceRoot: string): string {
  let real = workspaceRoot;
  try {
    real = realpathSync(workspaceRoot);
  } catch (error) {
    noteSuppressedError("settings-persistence.sealKey", error, "probe");
  }
  return workspaceTrustKey(real);
}

function valueDigest(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

const DEFAULTS_BY_KEY: Readonly<Record<string, unknown>> = { ...defaultSettings };

function isDeviation(key: string, value: unknown): boolean {
  return value !== undefined && !isDeepStrictEqual(value, DEFAULTS_BY_KEY[key]);
}

const APP_DEFAULTED_KEYS: ReadonlySet<string> = new Set(GLOBAL_PROJECT_DEFAULT_KEYS);

/**
 * Whether a stored consent value is a decision that needs Mokun's seal. A
 * switch the app holds a value for decides against that value, not the
 * default: even a stored default overrides it, so it is sealed like any other.
 */
function needsSeal(key: string, value: unknown): boolean {
  return value !== undefined && (APP_DEFAULTED_KEYS.has(key) || isDeviation(key, value));
}

/**
 * A consent value is the user's own only when Mokun sealed it: the seal lives
 * in the user config dir, keyed by the workspace's real path, so a value that
 * arrived with a clone or from a shell command never matches one.
 */
function readSeals(configDir: string, workspaceRoot: string): Record<string, string> {
  const store = readTrustStoreFile<SealStore>(configDir, SEAL_FILE, () => ({}));
  const seals = store[sealKey(workspaceRoot)];
  return seals && typeof seals === "object" ? seals : {};
}

function writeSeals(configDir: string, workspaceRoot: string, seals: Record<string, string>): void {
  const store = readTrustStoreFile<SealStore>(configDir, SEAL_FILE, () => ({}));
  const key = sealKey(workspaceRoot);
  if (isDeepStrictEqual(store[key] ?? {}, seals)) return;
  writeTrustStoreFile(configDir, SEAL_FILE, { ...store, [key]: seals });
}

/** The consent keys of `stored` whose deviating value carries no matching seal. */
function unsealedConsentKeys(
  stored: Record<string, unknown>,
  seals: Record<string, string>
): string[] {
  return USER_CONSENT_SETTING_KEYS.filter(
    (key) => needsSeal(key, stored[key]) && seals[key] !== valueDigest(stored[key])
  );
}

/** Drop what a project file may not decide: unclassified or unseedable keys, and unsealed consent values. */
function admitProjectKeys(
  raw: Record<string, unknown>,
  configDir: string,
  workspaceRoot: string
): Record<string, unknown> {
  const admitted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (KNOWN_KEYS.has(key)) admitted[key] = value;
  }
  const unsealed = unsealedConsentKeys(admitted, readSeals(configDir, workspaceRoot));
  for (const key of unsealed) delete admitted[key];
  // An unsealed value equal to the default is a leftover, not a decision: it follows the app, quietly.
  const ignored = unsealed.filter((key) => isDeviation(key, raw[key]));
  if (ignored.length === 0) return admitted;
  console.warn(
    `[settings] ignoring ${ignored.join(", ")} from ${getProjectSettingsPath(workspaceRoot)}: not set from Mokun`
  );
  return admitted;
}

/**
 * Load settings from .mokun/settings.json in the project root, merging with
 * defaults. The file is repo-shippable, so only keys it may decide are read.
 */
export function loadProjectSettings(workspaceRoot: string, configDir: string): AppSettings {
  const filePath = getProjectSettingsPath(workspaceRoot);
  if (!existsSync(filePath)) return { ...defaultSettings };
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf-8")) as Record<string, unknown>;
    const raw = admitProjectKeys(parsed, configDir, workspaceRoot);
    const merged = { ...defaultSettings, ...(raw as Partial<AppSettings>) };
    merged.themeId = normalizeAppearanceThemeId(
      (typeof raw.themeId === "string" ? raw.themeId : undefined) ?? merged.themeId
    );
    return merged;
  } catch {
    return { ...defaultSettings };
  }
}

function readStoredSettings(filePath: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, "utf-8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch (error) {
    noteSuppressedError("settings-persistence.readStoredSettings", error, "probe");
    return undefined;
  }
}

/** A value that equals the default, or the blank a redacted secret leaves behind. */
function isUnsetValue(value: unknown, defaultValue: unknown): boolean {
  return isDeepStrictEqual(value, defaultValue) || (value === "" && defaultValue === undefined);
}

/**
 * The file content for `settings`: keys already stored keep their position and
 * take the new value, a key the file lacks is appended only when it differs
 * from the default (load merges defaults back, so an omitted key means the
 * same).
 */
function projectSettingsFileContent(
  stored: Record<string, unknown> | undefined,
  settings: Record<string, unknown>,
  original: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(stored ?? {})) {
    if (settings[key] !== undefined) out[key] = settings[key];
  }
  for (const [key, value] of Object.entries(settings)) {
    if (key in out || value === undefined) continue;
    // A redacted secret is blank in the file; it is worth a key only when a real value was blanked.
    const unredacted = API_KEY_FIELDS.some((field) => field === key) ? original[key] : value;
    if (isUnsetValue(unredacted, DEFAULTS_BY_KEY[key])) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Persist settings to .mokun/settings.json — API key fields are stripped before
 * writing. The file is tracked in user projects, so a save that changes no
 * value writes nothing and one that does touches only the keys it must. Every
 * save seals the consent values the caller set, one digest per key; a value
 * load ignored stays on disk as it was (see `loadProjectSettings`).
 */
export function saveProjectSettingsOrThrow(
  workspaceRoot: string,
  settings: AppSettings,
  configDir: string
): void {
  const filePath = getProjectSettingsPath(workspaceRoot);
  const stored = existsSync(filePath) ? readStoredSettings(filePath) : undefined;
  // A value load ignored stays on disk untouched unless the caller changed it.
  const next: Record<string, unknown> = { ...settings };
  const kept = new Set<string>();
  for (const key of unsealedConsentKeys(stored ?? {}, readSeals(configDir, workspaceRoot))) {
    if (isDeviation(key, next[key])) continue;
    next[key] = stored?.[key];
    kept.add(key);
  }
  const content = projectSettingsFileContent(stored, redactSettingsForPersistence(next), next);
  // The switches the app holds are the project's own override only: a full save never writes or drops one.
  const carried: Record<string, string> = {};
  const priorSeals = readSeals(configDir, workspaceRoot);
  for (const key of GLOBAL_PROJECT_DEFAULT_KEYS) {
    if (stored && key in stored) content[key] = stored[key];
    else delete content[key];
    const seal = priorSeals[key];
    if (seal !== undefined) carried[key] = seal;
  }
  if (!stored || !isDeepStrictEqual(stored, content)) {
    writeFileAtomic(filePath, JSON.stringify(content, null, 2));
  }
  const seals: Record<string, string> = { ...carried };
  for (const key of USER_CONSENT_SETTING_KEYS) {
    if (APP_DEFAULTED_KEYS.has(key)) continue;
    if (!kept.has(key) && isDeviation(key, content[key])) seals[key] = valueDigest(content[key]);
  }
  writeSeals(configDir, workspaceRoot, seals);
}

/** Persist settings to .mokun/settings.json — API key fields are stripped before writing. */
export function saveProjectSettings(
  workspaceRoot: string,
  settings: AppSettings,
  configDir: string
): void {
  try {
    saveProjectSettingsOrThrow(workspaceRoot, settings, configDir);
  } catch (error) {
    // Non-fatal — settings just won't persist this session.
    noteSuppressedError("settings-persistence.saveProjectSettings", error);
  }
}

/** Change stamp of a project's settings file (`-` when it has none). */
export function projectSettingsStamp(workspaceRoot: string): string {
  const stat = statSync(getProjectSettingsPath(workspaceRoot), { throwIfNoEntry: false });
  return stat ? `${stat.mtimeMs}:${stat.size}` : "-";
}

/**
 * The project-scoped keys a project's file stores and may decide (a consent
 * value without Mokun's seal is dropped like on load). A key the file lacks is
 * absent, so the caller can tell "inherit" from "set to the default".
 */
export function loadStoredProjectScopedSettings(
  workspaceRoot: string,
  configDir: string
): Partial<AppSettings> {
  const filePath = getProjectSettingsPath(workspaceRoot);
  const stored = existsSync(filePath) ? readStoredSettings(filePath) : undefined;
  if (!stored) return {};
  const admitted = admitProjectKeys(stored, configDir, workspaceRoot);
  const picked: Record<string, unknown> = {};
  for (const key of PROJECT_SCOPED_SETTING_KEYS) {
    if (admitted[key] !== undefined) picked[key] = admitted[key];
  }
  return picked as Partial<AppSettings>;
}

/**
 * The app-defaulted switches as a process root's own file held them
 * before the app owned them, read the way the old load did: a value is the
 * user's when it carries Mokun's seal or equals the default (which never
 * needed one). `unverified` names a deviating value without a matching seal
 * (or whose seal store could not be read): it decided nothing then, it stays
 * on disk now, and nothing may delete it.
 */
export function readLegacySwitches(
  workspaceRoot: string,
  configDir: string
): { honoured: Partial<AppSettings>; unverified: string[] } {
  const filePath = getProjectSettingsPath(workspaceRoot);
  const stored = existsSync(filePath) ? readStoredSettings(filePath) : undefined;
  const seals = readSeals(configDir, workspaceRoot);
  const honoured: Record<string, unknown> = {};
  const unverified: string[] = [];
  for (const key of GLOBAL_PROJECT_DEFAULT_KEYS) {
    const value = stored?.[key];
    if (value === undefined) continue;
    if (!isDeviation(key, value) || seals[key] === valueDigest(value)) honoured[key] = value;
    else unverified.push(key);
  }
  return { honoured: honoured as Partial<AppSettings>, unverified };
}

/**
 * Write exactly the project-scoped keys of `patch` into the project's file, each
 * one explicitly (a value equal to the default still overrides what the project
 * would inherit), and seal the consent values like a full save does. Other keys
 * of the file and other seals stay as they are.
 */
export function saveProjectScopedSettingsOrThrow(
  workspaceRoot: string,
  patch: Partial<AppSettings>,
  configDir: string
): void {
  const filePath = getProjectSettingsPath(workspaceRoot);
  const stored = (existsSync(filePath) ? readStoredSettings(filePath) : undefined) ?? {};
  const content: Record<string, unknown> = { ...stored };
  const patched: string[] = [];
  for (const key of PROJECT_SCOPED_SETTING_KEYS) {
    const value = (patch as Record<string, unknown>)[key];
    if (value === undefined) continue;
    content[key] = value;
    patched.push(key);
  }
  if (patched.length === 0) return;
  if (!isDeepStrictEqual(stored, content)) {
    writeFileAtomic(filePath, JSON.stringify(content, null, 2));
  }
  const seals = { ...readSeals(configDir, workspaceRoot) };
  for (const key of USER_CONSENT_SETTING_KEYS) {
    if (!patched.includes(key)) continue;
    if (needsSeal(key, content[key])) seals[key] = valueDigest(content[key]);
    else delete seals[key];
  }
  writeSeals(configDir, workspaceRoot, seals);
}

/**
 * Drop the project-scoped keys `keys` from the project's file and their seals:
 * the project follows what it would inherit again. A key the file lacks is a
 * no-op; other keys and seals stay.
 */
export function clearProjectScopedSettingsOrThrow(
  workspaceRoot: string,
  keys: readonly (keyof AppSettings)[],
  configDir: string
): void {
  const scoped = keys.filter((key) =>
    (PROJECT_SCOPED_SETTING_KEYS as readonly string[]).includes(key)
  );
  const filePath = getProjectSettingsPath(workspaceRoot);
  const stored = existsSync(filePath) ? readStoredSettings(filePath) : undefined;
  if (stored && scoped.some((key) => key in stored)) {
    const content = { ...stored };
    for (const key of scoped) delete content[key];
    writeFileAtomic(filePath, JSON.stringify(content, null, 2));
  }
  const seals = { ...readSeals(configDir, workspaceRoot) };
  for (const key of scoped) delete seals[key];
  writeSeals(configDir, workspaceRoot, seals);
}
