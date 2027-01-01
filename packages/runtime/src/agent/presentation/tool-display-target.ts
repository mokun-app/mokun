/**
 * What a tool-rail row says the call acts on (its subtitle, and the file a
 * client may open). One resolution order for every tool:
 *
 *  1. the tool's declaration in {@link TOOL_DISPLAY_TARGETS} — for targets that
 *     are not a file argument (a skill, a server, a subject line, a rename pair);
 *  2. the files the effect registries already name for the call
 *     (`extractCallTargetPaths`, `extractContentReadPaths`: nested `files[]`,
 *     `replacements[]`, `html_path`, a program's inputs) — a file tool declares
 *     its subjects once, there, and the rail reads them from the same place;
 *  3. the generic argument names (`extractToolPath`) — what a bridged MCP tool
 *     without a declaration gets.
 *
 * Several targets keep the first and how many others there are (`more`), which the
 * row words per language ("a.ts and 2 more"), never as a bare "+2" beside the
 * call's diff counts. The result never
 * depends on the call's output beyond the file the output resolved, so a
 * finished row carries what the running row of the same call did.
 */

import { truncate } from "../../utils/text-utils.js";
import {
  extractCallTargetPaths,
  extractContentReadPaths
} from "../../tools/tool-effects-read-targets.js";
import { extractToolPath } from "./tool-arg-extract.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** One place in the arguments that names a target. */
type TargetSource =
  | string
  /** An array argument: its strings, or one field of each object in it. */
  | { list: string; field?: string }
  /** Two arguments shown as "a → b". */
  | { pair: readonly [string, string] };

interface TargetDeclaration {
  /** The first source that yields a value wins. */
  from: readonly TargetSource[];
  /** The values are workspace files or pages: the row's `targetPath` and path-shaped text. */
  file?: true;
}

const labels = (...from: TargetSource[]): TargetDeclaration => ({ from });
const files = (...from: TargetSource[]): TargetDeclaration => ({ from, file: true });

/**
 * Builtin tools whose target is not a plain file argument. A tool with no
 * declaration here and no file in the effect registries has no target by
 * design (`tool-display-target.test.ts` lists them, so a new one shows up).
 */
export const TOOL_DISPLAY_TARGETS: Readonly<Record<string, TargetDeclaration>> = {
  workspace_move: files({ pair: ["from", "to"] }),
  workspace_rename_symbol: labels({ pair: ["existing_symbol", "new_symbol"] }),
  workspace_find_references: labels("symbol"),
  workspace_navigate: labels("symbol", "query"),
  workspace_search_structural: labels("pattern"),
  search_project_knowledge: labels("query"),
  web_search: labels("query", { list: "queries" }),
  web_fetch: files("url", { list: "urls" }),
  web_collect: files("url", { list: "urls" }),
  web_monitor: files("url"),
  download_file: files("url"),
  git: labels("message", "file", { list: "paths" }, "branch", "action"),
  debug_program: labels("program", "module", "expression", "action"),
  read_skill_file: labels("path"),
  read_terminal: labels("terminal"),
  get_artifact_craft: labels("family", "medium"),
  workspace_bootstrap_stack: labels("stack"),
  suggest_side_task: labels("title"),
  show_places: labels("title", "region"),
  draft_email: labels("subject", { list: "to" }),
  load_skill: labels("skill_id"),
  synthesize_skill: labels("skillName"),
  enable_mcp_server: labels("server"),
  call_mcp_tool: labels("name")
};

/** Characters of a label target kept on the rail. @provenance cap */
const LABEL_MAX_CHARS = 72;

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function listValues(args: Record<string, unknown>, key: string, field?: string): string[] {
  const value = args[key];
  if (!Array.isArray(value)) return [];
  const out = value.map((entry) =>
    field
      ? text(entry && typeof entry === "object" ? (entry as Record<string, unknown>)[field] : "")
      : text(entry)
  );
  return out.filter((entry): entry is string => entry !== undefined);
}

