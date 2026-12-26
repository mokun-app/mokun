/**
 * Live inbound rewrite for foreign tool names/args onto Mokun schemas.
 *
 * Same owner as `skill-tool-vocabulary.ts` (skill dialect). The wire schema
 * names stay Mokun; this only remaps the model's *call* before snapshot/execute.
 */
import { isPlaywrightMcpToolName, rewriteForeignMcpToolNames } from "./skill-tool-vocabulary.js";
import { mapForeignToolName } from "./skill-tool-vocabulary-declared.js";
import {
  codeFrontdoorCallForLegacyTool,
  codeFrontdoorForLegacyTool
} from "./skill-tool-vocabulary-map.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type InboundRewriteOptions = {
  /** Exact names offered on this request; enables frontdoor rewrites without changing chat surfaces. */
  availableToolNames?: readonly string[];
};

/**
 * Live tool-call name: Claude/Codex/MCP-dialect/Playwright → the Mokun schema
 * that is actually on the wire. Unknown names pass through.
 */
export function mapInboundToolName(name: string, options?: InboundRewriteOptions): string {
  const trimmed = name.trim();
  if (!trimmed) return trimmed;
  const mcp = rewriteForeignMcpToolNames(trimmed);
  if (mcp !== trimmed) return mcp;
  if (isPlaywrightMcpToolName(trimmed)) return "workspace_browser_verify";
  let mapped = mapForeignToolName(trimmed) ?? trimmed;
  const available = options?.availableToolNames ? new Set(options.availableToolNames) : undefined;
  if (available && !available.has(mapped)) {
    const frontdoor = codeFrontdoorForLegacyTool(mapped);
    if (frontdoor && available.has(frontdoor)) mapped = frontdoor;
  }
  return mapped;
}

function parseToolCallArgs(argumentsJson: string): Record<string, unknown> | null {
  const trimmed = argumentsJson.trim();
  if (!trimmed) return {};
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { ...(parsed as Record<string, unknown>) };
    }
  } catch (error) {
    noteSuppressedError("skill-tool-vocabulary-rewrite.parseToolCallArgs", error, "probe");
    return null;
  }
  return {};
}

function takeString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function playwrightSelector(args: Record<string, unknown>): string | undefined {
  return (
    takeString(args, "selector") ??
    takeString(args, "element") ??
    takeString(args, "ref") ??
    takeString(args, "target")
  );
}

/** Map Playwright-MCP argument shapes onto `workspace_browser_verify`. */
export function aliasPlaywrightVerifyArgs(
  originalName: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...args };
  const selector = playwrightSelector(args);
  const url = takeString(args, "url") ?? takeString(args, "uri");
  if (url && typeof next.url !== "string") next.url = url;

  if (originalName === "browser_snapshot" || originalName === "browser_take_screenshot") {
    next.mode = "inspect";
  }
  if (originalName === "browser_navigate" && url) {
    next.url = url;
  }
  if (originalName === "browser_click" && selector) {
    next.click = [{ selector }];
  }
  if (
    (originalName === "browser_type" ||
      originalName === "browser_fill" ||
      originalName === "browser_select_option") &&
    selector
  ) {
    const text = takeString(args, "text") ?? takeString(args, "value") ?? takeString(args, "input");
    if (text) next.fill = [{ selector, text }];
  }
  if (originalName === "browser_press_key") {
    const key = takeString(args, "key") ?? takeString(args, "text");
    if (key) next.keyboard = [{ key }];
  }
  delete next.element;
  delete next.ref;
  delete next.target;
  delete next.uri;
  return next;
}

/**
 * Codex ApplyPatch (`*** Begin Patch`) → create / replace / delete.
 * Unparsed patches stay on `workspace_replace` so the next-call hint still fires.
 */
export function applyPatchToMokunCall(args: Record<string, unknown>): {
  name: string;
  args: Record<string, unknown>;
} {
  const raw =
    takeString(args, "input") ??
    takeString(args, "patch") ??
    takeString(args, "diff") ??
    takeString(args, "command") ??
    "";
  if (!raw.includes("***")) {
    return { name: "workspace_replace", args };
  }
  return { name: "workspace_replace", args: { patch: raw } };
}

/**
 * Claude/Cursor argument names → Mokun parameter names. Runs even when the
 * tool name was already Mokun (`workspace_read` with `file_path`).
 */
