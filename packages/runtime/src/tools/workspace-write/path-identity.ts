/**
 * Canonical path identity — ONE answer to "are these two spellings the same
 * filesystem object?", shared by sandbox validation and the checkpoint plane.
 *
 * Lexical `path.resolve` is not an identity: on a case-insensitive volume
 * `.MOKUN` IS `.mokun`, and `/private/var/x` IS `/var/x` through the `/var`
 * symlink. A guard that compares strings while the filesystem compares
 * objects lets a destructive op through under an alias (a whole workspace
 * was deleted that way). Identity here is:
 *
 *   realpath of the nearest existing ancestor of the PARENT (the final
 *   component is not followed — deleting a link removes the link) + the
 *   remaining segments, case-folded when that volume is case-insensitive.
 *
 * Case sensitivity is detected per volume (st_dev) by probing, never assumed
 * from the platform.
 */

import { lstatSync, readdirSync, readlinkSync, realpathSync, type Stats } from "node:fs";
import os from "node:os";
import path from "node:path";

import { FOREIGN_MCP_CONFIG_FILES } from "../../mcp/foreign-repo-config.js";
import { mokunConfigDir } from "../../utils/config-dir.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";

/** Harness-owned directory under every write root (user config, deliverables). */
export const HARNESS_DIR_NAME = ".mokun";
/** Where checkpoint runs were stored inside a project before the store moved to its state folder (read in place, never written), relative to a write root. */
export const LEGACY_CHECKPOINT_STORE_SEGMENTS = [HARNESS_DIR_NAME, "checkpoints"] as const;
/** Project-level agent definition folders (Mokun's own, imported Claude), relative to a write root. */
export const PROJECT_AGENT_DEFINITION_SEGMENTS = [
  [HARNESS_DIR_NAME, "agents"],
  [".claude", "agents"]
] as const;

/**
 * Project files a later run trusts as consent, rules or settings, relative to a
 * write root. One declaration for every actor that must not grant itself consent:
 * the shell sandboxes deny the `local` and `definitions` layers (see `layer`;
 * `shared` files stay writable there so git can rewrite them), and the
 * file-write plane takes the two classes apart —
 *  - `refused`: only Mokun's own editors change it (permission rules, project
 *    settings, agent definitions); a write to it, or to a link that lands on
 *    it, is refused;
 *  - `consent`: the model may author it when the user says yes for that call
 *    (hooks and the Claude settings hooks are imported from), so the write
 *    plane asks instead of refusing.
 */
export interface ProjectConsentEntry {
  segments: readonly string[];
  kind: "file" | "dir";
  toolWrite: "refused" | "consent";
  /**
   * Who owns the content. `shared` files are normally committed, so git must be
   * able to rewrite them (checkout, stash, merge): the sandboxes leave them
   * writable and the content gates guard them (per-key settings seal, hook trust
   * digest). `local` layers and `definitions` folders are not tracked, so the
   * sandboxes lock them.
   */
  layer: "local" | "definitions" | "shared";
}

export const PROJECT_CONSENT_ENTRIES: readonly ProjectConsentEntry[] = [
  ...PROJECT_AGENT_DEFINITION_SEGMENTS.map((segments): ProjectConsentEntry => ({
    segments,
    kind: "dir",
    toolWrite: "refused",
    layer: "definitions"
  })),
  ...(["permissions.json", "permissions.local.json", "settings.json"] as const).map(
    (name): ProjectConsentEntry => ({
      segments: [HARNESS_DIR_NAME, name],
      kind: "file",
      toolWrite: "refused",
      layer: name === "permissions.local.json" ? "local" : "shared"
    })
  ),
  {
    segments: [HARNESS_DIR_NAME, "hooks.json"],
    kind: "file",
    toolWrite: "consent",
    layer: "shared"
  },
  { segments: [HARNESS_DIR_NAME, "hooks"], kind: "dir", toolWrite: "consent", layer: "shared" },
  { segments: [".claude", "settings.json"], kind: "file", toolWrite: "consent", layer: "shared" },
  {
    segments: [".claude", "settings.local.json"],
    kind: "file",
    toolWrite: "consent",
    layer: "local"
  },
  { segments: [".claude", "hooks"], kind: "dir", toolWrite: "consent", layer: "shared" },
  ...FOREIGN_MCP_CONFIG_FILES.map((relPath): ProjectConsentEntry => ({
    segments: relPath.split("/"),
    kind: "file",
    toolWrite: "consent",
    layer: "shared"
  }))
];

/** The entries the OS sandboxes and the text fallback lock (everything git does not own). */
export const SANDBOX_LOCKED_CONSENT_ENTRIES: readonly ProjectConsentEntry[] =
  PROJECT_CONSENT_ENTRIES.filter((entry) => entry.layer !== "shared");

const caseInsensitiveByDevice = new Map<number, boolean>();

function lstatOrUndefined(target: string): Stats | undefined {
  try {
    return lstatSync(target);
  } catch (error) {
    noteSuppressedError("path-identity.lstatOrUndefined", error, "probe");
    return undefined;
  }
}

