import path from "node:path";
import { pathToFileURL } from "node:url";

import { isRecord } from "../utils/unknown-record.js";

/**
 * What a companion client reads of a Mac path: the folders its conversation
 * lives in as names and relative paths, never the absolute location. The roots
 * are known facts (repo, worktree, chat folders, granted folders) handed in by
 * the host; nothing here guesses at paths in prose.
 */
export interface CompanionPathScope {
  /** Folders to rewrite to relative form, longest first. */
  readonly roots: readonly string[];
  /** The Mac user's home, shown as `~`. */
  readonly home?: string;
  /** Identity of the root set: a cached scrub holds only for the scope it ran under. */
  readonly signature: string;
}

/** Fields whose value IS a path: an absolute one outside every root keeps only its file name. */
const PATH_VALUED_KEYS: ReadonlySet<string> = new Set([
  "resolvedPath",
  "targetPath",
  "targetPaths",
  "absolutePath",
  "writtenPaths",
  "storedPath",
  "originalPath",
  "sourceImagePath",
  "imagePath",
  "imagePaths",
  "filePath",
  "workspaceRoot",
  "worktreePath",
  "workingFolder",
  "rootPath",
  "cwd"
]);

const MAX_SCRUB_DEPTH = 64; // @provenance cap

function trimTrailingSeparators(value: string): string {
  let end = value.length;
  while (end > 1 && (value[end - 1] === "/" || value[end - 1] === "\\")) end -= 1;
  return value.slice(0, end);
}

export function companionPathScope(
  roots: readonly (string | null | undefined)[],
  home?: string
): CompanionPathScope {
  const unique = new Set<string>();
  for (const root of roots) {
    const trimmed = typeof root === "string" ? trimTrailingSeparators(root.trim()) : "";
    // A one-character root ("/") would turn every absolute path into a relative one.
    if (trimmed.length > 1) unique.add(trimmed);
  }
  const ordered = [...unique].sort((a, b) => b.length - a.length || a.localeCompare(b));
  const homeRoot = home ? trimTrailingSeparators(home.trim()) : "";
  const kept = homeRoot.length > 1 ? homeRoot : undefined;
  return {
    roots: ordered,
    ...(kept ? { home: kept } : {}),
    signature: `${ordered.join("\u0000")}\u0001${kept ?? ""}`
  };
}

function isPathChar(char: string): boolean {
  return char !== "" && /[\p{L}\p{N}._~-]/u.test(char);
}

function isSeparator(char: string): boolean {
  return char === "/" || char === "\\";
}

/**
 * Rewrites each occurrence of `root` that stands on its own (not inside a longer
 * folder or file name). A path below it keeps its relative part; the root itself
 * becomes `whole`. `file://` before it goes too: a relative link is no file URL.
 */
function replaceRoot(text: string, root: string, whole: string, keepSeparator: boolean): string {
  if (!text.includes(root)) return text;
  let out = "";
  let from = 0;
  for (;;) {
    const at = text.indexOf(root, from);
    if (at < 0) break;
    const end = at + root.length;
    const standsAlone = !isPathChar(text[at - 1] ?? "") && !isPathChar(text[end] ?? "");
    if (!standsAlone) {
      out += text.slice(from, end);
      from = end;
      continue;
    }
    out += text.slice(from, at);
    if (out.endsWith("file://")) out = out.slice(0, -"file://".length);
    const below = isSeparator(text[end] ?? "");
    if (below) {
      out += keepSeparator ? whole : "";
      from = keepSeparator ? end : end + 1;
    } else {
      out += whole;
      from = end;
    }
  }
  return out + text.slice(from);
}

/**
 * `replaceRoot` for both spellings of a folder: a file link names it percent-encoded
 * (`Application%20Support`), which the plain path never matches.
 */
