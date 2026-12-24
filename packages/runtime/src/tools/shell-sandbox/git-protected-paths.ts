import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { mokunConfigDir } from "../../utils/config-dir.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

import {
  LEGACY_CHECKPOINT_STORE_SEGMENTS,
  SANDBOX_LOCKED_CONSENT_ENTRIES
} from "../workspace-write/path-identity.js";
import { canonicalizeSandboxPath } from "./cache-paths.js";
import { DEPENDENCY_TREE_DIRECTORIES } from "./credential-deny.js";
import {
  absoluteSegments,
  hasAdjacentSegments,
  isInsideSegments
} from "./command-path-segments.js";
import { commandWritesInside } from "./command-write-targets.js";

/**
 * What git consults, in every git dir, to decide what runs later outside any
 * command the user saw: a hook fires at the next commit of the user's own
 * shell, `config` names the hooks path, the pager, the ssh command and the
 * fsmonitor, and `commondir` redirects git to another directory for all of it.
 * One list, applied to every git dir found; the rest of a git dir stays
 * writable, so `git add` / `commit` / `checkout` work. Seatbelt denies an entry
 * that does not exist yet; bwrap and Windows can only cover entries that exist
 * (a bind or an ACE needs a target, and an empty `commondir` would break git),
 * so a `commondir` created during a run is covered on macOS only. A `.git`
 * DIRECTORY itself is not bound on Linux or Windows: a read-only mount of it
 * would stop git writing its index and refs, so there a command could rename
 * `.git` aside and copy it back with writable hooks; Seatbelt denies that rename.
 */
export const GIT_CONTROL_ENTRIES: readonly { name: string; kind: "dir" | "file" }[] = [
  { name: "hooks", kind: "dir" },
  { name: "config", kind: "file" },
  { name: "config.worktree", kind: "file" },
  { name: "commondir", kind: "file" }
];

/**
 * Segments that hold no git-dir control entry below them: object and ref
 * storage, where a file may be named `config` (a branch, a loose ref).
 */
const GIT_STORAGE_SEGMENTS: ReadonlySet<string> = new Set(["refs", "objects", "logs"]);

/**
 * The git control entry a path is, holds or sits in, judged on its text alone:
 * `segments` are the lowercased, normalized segments of a path. The same names
 * {@link GIT_CONTROL_ENTRIES} guard for the shell, in the same git dirs: below
 * any `.git` segment (the primary repository, a nested one, a gitfile's
 * `.git` entry), directly, under `modules/…` (submodules, nested ones too) and
 * under `worktrees/<name>/`. A path that ends at a `.git` segment names its
 * entries as their ancestor. Returns the matched path from `.git` down, or
 * undefined. A gitfile that points at a git dir outside any `.git` folder is
 * not visible to text; the sandbox covers it from the file system.
 */
export function gitControlEntryOf(segments: readonly string[]): string | undefined {
  const names = new Set(GIT_CONTROL_ENTRIES.map((entry) => entry.name));
  for (let dot = 0; dot < segments.length; dot += 1) {
    if (segments[dot] !== ".git") continue;
    const rest = segments.slice(dot + 1);
    if (rest.length === 0) return `.git/${GIT_CONTROL_ENTRIES[0]!.name}`;
    const from = rest[0] === "modules" || rest[0] === "worktrees" ? 2 : 0;
    const limit = rest[0] === "worktrees" ? 3 : rest.length;
    for (let index = from; index < limit && index < rest.length; index += 1) {
      if (GIT_STORAGE_SEGMENTS.has(rest[index]!)) break;
      if (names.has(rest[index]!)) return [".git", ...rest.slice(0, index + 1)].join("/");
    }
  }
  return undefined;
}

export interface GitProtectedPaths {
  /** The `.git` entries themselves, which must not be renamed away and recreated. */
  gitEntries: string[];
  /**
   * The folders from each repository's top level up to the workspace root. A
   * repository moved with its parent lands at a path no rule names, where its
   * hooks and config are writable, and is moved back; where the adapter can
   * express "no rename" (Seatbelt `file-write-unlink`) these lose it. Clone and
   * init in a subfolder keep working, which a path-pattern deny would break.
   */
  ancestors: string[];
  /** Control directories (hooks, and a `core.hooksPath` inside the workspace). */
  dirs: string[];
  /** Control files of every git dir. */
  files: string[];
  /**
   * Entries of `dirs` / `files` that a command may delete but never create,
   * rewrite or truncate: gitfiles and the control entries of linked-worktree
   * git dirs. Deleting one only invalidates that worktree, while `git worktree
   * remove` / `prune` must be able to; a rewritten pointer is what redirects
   * git. Where the adapter cannot express "unlink only" (bwrap, Windows) they
   * stay fully read-only like the rest.
   */
  removable: string[];
  /**
   * Linked-worktree git dirs (`<common>/worktrees/<name>`) present at spawn.
   * They may be deleted or moved away (`git worktree remove` / `prune`) but
   * nothing may be created at that exact path: a forged copy moved back would
   * carry a rewritten `commondir` or `config`. A new worktree name still works.
   */
  pinned: string[];
}

