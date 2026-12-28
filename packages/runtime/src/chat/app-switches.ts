// ── The app-held switches: app value, project override ──────────────────────
// The switches of `GLOBAL_PROJECT_DEFAULT_KEYS` have one app value for
// Chat, Code and Design (`updateGlobalProjectDefaults`); a project stores an
// override only to deviate (`project-settings.ts` resolves the two). The
// wire speaks `scope: "global" | "project"`: global writes the app value,
// project writes (or, cleared, drops) the named project's own. A change made
// in any runtime reaches the others through the app file's watcher.
import { isDeepStrictEqual } from "node:util";

import { getGlobalProviderSettingsPath } from "../settings/global-provider-settings.js";
import { GLOBAL_PROJECT_DEFAULT_KEYS } from "../settings/global-setting-keys.js";
import { defaultSettings } from "../settings/default-settings.js";
import {
  PROJECT_SCOPED_SETTING_KEYS,
  loadStoredProjectScopedSettings
} from "../settings/settings-persistence.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  pickGlobalProjectDefaults,
  resolveGlobalProjectDefaults,
  updateGlobalProjectDefaults,
  type GlobalProjectDefaultKey
} from "../settings/global-project-defaults.js";
import type { AppSettings } from "../settings/app-settings.js";
import type { IpcSwitchScope, IpcSwitchesWire } from "../contracts/switch-wire.js";

import { watchMcpConfig } from "../mcp/mcp-config-watch.js";
import {
  clearProjectSettingsFor,
  persistProjectSettingsFor,
  projectSettingsFor,
  projectSettingsRoot,
  type ProjectSettingsHost,
  projectSwitchOverrides,
  storedProjectSettings,
  switchOverrideRoot
} from "./project-settings.js";

export type SwitchScope = IpcSwitchScope;
export type SwitchKey = GlobalProjectDefaultKey;

const SKILL_SWITCHES: readonly SwitchKey[] = ["skillsEnabled"];

/** What a chat project inherits from the general chats rather than from the app. */
const INHERITED_MEMORY_KEYS = [
  "autoMemoryEnabled",
  "projectKnowledgeEnabled",
  "projectRerankerEnabled"
] as const satisfies ReadonlyArray<(typeof PROJECT_SCOPED_SETTING_KEYS)[number]>;
type InheritedMemoryKey = (typeof INHERITED_MEMORY_KEYS)[number];

/** What a switch change reads and drives in the process: its settings, the connectors' stacks and the skill filter. */
export interface SwitchHost extends ProjectSettingsHost {
  mcpStacks: { reload(root?: string): Promise<void>; reloadAll(root?: string): Promise<void> };
  applySkillFilter: (root?: string) => void;
  bumpSkillsVersion: () => void;
}

/** The `keys` whose value in `after` differs from `before`. */
function differingKeys<K extends keyof AppSettings>(
  before: Partial<AppSettings>,
  after: Partial<AppSettings>,
  keys: readonly K[]
): K[] {
  return keys.filter((key) => !isDeepStrictEqual(before[key], after[key]));
}

/** Each switch with its effective value for `root` and who decides it. */
export function switchesOf(ctx: SwitchHost, root: string | undefined): IpcSwitchesWire {
  const effective = projectSettingsFor(ctx, root);
  const overrides = projectSwitchOverrides(ctx, root);
  const wire = <Value>(key: SwitchKey, value: Value) => ({
    value,
    origin: key in overrides ? ("project" as const) : ("global" as const)
  });
  return {
    mcpEnabled: wire("mcpEnabled", effective.mcpEnabled),
    skillsEnabled: wire("skillsEnabled", effective.skillsEnabled),
    shellAutoApprove: wire("shellAutoApprove", effective.shellAutoApprove),
    shellOsSandboxMode: wire(
      "shellOsSandboxMode",
      effective.shellOsSandboxMode ?? defaultSettings.shellOsSandboxMode ?? "off"
    ),
    shellSandboxFullNetwork: wire(
      "shellSandboxFullNetwork",
      effective.shellSandboxFullNetwork === true
    ),
    shellSandboxLocalServers: wire(
      "shellSandboxLocalServers",
      effective.shellSandboxLocalServers !== false
    ),
    ...inheritedMemorySwitches(ctx, root, effective)
  };
}

/** The memory switches of a chat project, which inherits them from the general chats; nothing elsewhere. */
function inheritedMemorySwitches(
  ctx: SwitchHost,
  root: string | undefined,
  effective: AppSettings
): Pick<IpcSwitchesWire, InheritedMemoryKey> {
  const project = projectSettingsRoot(ctx, root);
  if (!project) return {};
  const stored = storedProjectSettings(ctx, project);
  const wire = (key: InheritedMemoryKey) => {
    const deviates = stored[key] !== undefined && stored[key] !== ctx.settings[key];
    return { value: effective[key], origin: deviates ? ("project" as const) : ("global" as const) };
  };
  return {
    autoMemoryEnabled: wire("autoMemoryEnabled"),
    projectKnowledgeEnabled: wire("projectKnowledgeEnabled"),
    projectRerankerEnabled: wire("projectRerankerEnabled")
  };
}

