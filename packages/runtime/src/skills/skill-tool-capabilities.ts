/**
 * What a declared Claude tool name covers on Mokun's surface — derived from the
 * tool-effects registry (`tools/tool-effects.ts`), never a hand-kept tool list.
 *
 * Two projections of one source, for two different jobs:
 *
 *  - **Fail-closed capability** (`disallowed-tools`): a declaration of `Bash`,
 *    `Write`, or `Edit` forbids the whole capability, judged per call from the
 *    call's effects:
 *      - `execute` (`Bash`) = the call runs a subprocess that can change state:
 *        `shellWrites`, `uncheckpointedMutation` (installers, git working-tree
 *        ops), `mutatesRepository` (git commit/push/add — git runs repository
 *        hooks, which are arbitrary code). Plus `EXECUTION_ALIASES`, the code
 *        execution the registry has no field for (`run_analysis` runs Python,
 *        stdin into a running shell, `workspace_verify_project` runs the
 *        project's builds and tests). A skill that disallows Bash must not be
 *        able to run code another way.
 *      - `write` (`Write` / `Edit`) = `writesFiles` or `uncheckpointedMutation`
 *        (Claude applies Edit rules to every file edit; Write overwrites). Every
 *        registry writer — workspace tools, deliverable renderers, downloads,
 *        git checkout/stash — lands here automatically.
 *    Without call arguments, a selector frontdoor (`git`, `web_fetch`, …) may
 *    do anything its selectors allow, so it matches (fail closed).
 *  - **Exact hook projection** (skill `hooks:` matchers): a Claude hook fires on
 *    the Mokun tools performing the SAME invocation — `Bash` → tools that start
 *    a shell command (`shellWrites`), `Write` → full-file create/overwrite
 *    (`fullFileRewrite`), `Edit` → in-place source edits (post-write
 *    diagnostics, not a full rewrite, not a relocation). Polling a shell task,
 *    installers, deletes, moves and reverts are not those invocations.
 *
 * `skill-tool-capabilities.test.ts` pins that every mutating builtin lands in a
 * fail-closed capability (or a documented exemption).
 */

import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { parseNormalizedToolArguments } from "../agent/dialect/tool-arg-normalize.js";
import {
  resolveToolCallEffects,
  TOOL_EFFECTS,
  type ToolEffectSpec
} from "../tools/tool-effects.js";
import { normalizeSelector } from "../tools/tool-selectors.js";

export type ToolCapability = "execute" | "write";

export const BUILTIN_TOOL_NAMES: readonly string[] = BUILTIN_TOOLS.map(
  (tool) => tool.function.name
);
const BUILTIN_TOOL_SET: ReadonlySet<string> = new Set(BUILTIN_TOOL_NAMES);

export function isBuiltinToolName(name: string): boolean {
  return BUILTIN_TOOL_SET.has(name);
}

/** Declared name (canonical Mokun spelling) → the capability it forbids as a whole. */
export const DECLARED_TOOL_CAPABILITY: ReadonlyMap<string, ToolCapability> = new Map([
  ["shell_exec", "execute"], // Bash, Shell
  ["workspace_create", "write"], // Write
  ["workspace_replace", "write"] // Edit, MultiEdit, str_replace, apply_patch
]);

type CallArgs = Record<string, unknown> | string;

/**
 * Code execution the effect registry cannot express (it records file effects
 * only). Reviewed against every builtin that starts a subprocess:
 *  - `workspace_verify_project` runs the project's typecheck / lint / test /
 *    audit / runnable checks — project scripts and JS configs (eslint config,
 *    test files) are arbitrary code on every call, whatever the selectors.
 *  - Not execution: `workspace_browser_verify` (static file server + page JS
 *    inside the browser sandbox; `url` targets an already-running server),
 *    `workspace_web_smoke` (`node --check` parses, never runs), `scip_index_workspace`
 *    (bundled indexer compiles, never runs project code). `git` `pr_review` is a
 *    repository mutation since `create` opens a PR (like git push).
 *    `skill-tool-capabilities.test.ts` pins that review.
 */
const EXECUTION_ALIASES: ReadonlyArray<{
  tool: string;
  when?: (args: Record<string, unknown>) => boolean;
}> = [
  { tool: "run_analysis" },
  { tool: "shell_stdin" },
  { tool: "shell_task", when: (args) => normalizeSelector(args["action"]) === "stdin" },
  { tool: "workspace_verify_project" }
];

function specHasCapability(spec: ToolEffectSpec, capability: ToolCapability): boolean {
  if (capability === "execute") {
    return (
      spec.shellWrites === true ||
      spec.uncheckpointedMutation === true ||
      spec.mutatesRepository === true
    );
  }
  return spec.writesFiles || spec.uncheckpointedMutation === true;
}

function coerceArgs(args: CallArgs): Record<string, unknown> {
  return typeof args === "string" ? parseNormalizedToolArguments(args) : args;
}

/**
 * Whether this call (or, without `args`, any call of this tool) has the
 * capability. Unknown tools have none (MCP tools are matched by name).
 */
export function toolCallHasCapability(
  toolName: string,
  capability: ToolCapability,
  args?: CallArgs
): boolean {
  if (capability === "execute") {
    for (const alias of EXECUTION_ALIASES) {
      if (alias.tool !== toolName) continue;
      if (!alias.when || args === undefined || alias.when(coerceArgs(args))) return true;
    }
  }
  const row = TOOL_EFFECTS[toolName];
  if (!row) return false;
  if (args === undefined)
    return row.resolveCall !== undefined || specHasCapability(row, capability);
  const spec = resolveToolCallEffects(toolName, coerceArgs(args));
  return spec !== undefined && specHasCapability(spec, capability);
}

/** Builtins that may have the capability for some call (name level, fail closed). */
export function toolsWithCapability(capability: ToolCapability): string[] {
  return BUILTIN_TOOL_NAMES.filter((name) => toolCallHasCapability(name, capability));
}

// ── exact hook projection ─────────────────────────────────────────────────

function registryTools(predicate: (spec: ToolEffectSpec) => boolean): string[] {
  return Object.entries(TOOL_EFFECTS)
    .filter(([, spec]) => predicate(spec))
    .map(([name]) => name);
}

/** Canonical target of a Claude name → the Mokun tools doing the same invocation. */
const HOOK_INVOCATION_PROJECTION: ReadonlyMap<string, readonly string[]> = new Map([
  ["shell_exec", registryTools((spec) => spec.shellWrites === true)],
  ["workspace_create", registryTools((spec) => spec.fullFileRewrite === true)],
  [
    "workspace_replace",
    registryTools(
      (spec) =>
        spec.writesFiles &&
        spec.postWriteDiagnostics &&
        spec.fullFileRewrite !== true &&
        spec.checkpointMode !== "relocate"
    )
  ],
  ["workspace_read", ["workspace_read"]],
  ["workspace_search", ["workspace_search"]]
]);

/** Canonical names whose invocation the hook projection maps exactly. */
export const HOOK_INVOCATION_TARGETS: ReadonlySet<string> = new Set(
  HOOK_INVOCATION_PROJECTION.keys()
);

/**
 * Mokun tools a hook matcher token names: a Claude name projects onto the
 * tools doing the same invocation; a Mokun name is itself. `canonical` is the
 * name after vocabulary normalization, `foreign` whether it was a Claude name.
 */
export function hookInvocationTools(canonical: string, foreign: boolean): readonly string[] {
  return (foreign ? HOOK_INVOCATION_PROJECTION.get(canonical) : undefined) ?? [canonical];
}
