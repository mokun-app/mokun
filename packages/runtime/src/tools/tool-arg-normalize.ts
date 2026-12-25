/**
 * The tool-aware half of argument normalization: what a call's arguments mean
 * for the tool that receives them (anchors, path-bearing shapes). The reading
 * of loose model JSON itself is `agent/dialect/tool-arg-json.ts`.
 */

import { collapsePathAliases } from "./path-arg-aliases.js";
import {
  coerceLooseJsonValue,
  coerceStringArray,
  inferMissingReplacePath,
  parseToolArgumentsJson
} from "../agent/dialect/tool-arg-json.js";
import { stripReplaceEditChrome } from "../utils/replacers.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";

/** Optional execution context for coerce-on-strategy-switch. */
export interface ToolArgNormalizeContext {
  /**
   * Tool being normalized. Anchor / read-chrome stripping is scoped to the
   * workspace edit + search tools that consume pasted read output; other tools'
   * `query` / `expected` / `symbol` strings are the model's own input and must
   * not be narrowed (airlock fidelity).
   */
  toolName?: string | undefined;
}

/**
 * Needle keys on the workspace edit + search tools that consume pasted
 * workspace_read output (`Word§`, `12: `, `+`/`-` diff lines). Only needles are
 * normalized here, and only for those tools: `anchor` on `edit_document` or a
 * `query` on `web_search` is the model's own input (airlock fidelity).
 *
 * Content is never rewritten — `new_string`, `replacement`, `text`: a Markdown
 * `- item` list is real content, not diff chrome. `old_string` is not stripped
 * here either: `cascadeReplace` tries the verbatim bytes first and pairs any
 * needle stripping onto `new_string`.
 */
const WORKSPACE_NEEDLE_KEYS: ReadonlySet<string> = new Set([
  "anchor",
  "symbol",
  "query",
  "expected"
]);

const WORKSPACE_TARGET_TOOLS = new Set([
  "workspace_replace",
  "workspace_edit_anchored",
  "workspace_replace_symbol",
  "workspace_rename_symbol",
  "workspace_read_symbol",
  "workspace_find_references",
  "workspace_navigate",
  "workspace_search"
]);

const NO_STRIP_KEYS: ReadonlySet<string> = new Set();

function anchorStripKeysFor(toolName: string | undefined): ReadonlySet<string> {
  return toolName && WORKSPACE_TARGET_TOOLS.has(toolName) ? WORKSPACE_NEEDLE_KEYS : NO_STRIP_KEYS;
}

function stripAnchorsInRecord(
  record: Record<string, unknown>,
  keys: ReadonlySet<string>
): Record<string, unknown> {
  if (keys.size === 0) return record;
  const out: Record<string, unknown> = { ...record };
  for (const [key, value] of Object.entries(out)) {
    if (keys.has(key) && typeof value === "string") {
      // A search `query` is one pattern (`--verbose`, `404: Not Found`); only a
      // pasted multi-line block can be read output.
      out[key] = key === "query" && !value.includes("\n") ? value : stripReplaceEditChrome(value);
    } else if (
      (key === "edits" || key === "replacements" || key === "operations") &&
      Array.isArray(value)
    ) {
      out[key] = (value as unknown[]).map((item) =>
        item && typeof item === "object" && !Array.isArray(item)
          ? stripAnchorsInRecord(item as Record<string, unknown>, keys)
          : item
      );
    }
  }
  return out;
}

/** Strict parse outcome — unparseable arguments are an error, never `{}`. */
export type ToolArgumentsParse =
  { ok: true; args: Record<string, unknown> } | { ok: false; error: string };

/**
 * Parse tool arguments JSON and canonicalize path-bearing arguments. Values are
 * never retyped here: the airlock (`wire-normalizer.ts`) is the one plane that
 * coerces a value, by the slot's declared type, and tells the model. Empty input and a literal `null` are an
 * empty object; anything else that is not (repairable to) a JSON object is an
 * error so a mutating tool can never run on invented defaults.
 */
