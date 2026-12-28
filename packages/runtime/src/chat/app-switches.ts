// ── The app-held switches: app value, project override ──────────────────────
// `mcpEnabled`, `skillsEnabled` and `shellAutoApprove` have one app value for
// Chat, Code and Design (`updateGlobalProjectDefaults`); a project stores an
// override only to deviate (`project-settings.ts` resolves the two). The
// wire speaks `scope: "global" | "project"`: global writes the app value,
// project writes (or, cleared, drops) the named project's own. A change made
// in any runtime reaches the others through the app file's watcher.
import { isDeepStrictEqual } from "node:util";

import { getGlobalProviderSettingsPath } from "../settings/global-provider-settings.js";
import { GLOBAL_PROJECT_DEFAULT_KEYS } from "../settings/global-setting-keys.js";
import { loadStoredProjectScopedSettings } from "../settings/settings-persistence.js";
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
  type ProjectSettingsHost,
  projectSwitchOverrides,
  switchOverrideRoot
} from "./project-settings.js";

export type SwitchScope = IpcSwitchScope;
export type SwitchKey = GlobalProjectDefaultKey;

const SKILL_SWITCHES: readonly SwitchKey[] = ["skillsEnabled"];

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
  const origin = (key: SwitchKey): SwitchScope => (key in overrides ? "project" : "global");
  return {
    mcpEnabled: { value: effective.mcpEnabled, origin: origin("mcpEnabled") },
    skillsEnabled: { value: effective.skillsEnabled, origin: origin("skillsEnabled") },
    shellAutoApprove: { value: effective.shellAutoApprove, origin: origin("shellAutoApprove") }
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

/** Re-apply what a changed switch drives: the connectors' stacks, the skill filter, the clients' lists. */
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
    ctx.bumpSkillsVersion();
  }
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

/** Back to following the app: drop the project's override of `keys`. */
export function clearSwitchOverrides(
  ctx: SwitchHost,
  root: string | undefined,
  keys: readonly string[]
): void {
  const project = switchOverrideRoot(ctx, root);
  if (!project) throw new Error("Only a project has overrides to clear");
  const named = GLOBAL_PROJECT_DEFAULT_KEYS.filter((key) => keys.includes(key));
  const before = projectSettingsFor(ctx, root);
  clearProjectSettingsFor(ctx, project, named);
  applySwitchEffects(ctx, project, differingKeys(before, projectSettingsFor(ctx, root), named));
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
