/**
 * Resolve whether a workspace-relative path exists for ecosystem consistency.
 *
 * Scanners historically used `existingPaths = new Set(changedRelPaths)`, which
 * false-positived every relative import whose target was unchanged. The index
 * Set is still useful for unit tests and prefix scans; disk is the source of
 * truth when a workspace root is available (AGENTS.md: mechanisms, not
 * change-set patches).
 */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { normalizeRelPath } from "../../workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export function ecosystemPathExists(
  candidate: string,
  existingPaths: Set<string>,
  workspaceRoot?: string
): boolean {
  const rel = normalizeRelPath(candidate);
  if (existingPaths.has(rel)) return true;
  if (!workspaceRoot) return false;
  try {
    return existsSync(path.join(workspaceRoot, rel));
  } catch (error) {
    noteSuppressedError("path-index.ecosystemPathExists", error, "probe");
    return false;
  }
}

/** True when `dir` is a Go package (dir.go or any *.go under dir/). */
export function ecosystemGoPackageExists(
  packageDir: string,
  existingPaths: Set<string>,
  workspaceRoot?: string
): boolean {
  const dir = normalizeRelPath(packageDir);
  if (!dir) return false;
  if (ecosystemPathExists(`${dir}.go`, existingPaths, workspaceRoot)) return true;
  if ([...existingPaths].some((p) => p.startsWith(`${dir}/`) && p.endsWith(".go"))) {
    return true;
  }
  if (!workspaceRoot) return false;
  const absDir = path.join(workspaceRoot, dir);
  try {
    if (!existsSync(absDir)) return false;
    return readdirSync(absDir).some((name) => name.endsWith(".go"));
  } catch (error) {
    noteSuppressedError("path-index.ecosystemGoPackageExists", error, "probe");
    return false;
  }
}