/** The distinct values of the first source the call fills; a pair is one value and stands for where it ends. */
function readSources(
  sources: readonly TargetSource[],
  args: Record<string, unknown>,
  format: (value: string) => string
): { shown: string[]; first: string } | undefined {
  for (const source of sources) {
    if (typeof source !== "string" && "pair" in source) {
      const [from, to] = [text(args[source.pair[0]]), text(args[source.pair[1]])];
      if (from && to) return { shown: [`${format(from)} → ${format(to)}`], first: to };
      continue;
    }
    const values =
      typeof source === "string"
        ? [text(args[source])].filter((value): value is string => value !== undefined)
        : listValues(args, source.list, source.field);
    const distinct = [...new Set(values)];
    if (distinct.length > 0) return { shown: distinct.map(format), first: distinct[0]! };
  }
  return undefined;
}

export interface RailTarget {
  /** The file or page a client may open; absent for a label target. */
  path?: string;
  /** Every file or page of a call that names several. */
  paths?: string[];
  /** The collapsed row's detail line: the target, or the first of several. */
  text: string;
  /** How many other targets the call has besides `text`. */
  more?: number;
}

export function resolveRailTarget(input: {
  toolName: string;
  args: Record<string, unknown>;
  /** The file the finished call's output named, when it is the one target. */
  evidencePath?: string;
  /** How a file or page is shown on one line. */
  formatPath: (value: string) => string;
}): RailTarget | undefined {
  const { toolName, args, evidencePath, formatPath } = input;
  // A search has no single target: its `path` is a scope and a hit's file is one of many.
  if (toolName === "workspace_search") return undefined;
  const declaration = TOOL_DISPLAY_TARGETS[toolName];
  const withCount = (shown: string[]): Pick<RailTarget, "text" | "more"> =>
    shown.length > 1 ? { text: shown[0]!, more: shown.length - 1 } : { text: shown[0]! };

  if (declaration) {
    const format = declaration.file
      ? formatPath
      : (value: string) => truncate(value, LABEL_MAX_CHARS, "…");
    const read = readSources(declaration.from, args, format);
    if (read) {
      const single = read.shown.length === 1;
      return {
        ...withCount(read.shown),
        ...(declaration.file ? { path: single ? (evidencePath ?? read.first) : read.first } : {})
      };
    }
    if (!declaration.file) return undefined;
  }

  const named = extractCallTargetPaths(toolName, args);
  const read = named.length > 0 ? named : extractContentReadPaths(toolName, args);
  if (read.length > 1) return { path: read[0]!, paths: read, ...withCount(read.map(formatPath)) };
  const path = evidencePath ?? read[0] ?? extractToolPath(args);
  return path ? { path, text: formatPath(path) } : undefined;
}

/** The file name without its last extension. */
function stemOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * One spelling per file: the tools take an artifact path with or without its `artifacts/` root, and
 * an artifact lives in a folder named after its file (`a/a.html`), so one file reached by
 * `a.html`, `artifacts/a.html` and `artifacts/a/a.html` is one target. Pages and absolute paths keep
 * their form.
 */
export function canonicalTargetPath(path: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path) || /^([a-z]:)?[\\/]/i.test(path)) return path;
  const parts = path
    .replace(/\\/g, "/")
    .split("/")
    .filter((part) => part !== "" && part !== ".");
  if (parts[0] === "artifacts") parts.shift();
  const name = parts.at(-1);
  if (name !== undefined && parts.length > 1 && parts.at(-2) === stemOf(name)) parts.splice(-2, 1);
  return parts.join("/");
}

/** A target as the rail names it: a page by host, a file by its canonical path shortened to its last two folders. */
export function displayTargetPath(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    try {
      const parsed = new URL(path);
      const tail = parsed.pathname.replace(/\/$/, "");
      if (!tail || tail === "/") return parsed.host;
      const parts = tail.split("/").filter(Boolean);
      if (parts.length <= 1) return `${parsed.host}${tail}`;
      return `${parsed.host}/…/${parts[parts.length - 1]}`;
    } catch (error) {
      noteSuppressedError("tool-display-target.displayTargetPath", error, "probe");
    }
  }
  const canonical = canonicalTargetPath(path);
  const parts = canonical.split("/").filter(Boolean);
  if (parts.length <= 3) return canonical;
  return `…/${parts.slice(-2).join("/")}`;
}