function readdirOrEmpty(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch (error) {
    noteSuppressedError("path-identity.readdirOrEmpty", error, "probe");
    return [];
  }
}

function realpathOr(target: string): string {
  try {
    return realpathSync.native(target);
  } catch {
    return target;
  }
}

function flipCase(name: string): string | null {
  const flipped = [...name]
    .map((ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()))
    .join("");
  return flipped === name ? null : flipped;
}

/** Does `alias` name the same inode as `original`? */
function sameObject(original: string, alias: string): boolean {
  const a = lstatOrUndefined(original);
  const b = lstatOrUndefined(alias);
  return Boolean(a && b && a.ino === b.ino && a.dev === b.dev);
}

/**
 * Probe whether the volume holding the existing directory `dir` folds case:
 * flip the case of a name on that volume and see if it resolves to the same
 * object. Cached per device.
 */
export function isCaseInsensitiveVolume(dir: string): boolean {
  const stat = lstatOrUndefined(dir);
  if (!stat) return process.platform === "darwin" || process.platform === "win32";
  const cached = caseInsensitiveByDevice.get(stat.dev);
  if (cached !== undefined) return cached;
  const probes: string[] = [];
  // The directory's own name and its ancestors on the same device.
  for (let cursor = dir; path.dirname(cursor) !== cursor; cursor = path.dirname(cursor)) {
    const parentStat = lstatOrUndefined(path.dirname(cursor));
    if (!parentStat || parentStat.dev !== stat.dev) break;
    probes.push(cursor);
  }
  // Children of the directory (unreadable → the ancestors may still answer).
  for (const name of readdirOrEmpty(dir).slice(0, 32)) probes.push(path.join(dir, name));
  for (const probe of probes) {
    const flipped = flipCase(path.basename(probe));
    if (!flipped) continue;
    const alias = path.join(path.dirname(probe), flipped);
    const probeStat = lstatOrUndefined(probe);
    if (!probeStat || probeStat.dev !== stat.dev) continue;
    const verdict = sameObject(probe, alias);
    caseInsensitiveByDevice.set(stat.dev, verdict);
    return verdict;
  }
  const fallback = process.platform === "darwin" || process.platform === "win32";
  caseInsensitiveByDevice.set(stat.dev, fallback);
  return fallback;
}

