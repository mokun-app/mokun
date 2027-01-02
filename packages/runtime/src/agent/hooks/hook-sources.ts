/**
 * What the Hooks page shows and does: every hook of a project by the file or
 * plugin that declares it, whether the user approved it and whether it is
 * switched on, and the user's answers to both.
 */

import {
  recordProjectHooksTrust,
  resolveProjectHooksTrust,
  type ProjectHooksTrustState,
  type ProjectHooksTrustStatus
} from "../../hooks/project-hooks-trust.js";
import type { MokunProjectHooksConfig } from "../../hooks/hook-config-types.js";
import { MOKUN_HOOK_EVENTS } from "../../hooks/hooks-config-normalize.js";
import {
  getProjectHooksPath,
  layerPaths,
  loadProjectHooks,
  PROJECT_HOOKS_SOURCE,
  readProjectHooksJson,
  saveProjectHooksJson,
  type HookLayerOverrides
} from "./hook-config.js";
import {
  loadImportedClaudeHooks,
  loadUserHooks,
  USER_HOOKS_SOURCE,
  type ImportedHookPart,
  type SkippedClaudeHook
} from "./hook-layers.js";
import {
  hookSwitchId,
  readHookSwitches,
  setHookSwitch,
  type HookSwitches
} from "./hook-switches.js";
import { isPathInsideRoot } from "../../utils/path-inside-root.js";
import { approveImportedHooks, judgeImportedHooks } from "./imported-hooks-consent.js";

export interface HookView {
  /** Names the hook's switch. */
  id: string;
  event: string;
  /** As the declaring file spells it. */
  matcher?: string;
  command: string;
  /** False when the user switched it off; what the main switch does is `ProjectHooksPayload.enabled`. */
  on: boolean;
}

/** The hooks of one file or plugin. */
export interface HookSourceView {
  id: string;
  kind: "user" | "project" | ImportedHookPart["kind"];
  /** The declaring file. */
  path: string;
  /** Plugins only. */
  name?: string;
  state: Exclude<ProjectHooksTrustState, "inactive">;
  /** What `trustHookSource` echoes to allow exactly these hooks; absent when nothing waits. */
  hash?: string;
  hooks: HookView[];
}

export interface HookSourceApproval {
  sourceId: string;
  hash: string;
  /** The ticked ones, when the user chose among the hooks of the source. */
  hookIds?: string[];
}

export interface ProjectHooksPayload {
  path: string;
  json: string;
  trust: ProjectHooksTrustStatus;
  /** The project's main switch. */
  enabled: boolean;
  sources: HookSourceView[];
  /** Declared hooks Mokun has no equivalent for; they never run. */
  skipped?: SkippedClaudeHook[];
}

function hookViews(
  sourceId: string,
  config: MokunProjectHooksConfig,
  { off }: HookSwitches
): HookView[] {
  if (config.enabled !== true) return [];
  return MOKUN_HOOK_EVENTS.flatMap((event) =>
    (config.hooks?.[event] ?? []).flatMap(({ matcher, declaredMatcher, hooks }) =>
      hooks.map(({ command }) => {
        const id = hookSwitchId(sourceId, event, matcher, command);
        const shown = declaredMatcher ?? matcher;
        return { id, event, ...(shown ? { matcher: shown } : {}), command, on: !off.has(id) };
      })
    )
  );
}

/** `plugin:kit@market` → `kit`. */
function pluginNameOf(part: ImportedHookPart): string {
  const key = part.id.slice(part.id.indexOf(":") + 1);
  const at = key.lastIndexOf("@");
  return at > 0 ? key.slice(0, at) : key;
}

