/**
 * Shared tool-argument extractors for labels + presentation.
 *
 * One plane — do not re-implement path/command/query/url peeling in a third
 * formatter. `formatToolLabel` owns prose; the rail owns short titles/icons.
 */

import { escapeRegExp } from "../../utils/literal-string.js";
import { truncate } from "../../utils/text-utils.js";

/** Workspace path, glob pattern, or fetch URL for rail target / label path. */
export function extractToolPath(args: Record<string, unknown> | undefined): string | undefined {
  if (!args) return undefined;
  const path = args.path;
  if (typeof path === "string" && path.trim()) return path.trim();
  const paths = args.paths;
  if (Array.isArray(paths)) {
    const first: unknown = paths.find((entry) => typeof entry === "string" && entry.trim());
    if (typeof first === "string") return first.trim();
  }
  // A document reference `file#unit`: the file is the target, the unit stays in the call.
  const ref = args.ref;
  if (typeof ref === "string") {
    const file = ref.split("#")[0]?.trim();
    if (file) return file;
  }
  const pattern = args.pattern;
  if (typeof pattern === "string" && pattern.trim()) return pattern.trim();
  // web_fetch / web_collect — stamp URL so each call stays distinct in the rail
  // (an empty targetPath would coalesce all "Fetched page" rows into one).
  const url = args.url;
  if (typeof url === "string" && url.trim()) return url.trim();
  return undefined;
}

export function extractToolCommand(
  args: Record<string, unknown> | undefined,
  max = 240
): string | undefined {
  if (!args) return undefined;
  for (const key of ["command", "cmd"] as const) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim().slice(0, max);
    }
  }
  return undefined;
}

/**
 * Query-shaped args for search / knowledge / MCP / git detail lines.
 * `request_user_input` / `request_run_goal` never surface here — those belong
 * in ComposerUserInputBar, not the tool rail.
 */
export function extractToolQuery(
  args: Record<string, unknown> | undefined,
  toolName?: string,
  max = 120
): string | undefined {
  if (!args) return undefined;
  const name = (toolName ?? "").toLowerCase();
  if (name === "request_user_input" || name === "request_run_goal") return undefined;
  // The spawn's user-facing label is its `description`; the prompt is the brief.
  if (
    name === "spawn_subagent" &&
    typeof args.description === "string" &&
    args.description.trim()
  ) {
    return truncate(args.description.trim(), max, "");
  }
  const keys: string[] = ["query", "search", "q", "text", "question", "prompt", "topic"];
  if (name.startsWith("mcp_")) {
    keys.push(
      "jql",
      "cql",
      "title",
      "name",
      "issueKey",
      "issue_key",
      "pageId",
      "page_id",
      "uri",
      "id",
      "key"
    );
  }
  if (name.startsWith("git_") || name === "git") {
    keys.push("message", "file", "branch", "action");
  }
  if (
    name === "create_document" ||
    name === "create_spreadsheet" ||
    name === "create_presentation" ||
    name.includes("artifact") ||
    name === "spawn_subagent" ||
    name === "subagent_task" ||
    name === "load_skill"
  ) {
    keys.push("title", "description", "goal", "agent_id", "skill", "name", "family", "id");
  }
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim().slice(0, max);
    }
  }
  return undefined;
}

export function extractToolUrls(args: Record<string, unknown> | undefined, max = 4): string[] {
  if (!args) return [];
  const out: string[] = [];
  const add = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) add(item);
      return;
    }
    if (typeof value !== "string") return;
    const trimmed = value.trim();
    if (!trimmed) return;
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        add(JSON.parse(trimmed));
        return;
      } catch {
        for (const match of trimmed.match(/https?:\/\/[^\s"'[\],]+/gi) ?? []) add(match);
        return;
      }
    }
    out.push(trimmed);
  };
  add(args.urls);
  add(args.url);
  return Array.from(new Set(out)).slice(0, max);
}

/** Unescape a JSON string body (contents between quotes). */
function unescapeJsonStringBody(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
}

/**
 * Peek a closed `"field": "…"` value from partial tool arguments so the rail
 * can show `shell_exec` commands before the full JSON object is valid.
 */
export function peekClosedJsonStringField(partialArgs: string, field: string): string | undefined {
  if (!partialArgs?.trim() || !field) return undefined;
  const escaped = escapeRegExp(field);
  const match = partialArgs.match(new RegExp(`"${escaped}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`));
  if (!match?.[1]) return undefined;
  const value = unescapeJsonStringBody(match[1]).trim();
  return value || undefined;
}
