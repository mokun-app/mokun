/**
 * Dependency folders of a worktree: linked from the parent so the build and
 * the tests run, but never pointing back at the parent's SOURCE. An editable
 * install (`.pth` line, `__editable__` finder, console-script shebang) or a
 * workspace link (`node_modules/<pkg> -> ../packages/<pkg>`) names a path
 * inside the parent repo; through a plain link the worktree would import the
 * parent's code, not its own. A dependency folder that names the repo gets a
 * thin mirror (entries linked, the few naming files rewritten to the worktree);
 * one that does not stays a single link.
 */

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Ecosystem conventions, not project names. */
export const LINKED_DEPENDENCY_DIRS = ["node_modules", ".venv", "venv"];
/**
 * Largest text file rewritten to the worktree root; editable finders, `.pth`
 * files and console scripts are small.
 * @provenance cap
 */
const MAX_REWRITTEN_FILE_BYTES = 64 * 1024;
/** Entries of a Python environment that may name the repo: scripts and path files. */
const PYTHON_NAMING_ENTRY_RE = /\.pth$|^__editable__|^[^.]+$/;

export function isLinkedDependency(entry: string): boolean {
  const first = entry.split("/")[0] ?? "";
  return LINKED_DEPENDENCY_DIRS.includes(first);
}

/** Link (or mirror) every dependency folder of `repoRoot` into `root`. */
export function linkDependencyDirs(givenRepoRoot: string, root: string): void {
  const repoRoot = realpathSync(givenRepoRoot);
  const names = [...new Set([givenRepoRoot, repoRoot])];
  for (const dir of LINKED_DEPENDENCY_DIRS) {
    const source = path.join(repoRoot, dir);
    const target = path.join(root, dir);
    if (!existsSync(source) || existsSync(target)) continue;
    try {
      if (dir === "node_modules") mirrorNodeModules(repoRoot, root, source, target);
      else mirrorPythonEnv(names, root, source, target);
    } catch (error) {
      noteSuppressedError("sub-agent-dependency-links.mirror", error, "best-effort");
      if (!existsSync(target)) symlinkSync(source, target, "dir");
    }
  }
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/** Re-root an absolute path of the repo into the worktree. */
function reroot(repoRoot: string, root: string, value: string): string {
  return path.join(root, path.relative(repoRoot, value));
}

/** `entry` of `dir` is a link resolving into the repo outside the dependency folder itself. */
function pointsIntoRepo(repoRoot: string, dependencyRoot: string, entry: string): boolean {
  if (!lstatSync(entry).isSymbolicLink()) return false;
  const resolved = realpathSync(entry);
  return isInside(repoRoot, resolved) && !isInside(dependencyRoot, resolved);
}

/**
 * Real directory of linked entries; a link into the repo is re-pointed at the
 * same place in the worktree. Scope folders (`@scope/`) are looked into one level.
 */
function mirrorNodeModules(repoRoot: string, root: string, source: string, target: string): void {
  const realSource = realpathSync(source);
  if (!hasRepoLink(repoRoot, realSource)) {
    symlinkSync(source, target, "dir");
    return;
  }
  mirrorDir(source, target, (entry, destination) => {
    if (pointsIntoRepo(repoRoot, realSource, entry)) {
      symlinkSync(reroot(repoRoot, root, realpathSync(entry)), destination, "dir");
      return true;
    }
    if (!entry.split(path.sep).pop()?.startsWith("@")) return false;
    mirrorNodeModulesScope(repoRoot, root, realSource, entry, destination);
    return true;
  });
}

function mirrorNodeModulesScope(
  repoRoot: string,
  root: string,
  realSource: string,
  scope: string,
  destination: string
): void {
  mirrorDir(scope, destination, (entry, linkPath) => {
    if (!pointsIntoRepo(repoRoot, realSource, entry)) return false;
    symlinkSync(reroot(repoRoot, root, realpathSync(entry)), linkPath, "dir");
    return true;
  });
}

function hasRepoLink(repoRoot: string, realSource: string): boolean {
  const scan = (dir: string, depth: number): boolean =>
    readdirSync(dir, { withFileTypes: true }).some((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) return pointsIntoRepo(repoRoot, realSource, full);
      return depth === 0 && entry.isDirectory() && entry.name.startsWith("@") && scan(full, 1);
    });
  return scan(realSource, 0);
}