/** realpath of the nearest existing ancestor (inclusive) + the missing tail. */
function canonicalDirectory(dir: string): { canonical: string; existing: string } {
  const missing: string[] = [];
  let cursor = dir;
  while (!lstatOrUndefined(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    missing.unshift(path.basename(cursor));
    cursor = parent;
  }
  const existing = realpathOr(cursor);
  return { canonical: path.join(existing, ...missing), existing };
}

export interface CanonicalPath {
  /** Absolute, symlink-resolved (except the final component) spelling. */
  path: string;
  /** Comparison key: `path`, case-folded on a case-insensitive volume. */
  key: string;
}

/** The OS folds Win32 name aliases only on Windows; elsewhere they are distinct names. */
export function isWin32Host(): boolean {
  return process.platform === "win32";
}

/**
 * Win32 spellings that name the same object as a plain path: trailing dots and
 * spaces (`settings.json.`), and alternate data streams (`settings.json::$DATA`,
 * `x.sh:stream`) which write to the base file. A segment that folds to nothing
 * (`...`) is dropped. 8.3 short names need the disk and are expanded in
 * `canonicalizeFsPath`.
 */
export function foldWin32Aliases(abs: string): string {
  const { root } = path.parse(abs);
  const segments = abs
    .slice(root.length)
    .split(/[\\/]+/)
    .map((segment) => {
      if (segment === "." || segment === "..") return segment;
      const colon = segment.indexOf(":");
      return trimTrailing(colon >= 0 ? segment.slice(0, colon) : segment, ". ");
    })
    .filter((segment) => segment.length > 0);
  return path.join(root, ...segments);
}

/** The long on-disk name of an existing final component spelled as an 8.3 short name. */
function expandShortName(full: string, canonicalParent: string): string {
  const name = path.basename(full);
  if (!/~\d/.test(name)) return full;
  try {
    const real = realpathSync.native(full);
    return path.dirname(real).toLowerCase() === canonicalParent.toLowerCase()
      ? path.join(canonicalParent, path.basename(real))
      : full;
  } catch (error) {
    noteSuppressedError("path-identity.expandShortName", error, "probe");
    return full;
  }
}

/** Canonical identity of an absolute (or cwd-relative) path. */
export function canonicalizeFsPath(input: string): CanonicalPath {
  const resolved = path.resolve(input);
  const abs = isWin32Host() ? foldWin32Aliases(resolved) : resolved;
  const parent = path.dirname(abs);
  if (parent === abs) {
    const root = realpathOr(abs);
    return { path: root, key: foldKey(root, root) };
  }
  const { canonical, existing } = canonicalDirectory(parent);
  const joined = path.join(canonical, path.basename(abs));
  const full = isWin32Host() ? expandShortName(joined, canonical) : joined;
  return { path: full, key: foldKey(full, existing) };
}

function foldKey(canonical: string, existingDir: string): string {
  const normalized = canonical.normalize("NFC");
  return isCaseInsensitiveVolume(existingDir) ? normalized.toLowerCase() : normalized;
}

/** Same filesystem object (by canonical identity)? */
export function isSamePath(a: string, b: string): boolean {
  return canonicalizeFsPath(a).key === canonicalizeFsPath(b).key;
}

/**
 * Path of `target` relative to `root` when it is the root itself ("") or
 * inside it, using canonical identity; null when it is elsewhere. The
 * returned relative path keeps the canonical (on-disk) spelling.
 */
export function relativeInside(root: CanonicalPath, target: CanonicalPath): string | null {
  if (target.key === root.key) return "";
  if (!target.key.startsWith(root.key.endsWith(path.sep) ? root.key : root.key + path.sep)) {
    return null;
  }
  const depth = root.path.split(path.sep).filter(Boolean).length;
  return target.path.split(path.sep).filter(Boolean).slice(depth).join(path.sep);
}

/** `ancestor` is `target` itself or one of its ancestors. */
function isAncestorOrSelf(ancestor: CanonicalPath, target: CanonicalPath): boolean {
  return relativeInside(ancestor, target) !== null;
}

/**
 * Why a write/delete/move of `target` must be refused, or null when allowed.
 * Protected, regardless of spelling:
 *  - any write root itself, or an ancestor of one (taking the root down);
 *  - the harness-owned checkpoint store, any ancestor of it (`.mokun`), and
 *    anything inside it (tampering with manifests steers a later restore);
 *  - the agent definition folders (project, user, imported Claude), their
 *    ancestors and contents: a definition holds grants, a script and triggers
 *    that a later run trusts, so an agent must not rewrite its own.
 */
/** Folders whose `*.md` files define agents: per write root, plus the user's. */
function agentDefinitionDirs(root: CanonicalPath): CanonicalPath[] {
  const dirs = [
    ...PROJECT_AGENT_DEFINITION_SEGMENTS.map((segments) => path.join(root.path, ...segments)),
    path.join(mokunConfigDir(), "agents"),
    path.join(os.homedir(), ".claude", "agents")
  ];
  return dirs.map(canonicalizeFsPath);
}

/**
 * Why a write that reaches `target` through a link must be refused: the link's
 * real object is a `refused` project consent file (or inside such a folder). A
 * direct write is the model-plane policy's call and the user's editors keep
 * working; a link must not change the verdict.
 */
export function projectConsentFileReason(
  target: string,
  writeRoots: readonly string[]
): string | null {
  const subject = canonicalizeFsPath(target);
  for (const rootPath of writeRoots) {
    const root = canonicalizeFsPath(rootPath);
    for (const entry of PROJECT_CONSENT_ENTRIES) {
      if (entry.toolWrite !== "refused") continue;
      const identity = canonicalizeFsPath(path.join(root.path, ...entry.segments));
      if (isAncestorOrSelf(identity, subject)) {
        return `it is a link to ${entry.segments.join("/")}, which only Mokun's own editors change`;
      }
    }
  }
  return null;
}

export function protectedWriteTargetReason(
  target: string,
  writeRoots: readonly string[]
): string | null {
  const subject = canonicalizeFsPath(target);
  for (const rootPath of writeRoots) {
    const root = canonicalizeFsPath(rootPath);
    if (isAncestorOrSelf(subject, root)) {
      return "it is the workspace root (or contains it)";
    }
    const store = canonicalizeFsPath(path.join(root.path, ...LEGACY_CHECKPOINT_STORE_SEGMENTS));
    if (isAncestorOrSelf(subject, store)) {
      return "it contains the checkpoint store";
    }
    if (isAncestorOrSelf(store, subject)) {
      return "it is inside the harness-owned checkpoint store";
    }
    for (const dir of agentDefinitionDirs(root)) {
      if (isAncestorOrSelf(subject, dir) || isAncestorOrSelf(dir, subject)) {
        return "it is an agent definition (only the Agents editor changes those)";
      }
    }
  }
  return null;
}

/**
 * Link hops followed for a chain that ends at a file not created yet.
 * @provenance cap
 */
const DANGLING_LINK_HOPS = 40;

/**
 * realpath of `target`; when its last link points at a file that does not exist
 * yet, where that link chain ends (a write through it creates that file).
 */
export function realpathFollowingLinks(target: string): string {
  try {
    return realpathSync.native(target);
  } catch (error) {
    noteSuppressedError("path-identity.realpathFollowingLinks", error, "probe");
  }
  let current = target;
  for (let hop = 0; hop < DANGLING_LINK_HOPS; hop += 1) {
    if (!lstatSync(current).isSymbolicLink()) return current;
    const next = path.resolve(path.dirname(current), readlinkSync(current));
    try {
      return path.join(realpathSync.native(path.dirname(next)), path.basename(next));
    } catch (error) {
      noteSuppressedError("path-identity.danglingLinkEnd", error, "probe");
      current = next;
    }
  }
  return current;
}
