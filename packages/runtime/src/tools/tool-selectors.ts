/**
 * Selector arguments of frontdoor tools (`git action/operation`,
 * `web_fetch mode|action`) — ONE normalization shared by
 * the effect registry, the permission risk, and the handlers.
 *
 * Class of bug: the effect registry lower-cased/trimmed selectors while the
 * handlers compared them exactly, and `{mode: null, action: "collect"}` was
 * read-only for the registry but a collect for the handler. When the side
 * that classifies a call and the side that executes it parse the selector
 * differently, the classification is fiction.
 */

import { parseJsonLenient } from "../agent/dialect/json-repair.js";

/** Trimmed, lower-cased selector value; "" when absent or not a string. */
export function normalizeSelector(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/** First key whose value is a non-empty selector (null/"" fall through to the alias). */
export function pickSelector(args: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = normalizeSelector(args[key]);
    if (value) return value;
  }
  return "";
}

/** A frontdoor tool whose selector argument names the legacy handler a call runs as. */
export interface FrontdoorSelector {
  tool: string;
  /** Argument keys read in order, the first non-empty one decides. */
  keys: readonly string[];
  /** Selector value → legacy handler name. */
  handlers: Readonly<Record<string, string>>;
}

/** The handler a selector value names, or undefined (trimmed, case-insensitive, own keys only). */
export function handlerForSelector(
  handlers: Readonly<Record<string, string>>,
  value: unknown
): string | undefined {
  const selector = normalizeSelector(value);
  return Object.hasOwn(handlers, selector) ? handlers[selector] : undefined;
}

function selectorArgs(args: unknown): Record<string, unknown> {
  if (typeof args === "string") {
    const parsed = parseJsonLenient(args, { expectRoot: "object" });
    return parsed.ok ? (parsed.value as Record<string, unknown>) : {};
  }
  return args && typeof args === "object" && !Array.isArray(args)
    ? (args as Record<string, unknown>)
    : {};
}

/**
 * The one resolver of a frontdoor call: the legacy handler it runs as, so
 * guards, budgets, labels and effects that classify by tool name treat
 * `shell_task action=read` exactly like `shell_read`. Any other name, and an
 * unknown or missing selector, returns `name` unchanged. `args` is the raw
 * wire JSON string or the parsed arguments.
 */
export function resolveFrontdoorName(
  front: FrontdoorSelector,
  name: string,
  args: unknown
): string {
  if (name !== front.tool) return name;
  return handlerForSelector(front.handlers, pickSelector(selectorArgs(args), front.keys)) ?? name;
}

// ── web_fetch ─────────────────────────────────────────────────────────────

export type WebFetchMode = "fetch" | "collect" | "scrape";
const WEB_FETCH_MODES: ReadonlySet<string> = new Set(["fetch", "collect", "scrape"]);

/**
 * `mode` wins, `action` is its alias (host-side only — the wire offers
 * `mode`); neither → plain fetch. An unknown selector returns undefined (the
 * handler rejects the call — nothing runs).
 */
export function resolveWebFetchMode(args: Record<string, unknown>): WebFetchMode | undefined {
  const raw = pickSelector(args, ["mode", "action"]);
  if (!raw) {
    const present = [args.mode, args.action].some(
      (value) =>
        value !== undefined && value !== null && !(typeof value === "string" && !value.trim())
    );
    return present ? undefined : "fetch";
  }
  return WEB_FETCH_MODES.has(raw) ? (raw as WebFetchMode) : undefined;
}

// ── git ───────────────────────────────────────────────────────────────────

/** Actions of the `git` frontdoor; branch, stash, worktree and staging run through the shell. */
export const GIT_ACTIONS: readonly string[] = [
  "status",
  "diff",
  "log",
  "commit",
  "push",
  "pr_review"
];

/** Sub-operations of a `git` domain (the frontdoor's `operation`), first = default. */
export const GIT_OPERATIONS: Readonly<Record<string, readonly string[]>> = {
  pr_review: ["fetch_comments", "create", "checks", "ci_logs"]
};

export interface GitCall {
  /** status | diff | log | commit | push | pr_review */
  domain: string;
  /** Sub-operation for pr_review ("" otherwise). */
  operation: string;
}

/** Resolve a `git` frontdoor call; undefined when `action` is missing or not offered. */
export function resolveGitCall(
  toolName: string,
  args: Record<string, unknown>
): GitCall | undefined {
  if (toolName !== "git") return undefined;
  const domain = normalizeSelector(args.action);
  if (!GIT_ACTIONS.includes(domain)) return undefined;
  const operations = GIT_OPERATIONS[domain];
  return {
    domain,
    operation: operations ? normalizeSelector(args.operation) || operations[0]! : ""
  };
}