/**
 * A real directory holding a link per entry of `source`; `handle` may take an
 * entry over (returns true) to link or rebuild it differently.
 */
function mirrorDir(
  source: string,
  target: string,
  handle: (entry: string, destination: string) => boolean
): void {
  mkdirSync(target, { recursive: true });
  for (const name of readdirSync(source)) {
    const entry = path.join(source, name);
    const destination = path.join(target, name);
    if (handle(entry, destination)) continue;
    symlinkSync(entry, destination, lstatSync(entry).isDirectory() ? "dir" : "file");
  }
}

/**
 * A Python environment names the repo in `.pth` files, `__editable__` finders
 * and console-script shebangs. When any does, the environment is mirrored: a
 * real directory per level down to `bin/` and `site-packages/`, whose entries
 * are linked except the naming files, rewritten to the worktree.
 */
function mirrorPythonEnv(repoRoots: string[], root: string, source: string, target: string): void {
  const namingDirs = pythonNamingDirs(source).filter((dir) =>
    readdirSync(dir).some((name) => rewrittenText(repoRoots, root, path.join(dir, name)) !== null)
  );
  if (namingDirs.length === 0) {
    symlinkSync(source, target, "dir");
    return;
  }
  const mirrorLevel = (from: string, to: string): void => {
    mirrorDir(from, to, (entry, destination) => {
      if (namingDirs.some((dir) => dir === entry)) {
        mirrorNamingDir(repoRoots, root, entry, destination);
        return true;
      }
      if (!namingDirs.some((dir) => isInside(entry, dir))) return false;
      mirrorLevel(entry, destination);
      return true;
    });
  };
  mirrorLevel(source, target);
}

function pythonNamingDirs(env: string): string[] {
  const dirs = [path.join(env, "bin"), path.join(env, "Scripts")];
  for (const lib of ["lib", "Lib"]) {
    const libDir = path.join(env, lib);
    if (!existsSync(libDir)) continue;
    dirs.push(path.join(libDir, "site-packages"));
    for (const version of readdirSync(libDir)) {
      dirs.push(path.join(libDir, version, "site-packages"));
    }
  }
  return [...new Set(dirs)].filter((dir) => existsSync(dir) && lstatSync(dir).isDirectory());
}

/** The file's text with the repo root replaced, or null when it does not name the repo. */
function rewrittenText(repoRoots: string[], root: string, file: string): string | null {
  if (!PYTHON_NAMING_ENTRY_RE.test(path.basename(file))) return null;
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > MAX_REWRITTEN_FILE_BYTES) return null;
  const text = readFileSync(file, "utf8");
  if (text.includes("\0")) return null;
  const rewritten = repoRoots.reduce(
    (current, repoRoot) => current.replace(rootOccurrence(repoRoot), () => root),
    text
  );
  return rewritten === text ? null : rewritten;
}

/** The repo root as a whole path in text: a sibling such as `<root>2` is a different folder. */
function rootOccurrence(repoRoot: string): RegExp {
  const escaped = repoRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${escaped}(?=[\\\\/'"\\s:;,)]|$)`, "g");
}

function mirrorNamingDir(repoRoots: string[], root: string, source: string, target: string): void {
  mirrorDir(source, target, (entry, destination) => {
    const text = rewrittenText(repoRoots, root, entry);
    if (text === null) return false;
    writeFileSync(destination, text, { mode: lstatSync(entry).mode & 0o777 });
    return true;
  });
}
