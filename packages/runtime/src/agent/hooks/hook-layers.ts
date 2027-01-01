/**
 * Hook files beside the project's `.mokun/hooks.json`.
 *
 *   managed  /Library/Application Support/Mokun/managed-hooks.json
 *   user     <configDir>/hooks.json
 *   imports  ~/.claude/settings.json, <ws>/.claude/settings.json,
 *            <ws>/.claude/settings.local.json — read-only, `hooks` key only —
 *            the hooks of enabled Claude plugins, and the hooks an imported
 *            setup bundle carried (<configDir>/imported-setup-hooks.json,
 *            Mokun format — someone else's hooks, so never a trusted layer)
 *
 * Managed and user files live outside every workspace (the agent sandbox never
 * writes there), so they run like the user's own shell profile. Imported Claude
 * hooks are translated by the skill-hook matcher owner (`skill-hook-matcher.ts`:
 * Claude tool names → Mokun tools, untranslatable matchers skipped; timeout
 * seconds → ms)
 * and run only after the user approved exactly that translated config — the
 * same consent rule as the project file, kept per source
 * (`imported-hooks-consent.ts`). Mokun never writes a Claude file.
 */

import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { discoverClaudePluginComponents } from "../../skills/claude-plugin-components.js";
import type { ClaudePluginInstall } from "../../skills/claude-plugin-skills.js";
import {
  compileSkillHookToolMatcher,
  translateSkillHookToolMatcher
} from "../../skills/skill-hook-matcher.js";
import {
  MOKUN_HOOK_EVENTS,
  normalizeHooksConfig,
  type MokunHookEvent
} from "../../hooks/hooks-config-normalize.js";
import { readClaudeHook } from "../../hooks/claude-command-hook.js";
import type {
  MokunCommandHook,
  MokunHookMatcherGroup,
  MokunProjectHooksConfig
} from "./project-hooks.js";
import { asRecord } from "../../utils/unknown-record.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export const MANAGED_HOOKS_PATH = "/Library/Application Support/Mokun/managed-hooks.json";

export interface HookLayerPaths {
  configDir: string;
  workspaceRoot: string;
  /** Test seam — production uses `MANAGED_HOOKS_PATH`. */
  managedPath?: string;
  homeDir?: string;
}

export function userHooksPath(configDir: string): string {
  return path.join(configDir, "hooks.json");
}

/** Hooks that arrived with an imported setup bundle (`backup/setup-bundle-import.ts`). */
export function setupImportedHooksPath(configDir: string): string {
  return path.join(configDir, "imported-setup-hooks.json");
}

export function claudeHookImportPaths(input: HookLayerPaths): string[] {
  const home = input.homeDir ?? os.homedir();
  return [
    path.join(home, ".claude", "settings.json"),
    path.join(input.workspaceRoot, ".claude", "settings.json"),
    path.join(input.workspaceRoot, ".claude", "settings.local.json")
  ];
}

function isInside(folder: string, file: string): boolean {
  const relative = path.relative(folder, file);
  return !relative.startsWith("..") && !path.isAbsolute(relative);
}

function readJson(filePath: string): unknown {
  if (!existsSync(filePath)) return undefined;
  try {
    return JSON.parse(readFileSync(filePath, "utf-8"));
  } catch (error) {
    console.warn(`[hooks] ignoring unreadable ${filePath}: ${unknownErrorMessage(error)}`);
    return undefined;
  }
}

/** A hook file outside every workspace: the organization's or the user's own. */
export interface TrustedHookLayer {
  id: "managed" | "user";
  path: string;
  config: MokunProjectHooksConfig;
}

/** Managed + user hooks (Mokun format), in that order; disabled or missing files add nothing. */
export function loadTrustedLayerHooks(input: HookLayerPaths): TrustedHookLayer[] {
  const out: TrustedHookLayer[] = [];
  for (const [id, filePath] of [
    ["managed", input.managedPath ?? MANAGED_HOOKS_PATH],
    ["user", userHooksPath(input.configDir)]
  ] as const) {
    const raw = readJson(filePath);
    if (raw === undefined) continue;
    const config = normalizeHooksConfig(raw);
    if (config.enabled === true) out.push({ id, path: filePath, config });
  }
  return out;
}