function replaceFolder(text: string, root: string, whole: string, keepSeparator: boolean): string {
  const linked = text.includes("file://")
    ? replaceRoot(text, pathToFileURL(root).href, encodeURI(whole), keepSeparator)
    : text;
  return replaceRoot(linked, root, whole, keepSeparator);
}

/** `text` with every known root as a relative path (the home as `~`). */
export function scrubPathString(text: string, scope: CompanionPathScope): string {
  let out = text;
  for (const root of scope.roots) {
    out = replaceFolder(out, root, path.basename(root) || ".", false);
  }
  return scope.home ? replaceFolder(out, scope.home, "~", true) : out;
}

function isAbsoluteLike(value: string): boolean {
  return (
    value.startsWith("/") ||
    value.startsWith("\\\\") ||
    value.startsWith("file://") ||
    /^[A-Za-z]:[\\/]/u.test(value)
  );
}

/**
 * A path as a phone may show it: relative below a known root, the folder's name
 * for a root itself, else only the file name.
 */
export function companionPathLabel(value: string, scope: CompanionPathScope): string {
  const scrubbed = scrubPathString(value, scope);
  if (!isAbsoluteLike(scrubbed)) return scrubbed;
  const name = path.basename(scrubbed.replace(/^file:\/\//u, ""));
  return name || ".";
}

function scrubString(value: string, scope: CompanionPathScope, pathValued: boolean): string {
  return pathValued && isAbsoluteLike(value)
    ? companionPathLabel(value, scope)
    : scrubPathString(value, scope);
}

function scrubNode(
  value: unknown,
  scope: CompanionPathScope,
  pathValued: boolean,
  depth: number
): unknown {
  if (typeof value === "string") return scrubString(value, scope, pathValued);
  if (depth > MAX_SCRUB_DEPTH || typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) {
    let changed = false;
    const mapped = value.map((item: unknown) => {
      const next = scrubNode(item, scope, pathValued, depth + 1);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? mapped : value;
  }
  if (!isRecord(value)) return value;
  let changed = false;
  const mapped: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const next = scrubNode(item, scope, PATH_VALUED_KEYS.has(key), depth + 1);
    if (next !== item) changed = true;
    mapped[key] = next;
  }
  return changed ? mapped : value;
}

/** A JSON value with no known root in any string; the same object when nothing changed. */
export function scrubCompanionValue<T>(value: T, scope: CompanionPathScope): T {
  return scrubNode(value, scope, false, 0) as T;
}

const scrubbedOnce = new WeakMap<object, { signature: string; result: unknown }>();

/**
 * `scrubCompanionValue` for a value that outlives one frame (a transcript row, a
 * snapshot field): one traversal per object and scope, and the same scrubbed
 * object while the original stays, so the patch differ sees no change.
 */
export function scrubCompanionValueOnce<T>(value: T, scope: CompanionPathScope): T {
  if (typeof value !== "object" || value === null) return scrubCompanionValue(value, scope);
  const held = scrubbedOnce.get(value);
  if (held && held.signature === scope.signature) return held.result as T;
  const result = scrubCompanionValue(value, scope);
  scrubbedOnce.set(value, { signature: scope.signature, result });
  return result;
}

/**
 * Action results that carry transcript content or free text built from the
 * conversation's folders. The catalog rows (`listSessions`, `listProjects`) are
 * not here: their `workspaceRoot` is the key the phone addresses a project by.
 */
export const IPC_COMPANION_SCRUBBED_METHODS: ReadonlySet<string> = new Set([
  "peekSession",
  "fetchOlderMessages",
  "fetchTurnDetails",
  "fetchMessageDetails",
  "fetchSubAgentChat",
  "exportSession",
  "refreshWorkspaceSummary"
]);

export function scrubCompanionResult(
  method: string,
  result: unknown,
  scope: CompanionPathScope
): unknown {
  return IPC_COMPANION_SCRUBBED_METHODS.has(method) ? scrubCompanionValue(result, scope) : result;
}