export function describeProjectHooks(
  configDir: string,
  workspaceRoot: string,
  overrides?: HookLayerOverrides
): ProjectHooksPayload {
  const paths = layerPaths(configDir, workspaceRoot, overrides);
  const switches = readHookSwitches(configDir, workspaceRoot);
  const project = loadProjectHooks(workspaceRoot);
  const trust = resolveProjectHooksTrust(configDir, workspaceRoot, project);
  const imported = loadImportedClaudeHooks(paths);
  const user = loadUserHooks(configDir);
  const waiting = (state: ProjectHooksTrustState, hash: string | undefined) =>
    hash && state !== "trusted" ? { hash } : {};
  const sources: HookSourceView[] = [
    ...(user
      ? [
          {
            id: USER_HOOKS_SOURCE,
            kind: "user" as const,
            path: user.path,
            state: "trusted" as const,
            hooks: hookViews(USER_HOOKS_SOURCE, user.config, switches)
          }
        ]
      : []),
    ...(trust.state === "inactive"
      ? []
      : [
          {
            id: PROJECT_HOOKS_SOURCE,
            kind: "project" as const,
            path: getProjectHooksPath(workspaceRoot),
            state: trust.state,
            ...waiting(trust.state, trust.hooksHash),
            hooks: hookViews(PROJECT_HOOKS_SOURCE, project, switches)
          }
        ]),
    ...judgeImportedHooks(configDir, workspaceRoot, imported).map(({ part, hash, state }) => ({
      id: part.id,
      kind: part.kind,
      path: part.path,
      ...(part.kind === "plugin" ? { name: pluginNameOf(part) } : {}),
      state,
      ...waiting(state, hash),
      hooks: hookViews(part.id, part.config, switches)
    }))
  ];
  return {
    path: getProjectHooksPath(workspaceRoot),
    json: readProjectHooksJson(workspaceRoot),
    trust,
    enabled: !switches.allOff,
    sources: sources.filter(({ hooks }) => hooks.length > 0),
    ...(imported.skipped.length > 0 ? { skipped: imported.skipped } : {})
  };
}

/**
 * Hooks the project waits with: its own ones nobody decided on, and ones that
 * were allowed and changed since. What the user's own setup brings into every
 * project is no news about this one; a hook that is switched off is decided.
 */
export function waitingProjectHooks(
  configDir: string,
  workspaceRoot: string,
  overrides?: HookLayerOverrides
): HookSourceView[] {
  const { enabled, sources } = describeProjectHooks(configDir, workspaceRoot, overrides);
  if (!enabled) return [];
  return sources
    .filter(
      ({ hash, state, path }) =>
        hash && (state === "changed" || isPathInsideRoot(workspaceRoot, path))
    )
    .map((source) => ({ ...source, hooks: source.hooks.filter(({ on }) => on) }))
    .filter(({ hooks }) => hooks.length > 0);
}

/**
 * The user allowed the hooks of one source as they were shown. Recorded only
 * when `hash` still matches the files on disk: an edit between showing and
 * allowing needs a fresh look. With `hookIds` only those may run: the others
 * of the source are switched off before the approval counts.
 */
export function trustHookSource(
  configDir: string,
  workspaceRoot: string,
  { sourceId, hash, hookIds }: HookSourceApproval,
  overrides?: HookLayerOverrides
): ProjectHooksPayload {
  const changed = () =>
    new Error("These hooks changed since they were shown — look at them again.");
  const keepOnly = (chosen: readonly string[] | undefined) => {
    if (!chosen) return;
    const { sources } = describeProjectHooks(configDir, workspaceRoot, overrides);
    for (const { id, on } of sources.find((source) => source.id === sourceId)?.hooks ?? []) {
      const wanted = chosen.includes(id);
      if (wanted !== on) setHookSwitch(configDir, workspaceRoot, { hookId: id, on: wanted });
    }
  };
  if (sourceId === PROJECT_HOOKS_SOURCE) {
    const config = loadProjectHooks(workspaceRoot);
    const { hooksHash } = resolveProjectHooksTrust(configDir, workspaceRoot, config);
    if (hooksHash !== hash) throw changed();
    keepOnly(hookIds);
    recordProjectHooksTrust(configDir, workspaceRoot, config);
  } else {
    const paths = layerPaths(configDir, workspaceRoot, overrides);
    const judged = judgeImportedHooks(configDir, workspaceRoot, loadImportedClaudeHooks(paths));
    const shown = judged.find((entry) => entry.part.id === sourceId && entry.hash === hash);
    if (!shown) throw changed();
    keepOnly(hookIds);
    approveImportedHooks(configDir, workspaceRoot, shown);
  }
  return describeProjectHooks(configDir, workspaceRoot, overrides);
}

/** The user switched one hook, or all of the project's (no `hookId`). */
export function switchProjectHook(
  configDir: string,
  workspaceRoot: string,
  change: { hookId?: string | undefined; on: boolean },
  overrides?: HookLayerOverrides
): ProjectHooksPayload {
  setHookSwitch(configDir, workspaceRoot, change);
  return describeProjectHooks(configDir, workspaceRoot, overrides);
}

/** The user saved this JSON on the Hooks page: write it and record consent to exactly that content. */
export function saveTrustedProjectHooksJson(
  configDir: string,
  workspaceRoot: string,
  json: string
): ProjectHooksPayload {
  const saved = saveProjectHooksJson(workspaceRoot, json);
  recordProjectHooksTrust(configDir, workspaceRoot, saved);
  return describeProjectHooks(configDir, workspaceRoot);
}
