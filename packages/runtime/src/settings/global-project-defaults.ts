/**
 * The app's own value of the project-scoped switches
 * (`GLOBAL_PROJECT_DEFAULT_KEYS`): one answer for Chat, Code and Design. A
 * project resolves a switch as its stored override, else this value, else the
 * default; it stores one only to deviate. The values live in the app-wide
 * provider file (`global-provider-settings.ts`); every process writes them
 * read-modify-write, so two runtimes never lose each other's switch.
 */

import { existsSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

import { type AppSettings } from "./app-settings.js";
import { defaultSettings } from "./default-settings.js";
import { updateFileAtomic } from "../utils/atomic-write.js";
import { getGlobalProviderSettingsPath } from "./global-provider-settings.js";
import { GLOBAL_PROJECT_DEFAULT_KEYS } from "./global-setting-keys.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type GlobalProjectDefaultKey = (typeof GLOBAL_PROJECT_DEFAULT_KEYS)[number];
type AppSwitches = Partial<Pick<AppSettings, GlobalProjectDefaultKey>>;

/** What every switch is while the app file stores nothing for it. */
const APP_DEFAULTS = {
  mcpEnabled: defaultSettings.mcpEnabled,
  skillsEnabled: defaultSettings.skillsEnabled,
  shellAutoApprove: defaultSettings.shellAutoApprove,
  shellOsSandboxMode: defaultSettings.shellOsSandboxMode ?? "off",
  shellSandboxFullNetwork: defaultSettings.shellSandboxFullNetwork === true,
  shellSandboxLocalServers: defaultSettings.shellSandboxLocalServers !== false
} satisfies Record<GlobalProjectDefaultKey, unknown>;

const SANDBOX_MODES: readonly unknown[] = ["off", "prefer", "require"];

function validValue(key: GlobalProjectDefaultKey, value: unknown): boolean {
  return key === "shellOsSandboxMode" ? SANDBOX_MODES.includes(value) : typeof value === "boolean";
}

function parseObject(text: string | undefined): Record<string, unknown> | undefined {
  if (text === undefined || text.trim() === "") return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch (error) {
    noteSuppressedError("global-project-defaults.parseObject", error, "probe");
    return undefined;
  }
}

/** The switches the app file stores; a key it lacks (or holds in a wrong shape) is absent. */
export function loadGlobalProjectDefaults(configDir: string): AppSwitches {
  const file = getGlobalProviderSettingsPath(configDir);
  if (!existsSync(file)) return {};
  const raw = parseObject(readFileSync(file, "utf8")) ?? {};
  const picked: Record<string, unknown> = {};
  for (const key of GLOBAL_PROJECT_DEFAULT_KEYS) {
    if (validValue(key, raw[key])) picked[key] = raw[key];
  }
  return picked;
}

/** The app's value of every switch: what the file stores, else the default. */
export function resolveGlobalProjectDefaults(configDir: string): Required<AppSwitches> {
  return { ...APP_DEFAULTS, ...loadGlobalProjectDefaults(configDir) };
}

/** The switches of `settings`, nothing else. */
export function pickGlobalProjectDefaults(settings: Partial<AppSettings>): AppSwitches {
  const picked: Record<string, unknown> = {};
  for (const key of GLOBAL_PROJECT_DEFAULT_KEYS) {
    if (validValue(key, settings[key])) picked[key] = settings[key];
  }
  return picked;
}

/**
 * Store the switches of `patch` (other keys are ignored) in the app file,
 * leaving every other key of it as another process wrote it. Returns the keys
 * whose stored value changed. A file that does not parse is left alone.
 */
export function updateGlobalProjectDefaults(
  configDir: string,
  patch: Partial<AppSettings>
): GlobalProjectDefaultKey[] {
  const picked = pickGlobalProjectDefaults(patch) as Record<string, unknown>;
  const changed: GlobalProjectDefaultKey[] = [];
  updateFileAtomic(getGlobalProviderSettingsPath(configDir), (current) => {
    const raw = parseObject(current);
    if (!raw) throw new Error("provider-settings.json is not readable; switches were not saved");
    changed.length = 0;
    const next = { ...raw };
    for (const key of GLOBAL_PROJECT_DEFAULT_KEYS) {
      if (!(key in picked) || isDeepStrictEqual(raw[key], picked[key])) continue;
      next[key] = picked[key];
      changed.push(key);
    }
    return changed.length > 0 ? JSON.stringify(next, null, 2) : undefined;
  });
  return changed;
}
