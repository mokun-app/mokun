import { BROWSER_PANE_ACTION_ALIASES } from "./browser-pane/browser-pane-call.js";
import { coerceUrlArray } from "./definitions/handlers/tool-arg-utils.js";

/**
 * Target keys — the root arguments a tool cannot run without, of which a call
 * names at least one (`path` or `paths` or `ref`). JSON Schema can only say
 * that with a root `anyOf`, which grammar-compiling servers turn into a
 * different grammar and hosted APIs refuse, so every key stays optional on the
 * wire and the group is declared here, once.
 *
 * Two readers, one declaration:
 *  - the handler's error when a call names no target ({@link missingTargetError}),
 *  - the airlock's order evidence (`foreclosedTargetNotes` in
 *    `agent/airlock/wire-normalizer.ts`): on a grammar that writes keys in
 *    declared order, a call without any target that carries a key declared
 *    after one lost it to the grammar, not to the model.
 *
 * A tool whose handler can find a target itself (`workspace_browser_verify`
 * serves an auto-detected index.html) keeps that fallback; the group then only
 * names what the handler asks for when nothing is found, and what a grammar
 * foreclosed when a later key arrived without any.
 *
 * Every group is checked against the tool's wire schema
 * (`tool-arg-targets.inventory.test.ts`): declared root properties, none
 * `required`.
 */

export const TOOL_TARGET_KEYS: Readonly<Record<string, readonly string[]>> = {
  workspace_read: ["path", "paths", "ref"],
  workspace_replace: ["path", "edits", "patch"],
  workspace_browser_verify: ["url", "html_path"],
  workspace_delete: ["path", "paths"],
  web_search: ["query", "queries"],
  web_fetch: ["url", "urls"],
  web_collect: ["url", "urls"],
  request_user_input: ["questions"]
};

/**
 * Scalar/plural twins — a tool that takes one value (`query`) or a list of them
 * (`queries`). A call naming both asked for all of them: the airlock folds the
 * scalar into the list (`agent/airlock/declared-argument-rules.ts`), and an
 * in-band call repeating the scalar fills the list (`agent/dialect`). Only
 * tools whose plural is safe to widen to belong here: `workspace_delete` is
 * left out, so a repeated delete target is asked again. Every twin is a target
 * group of the same tool, checked in `tool-arg-targets.inventory.test.ts`.
 */
export const TOOL_PLURAL_TWINS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  workspace_read: { path: "paths" },
  web_search: { query: "queries" },
  web_fetch: { url: "urls" },
  web_collect: { url: "urls" }
};

/**
 * Optional filters whose unknown enum value is dropped, not refused: the call
 * still answers, and the model is told which filter did not apply. Each key is
 * an optional enum of the tool's wire schema (`tool-arg-targets.inventory.test.ts`).
 */
export const TOOL_OPEN_FILTER_KEYS: Readonly<Record<string, readonly string[]>> = {
  web_search: ["source_kind", "recency"],
  deep_research: ["source_kind", "recency"]
};

/**
 * Enum values outside a tool's schema, mapped to the value that does the same
 * (a skill, a stored plan or a model that learned the old schema may send them). The airlock
 * rewrites them before validation and notes it (`map_retired_value`); the target
 * is an enum value of the wire schema and the retired value is not
 * (`tool-arg-targets.inventory.test.ts`).
 */
export const TOOL_RETIRED_VALUES: Readonly<
  Record<string, Readonly<Record<string, Readonly<Record<string, string>>>>>
> = {
  workspace_verify_project: { profile: { static: "full" } },
  browser: { action: BROWSER_PANE_ACTION_ALIASES }
};

/**
 * Arguments through which a tool names the pages it fetches: the one
 * declaration the permission facts read, so a host rule judges every page the
 * handler would fetch. Values are read with `coerceUrlArray` — the reading the
 * handlers apply (a string, an array, a JSON-stringified array).
 */
export const TOOL_URL_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  web_fetch: ["url", "urls"],
  web_collect: ["url", "urls"],
  download_file: ["url"],
  web_scrape: ["url"],
  web_monitor: ["url"],
  workspace_browser_verify: ["url", "compare_to"]
};

/**
 * URL arguments that also take a workspace path: only a value with an http(s)
 * scheme is a page the call fetches, anything else is judged as a path.
 */
const HTTP_ONLY_URL_ARGUMENTS: ReadonlySet<string> = new Set([
  "workspace_browser_verify.compare_to"
]);

/** Every URL a call names through its declared URL arguments; an unreadable value stays as text (it never parses). */
export function declaredUrlTargets(toolName: string, args: Record<string, unknown>): string[] {
  const urls: string[] = [];
  for (const key of TOOL_URL_ARGUMENTS[toolName] ?? []) {
    const value = args[key];
    if (value === undefined || value === null || value === "") continue;
    const httpOnly = HTTP_ONLY_URL_ARGUMENTS.has(`${toolName}.${key}`);
    if (httpOnly && !(typeof value === "string" && /^https?:/iu.test(value.trim()))) continue;
    const read = coerceUrlArray(value, Number.MAX_SAFE_INTEGER);
    if (read.length > 0) urls.push(...read);
    else if (typeof value !== "string") urls.push(JSON.stringify(value));
  }
  return [...new Set(urls)];
}

/**
 * Companion keys — a root argument that means nothing without one of its
 * partners (`new_string` without `old_string`, `edits` or `patch`). They differ
 * from targets in that the call may already carry a target (`path`), so the
 * target check stays silent while a grammar still dropped the partner.
 * Same readers, same evidence: `foreclosedTargetNotes` with a partner declared
 * before the carried key. A partner written on every entry of a carried array
 * counts too (`edits[].path`, as the handler reads it). Schema-checked like the
 * targets.
 */
export const TOOL_COMPANION_KEYS: Readonly<
  Record<string, Readonly<Record<string, readonly string[]>>>
> = {
  workspace_replace: { new_string: ["old_string", "edits", "patch"], edits: ["path"] }
};

export function toolCompanionKeys(
  toolName: string
): Readonly<Record<string, readonly string[]>> | undefined {
  return TOOL_COMPANION_KEYS[toolName];
}

export function toolTargetKeys(toolName: string): readonly string[] | undefined {
  return TOOL_TARGET_KEYS[toolName];
}

/** `` `a` ``, `` `a` or `b` ``, `` `a`, `b` or `c` `` — the group as the model names it. */
export function formatTargetKeys(keys: readonly string[]): string {
  const quoted = keys.map((key) => `\`${key}\``);
  return quoted.length <= 1
    ? (quoted[0] ?? "")
    : `${quoted.slice(0, -1).join(", ")} or ${quoted[quoted.length - 1]}`;
}

/** The handler error for a call that names none of the tool's targets. */
export function missingTargetError(toolName: string): string {
  const keys = TOOL_TARGET_KEYS[toolName];
  if (!keys) throw new Error(`${toolName} declares no target keys`);
  return `${toolName} requires ${formatTargetKeys(keys)}`;
}
