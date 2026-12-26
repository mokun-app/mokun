// ── Archived chat projects ────────────────────────────────────────────────
// A project the user archived stays whole (chats, files, memory, settings) and
// can still be opened; it is only left out of the places that list or run
// things on its own: `listProjects`, the all-projects chat tree
// (`listSessions({ scope: "all" })`) and the agent triggers the runtime serves.
// The flag is the record's `archivedAt` (index + manifest, so a rebuild keeps
// it); this is not the per-chat archive (`setSessionArchived`).
import path from "node:path";

import { readChatProjectIndex } from "./chat-project-index.js";
import { SHARED_CHAT_PROJECT_ID } from "../workspace/chat-session-layout.js";
import type { ProjectRecord } from "./chat-project-types.js";

export function isArchivedProject(record: Pick<ProjectRecord, "archivedAt">): boolean {
  return typeof record.archivedAt === "number" && record.archivedAt > 0;
}

/** Why the project cannot be archived, or null: the shared space is every chat's fallback home, and a design has no archive of its own. */
export function archiveRefusalOf(record: Pick<ProjectRecord, "id" | "design">): string | null {
  if (record.id === SHARED_CHAT_PROJECT_ID) return "The shared chat space cannot be archived";
  if (record.design) return "A design project cannot be archived";
  return null;
}

/** The resolved root folders of the archived projects, read once for a whole listing. */
export function archivedProjectRoots(configDir: string): Set<string> {
  return new Set(
    readChatProjectIndex(configDir)
      .projects.filter(isArchivedProject)
      .map((record) => path.resolve(record.rootPath))
  );
}