/**
 * Submodule git dirs searched below one `.git/modules`.
 * @provenance cap
 */
const MODULE_SCAN_MAX = 64;

/**
 * Directory entries one spawn-time walk for nested repositories reads.
 * @provenance cap
 */
const NESTED_SCAN_MAX_ENTRIES = 50_000;

/**
 * Workspace roots whose discovery is cached at once.
 * @provenance cap
 */
const NESTED_CACHE_MAX_ROOTS = 16;

/**
 * What one folder held when it was read: its mtime, the child folders the walk
 * descends into, whether it has a `.git`, and how many entries it listed.
 * Creating or moving a repository changes the mtime of the folder that
 * receives it, so a spawn re-reads only folders whose mtime moved and reuses
 * the rest: one lstat per folder, no readdir.
 */
interface FolderListing {
  mtimeMs: number;
  children: string[];
  hasGit: boolean;
  count: number;
}

const nestedCache = new Map<string, Map<string, FolderListing>>();

/** Dependency trees are not walked, except `vendor`: vendored checkouts are the nested repositories this walk looks for. */
const NESTED_SCAN_SKIPPED: ReadonlySet<string> = new Set([
  ".git",
  ".mokun",
  "dist",
  "build",
  "coverage",
  ...DEPENDENCY_TREE_DIRECTORIES.filter((name) => name !== "vendor")
]);

function isDirectory(target: string): boolean {
  try {
    return lstatSync(target).isDirectory();
  } catch (error) {
    noteSuppressedError("git-protected-paths.isDirectory", error, "probe");
    return false;
  }
}

/**
 * Git dirs below a `modules` folder (a submodule's own `modules` nests),
 * bounded. When the bound leaves folders unread, `modules` itself goes into
 * `sealed`: its control entries cannot be listed, so the whole folder is
 * protected.
 */
function moduleGitDirs(modules: string, sealed: string[], found: string[] = []): string[] {
  const walk = (dir: string): void => {
    let names: string[] = [];
    try {
      names = readdirSync(dir);
    } catch (error) {
      noteSuppressedError("git-protected-paths.readdir", error, "probe");
    }
    for (const name of names) {
      const child = path.join(dir, name);
      if (!isDirectory(child)) continue;
      if (found.length >= MODULE_SCAN_MAX) {
        if (!sealed.includes(modules)) sealed.push(modules);
        continue;
      }
      if (existsSync(path.join(child, "HEAD"))) {
        found.push(child);
        walk(path.join(child, "modules"));
      } else walk(child);
    }
  };
  walk(modules);
  return found;
}

/** The git dir a `.git` file (`gitdir: <path>`) points at, plus the common dir of a linked worktree. */
function gitfileTargets(gitfile: string): string[] {
  try {
    if (!lstatSync(gitfile).isFile()) return [];
    const target = /^gitdir:\s*(.+)$/mu.exec(readFileSync(gitfile, "utf8"))?.[1]?.trim();
    if (!target) return [];
    const gitDir = path.resolve(path.dirname(gitfile), target);
    const common = path.join(gitDir, "commondir");
    return existsSync(common)
      ? [gitDir, path.resolve(gitDir, readFileSync(common, "utf8").trim())]
      : [gitDir];
  } catch (error) {
    noteSuppressedError("git-protected-paths.gitfile", error, "probe");
    return [];
  }
}

/**
 * The git dir a linked worktree at the workspace root commits into: its common
 * dir (objects and refs, and below it this worktree's own index and HEAD). It
 * lies outside the workspace, so the shell gets it as a write root of its own;
 * the control entries in it stay denied, because {@link gitProtectedPaths}
 * covers every git dir a `.git` entry leads to.
 *
 * A `.git` file is project data (an unpacked archive can ship one), so the
 * pointer is believed only when the git dir it names points back at this
 * workspace (`gitdir`, which git writes and checks itself) and has the shape
 * git gives a linked worktree: `<common>/worktrees/<name>` below a repository.
 */