/** Claude ignores matchers outside the tool events (skill hooks share the rule). */
const TOOL_EVENTS: ReadonlySet<string> = new Set([
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure"
]);

/**
 * Claude's own waiting times, in seconds, for a hook that names none. What
 * runs before the model is reached holds the message back, so it gets less.
 * @provenance external
 */
const CLAUDE_TIMEOUT_SEC = 600;
/** @provenance external */
const CLAUDE_PROMPT_TIMEOUT_SEC = 30;
const BEFORE_MODEL_EVENTS: ReadonlySet<string> = new Set(["SessionStart", "UserPromptSubmit"]);

/** A declared hook Mokun does not run, for the settings page. */
export interface SkippedClaudeHook {
  event: string;
  /** The matcher, hook type or field Mokun has no equivalent for; absent when it is the event. */
  what?: string;
}

interface TranslatedClaudeHooks {
  hooks: Partial<Record<MokunHookEvent, MokunHookMatcherGroup[]>>;
  skipped: SkippedClaudeHook[];
}

function translateHandlers(
  event: string,
  handlers: unknown,
  skipped: SkippedClaudeHook[]
): MokunCommandHook[] {
  const fallback = BEFORE_MODEL_EVENTS.has(event) ? CLAUDE_PROMPT_TIMEOUT_SEC : CLAUDE_TIMEOUT_SEC;
  return (Array.isArray(handlers) ? handlers : []).flatMap((value): MokunCommandHook[] => {
    const reading = readClaudeHook(value);
    if (!reading) return [];
    if ("unsupported" in reading) {
      skipped.push({ event, what: reading.unsupported });
      return [];
    }
    const { command, timeoutSec, async, failClosed } = reading.hook;
    return [
      {
        type: "command",
        command,
        timeoutMs: (timeoutSec ?? fallback) * 1000,
        ...(async ? { async } : {}),
        ...(failClosed ? { failClosed } : {})
      }
    ];
  });
}

/** One matcher group; undefined when nothing in it runs (`skipped` says why). */
function translateGroup(
  event: string,
  group: Record<string, unknown>,
  skipped: SkippedClaudeHook[]
): MokunHookMatcherGroup | undefined {
  const hooks = translateHandlers(event, group.hooks, skipped);
  if (hooks.length === 0) return undefined;
  const declared = typeof group.matcher === "string" ? group.matcher : undefined;
  if (!TOOL_EVENTS.has(event)) {
    return { ...(declared ? { matcher: declared } : {}), hooks, dialect: "claude" };
  }
  // The skill-hook matcher owner: an exact projection or "unsupported" —
  // never a matcher that silently fires on nothing (or everything).
  const translation = translateSkillHookToolMatcher(declared);
  if (!translation.supported) {
    skipped.push({ event, ...(declared ? { what: declared } : {}) });
    return undefined;
  }
  const matcher = compileSkillHookToolMatcher(translation.match);
  return {
    ...(matcher ? { matcher } : {}),
    ...(matcher && declared ? { declaredMatcher: declared } : {}),
    hooks,
    dialect: "claude"
  };
}

function translateClaudeHooks(raw: unknown): TranslatedClaudeHooks {
  const out: TranslatedClaudeHooks = { hooks: {}, skipped: [] };
  for (const [event, groups] of Object.entries(asRecord(asRecord(raw)?.hooks) ?? {})) {
    if (!Array.isArray(groups) || groups.length === 0) continue;
    if (!(MOKUN_HOOK_EVENTS as readonly string[]).includes(event)) {
      out.skipped.push({ event });
      continue;
    }
    const translated = groups
      .map(asRecord)
      .flatMap((group) => (group ? [translateGroup(event, group, out.skipped)] : []))
      .filter((group): group is MokunHookMatcherGroup => group !== undefined);
    if (translated.length > 0) out.hooks[event as MokunHookEvent] = translated;
  }
  return out;
}

