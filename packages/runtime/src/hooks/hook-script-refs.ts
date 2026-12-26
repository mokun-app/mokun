/**
 * Workspace scripts a hook command runs — the part of a hook its config text
 * does not show.
 *
 * Consent to a repository / imported hook (`project-hooks-trust.ts`) pins the
 * config, but `bash .claude/hooks/check.sh` runs whatever that file says when
 * the hook fires. Consent therefore also covers the content of every
 * workspace-local script the command references: a changed (or newly
 * created) script is a changed hook, which stays off until the user approves
 * it again. The same references make those files consent-bearing for the
 * model's writes (`agent/policy/path-boundary-consent.ts`).
 *
 * What counts as a reference is decided per command segment in
 * `hook-command-analysis.ts`; a hook it cannot pin does not run.
 */

import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isPathInside } from "@mokun/core";

import { expandShellCommandSegments } from "../sandbox/shell/shell-command-segments.js";
import { INTERPRETERS } from "./hook-script-option-specs.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { analyzeSegment } from "./hook-command-analysis.js";

export { INTERPRETERS };

const PROJECT_DIR_VARS = ["CLAUDE_PROJECT_DIR", "MOKUN_PROJECT_DIR"];

/** `$NAME`, `${NAME}`, `${NAME:-default}` / `${NAME-default}` — a known NAME wins over its default. */
function expandVariables(token: string, vars: Readonly<Record<string, string>>): string {
  return token.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?-[^}$`]*)?\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
    (whole, a, b) => vars[(a ?? b) as string] ?? whole
  );
}

type Reference = { absolute: string } | { unresolved: string };

/**
 * A script token as a concrete path. Anything still holding a shell expansion
 * or a glob after the known variables are substituted names a file the
 * pinned set cannot see, so it is unresolved (the hook is then unpinnable).
 * The hook runs with the workspace root as cwd, so `$PWD` is the root.
 */
function resolveReference(
  raw: string,
  root: string,
  vars: Readonly<Record<string, string>>
): Reference {
  let token = expandVariables(raw, vars);
  if (/^~(?=\/|$)/.test(token)) token = token.replace(/^~/, os.homedir());
  if (/[$`*?[{]/.test(token) || /^~/.test(token)) {
    return { unresolved: `${raw} is not a fixed path (shell expansion)` };
  }
  return { absolute: path.resolve(root, token) };
}

function isInside(root: string, target: string): boolean {
  return isPathInside(root, target);
}

interface HookAnalysis {
  refs: string[];
  unpinnable?: string;
}

function analyzeHook(
  hook: { command: string; env?: Readonly<Record<string, string>> },
  workspaceRoot: string
): HookAnalysis {
  const root = path.resolve(workspaceRoot);
  // HOME resolves to a fixed path; a script there is outside the workspace and not pinned.
  const vars: Record<string, string> = { HOME: os.homedir(), ...(hook.env ?? {}), PWD: root };
  for (const name of PROJECT_DIR_VARS) vars[name] = root;
  const found = new Set<string>();
  let unpinnable: string | undefined;
  for (const segment of expandShellCommandSegments(hook.command)) {
    const analysis = analyzeSegment(segment);
    unpinnable ??= analysis.unpinnable;
    for (const raw of analysis.tokens) {
      const ref = resolveReference(raw, root, vars);
      if ("unresolved" in ref) unpinnable ??= ref.unresolved;
      else if (isInside(root, ref.absolute)) found.add(ref.absolute);
    }
  }
  return { refs: [...found].sort(), ...(unpinnable ? { unpinnable } : {}) };
}

/**
 * Why a hook command cannot be pinned (an option whose arity is not known, or
 * a script word that is a shell expansion, so the script word cannot be told
 * from a value or located), or undefined. Such a hook is withheld: a guess
 * would pin the wrong file.
 */
export function hookUnpinnableReason(
  hook: { command: string; env?: Readonly<Record<string, string>> },
  workspaceRoot: string
): string | undefined {
  return analyzeHook(hook, workspaceRoot).unpinnable;
}

/** Absolute paths of the workspace-local scripts a hook command runs, sorted. */
export function hookScriptReferences(
  hook: { command: string; env?: Readonly<Record<string, string>> },
  workspaceRoot: string
): string[] {
  return analyzeHook(hook, workspaceRoot).refs;
}

/** `sha256:<hex>` of a file, or a marker for a missing / non-file path. */
export function scriptDigest(absolutePath: string): string {
  try {
    if (!statSync(absolutePath).isFile()) return "not-a-file";
    return `sha256:${createHash("sha256").update(readFileSync(absolutePath)).digest("hex")}`;
  } catch (error) {
    noteSuppressedError("hook-script-refs.scriptDigest", error, "probe");
    return "absent";
  }
}

