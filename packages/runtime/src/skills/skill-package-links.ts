/**
 * Symlink containment for skill packages.
 *
 * A skill package is untrusted content (zip, git clone, registry). A
 * `references/notes.md -> ../../.ssh/id_rsa` link must never turn a low-risk
 * skill read into a read outside the package. Containment is decided on REAL
 * paths (after resolving every link, including the package root itself, which
 * may legitimately be symlinked from a dotfiles repo) — never lexically.
 */

import { readdirSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

/** True when `target` is `root` or lies beneath it (both absolute, same resolution). */
export function isPathInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  if (rel === "") return true;
  return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** Realpath of a skill root; throws when it does not exist. */
export function realSkillRoot(sourceDir: string): string {
  return realpathSync(path.resolve(sourceDir));
}

/**
 * Resolve `relativePath` inside the package at `sourceDir` to a real path that
 * is guaranteed to stay inside the package's real root. Throws
 * "Path escapes skill directory" for lexical traversal or an escaping link,
 * and the fs error (ENOENT, …) when the target does not exist.
 */
export function resolveRealPathInsideSkill(sourceDir: string, relativePath: string): string {
  const root = path.resolve(sourceDir);
  const lexical = path.resolve(root, relativePath);
  if (!isPathInsideRoot(root, lexical)) {
    throw new Error("Path escapes skill directory");
  }
  const realRoot = realpathSync(root);
  const realTarget = realpathSync(lexical);
  if (!isPathInsideRoot(realRoot, realTarget)) {
    throw new Error("Path escapes skill directory (symlink target is outside the skill package)");
  }
  return realTarget;
}

export interface SkillPackageSymlink {
  /** POSIX-style path of the link relative to the package root. */
  relativePath: string;
  /** Raw link text (`readlink`). */
  target: string;
  /** True when the link is absolute or resolves outside the package root. */
  escapes: boolean;
  /**
   * True when the kernel cannot resolve the link now. Such a link is judged
   * only lexically (`escapes`), which `d -> .` + `a -> d/d/../../x` defeats;
   * pinning (`skill-hook-package-digest.ts`) therefore refuses it.
   */
  dangling?: boolean;
}

const MAX_SCAN_DEPTH = 12; // @provenance cap
const SKIP_DIRS = new Set([".git", "node_modules"]);

/**
 * Every symlink inside a package (links are listed, never followed). A link
 * counts as escaping when its text is absolute, when it resolves (lexically,
 * for dangling links) outside the root, or when its real target does.
 */
export function scanSkillPackageSymlinks(rootDir: string): SkillPackageSymlink[] {
  const root = path.resolve(rootDir);
  let realRoot: string;
  try {
    realRoot = realpathSync(root);
  } catch (error) {
    console.warn(`[skills] cannot resolve package root ${root}: ${unknownErrorMessage(error)}`);
    return [];
  }
  const out: SkillPackageSymlink[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > MAX_SCAN_DEPTH) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("skill-package-links.walk", error, "probe");
      return; // unreadable directory: nothing we can list
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        out.push(describeSkillPackageLink(root, realRoot, full));
      } else if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) {
        walk(full, depth + 1);
      }
    }
  };
  walk(root, 0);
  return out;
}

/**
 * One link inside the package at `root` (`realRoot` = its realpath), described
 * without following it; `escapes` fails closed on unreadable links.
 */
export function describeSkillPackageLink(
  root: string,
  realRoot: string,
  linkPath: string
): SkillPackageSymlink {
  const relativePath = path.relative(root, linkPath).split(path.sep).join("/");
  let target = "";
  try {
    target = readlinkSync(linkPath);
  } catch {
    return { relativePath, target, escapes: true }; // unreadable link: fail closed
  }
  if (path.isAbsolute(target)) return { relativePath, target, escapes: true };
  const lexical = path.resolve(path.dirname(linkPath), target);
  if (!isPathInsideRoot(root, lexical)) return { relativePath, target, escapes: true };
  let real: string;
  try {
    real = realpathSync(linkPath);
  } catch {
    // Lexically inside, but unresolvable: only the kernel's answer is proof.
    return { relativePath, target, escapes: false, dangling: true };
  }
  return { relativePath, target, escapes: !isPathInsideRoot(realRoot, real) };
}
