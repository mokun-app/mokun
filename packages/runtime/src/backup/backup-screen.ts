/**
 * What happens to the staged tree before any of it is applied: outside folder
 * grants come out, and the records that cannot be read are counted.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  CHAT_PROJECT_FOLDERS_DIR,
  CHAT_PROJECT_MANIFEST,
  CHAT_PROJECTS_DIR,
  isChatProjectIdentity
} from "../chat/chat-session-layout.js";
import { workplanFileIsReadable } from "../agent/workplan/store.js";
import { isRecord } from "../utils/unknown-record.js";
import { PROJECT_INDEX_BACKUP_PATH, readProjectIndex } from "./backup-project-index.js";
import { PROJECT_STATE_DIR, isProjectStatePath } from "./backup-project-state.js";
import { PENDING_GRANTS_FILE, saveRestoredGrants } from "./restored-grant-store.js";
import { withholdRestoredGrants } from "./restored-grant-withhold.js";

interface UnreadableInput {
  configDir: string;
  stageDir: string;
  mode: "merge" | "replace";
  archived: string[];
}

/**
 * Projects (design folders included) a merge cannot take from the archive's
 * index. Without a readable index none arrives, so every project folder counts.
 */
function countUnreadableProjects(input: UnreadableInput): number {
  const local = path.join(input.configDir, ...PROJECT_INDEX_BACKUP_PATH.split("/"));
  // Only a merge into an index of this machine picks records out of the archive's.
  if (input.mode !== "merge" || !existsSync(local)) return 0;
  if (!input.archived.includes(PROJECT_INDEX_BACKUP_PATH)) return 0;
  const staged = path.join(input.stageDir, ...PROJECT_INDEX_BACKUP_PATH.split("/"));
  const index = readProjectIndex(readFileSync(staged, "utf8"));
  if (!index) {
    const folders = `${CHAT_PROJECTS_DIR}/${CHAT_PROJECT_FOLDERS_DIR}/`;
    const manifests = input.archived.filter(
      (name) => name.startsWith(folders) && name.endsWith(`/${CHAT_PROJECT_MANIFEST}`)
    );
    return Math.max(1, manifests.length);
  }
  const folders = Array.isArray(index.designFolders) ? (index.designFolders as unknown[]) : [];
  return (
    index.projects.filter((entry) => !isChatProjectIdentity(entry)).length +
    folders.filter((entry) => !isRecord(entry) || typeof entry.id !== "string").length
  );
}

function countUnreadableWorkplans(input: UnreadableInput): number {
  return input.archived.filter((name) => {
    const [dir, , ...rest] = name.split("/");
    if (dir !== PROJECT_STATE_DIR || !isProjectStatePath(rest.join("/"))) return false;
    return !workplanFileIsReadable(path.join(input.stageDir, ...name.split("/")));
  }).length;
}

interface ScreenTarget extends UnreadableInput {
  /** Puts a staged file in place, journaled like every other one. */
  place(relativePosix: string, dest: string, base: string): Promise<void>;
}

/**
 * Take the outside folder grants out of the staged tree, put the list of what
 * waits for the user in place, and count what cannot be read. `archived` comes
 * back without the files that must stay out.
 */
export async function screenStagedTree(
  target: Omit<ScreenTarget, "archived">,
  archived: string[],
  localChatIds: ReadonlySet<string>
) {
  const { configDir, stageDir, mode } = target;
  const input = { configDir, stageDir, mode, archived };
  const unreadableWorkplans = countUnreadableWorkplans(input);
  const unreadableProjects = countUnreadableProjects(input);
  const held = await withholdRestoredGrants({ ...input, localChatIds });
  const dest = path.join(configDir, PENDING_GRANTS_FILE);
  if (held.waiting.length > 0 || existsSync(dest)) {
    saveRestoredGrants(stageDir, held.waiting);
    await target.place(PENDING_GRANTS_FILE, dest, configDir);
  }
  return {
    archived: archived.filter((name) => !held.leftOut.has(name)),
    unreadable: { unreadableChats: held.unreadableChats, unreadableProjects, unreadableWorkplans }
  };
}
