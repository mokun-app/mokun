import type { Dirent } from "node:fs";
import { readdir, stat as fsStat } from "node:fs/promises";
import * as path from "node:path";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { DEFAULT_SCAN_IGNORED_DIRS } from "../workspace/workspace-scan-utils.js";
import { validateSandbox } from "../workspace-write/guards.js";

// Binary file extensions that should never be read as text
const BINARY_EXTENSIONS = new Set([
  ".zip",
  ".tar",
  ".gz",
  ".exe",
  ".dll",
  ".so",
  ".class",
  ".jar",
  ".war",
  ".7z",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".odt",
  ".ods",
  ".odp",
  ".bin",
  ".dat",
  ".obj",
  ".o",
  ".a",
  ".lib",
  ".wasm",
  ".pyc",
  ".pyo",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".bmp",
  ".ico",
  ".webp",
  ".pdf",
  ".mp3",
  ".mp4",
  ".avi",
  ".mov",
  ".wav",
  ".flac",
  ".ogg",
  ".eot",
  ".ttf",
  ".woff",
  ".woff2",
  ".zip",
  ".rar",
  ".7z",
  ".iso"
]);

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".ico"]);

/**
 * Share of C0 control characters (tab, LF, VT, FF and CR excluded) above which a sample
 * counts as binary. Not a tuned value: text carries essentially none, binary formats many.
 * @provenance design
 */
const BINARY_CONTROL_RATIO = 0.1;

/**
 * The one "is this sample binary?" test, for a byte sample or an already decoded string:
 * any NUL, or more than {@link BINARY_CONTROL_RATIO} control characters. Callers choose
 * the sample window, because it depends on what they have read.
 */
export function looksBinary(sample: ArrayLike<number> | string): boolean {
  if (sample.length === 0) return false;
  const unitAt =
    typeof sample === "string"
      ? (i: number) => sample.charCodeAt(i)
      : (i: number) => sample[i] ?? 0;
  let controls = 0;
  for (let i = 0; i < sample.length; i++) {
    const unit = unitAt(i);
    if (unit === 0) return true;
    if (unit < 9 || (unit > 13 && unit < 32)) controls++;
  }
  return controls / sample.length > BINARY_CONTROL_RATIO;
}

/** Binary detection: known binary extension, else {@link looksBinary} on the sample. */
export function isBinaryFile(ext: string, sample: Uint8Array): boolean {
  return BINARY_EXTENSIONS.has(ext) || looksBinary(sample);
}

export function isImageFile(ext: string): boolean {
  return IMAGE_EXTENSIONS.has(ext);
}

const SIMILAR_LIMIT = 3; // @provenance cap: a hint, not a listing
const SIMILAR_WALK_DEPTH = 3; // @provenance cap: bounds the sweep for a misplaced file
const SIMILAR_WALK_ENTRIES = 4000; // @provenance cap: bounds the sweep on a huge tree
/** Dice score below which a name is no suggestion; a half-shared bigram set is a plausible typo. @provenance design */
const SIMILAR_MIN_SCORE = 0.5;

