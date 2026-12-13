import { randomUUID } from "node:crypto";
import path from "node:path";

/**
 * A diagnostic temp file as it appears in checker output, so the report can
 * name the user's file instead of the scratch copy. Kept beside
 * {@link diagnosticTempPath}, which writes the names it matches.
 */
export const DIAGNOSTIC_TEMP_PATH_RE =
  /[^\s:'"]*\.mokun[/\\]tmp[/\\]diag-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-[^\s:'"]+/g;

/** A name no concurrent check (parallel sub-agents, same basename) can share. */
export function diagnosticTempPath(workspaceRoot: string, absPath: string): string {
  return path.join(
    workspaceRoot,
    ".mokun",
    "tmp",
    `diag-${randomUUID()}-${path.basename(absPath)}`
  );
}