export function aliasInboundToolArgs(
  toolName: string,
  args: Record<string, unknown>,
  options?: InboundRewriteOptions & { originalName?: string }
): Record<string, unknown> {
  const originalName = options?.originalName ?? toolName;
  if (isPlaywrightMcpToolName(originalName) && toolName === "workspace_browser_verify") {
    return aliasPlaywrightVerifyArgs(originalName, args);
  }

  const next = { ...args };
  const originallyMapped = mapForeignToolName(originalName.trim()) ?? originalName.trim();
  // Only a call that arrived under a legacy name carries implied selectors; a
  // call to the frontdoor itself keeps the selector the model wrote.
  const legacy = codeFrontdoorCallForLegacyTool(originallyMapped);
  if (legacy && legacy.tool === toolName) {
    // The legacy git_pr_review took its sub-command as `action`.
    const legacyOperation = takeString(next, "action");
    if (toolName === "git" && legacyOperation && legacy.impliedArgs.action === "pr_review") {
      next.operation = legacyOperation;
    }
    Object.assign(next, legacy.impliedArgs);
  }
  const pathAlias = takeString(next, "file_path") ?? takeString(next, "target_file");
  if (pathAlias && typeof next.path !== "string") {
    next.path = pathAlias;
  }
  delete next.file_path;
  delete next.target_file;

  if (toolName === "workspace_search" && typeof next.query !== "string") {
    const pattern = takeString(next, "pattern");
    if (pattern) next.query = pattern;
  }
  if (
    (toolName === "workspace_glob" || toolName === "workspace_ls") &&
    typeof next.pattern !== "string"
  ) {
    const glob = takeString(next, "glob");
    if (glob) next.pattern = glob;
  }
  if (toolName === "shell_exec" && typeof next.timeout_ms !== "number") {
    const timeout = next.timeout;
    if (typeof timeout === "number") next.timeout_ms = timeout;
  }
  if (toolName === "spawn_subagent" && typeof next.agent_type !== "string") {
    // Claude's Task names the type `subagent_type`; the sub-agent arg parser
    // maps its values (Explore/Plan → explore, the rest → general).
    const subType = takeString(next, "subagent_type");
    if (subType) next.agent_type = subType;
  }
  if (toolName === "web_fetch" && typeof next.url !== "string") {
    const url = takeString(next, "uri");
    if (url) next.url = url;
  }
  return next;
}

export type InboundToolCallRewrite = {
  name: string;
  arguments: string;
  rewrittenFrom?: string;
};

/** Rewrite one live call onto the Mokun name + argument shape. */
export function rewriteInboundToolCallJson(
  name: string,
  argumentsJson: string,
  options?: InboundRewriteOptions
): InboundToolCallRewrite {
  const parsed = parseToolCallArgs(argumentsJson);
  if (parsed === null) {
    const mapped = mapInboundToolName(name, options);
    return mapped === name
      ? { name, arguments: argumentsJson }
      : { name: mapped, arguments: argumentsJson, rewrittenFrom: name };
  }

  const applyPatchName = name.trim();
  if (/^apply_?patch$/i.test(applyPatchName)) {
    const converted = applyPatchToMokunCall(parsed);
    return {
      name: converted.name,
      arguments: JSON.stringify(converted.args),
      rewrittenFrom: name
    };
  }

  const mapped = mapInboundToolName(name, options);
  const aliased = aliasInboundToolArgs(mapped, parsed, { ...options, originalName: name });
  const nextArgs = JSON.stringify(aliased);
  const argsChanged = nextArgs !== JSON.stringify(parsed);
  if (mapped === name && !argsChanged) return { name, arguments: argumentsJson };
  return {
    name: mapped,
    arguments: argsChanged ? nextArgs : argumentsJson,
    ...(mapped !== name ? { rewrittenFrom: name } : {})
  };
}

/**
 * Apply inbound dialect rewrite to a parsed tool-call batch (native / XML / ReAct).
 * `onRewritten` sees each call the rewrite changed, with the model's own version.
 */
export function rewriteInboundToolCalls<
  T extends { function: { name: string; arguments: string } }
>(
  calls: T[],
  options?: InboundRewriteOptions,
  onRewritten?: (original: T, rewritten: T) => void
): T[] {
  return calls.map((call) => {
    const next = rewriteInboundToolCallJson(call.function.name, call.function.arguments, options);
    if (next.name === call.function.name && next.arguments === call.function.arguments) {
      return call;
    }
    const rewritten = {
      ...call,
      function: { ...call.function, name: next.name, arguments: next.arguments }
    };
    onRewritten?.(call, rewritten);
    return rewritten;
  });
}