function bigrams(name: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (let i = 0; i < name.length - 1; i++) {
    const gram = name.slice(i, i + 2);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

function dice(a: string, b: string): number {
  if (a === b) return 1;
  const left = bigrams(a);
  const right = bigrams(b);
  let shared = 0;
  for (const [gram, count] of left) shared += Math.min(count, right.get(gram) ?? 0);
  const total = Math.max(a.length - 1, 0) + Math.max(b.length - 1, 0);
  return total === 0 ? 0 : (2 * shared) / total;
}

const stemOf = (name: string): string => name.replace(/(?<=.)\.[^.]+$/, "");

/** Similarity in [0, 1] between a requested and an existing name, extension-insensitive. */
export function nameSimilarity(requested: string, existing: string): number {
  const a = requested.toLowerCase();
  const b = existing.toLowerCase();
  return Math.max(dice(a, b), dice(stemOf(a), stemOf(b)));
}

async function nearestExistingDir(absPath: string): Promise<string | undefined> {
  let dir = path.dirname(absPath);
  for (;;) {
    try {
      if ((await fsStat(dir)).isDirectory()) return dir;
    } catch (error) {
      noteSuppressedError("utils.nearestExistingDir", error, "probe");
    }
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * Existing paths whose names resemble the missing one, best first, relative to
 * `workspaceRoot`. Looks in the nearest existing parent of the request and
 * sweeps the tree below `workspaceRoot` for a misplaced file. Dot entries
 * count only when the request itself starts with a dot; nothing is returned
 * when nothing is close.
 */
export async function findSimilarFiles(
  workspaceRoot: string,
  requestedPath: string
): Promise<string[]> {
  const requestedBase = path.basename(requestedPath);
  if (!requestedBase) return [];
  const wantsDot = requestedBase.startsWith(".");
  const scored = new Map<string, number>();
  const consider = (abs: string, name: string): void => {
    if (name.startsWith(".") && !wantsDot) return;
    const score = nameSimilarity(requestedBase, name);
    if (score < SIMILAR_MIN_SCORE) return;
    const rel = path.relative(workspaceRoot, abs);
    scored.set(rel, Math.max(score, scored.get(rel) ?? 0));
  };

  const parent = await nearestExistingDir(requestedPath);
  if (parent) {
    try {
      const entries = await readdir(parent);
      for (const entry of entries) consider(path.join(parent, entry), entry);
    } catch (error) {
      noteSuppressedError("utils.findSimilarFiles", error, "probe");
    }
  }

  let visited = 0;
  const walk = async (dir: string, depth: number): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("utils.findSimilarFiles", error, "probe");
      return;
    }
    for (const entry of entries) {
      if (visited++ > SIMILAR_WALK_ENTRIES) return;
      consider(path.join(dir, entry.name), entry.name);
    }
    if (depth >= SIMILAR_WALK_DEPTH) return;
    for (const entry of entries) {
      if (!entry.isDirectory() || DEFAULT_SCAN_IGNORED_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith(".") && !wantsDot) continue;
      await walk(path.join(dir, entry.name), depth + 1);
    }
  };
  await walk(workspaceRoot, 0);

  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
    .slice(0, SIMILAR_LIMIT)
    .map(([rel]) => rel);
}

const GRANTED_SUGGESTION_LIMIT = 3; // @provenance cap: a hint, not a listing

/**
 * Where a relative path that missed in the workspace root exists under a read
 * grant, as absolute paths the sandbox accepts. A grant is a folder or a file
 * beyond the workspace; its contents are reachable by absolute path only, so
 * the model never learns them from a relative miss. A grant named like the
 * path's first segment is the very thing the path names (`design-system/a.css`
 * under a grant `.../design-system`). Hint only: the read itself still fails.
 */
export async function findGrantedPaths(
  workspaceRoot: string,
  grantRoots: readonly string[],
  relativePath: string
): Promise<string[]> {
  const segments = path.posix
    .normalize(relativePath.replace(/\\/g, "/"))
    .split("/")
    .filter((segment) => segment !== "" && segment !== ".");
  if (segments.length === 0 || segments.includes("..") || /^(~|[a-zA-Z]:)/.test(segments[0]!)) {
    return [];
  }
  if (path.isAbsolute(relativePath)) return [];
  const found: string[] = [];
  const workspace = path.resolve(workspaceRoot);
  for (const grant of grantRoots) {
    const root = path.resolve(grant);
    if (root === workspace) continue;
    const candidates = [path.join(root, ...segments)];
    if (path.basename(root) === segments[0]) candidates.push(path.join(root, ...segments.slice(1)));
    for (const candidate of candidates) {
      if (found.includes(candidate)) continue;
      try {
        validateSandbox(workspaceRoot, candidate, [...grantRoots]);
        await fsStat(candidate);
        found.push(candidate);
      } catch (error) {
        noteSuppressedError("utils.findGrantedPaths", error, "probe");
      }
      if (found.length >= GRANTED_SUGGESTION_LIMIT) return found;
    }
  }
  return found;
}

/** The "Did you mean" line a failed read or listing appends, or "" without suggestions. */
export function didYouMeanHint(suggestions: readonly string[] | undefined): string {
  return suggestions?.length ? `\nDid you mean: ${suggestions.join(", ")}` : "";
}
