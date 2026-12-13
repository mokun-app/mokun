/**
 * Workspace path resolve plane — one place that turns model-supplied paths into
 * either a workspace-relative write target or a true outside-workspace absolute.
 *
 * Class of bug this retires: callers that `replace(/^\/+/, "")` on every path.
 * That convention treats `/Plan.MD` as workspace-relative, but it also turns
 * `/Users/…/<workspace>/file` into `Users/…/<workspace>/file` and nests the
 * write inside the project. Boundary checks then see an absolute path and ASK,
 * while the write site silently writes under a fake relative tree — two planes
 * disagreeing about the same string.
 *
 * Rules (deterministic, no project-specific nouns):
 *  1. Expand leading `~/`.
 *  2. Absolute under `workspaceRoot` → workspace-relative (`path.relative`).
 *  3. Absolute outside `workspaceRoot` → keep absolute (boundary/sandbox decide).
 *  4. Relative → normalized (`a/../b` → `b`, leading `./` dropped); never strip a
 *     real absolute prefix. A relative path whose `..` climbs above the root is
 *     outside, exactly like the absolute spelling of the same place.
 */

import * as os from "node:os";
import * as path from "node:path";

export type WorkspaceToolPath =
  | { kind: "inside"; relative: string }
  | { kind: "outside"; absolute: string };

function looksAbsolute(candidate: string): boolean {
  return path.isAbsolute(candidate) || /^[a-zA-Z]:[\\/]/.test(candidate);
}

/** `~` and `~/…` as the home folder; every other spelling unchanged. */
export function expandHome(raw: string): string {
  if (raw === "~") return os.homedir();
  if (raw.startsWith("~/")) return path.join(os.homedir(), raw.slice(2));
  return raw;
}

/** Classify a tool path against the workspace root. */
export function resolveWorkspaceToolPath(
  rawPath: string,
  workspaceRoot: string
): WorkspaceToolPath {
  const trimmed = rawPath.replace(/\\/g, "/").trim();
  if (!trimmed) return { kind: "inside", relative: "" };

  const expanded = expandHome(trimmed);
  const root = path.resolve(workspaceRoot);

  if (looksAbsolute(expanded)) {
    const abs = path.resolve(expanded);
    if (abs === root || abs.startsWith(root + path.sep)) {
      const relative = path.relative(root, abs).split(path.sep).join("/");
      return { kind: "inside", relative: relative === "" ? "." : relative };
    }
    return { kind: "outside", absolute: abs.split(path.sep).join("/") };
  }

  const relative = path.posix.normalize(expanded).replace(/^\.\//, "");
  if (relative === ".." || relative.startsWith("../")) {
    return { kind: "outside", absolute: path.resolve(root, expanded).split(path.sep).join("/") };
  }
  return { kind: "inside", relative };
}

/**
 * Prefer a workspace-relative string for write/read tools. Outside absolutes are
 * returned unchanged so the boundary plane can still ASK.
 */
export function toWorkspaceRelativePath(rawPath: string, workspaceRoot: string): string {
  const resolved = resolveWorkspaceToolPath(rawPath, workspaceRoot);
  return resolved.kind === "inside" ? resolved.relative : resolved.absolute;
}

/** Absolute filesystem path for a tool path: relative to the workspace root, absolutes kept. */
export function resolveWorkspaceToolAbsPath(rawPath: string, workspaceRoot: string): string {
  const resolved = resolveWorkspaceToolPath(rawPath, workspaceRoot);
  return resolved.kind === "outside"
    ? resolved.absolute
    : path.resolve(workspaceRoot, resolved.relative);
}
