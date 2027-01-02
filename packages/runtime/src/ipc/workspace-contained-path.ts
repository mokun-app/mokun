import fs from "node:fs";
import path from "node:path";
import { isEscapingRelative } from "@mokun/core";

import { noteSuppressedError, unknownErrorCode } from "../utils/unknown-error.js";

/**
 * `abs` with symlinks followed as far as it exists: the nearest existing
 * ancestor is resolved and the missing tail re-appended, so a path that does
 * not exist yet is judged by where its parent really lives. Any other
 * filesystem error is returned as null.
 */
function realPathOfNearestAncestor(abs: string): string | null {
  const tail: string[] = [];
  let cursor = abs;
  for (;;) {
    try {
      return path.join(fs.realpathSync(cursor), ...tail.reverse());
    } catch (error) {
      const parent = path.dirname(cursor);
      if (unknownErrorCode(error) !== "ENOENT" || parent === cursor) {
        noteSuppressedError("workspace-contained-path.realpath", error, "probe");
        return null;
      }
      tail.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

/** True when `abs` lands inside the workspace once symlinks are followed; fails closed. */
export function isRealPathInsideWorkspace(workspaceRoot: string, abs: string): boolean {
  const realRoot = realPathOfNearestAncestor(workspaceRoot);
  const real = realPathOfNearestAncestor(abs);
  if (realRoot === null || real === null) return false;
  return real === realRoot || real.startsWith(realRoot + path.sep);
}

export function resolveContainedWorkspacePath(
  workspaceRoot: string,
  filePath: string
): { rel: string; abs: string } | { error: string } {
  const abs = path.resolve(workspaceRoot, filePath);
  const rel = path.relative(workspaceRoot, abs);
  if (isEscapingRelative(rel) || !isRealPathInsideWorkspace(workspaceRoot, abs)) {
    return { error: `Path escapes workspace root: ${filePath}` };
  }
  return { rel: rel.replace(/\\/g, "/"), abs };
}