type HookCommandLike = { command: string; env?: Readonly<Record<string, string>> };

/** Workspace-relative (`/`-separated) scripts the hooks reference, sorted, deduplicated. */
export function hookScriptRelativePaths(
  hooks: Iterable<HookCommandLike>,
  workspaceRoot: string
): string[] {
  const root = path.resolve(workspaceRoot);
  const out = new Set<string>();
  for (const hook of hooks) {
    for (const absolute of hookScriptReferences(hook, root)) {
      out.add(path.relative(root, absolute).split(path.sep).join("/"));
    }
  }
  return [...out].sort();
}

/** Relative path → digest of every script the hooks reference (empty when none). */
export function hookScriptDigests(
  hooks: Iterable<HookCommandLike>,
  workspaceRoot: string
): Record<string, string> {
  const root = path.resolve(workspaceRoot);
  const out: Record<string, string> = {};
  for (const relative of hookScriptRelativePaths(hooks, root)) {
    out[relative] = scriptDigest(path.join(root, relative));
  }
  return out;
}

/** Every `{ command, env }` in a hooks object (Mokun or Claude shape, raw JSON). */
export function collectHookCommands(
  raw: unknown
): Array<{ command: string; env?: Record<string, string> }> {
  const hooksRoot =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>)["hooks"] : undefined;
  const out: Array<{ command: string; env?: Record<string, string> }> = [];
  if (!hooksRoot || typeof hooksRoot !== "object") return out;
  for (const groups of Object.values(hooksRoot as Record<string, unknown>)) {
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      const hooks = group && typeof group === "object" ? (group as { hooks?: unknown }).hooks : [];
      if (!Array.isArray(hooks)) continue;
      for (const hook of hooks) {
        const entry = hook as { command?: unknown; env?: unknown } | null;
        if (typeof entry?.command !== "string") continue;
        const env =
          entry.env && typeof entry.env === "object"
            ? (entry.env as Record<string, string>)
            : undefined;
        out.push({ command: entry.command, ...(env ? { env } : {}) });
      }
    }
  }
  return out;
}

/** The hook files inside a workspace whose commands Mokun may run after consent. */
export const WORKSPACE_HOOK_CONFIG_FILES = [
  ".mokun/hooks.json",
  ".claude/settings.json",
  ".claude/settings.local.json"
] as const;

/**
 * Workspace-relative (`/`-separated) scripts referenced by the workspace's own
 * hook files — what the write plane treats as consent-bearing.
 */
export function workspaceHookScriptPaths(workspaceRoot: string): string[] {
  const root = path.resolve(workspaceRoot);
  const commands: Array<{ command: string; env?: Record<string, string> }> = [];
  for (const relative of WORKSPACE_HOOK_CONFIG_FILES) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(path.join(root, relative), "utf8"));
    } catch (error) {
      noteSuppressedError("hook-script-refs.workspaceHookScriptPaths", error, "probe");
      continue; // missing or unreadable: it configures nothing that runs
    }
    commands.push(...collectHookCommands(raw));
  }
  return hookScriptRelativePaths(commands, root);
}

/**
 * Why a consented hook must not run now — a script it references no longer
 * has the content the user approved — or undefined when it may run.
 */
export function changedHookScriptReason(
  hook: HookCommandLike,
  workspaceRoot: string,
  pinned: Readonly<Record<string, string>>
): string | undefined {
  const root = path.resolve(workspaceRoot);
  const unpinnable = hookUnpinnableReason(hook, root);
  if (unpinnable) {
    return (
      `${hook.command}: ${unpinnable}, so the script it runs cannot be pinned — ` +
      "call the script directly (for example `bash ./check.sh`)"
    );
  }
  for (const relative of hookScriptRelativePaths([hook], root)) {
    if (pinned[relative] !== scriptDigest(path.join(root, relative))) {
      return (
        `${hook.command}: ${relative} changed since the hooks were approved — ` +
        "approve them again in Project Hooks settings"
      );
    }
  }
  return undefined;
}

/** Every command hook of a Mokun hooks config. */
export function configHookCommands(config: {
  hooks?: Partial<Record<string, ReadonlyArray<{ hooks: readonly HookCommandLike[] }>>>;
}): HookCommandLike[] {
  return Object.values(config.hooks ?? {}).flatMap((groups) =>
    (groups ?? []).flatMap((group) => group.hooks)
  );
}