export function linkedWorktreeCommonDir(workspaceRoot: string): string | undefined {
  const root = canonicalizeSandboxPath(workspaceRoot);
  const gitfile = path.join(root, ".git");
  const [gitDir, common] = gitfileTargets(gitfile).map((dir) => canonicalizeSandboxPath(dir));
  if (!gitDir || !common || common === root || common.startsWith(`${root}${path.sep}`)) {
    return undefined;
  }
  const worktrees = path.dirname(gitDir);
  if (path.basename(worktrees) !== "worktrees" || path.dirname(worktrees) !== common) {
    return undefined;
  }
  const isRepository =
    existsSync(path.join(common, "HEAD")) &&
    isDirectory(path.join(common, "objects")) &&
    isDirectory(path.join(common, "refs"));
  if (!isRepository) return undefined;
  try {
    // Only the first MODULE_SCAN_MAX linked worktrees get their control entries protected.
    if (readdirSync(worktrees).length > MODULE_SCAN_MAX) return undefined;
    const back = readFileSync(path.join(gitDir, "gitdir"), "utf8").trim();
    return canonicalizeSandboxPath(path.resolve(gitDir, back)) === gitfile ? common : undefined;
  } catch (error) {
    noteSuppressedError("git-protected-paths.worktreeBackPointer", error, "probe");
    return undefined;
  }
}

/** Linked-worktree git dirs below one git dir (`<dir>/worktrees/*`), bounded; an over-full folder goes into `sealed`. */
function worktreeGitDirs(dir: string, sealed: string[]): string[] {
  try {
    const names = readdirSync(path.join(dir, "worktrees"));
    if (names.length > MODULE_SCAN_MAX) sealed.push(path.join(dir, "worktrees"));
    return names
      .slice(0, MODULE_SCAN_MAX)
      .map((name) => path.join(dir, "worktrees", name))
      .filter(isDirectory);
  } catch (error) {
    noteSuppressedError("git-protected-paths.worktrees", error, "probe");
    return [];
  }
}

/** A linked worktree's private git dir: `<common>/worktrees/<name>`, which names its common dir. */
function isLinkedWorktreeGitDir(gitDir: string): boolean {
  return (
    path.basename(path.dirname(gitDir)) === "worktrees" &&
    existsSync(path.join(gitDir, "commondir"))
  );
}

/**
 * Every git dir one `.git` entry leads to: itself, a gitfile's targets, and
 * the submodule and linked-worktree git dirs below them. `sealed` are the
 * folders whose listing hit its bound and that are protected whole.
 */
function gitDirsOf(gitEntry: string): { gitDirs: string[]; sealed: string[] } {
  const roots = isDirectory(gitEntry) ? [gitEntry] : gitfileTargets(gitEntry);
  const sealed: string[] = [];
  const gitDirs = roots.flatMap((dir) => [
    dir,
    ...moduleGitDirs(path.join(dir, "modules"), sealed),
    ...worktreeGitDirs(dir, sealed)
  ]);
  return { gitDirs: [...new Set(gitDirs)], sealed };
}

/** `core.hooksPath` of one config file (a plain section/key read; includes are not followed). */
export function configHooksPath(text: string): string | undefined {
  let inCore = false;
  let value: string | undefined;
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    const section = /^\[\s*([^\s\]"]+)\s*(?:"[^"]*")?\s*\](.*)$/u.exec(line);
    if (section) {
      inCore = section[1]!.toLowerCase() === "core";
      if (inCore && section[2]!.trim()) value = hooksPathValue(section[2]!.trim()) ?? value;
    } else if (inCore) value = hooksPathValue(line) ?? value;
  }
  return value;
}

