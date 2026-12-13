/**
 * Normalize a search root so child CLIs always get a directory `cwd`.
 *
 * Models routinely pass a file path as `path` — using that as cwd yields
 * ENOTDIR (ripgrep and ast-grep both hit this). Shared by text + structural
 * search so the class cannot regress in one tool only.
 */

import { stat } from "node:fs/promises";
import path from "node:path";

export type FsSearchScope =
  | { ok: true; cwd: string; /** Paths relative to cwd (or absolute). */ targets: string[] }
  | { ok: false; error: string };

/**
 * Resolve `absPath` to a directory cwd + one or more search targets.
 * Directories → `{ cwd: absPath, targets: ["."] }`.
 * Files → `{ cwd: dirname, targets: [basename] }`.
 */
export async function resolveFsSearchScope(absPath: string): Promise<FsSearchScope> {
  try {
    const stats = await stat(absPath);
    if (stats.isDirectory()) {
      return { ok: true, cwd: absPath, targets: ["."] };
    }
    if (stats.isFile()) {
      return { ok: true, cwd: path.dirname(absPath), targets: [path.basename(absPath)] };
    }
    return { ok: false, error: `not a file or directory: ${absPath}` };
  } catch (error: unknown) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code)
        : "unknown";
    return { ok: false, error: code === "ENOENT" ? `path does not exist: ${absPath}` : code };
  }
}
