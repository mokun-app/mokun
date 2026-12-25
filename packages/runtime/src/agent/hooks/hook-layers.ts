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
import type {
  MokunCommandHook,
  MokunHookMatcherGroup,
  MokunProjectHooksConfig
} from "./project-hooks.js";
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

function translateClaudeHooks(
  raw: unknown
): Partial<Record<MokunHookEvent, MokunHookMatcherGroup[]>> {
  const hooksRoot =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>)["hooks"] : undefined;
  const out: Partial<Record<MokunHookEvent, MokunHookMatcherGroup[]>> = {};
  if (!hooksRoot || typeof hooksRoot !== "object") return out;
  for (const [event, groups] of Object.entries(hooksRoot as Record<string, unknown>)) {
    if (!(MOKUN_HOOK_EVENTS as readonly string[]).includes(event) || !Array.isArray(groups)) {
      continue;
    }
    const translated: MokunHookMatcherGroup[] = [];
    for (const group of groups) {
      if (!group || typeof group !== "object") continue;
      const g = group as { matcher?: unknown; hooks?: unknown };
      const hooks: MokunCommandHook[] = (Array.isArray(g.hooks) ? g.hooks : [])
        .filter(
          (hook): hook is { type: string; command: string; timeout?: unknown } =>
            !!hook &&
            typeof hook === "object" &&
            (hook as { type?: unknown }).type === "command" &&
            typeof (hook as { command?: unknown }).command === "string"
        )
        .map((hook) => ({
          type: "command" as const,
          command: hook.command,
          ...(typeof hook.timeout === "number" && Number.isFinite(hook.timeout)
            ? { timeoutMs: hook.timeout * 1000 }
            : {})
        }));
      if (hooks.length === 0) continue;
      const declared = typeof g.matcher === "string" ? g.matcher : undefined;
      if (!TOOL_EVENTS.has(event)) {
        translated.push({ ...(declared ? { matcher: declared } : {}), hooks });
        continue;
      }
      // The skill-hook matcher owner: an exact projection or "unsupported" —
      // never a matcher that silently fires on nothing (or everything).
      const translation = translateSkillHookToolMatcher(declared);
      if (!translation.supported) {
        console.warn(
          `[hooks] imported ${event} matcher "${declared}" skipped: ${translation.reason}`
        );
        continue;
      }
      const matcher = compileSkillHookToolMatcher(translation.match);
      translated.push({ ...(matcher ? { matcher } : {}), hooks });
    }
    if (translated.length > 0) out[event as MokunHookEvent] = translated;
  }
  return out;
}

export interface ImportedClaudeHooks {
  /** Translated hooks of every import file, in file order — what the user approves. */
  config: MokunProjectHooksConfig;
  /** Files that contributed at least one hook. */
  sources: string[];
}

export function loadImportedClaudeHooks(input: HookLayerPaths): ImportedClaudeHooks {
  const merged: Partial<Record<MokunHookEvent, MokunHookMatcherGroup[]>> = {};
  const sources: string[] = [];
  const add = (sourcePath: string, translated: ReturnType<typeof translateClaudeHooks>) => {
    const events = Object.entries(translated);
    if (events.length === 0) return;
    sources.push(sourcePath);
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
      add(
        setupFile,
        Object.fromEntries(
          Object.entries(setup.hooks ?? {}).filter(([event]) =>
            (MOKUN_HOOK_EVENTS as readonly string[]).includes(event)
          )
        )
      );
    }
  }
  // Hooks of enabled Claude plugins: `${CLAUDE_PLUGIN_ROOT}` comes from the env.
  const home = input.homeDir ?? os.homedir();
  for (const plugin of discoverClaudePluginComponents(home, input.workspaceRoot)) {
    if (!plugin.hooks) continue;
    const env = { CLAUDE_PLUGIN_ROOT: path.resolve(plugin.install.installPath) };
    const translated = translateClaudeHooks(plugin.hooks.config);
    for (const groups of Object.values(translated)) {
      for (const group of groups ?? []) {
        group.hooks = group.hooks.map((hook) => ({ ...hook, env }));
      }
    }
    add(plugin.hooks.sourcePath, translated);
  }
  return {
    config: { enabled: sources.length > 0, hooks: merged },
    sources
  };
}