function hooksPathValue(line: string): string | undefined {
  const match = /^hookspath\s*=\s*(.*)$/iu.exec(line);
  if (!match) return undefined;
  const text = match[1]!.replace(/\s+[#;].*$/u, "").trim();
  return text.replace(/^"(.*)"$/u, "$1") || undefined;
}

/** The hooks directory a git dir's config redirects to, when it lies inside `root`. */
function hooksPathInside(gitDir: string, toplevel: string, root: string): string | undefined {
  for (const name of ["config", "config.worktree"]) {
    try {
      const configured = configHooksPath(readFileSync(path.join(gitDir, name), "utf8"));
      if (!configured || configured.startsWith("~")) continue;
      const target = canonicalizeSandboxPath(path.resolve(toplevel, configured));
      if (target !== root && target.startsWith(root + path.sep)) return target;
    } catch (error) {
      noteSuppressedError("git-protected-paths.hooksPath", error, "probe");
    }
  }
  return undefined;
}

function readFolder(dir: string): FolderListing | undefined {
  try {
    const mtimeMs = lstatSync(dir).mtimeMs;
    const listed = readdirSync(dir, { withFileTypes: true });
    return {
      mtimeMs,
      children: listed
        .filter((child) => child.isDirectory() && !NESTED_SCAN_SKIPPED.has(child.name))
        .map((child) => path.join(dir, child.name)),
      hasGit: listed.some((child) => child.name === ".git"),
      count: listed.length
    };
  } catch (error) {
    noteSuppressedError("git-protected-paths.nested", error, "probe");
    return undefined;
  }
}

function noteNestedCap(root: string, what: string): void {
  noteSuppressedError(
    "git-protected-paths.nested-cap",
    new Error(`${what} below ${root}`),
    "best-effort"
  );
}

/**
 * `.git` entries of repositories nested below `root`, breadth first, bounded by the entry budget.
 * `listings` is the previous walk's result: a folder whose mtime is unchanged
 * is not read again, so the cost of a spawn after one file was created is the
 * lstat of every folder plus one readdir.
 */
function nestedGitEntries(
  root: string,
  previous: ReadonlyMap<string, FolderListing> | undefined
): { entries: string[]; listings: Map<string, FolderListing> } {
  const entries: string[] = [];
  const listings = new Map<string, FolderListing>();
  const queue = [root];
  let seen = 0;
  for (let dir = queue.shift(); dir !== undefined; dir = queue.shift()) {
    const old = previous?.get(dir);
    const mtime = old ? lstatSync(dir, { throwIfNoEntry: false })?.mtimeMs : undefined;
    const listing = old && mtime === old.mtimeMs ? old : readFolder(dir);
    if (!listing) continue;
    listings.set(dir, listing);
    seen += listing.count;
    // Folders past the budget stay unscanned and writable: sealing them would
    // make the rest of a large tree read-only with no way out for the user.
    if (seen > NESTED_SCAN_MAX_ENTRIES) {
      noteNestedCap(root, `scan stopped after ${NESTED_SCAN_MAX_ENTRIES} entries`);
      break;
    }
    if (listing.hasGit && dir !== root) {
      entries.push(path.join(dir, ".git"));
    }
    queue.push(...listing.children);
  }
  return { entries, listings };
}

/** Whether `dir` is, holds or sits in a git repository's `.git` entry (nested ones included), bounded. */
export function holdsGitRepository(dir: string): boolean {
  if (
    path.basename(dir) === ".git" ||
    lstatSync(path.join(dir, ".git"), { throwIfNoEntry: false })
  ) {
    return true;
  }
  return nestedGitEntries(dir, undefined).entries.length > 0;
}

function cachedNestedGitEntries(root: string): string[] {
  const found = nestedGitEntries(root, nestedCache.get(root));
  nestedCache.delete(root);
  nestedCache.set(root, found.listings);
  if (nestedCache.size > NESTED_CACHE_MAX_ROOTS) {
    nestedCache.delete(nestedCache.keys().next().value!);
  }
  return found.entries;
}

export function gitProtectedPaths(workspaceRoot: string): GitProtectedPaths {
  const root = canonicalizeSandboxPath(workspaceRoot);
  const primary = path.join(root, ".git");
  const entries = [primary, ...cachedNestedGitEntries(root)].filter((entry) =>
    lstatSync(entry, { throwIfNoEntry: false })
  );
  const dirs = new Set<string>();
  const files = new Set<string>();
  const removable = new Set<string>();
  const pinned = new Set<string>();
  const ancestors = new Set<string>();
  for (const entry of entries) {
    const toplevel = path.dirname(entry);
    // A gitfile (linked worktree, submodule checkout) is a pointer: rewriting it
    // aims git at a git dir the shell controls. Its checkout may still be
    // removed or moved: the git dir it names is protected on its own.
    const isGitfile = !isDirectory(entry);
    if (isGitfile) {
      files.add(entry);
      removable.add(entry);
    }
    for (
      let dir = isGitfile && toplevel !== root ? path.dirname(toplevel) : toplevel;
      dir.startsWith(root);
      dir = path.dirname(dir)
    ) {
      ancestors.add(dir);
      if (dir === root) break;
    }
    const { gitDirs, sealed } = gitDirsOf(entry);
    for (const dir of sealed) dirs.add(dir);
    for (const gitDir of gitDirs) {
      const linked = isLinkedWorktreeGitDir(gitDir);
      if (linked) pinned.add(gitDir);
      for (const control of GIT_CONTROL_ENTRIES) {
        const target = path.join(gitDir, control.name);
        (control.kind === "dir" ? dirs : files).add(target);
        if (linked) removable.add(target);
      }
      const hooks = hooksPathInside(gitDir, toplevel, root);
      if (hooks) dirs.add(hooks);
    }
  }
  return {
    gitEntries: entries,
    ancestors: [...ancestors],
    dirs: [...dirs],
    files: [...files],
    removable: [...removable],
    pinned: [...pinned]
  };
}

/**
 * The rewind store (pre-images, trash, run manifests). The runtime writes it
 * from the host process, never from a sandboxed command, and /rewind trusts
 * what is in it, so the shell may not touch it. `harnessDir` (`.mokun`) only
 * loses `file-write-unlink`: the store cannot be renamed away with its parent,
 * while the runtime's other files in it (tool output, mockups) stay writable.
 */
export function checkpointStorePath(workspaceRoot: string): { harnessDir: string; store: string } {
  const store = path.join(
    canonicalizeSandboxPath(workspaceRoot),
    ...LEGACY_CHECKPOINT_STORE_SEGMENTS
  );
  return { harnessDir: path.dirname(store), store };
}

/**
 * The project files a later run trusts as consent, rules or settings and that
 * git does not own ({@link SANDBOX_LOCKED_CONSENT_ENTRIES}: agent definitions and
 * the local settings / permission layers). The shell may not write them (only
 * Mokun's own editors do, from the host process). The shared, committed layers
 * stay writable here so checkout / stash / merge work; their content is guarded
 * by the settings seal and the hook trust digest. `parents` only lose `file-write-unlink`
 * where the adapter can express that, so an entry cannot be renamed away with
 * its folder and recreated. Seatbelt denies an entry that does not exist yet;
 * bwrap and the Windows ACLs can only cover entries that exist (a bind or an ACE
 * needs a target), which is what {@link commandNamesProjectConsentFiles} backs up.
 */
export function projectConsentPaths(workspaceRoot: string): {
  dirs: string[];
  files: string[];
  parents: string[];
} {
  const root = canonicalizeSandboxPath(workspaceRoot);
  const at = (kind: "file" | "dir") =>
    SANDBOX_LOCKED_CONSENT_ENTRIES.filter((entry) => entry.kind === kind).map((entry) =>
      path.join(root, ...entry.segments)
    );
  const dirs = at("dir");
  const files = at("file");
  return {
    dirs,
    files,
    parents: [...new Set([...dirs, ...files].map((entry) => path.dirname(entry)))]
  };
}

/**
 * Every spelling of the files that stay read-only under a writable root, for
 * the adapters to deny: the path as granted and its resolved form, so a link
 * to the file is covered too. Seatbelt denies a file that is not there yet; bwrap
 * and the Windows ACLs can only cover one that exists.
 */
export function readOnlyFilePaths(files: readonly string[] | undefined): string[] {
  return [
    ...new Set((files ?? []).flatMap((file) => [path.resolve(file), canonicalizeSandboxPath(file)]))
  ];
}

/**
 * A command line that writes one of the project consent files (see
 * {@link projectConsentPaths}); reading it passes. A courtesy where no OS sandbox
 * encloses the command, not a guarantee: path text only, so built paths,
 * `python -c`, `awk`, `tar -C` and `git -C` pass. The content gates are the boundary.
 */
export function commandNamesProjectConsentFiles(command: string): boolean {
  return commandWritesInside(command, (word) =>
    SANDBOX_LOCKED_CONSENT_ENTRIES.some(({ segments }) =>
      hasAdjacentSegments(word.segments, [segments[0]!], segments[1]!)
    )
  );
}

/**
 * The user's own agent folders (`<configDir>/agents`, `~/.claude/agents`). No
 * OS rule encloses them in every layout (a workspace may be the home folder), so
 * a command that writes in them is refused whether or not a sandbox runs. Plain
 * reads (`cat`, `ls`, `grep`, `cp agents/a.md .`) pass: the refusal needs a write
 * target inside the folder, not just a mutating word.
 */
export function commandNamesUserAgentDefinitions(command: string): boolean {
  const roots = [
    path.join(mokunConfigDir(), "agents"),
    path.join(os.homedir(), ".claude", "agents")
  ].map(absoluteSegments);
  return commandWritesInside(
    command,
    (word) => word.rooted && roots.some((root) => isInsideSegments(word.segments, root))
  );
}