export function parseToolArgumentsStrict(
  raw: string,
  context?: ToolArgNormalizeContext
): ToolArgumentsParse {
  if (!raw?.trim()) return { ok: true, args: {} };
  let parsed: unknown;
  try {
    parsed = parseToolArgumentsJson(raw);
  } catch (error) {
    return { ok: false, error: unknownErrorMessage(error, "invalid JSON") };
  }
  if (parsed === null) return { ok: true, args: {} };
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "arguments must be a JSON object" };
  }
  const normalized = stripAnchorsInRecord(
    parsed as Record<string, unknown>,
    anchorStripKeysFor(context?.toolName)
  );
  const canonical = context?.toolName
    ? canonicalizePathBearingArgs(context.toolName, normalized)
    : normalized;
  inferMissingReplacePath(canonical);
  return { ok: true, args: canonical };
}

/** Lenient wrapper for read-only consumers (display, telemetry): invalid → `{}`. */
export function parseNormalizedToolArguments(
  raw: string,
  context?: ToolArgNormalizeContext
): Record<string, unknown> {
  const result = parseToolArgumentsStrict(raw, context);
  return result.ok ? result.args : {};
}

/** Tools whose `paths` list names write/revert subjects. */
const PATH_LIST_TOOLS = new Set([
  "workspace_delete",
  "workspace_rename_symbol",
  "workspace_revert"
]);

/** Nested write collectors that models send as one bare object instead of a list. */
const NESTED_WRITE_COLLECTORS: Readonly<Record<string, string>> = {
  workspace_replace: "edits",
  workspace_edit_anchored: "files",
  workspace_replace_symbol: "replacements"
};

/**
 * Canonical shape for path-bearing tool arguments — the ONE normalization the
 * checkpoint plane (`extractWritePathsFromArgs`) and the write handlers share,
 * so a shape a handler accepts can never write a path the checkpoint missed.
 * Idempotent; returns a new object.
 *
 *  - `paths: "a.ts"` / `'["a.ts"]'` → `["a.ts"]` (delete, rename, revert)
 *  - a single nested object → a one-element list (`edits`, `files`, `replacements`)
 *  - `file` → `path` (replace_symbol, flat and per replacement)
 *  - per-tool aliases and `file#anchor` refs → the key the facts read (`PATH_ARG_ALIASES`)
 */
export function canonicalizePathBearingArgs(
  toolName: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...args };
  collapsePathAliases(toolName, out);
  if (PATH_LIST_TOOLS.has(toolName) && out.paths !== undefined && out.paths !== null) {
    if (typeof out.paths === "string" || Array.isArray(out.paths)) {
      out.paths = coerceStringArray(out.paths);
    }
  }
  const collector = NESTED_WRITE_COLLECTORS[toolName];
  if (collector && typeof out[collector] === "string") {
    // A write collector is a container slot by contract; its text is decoded
    // here so the checkpoint subjects and the handler read the same list.
    const decoded = coerceLooseJsonValue(out[collector]);
    if (Array.isArray(decoded) || asRecord(decoded)) out[collector] = decoded;
  }
  if (collector && asRecord(out[collector])) {
    out[collector] = [out[collector]];
  }
  // Claude Code's NotebookEdit spells the target `notebook_path`.
  if (
    toolName === "notebook_edit" &&
    typeof out.path !== "string" &&
    typeof out.notebook_path === "string"
  ) {
    out.path = out.notebook_path;
  }
  if (toolName === "workspace_replace_symbol") {
    const withPath = (row: Record<string, unknown>): Record<string, unknown> =>
      (typeof row.path !== "string" || !row.path.trim()) &&
      typeof row.file === "string" &&
      row.file.trim()
        ? { ...row, path: row.file }
        : row;
    Object.assign(out, withPath(out));
    if (Array.isArray(out.replacements)) {
      out.replacements = out.replacements.map((row: unknown) => {
        const record = asRecord(row);
        return record ? withPath(record) : row;
      });
    }
  }
  return out;
}