/** What the project at `root` switches off for itself: connector names and skill ids. Empty for no project. */
export function projectDisabled(
  ctx: ProjectSettingsHost,
  root: string | undefined
): { mcpServers: string[]; skills: string[] } {
  const project = switchOverrideRoot(ctx, root);
  const stored = project ? loadStoredProjectScopedSettings(project, ctx.configDir) : {};
  return {
    mcpServers: stored.projectDisabledMcpServers ?? [],
    skills: stored.projectDisabledSkills ?? []
  };
}

/**
 * Switch `name` off (`off`) or on again in the project's own list; the list's
 * key leaves the file when it empties. Reloads nothing: the caller applies
 * the effect it owns (`ctx.mcpStacks.reload`, `applySkillFilter`).
 */
export function setProjectDisabled(
  ctx: ProjectSettingsHost,
  root: string | undefined,
  key: "projectDisabledMcpServers" | "projectDisabledSkills",
  name: string,
  off: boolean
): void {
  const project = switchOverrideRoot(ctx, root);
  if (!project) throw new Error("Switching one off for a project needs the project it belongs to");
  const current = loadStoredProjectScopedSettings(project, ctx.configDir)[key] ?? [];
  const next = (off ? [...new Set([...current, name])] : current.filter((n) => n !== name)).sort();
  if (isDeepStrictEqual(next, current)) return;
  if (next.length === 0) clearProjectSettingsFor(ctx, project, [key]);
  else persistProjectSettingsFor(ctx, project, { [key]: next });
}

/** Re-apply what a changed switch drives: the connectors' stacks, the skill filter, the clients' pages. */
export function applySwitchEffects(
  ctx: SwitchHost,
  root: string | undefined,
  changed: readonly string[]
): void {
  if (changed.includes("mcpEnabled")) {
    const reload = root === undefined ? ctx.mcpStacks.reloadAll() : ctx.mcpStacks.reload(root);
    void reload.catch((error: unknown) => {
      noteSuppressedError("app-switches.applySwitchEffects", error, "probe");
    });
  }
  if (changed.some((key) => SKILL_SWITCHES.includes(key as SwitchKey))) {
    ctx.applySkillFilter(root);
  }
  // Clients read the switches and their origins again when this moves.
  if (changed.length > 0) ctx.bumpSkillsVersion();
}

/**
 * Write `patch` (its switches only) at `scope`. Global: the app value, every
 * project that follows it changes. Project: the override of the project at
 * `root`, which must be a chat project or the process root. `effects: false`
 * is for a caller that re-applies the filter itself.
 */
export function storeSwitches(
  ctx: SwitchHost,
  scope: SwitchScope,
  root: string | undefined,
  patch: Partial<AppSettings>,
  options: { effects?: boolean } = {}
): void {
  const effects = options.effects !== false;
  const picked = pickGlobalProjectDefaults(patch);
  if (scope === "global") {
    const changed = updateGlobalProjectDefaults(ctx.configDir, picked);
    if (changed.length === 0) return;
    ctx.settings = { ...ctx.settings, ...picked };
    if (effects) applySwitchEffects(ctx, undefined, changed);
    return;
  }
  const project = switchOverrideRoot(ctx, root);
  if (!project) throw new Error("A project override needs the project it belongs to");
  const changed = differingKeys(
    projectSettingsFor(ctx, root),
    picked,
    GLOBAL_PROJECT_DEFAULT_KEYS.filter((key) => key in picked)
  );
  persistProjectSettingsFor(ctx, project, picked);
  if (effects) applySwitchEffects(ctx, project, changed);
}

/** Back to following the app: drop the project's own value of `keys`. Returns the keys whose effective value changed. */
export function clearSwitchOverrides(
  ctx: SwitchHost,
  root: string | undefined,
  keys: readonly string[]
): Array<keyof AppSettings> {
  const project = switchOverrideRoot(ctx, root);
  if (!project) throw new Error("Only a project has overrides to clear");
  // Only a chat project inherits its memory switches; elsewhere they have no other value to follow.
  const inherited = projectSettingsRoot(ctx, root) ? INHERITED_MEMORY_KEYS : [];
  const named = [...GLOBAL_PROJECT_DEFAULT_KEYS, ...inherited].filter((key) => keys.includes(key));
  const before = projectSettingsFor(ctx, root);
  clearProjectSettingsFor(ctx, project, named);
  const changed = differingKeys(before, projectSettingsFor(ctx, root), named);
  applySwitchEffects(ctx, project, changed);
  return changed;
}

/** Take the app value another runtime stored into this process, and apply what it changes. */
export function adoptAppSwitches(ctx: SwitchHost): void {
  const stored = resolveGlobalProjectDefaults(ctx.configDir);
  const changed = differingKeys(ctx.settings, stored, GLOBAL_PROJECT_DEFAULT_KEYS);
  if (changed.length === 0) return;
  ctx.settings = { ...ctx.settings, ...stored };
  applySwitchEffects(ctx, undefined, changed);
}

/** Follow the app file for switches changed by another runtime of this app. */
export function watchAppSwitches(ctx: SwitchHost): { close: () => void } {
  return watchMcpConfig([getGlobalProviderSettingsPath(ctx.configDir)], () => {
    try {
      adoptAppSwitches(ctx);
    } catch (error) {
      noteSuppressedError("app-switches.watch", error, "best-effort");
    }
  });
}