/** The hooks of one source; the user's approval is kept per source. */
export interface ImportedHookPart {
  /** What the approval is filed under: the plugin, else the file. */
  id: string;
  config: MokunProjectHooksConfig;
  kind: "claude" | "plugin" | "setup";
  /** The file that declares them. */
  path: string;
  /** From a file inside the project, not from the user's own setup. */
  fromProject: boolean;
  /** Digest of the plugin files the commands run. */
  contentDigest?: string;
  /** Allowed for every project when the plugin was installed. */
  allowed?: boolean;
}

export interface ImportedClaudeHooks {
  /** Every source with hooks Mokun can run, in file order. */
  parts: ImportedHookPart[];
  /** Declared hooks that do not run in Mokun. */
  skipped: SkippedClaudeHook[];
}

type HookGroups = NonNullable<MokunProjectHooksConfig["hooks"]>;

/** The groups of several configs in one, in their order. */
export function mergeHookConfigs(
  configs: readonly MokunProjectHooksConfig[]
): MokunProjectHooksConfig {
  const hooks: HookGroups = {};
  for (const config of configs) {
    for (const [event, groups] of Object.entries(config.hooks ?? {})) {
      const key = event as MokunHookEvent;
      hooks[key] = [...(hooks[key] ?? []), ...(groups ?? [])];
    }
  }
  return { enabled: Object.keys(hooks).length > 0, hooks };
}

/** A setup bundle's hooks are already Mokun format; they still need approval. */
function setupBundleHooks(file: string): TranslatedClaudeHooks {
  const raw = readJson(file);
  const setup = raw === undefined ? undefined : normalizeHooksConfig(raw);
  if (!setup || setup.enabled === false) return { hooks: {}, skipped: [] };
  const known = Object.entries(setup.hooks ?? {}).filter(([event]) =>
    (MOKUN_HOOK_EVENTS as readonly string[]).includes(event)
  );
  return { hooks: Object.fromEntries(known), skipped: [] };
}

/** `${CLAUDE_PLUGIN_ROOT}` comes from the env of each command. */
function pluginHooks(config: unknown, installPath: string): TranslatedClaudeHooks {
  const translated = translateClaudeHooks(config);
  const env = { CLAUDE_PLUGIN_ROOT: path.resolve(installPath) };
  for (const group of Object.values(translated.hooks).flatMap((groups) => groups ?? [])) {
    group.hooks = group.hooks.map((hook) => ({ ...hook, env }));
  }
  return translated;
}

export function loadImportedClaudeHooks(input: HookLayerPaths): ImportedClaudeHooks {
  const parts: ImportedHookPart[] = [];
  const skipped: SkippedClaudeHook[] = [];
  const add = (
    source: string,
    { hooks, skipped: left }: TranslatedClaudeHooks,
    kind: ImportedHookPart["kind"],
    plugin?: ClaudePluginInstall
  ) => {
    skipped.push(...left);
    if (Object.keys(hooks).length === 0) return;
    parts.push({
      id: plugin ? `plugin:${plugin.key}` : source,
      kind,
      path: source,
      config: { enabled: true, hooks },
      fromProject: !plugin && isInside(input.workspaceRoot, source),
      ...(plugin?.contentDigest ? { contentDigest: plugin.contentDigest } : {}),
      ...(plugin?.hooksAllowed ? { allowed: true } : {})
    });
  };
  for (const filePath of claudeHookImportPaths(input))
    add(filePath, translateClaudeHooks(readJson(filePath)), "claude");
  const setupFile = setupImportedHooksPath(input.configDir);
  add(setupFile, setupBundleHooks(setupFile), "setup");
  const home = input.homeDir ?? os.homedir();
  for (const { install, hooks } of discoverClaudePluginComponents(home, input.workspaceRoot)) {
    if (hooks)
      add(hooks.sourcePath, pluginHooks(hooks.config, install.installPath), "plugin", install);
  }
  return { parts, skipped };
}
