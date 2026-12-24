/**
 * Session JSON ↔ workspace grants. Files carry
 * `grants` (canonical) and the legacy `workingFolder` field; older files have
 * only the latter and migrate here on read.
 */

import { stripWindowsVerbatimPrefix } from "@mokun/core";

import { normalizeWorkspaceGrants } from "../../tools/definitions/handlers/sandbox-roots.js";

/**
 * The session's working folder: the `working-folder` write grant when the
 * file has `grants`, else the legacy `workingFolder` field (migration).
 */
export function sessionWorkingFolder(
  session: { grants?: unknown; workingFolder?: unknown } | null | undefined
): string | null {
  if (!session) return null;
  const grant = normalizeWorkspaceGrants(session.grants).find(
    (entry) => entry.origin === "working-folder" && entry.access === "write"
  );
  if (grant) return grant.path;
  const raw = session.workingFolder;
  return typeof raw === "string" && raw.trim() ? stripWindowsVerbatimPrefix(raw.trim()) : null;
}

/** Every granted folder of a session (read and write), legacy working folder included. */
export function sessionGrantPaths(
  session: { grants?: unknown; workingFolder?: unknown } | null | undefined
): string[] {
  if (!session) return [];
  const paths = normalizeWorkspaceGrants(session.grants).map((grant) => grant.path);
  const folder = sessionWorkingFolder(session);
  return folder && !paths.includes(folder) ? [...paths, folder] : paths;
}
