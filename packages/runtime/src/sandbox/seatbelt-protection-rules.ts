/**
 * Seatbelt rules that keep what a command may not rewrite: git control paths,
 * the rewind store, project consent files and documents kept read-only.
 */
import { gitProtectedPaths } from "./git-protected-paths.js";
import { escapeSeatbeltPath } from "./network-policy.js";
import {
  readOnlyFilePaths,
  checkpointStorePath,
  projectConsentPaths
} from "./project-protected-paths.js";
import { existsSync } from "node:fs";

/**
 * Every Seatbelt write operation but `file-write-unlink`: create (also a
 * rename onto the path), data (write, truncate), mode, owner, flags, times and
 * xattr. A path denied these can be deleted and never made or changed.
 */
const WRITE_OPS_EXCEPT_UNLINK =
  "file-write-create file-write-data file-write-mode file-write-owner file-write-setugid file-write-flags file-write-times file-write-xattr";

/**
 * Write denials for what runs later outside the sandbox ({@link gitProtectedPaths}).
 * Each `.git` entry, every control entry and every folder from a repository's
 * top level up to the workspace root loses `file-write-unlink`, so a rename
 * cannot move the repository (or its parent) aside and recreate it. Seatbelt
 * path patterns would also cover a repository not there yet, but they deny
 * the `.git/config` and `hooks/` a `git clone` or `git init` writes; denying
 * the rename of discovered repositories keeps both working. A workspace with no repository
 * yet must let `git init` write its hooks and config, so nothing is denied
 * until `.git` exists.
 */
export function buildGitProtectionRules(workspaceRoot: string): string[] {
  const { gitEntries, ancestors, dirs, files, removable, pinned } =
    gitProtectedPaths(workspaceRoot);
  const keep = new Set(removable);
  const sealed = (list: readonly string[]) => list.filter((target) => !keep.has(target));
  const rule = (ops: string, filter: "subpath" | "literal", target: string) =>
    `(deny ${ops} (${filter} ${escapeSeatbeltPath(target)}))`;
  return [
    ...sealed(dirs).map((dir) => rule("file-write*", "subpath", dir)),
    ...sealed(files).map((file) => rule("file-write*", "literal", file)),
    ...removable.map((target) =>
      rule(WRITE_OPS_EXCEPT_UNLINK, dirs.includes(target) ? "subpath" : "literal", target)
    ),
    ...pinned.map((dir) => rule("file-write-create", "literal", dir)),
    ...sealed([...gitEntries, ...ancestors, ...dirs, ...files]).map((target) =>
      rule("file-write-unlink", "literal", target)
    )
  ];
}

/**
 * Project documents kept In context: no write, unlink or rename over them,
 * inside a writable folder too ({@link readOnlyFilePaths}). Emitted after the
 * write allows, so a folder's allow cannot win; the folder stays writable.
 */
export function buildReadOnlyFileRules(files: readonly string[] | undefined): string[] {
  return readOnlyFilePaths(files).flatMap((file) => [
    `(deny file-write* (literal ${escapeSeatbeltPath(file)}))`,
    `(deny file-write-unlink (literal ${escapeSeatbeltPath(file)}))`
  ]);
}

/** The rewind store is denied even before it exists; its parent only when it does. */
export function buildCheckpointStoreRules(workspaceRoot: string): string[] {
  const { harnessDir, store } = checkpointStorePath(workspaceRoot);
  return [
    `(deny file-write* (subpath ${escapeSeatbeltPath(store)}))`,
    ...(existsSync(harnessDir)
      ? [`(deny file-write-unlink (literal ${escapeSeatbeltPath(harnessDir)}))`]
      : [])
  ];
}

/**
 * Project consent files are denied even before they exist. Their parent folders
 * can be made as folders only (a link would take the writes to a path no rule
 * names), and an existing one cannot be unlinked. A missing one can still be
 * made by renaming a filled folder into place; no rule tells that from `mkdir`,
 * so the loaders' trust checks judge what such a folder holds.
 */
export function buildProjectConsentRules(workspaceRoot: string): string[] {
  const { dirs, files, parents } = projectConsentPaths(workspaceRoot);
  return [
    ...dirs.map((dir) => `(deny file-write* (subpath ${escapeSeatbeltPath(dir)}))`),
    ...files.map((file) => `(deny file-write* (literal ${escapeSeatbeltPath(file)}))`),
    ...files.map((file) => `(deny file-write-unlink (literal ${escapeSeatbeltPath(file)}))`),
    ...parents.map(
      (parent) =>
        `(deny file-write-create (require-all (literal ${escapeSeatbeltPath(parent)}) (require-not (vnode-type DIRECTORY))))`
    ),
    ...parents
      .filter((parent) => existsSync(parent))
      .map((parent) => `(deny file-write-unlink (literal ${escapeSeatbeltPath(parent)}))`)
  ];
}