const GIT_READ_CALLS: ReadonlySet<string> = new Set([
  "status:",
  "diff:",
  "log:",
  "pr_review:fetch_comments",
  "pr_review:checks",
  "pr_review:ci_logs"
]);

export type GitCallClass = "read" | "repository_mutation";

/**
 * read — inspects only; repository_mutation — refs/index/remote. A call the
 * handler cannot resolve runs nothing (it answers with the actions offered), so
 * it asks no consent either.
 */
export function classifyGitCall(call: GitCall | undefined): GitCallClass {
  return !call || GIT_READ_CALLS.has(`${call.domain}:${call.operation}`)
    ? "read"
    : "repository_mutation";
}

/**
 * Commit, push and a PR create run on the host, outside the OS sandbox (the
 * keychain, ssh keys and gh login live there), so they only run after the
 * permission plane approved the call; reads of a PR stay prompt-free.
 */
export function leavesSandbox(call: GitCall | undefined): boolean {
  return (
    call !== undefined &&
    classifyGitCall(call) !== "read" &&
    (call.domain === "commit" || call.domain === "push" || call.domain === "pr_review")
  );
}

// ── workspace_navigate ────────────────────────────────────────────────────

/** Frontdoor `mode` → the legacy navigation handler it runs (chat keeps those names). */
export const NAVIGATE_MODE_HANDLERS: Readonly<Record<string, string>> = {
  references: "workspace_find_references",
  symbol: "workspace_read_symbol",
  structural: "workspace_search_structural",
  knowledge: "search_project_knowledge",
  diagnostics: "workspace_file_diagnostics",
  type: "workspace_symbol_type"
};

export const NAVIGATE_MODES = Object.keys(NAVIGATE_MODE_HANDLERS);

export const NAVIGATE_FRONTDOOR: FrontdoorSelector = {
  tool: "workspace_navigate",
  keys: ["mode", "action"],
  handlers: NAVIGATE_MODE_HANDLERS
};

/** Resolve a `workspace_navigate` call; undefined when `mode` is missing or unknown. */
export function resolveNavigateCall(
  args: Record<string, unknown>
): { mode: string; handler: string } | undefined {
  const mode = pickSelector(args, NAVIGATE_FRONTDOOR.keys);
  const handler = handlerForSelector(NAVIGATE_MODE_HANDLERS, mode);
  return handler ? { mode, handler } : undefined;
}

// ── artifact ──────────────────────────────────────────────────────────────

/** Canonical `artifact` actions and the handlers that implement them (chat keeps those names behind the frontdoor). */
export const ARTIFACT_ACTION_HANDLERS: Readonly<Record<string, string>> = {
  create: "create_artifact",
  read: "read_artifact",
  list: "list_artifacts",
  update: "update_artifact",
  patch: "patch_artifact",
  validate: "validate_artifact"
};

export const ARTIFACT_FRONTDOOR: FrontdoorSelector = {
  tool: "artifact",
  keys: ["action"],
  handlers: ARTIFACT_ACTION_HANDLERS
};

/**
 * Policy view of a frontdoor call: the legacy handler it runs as, so guards,
 * budgets and labels that classify by tool name treat `workspace_navigate
 * mode=structural` exactly like `workspace_search_structural`, and `artifact
 * action=patch` like `patch_artifact`. Any other name is returned unchanged.
 */
export function delegatedToolName(
  name: string,
  args: string | Record<string, unknown> | undefined
): string {
  return resolveFrontdoorName(
    ARTIFACT_FRONTDOOR,
    resolveFrontdoorName(NAVIGATE_FRONTDOOR, name, args),
    args
  );
}

/**
 * Arg the navigate frontdoor adds to a delegated call, so a handler that
 * names a sibling tool in its result can say it in the caller's vocabulary.
 */
export const NAVIGATE_VIA_ARG = "__via_navigate";

export function isViaNavigateFrontdoor(args: Record<string, unknown> | undefined): boolean {
  return args?.[NAVIGATE_VIA_ARG] === true;
}

/**
 * How to name a navigation capability to the model: the frontdoor call shape
 * when the caller came through `workspace_navigate` (code wire) or the
 * registry lacks the legacy tool, else the legacy tool (chat surface).
 */
export function navigationToolMention(
  mode: string,
  context: { viaFrontdoor?: boolean; registryToolNames?: readonly string[] } = {}
): string {
  const legacy = NAVIGATE_MODE_HANDLERS[mode] ?? mode;
  const frontdoor = `workspace_navigate mode=${mode}`;
  if (context.viaFrontdoor) return frontdoor;
  if (context.registryToolNames) {
    if (context.registryToolNames.includes(legacy)) return legacy;
    if (context.registryToolNames.includes("workspace_navigate")) return frontdoor;
  }
  return legacy;
}
