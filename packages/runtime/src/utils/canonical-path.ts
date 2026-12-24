import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import path from "node:path";

/** Resolve a path to its canonical form (handles case differences on macOS). */
export function canonicalizePath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

export function hashWorkspace(workspaceRoot: string): string {
  return createHash("sha256").update(canonicalizePath(workspaceRoot)).digest("hex").slice(0, 16);
}
