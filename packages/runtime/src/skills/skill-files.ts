/**
 * Read-only inspection of an installed skill's directory: a file tree for the
 * GUI detail view and on-demand file content reads. All paths are resolved
 * relative to the skill's sourceDir and guarded against traversal — on REAL
 * paths, so a symlink inside the package cannot point a read outside it.
 */

import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { realSkillRoot, resolveRealPathInsideSkill } from "./skill-package-links.js";
import { isPathInsideRoot } from "../utils/path-inside-root.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** A node in a skill's file tree. */
export interface SkillFileNode {
  name: string;
  /** POSIX-style path relative to the skill sourceDir. */
  relativePath: string;
  isDirectory: boolean;
  size?: number;
  children?: SkillFileNode[];
}

/** Result of reading a single skill file. */
export interface SkillFileContent {
  relativePath: string;
  /** UTF-8 text, or null for binary files. */
  content: string | null;
  isBinary: boolean;
  size: number;
  /** True when the file exceeded the read cap and content is partial. */
  truncated: boolean;
}

/** Directory/file names that are noise in a skill package. */
const IGNORED = new Set([
  ".git",
  ".DS_Store",
  "node_modules",
  "__pycache__",
  ".venv",
  ".pytest_cache",
  ".mypy_cache"
]);

const MAX_DEPTH = 6; // @provenance cap
const DEFAULT_MAX_READ_BYTES = 512 * 1024; // @provenance cap
const REFERENCE_MAX_READ_BYTES = 2 * 1024 * 1024; // @provenance cap

export interface ReadSkillFileOptions {
  offsetBytes?: number;
  maxBytes?: number;
}

/** Build a nested file tree for the skill rooted at `sourceDir`. */
export function buildSkillFileTree(sourceDir: string): SkillFileNode[] {
  const root = path.resolve(sourceDir);
  let realRoot: string;
  try {
    realRoot = realSkillRoot(root);
  } catch (error) {
    noteSuppressedError("skill-files.buildSkillFileTree", error, "probe");
    return []; // missing package: empty tree, same as an unreadable directory
  }
  return scanDir(root, root, realRoot, 0);
}

/**
 * Classify a directory entry without trusting links: a symlink is shown only
 * when its real target stays inside the package (then as what it points to).
 */
export function entryKind(
  entry: import("node:fs").Dirent,
  full: string,
  realRoot: string
): "dir" | "file" | null {
  if (entry.isDirectory()) return "dir";
  if (entry.isFile()) return "file";
  if (!entry.isSymbolicLink()) return null;
  try {
    const real = realpathSync(full);
    if (!isPathInsideRoot(realRoot, real)) return null;
    const stat = statSync(real);
    return stat.isDirectory() ? "dir" : stat.isFile() ? "file" : null;
  } catch (error) {
    noteSuppressedError("skill-files.entryKind", error, "probe");
    return null; // dangling link
  }
}

function scanDir(dir: string, root: string, realRoot: string, depth: number): SkillFileNode[] {
  if (depth > MAX_DEPTH) return [];
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("skill-files.scanDir", error, "probe");
    return [];
  }

  const nodes: SkillFileNode[] = [];
  for (const entry of entries) {
    if (IGNORED.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const relativePath = path.relative(root, full).split(path.sep).join("/");
    const kind = entryKind(entry, full, realRoot);
    if (kind === "dir") {
      nodes.push({
        name: entry.name,
        relativePath,
        isDirectory: true,
        children: scanDir(full, root, realRoot, depth + 1)
      });
    } else if (kind === "file") {
      let size: number | undefined;
      try {
        size = statSync(full).size;
      } catch {
        size = undefined;
      }
      nodes.push({
        name: entry.name,
        relativePath,
        isDirectory: false,
        ...(size !== undefined ? { size } : {})
      });
    }
  }

  // Directories first, then files; alphabetical within each group.
  nodes.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return nodes;
}

/** Read one file inside a skill, with a realpath containment guard and binary detection. */
export function readSkillFileContent(
  sourceDir: string,
  relativePath: string,
  options?: ReadSkillFileOptions
): SkillFileContent {
  const resolved = resolveRealPathInsideSkill(sourceDir, relativePath);

  const stat = statSync(resolved);
  if (!stat.isFile()) {
    throw new Error("Not a file");
  }

  const relNorm = relativePath.replace(/\\/g, "/");
  const defaultMax =
    relNorm.startsWith("reference/") || relNorm === "reference"
      ? REFERENCE_MAX_READ_BYTES
      : DEFAULT_MAX_READ_BYTES;
  const maxBytes = Math.max(
    4_096,
    Math.min(options?.maxBytes ?? defaultMax, REFERENCE_MAX_READ_BYTES)
  );
  const offsetBytes = Math.max(0, Math.min(options?.offsetBytes ?? 0, stat.size));

  const buffer = readFileSync(resolved);
  if (looksBinary(buffer)) {
    return { relativePath, content: null, isBinary: true, size: stat.size, truncated: false };
  }

  const window = utf8Window(buffer, offsetBytes, maxBytes);
  return {
    relativePath,
    content: window.text,
    isBinary: false,
    size: stat.size,
    truncated: window.end < stat.size
  };
}

const isUtf8Continuation = (byte: number | undefined): boolean =>
  byte !== undefined && (byte & 0xc0) === 0x80;
/**
 * A UTF-8 sequence has at most three continuation bytes.
 * @provenance external
 */
const MAX_UTF8_CONTINUATION = 3;

/**
 * `maxBytes` of text from `offset`, cut on character boundaries: a start inside
 * a character skips its tail, an end inside one stops before it (the next page
 * starts there), so no page carries U+FFFD for a split character.
 */
function utf8Window(
  buffer: Buffer,
  offset: number,
  maxBytes: number
): { text: string; end: number } {
  let start = offset;
  while (start < offset + MAX_UTF8_CONTINUATION && isUtf8Continuation(buffer[start])) start += 1;
  let end = Math.min(buffer.length, offset + maxBytes);
  if (end < buffer.length && isUtf8Continuation(buffer[end])) {
    let lead = end - 1;
    while (lead > start && end - lead < MAX_UTF8_CONTINUATION && isUtf8Continuation(buffer[lead])) {
      lead -= 1;
    }
    end = Math.max(start, lead);
  }
  return { text: buffer.subarray(start, end).toString("utf-8"), end };
}

/** Heuristic: treat a file as binary if its leading bytes contain a NUL. */
function looksBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, 8000);
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return true;
  }
  return false;
}
