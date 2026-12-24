import { normalizeRelPath } from "../../tools/workspace/workspace-scan-utils.js";

/** Normalize to stable relative path for map keys. */
export function normalizeProjectPath(relPath: string): string {
  return normalizeRelPath(relPath.replace(/^\.\//, "").trim());
}
