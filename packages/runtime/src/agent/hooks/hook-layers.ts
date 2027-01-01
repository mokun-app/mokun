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
 * same consent rule as the project file, in its own store
 * (`IMPORTED_HOOKS_TRUST_STORE`). Mokun never writes a Claude file.
 */

import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { discoverClaudePluginComponents } from "../../skills/claude-plugin-components.js";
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

/** Managed + user hooks (Mokun format), in that order; disabled or missing files add nothing. */
export function loadTrustedLayerHooks(input: HookLayerPaths): MokunProjectHooksConfig[] {
  const out: MokunProjectHooksConfig[] = [];
  for (const filePath of [
    input.managedPath ?? MANAGED_HOOKS_PATH,
    userHooksPath(input.configDir)
  ]) {
    const raw = readJson(filePath);
    if (raw === undefined) continue;
    const config = normalizeHooksConfig(raw);
    if (config.enabled === true) out.push(config);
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
  return { ...(matcher ? { matcher } : {}), hooks, dialect: "claude" };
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

export interface ImportedClaudeHooks {
  /** Translated hooks of every import file, in file order — what the user approves. */
  config: MokunProjectHooksConfig;
  /** Files that declare hooks, in the same order. */
  sources: string[];
  /** Declared hooks that do not run in Mokun. */
  skipped: SkippedClaudeHook[];
  /** At least one comes from a file inside the project, not from the user's own setup. */
  fromProject: boolean;
}

export function loadImportedClaudeHooks(input: HookLayerPaths): ImportedClaudeHooks {
  const merged: Partial<Record<MokunHookEvent, MokunHookMatcherGroup[]>> = {};
  const sources: string[] = [];
  const skipped: SkippedClaudeHook[] = [];
  const add = (sourcePath: string, translated: TranslatedClaudeHooks) => {
    const events = Object.entries(translated.hooks);
    if (events.length === 0 && translated.skipped.length === 0) return;
    sources.push(sourcePath);
    skipped.push(...translated.skipped);
    for (const [event, groups] of events) {
      const key = event as MokunHookEvent;
      merged[key] = [...(merged[key] ?? []), ...(groups ?? [])];
    }
  };
  for (const filePath of claudeHookImportPaths(input))
    add(filePath, translateClaudeHooks(readJson(filePath)));
  // A setup bundle's hooks are already Mokun format; they still need approval.
  const setupFile = setupImportedHooksPath(input.configDir);
  const setupRaw = readJson(setupFile);
  if (setupRaw !== undefined) {
    const setup = normalizeHooksConfig(setupRaw);
    if (setup.enabled !== false) {
      const hooks = Object.fromEntries(
        Object.entries(setup.hooks ?? {}).filter(([event]) =>
          (MOKUN_HOOK_EVENTS as readonly string[]).includes(event)
        )
      );
      add(setupFile, { hooks, skipped: [] });
    }
  }
  // Hooks of enabled Claude plugins: `${CLAUDE_PLUGIN_ROOT}` comes from the env.
  const home = input.homeDir ?? os.homedir();
  for (const plugin of discoverClaudePluginComponents(home, input.workspaceRoot)) {
    if (!plugin.hooks) continue;
    const env = { CLAUDE_PLUGIN_ROOT: path.resolve(plugin.install.installPath) };
    const translated = translateClaudeHooks(plugin.hooks.config);
    for (const groups of Object.values(translated.hooks)) {
      for (const group of groups ?? []) {
        group.hooks = group.hooks.map((hook) => ({ ...hook, env }));
      }
    }
    add(plugin.hooks.sourcePath, translated);
  }
  return {
    config: { enabled: Object.keys(merged).length > 0, hooks: merged },
    sources,
    skipped,
    fromProject: sources.some((source) => isInside(input.workspaceRoot, source))
  };
}
