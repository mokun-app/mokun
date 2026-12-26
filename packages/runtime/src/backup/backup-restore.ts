/**
 * Applying a verified, extracted backup: every file lands by rename from a
 * staging folder beside the data folder, the old content of what it replaces
 * moves into `<data folder>.restore-undo`, and a journal in that folder says
 * how to put everything back. A crash (or an error) between any two steps is
 * undone from the journal at the next start (`recoverInterruptedRestore`), so
 * a restore either completes or leaves the old data as it was. A completed
 * restore keeps the undo folder as a one-step way back (`undoMokunRestore`).
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";

import { openSessionDbFile, sessionDbPathFor } from "../sessions/session-db.js";
import { snapshotSessionDb, storedSessionIdsIn } from "../sessions/session-db-transfer.js";

import {
  MEMORY_DB_BACKUP_PATH,
  SESSION_DB_BACKUP_PATH,
  isDecisionRecordPath,
  type MokunBackupManifest
} from "./backup-include.js";

import { foldStagedSidecars } from "./backup-databases.js";
import { PROJECT_INDEX_BACKUP_PATH } from "./backup-project-index.js";
import { type PendingFolderGrant } from "./restored-grant-store.js";
import { screenStagedTree } from "./backup-screen.js";
import { listPendingFolderGrants } from "./restored-grant-withhold.js";
import { knownWorkspaceRoots } from "./backup-project-state.js";

import { Applier } from "./backup-restore-applier.js";
import { SESSION_JSON_FILE, restoreSessions } from "./backup-restore-sessions.js";
import { UNDO_SESSIONS_SNAPSHOT, rollbackFromJournal } from "./backup-restore-journal.js";
import { restoreMemoryDb, mergeStagedProjectIndex } from "./backup-restore-stores.js";
import { restoreProjectState } from "./backup-restore-project-state.js";

export interface RestoreOutcome {
  importedSessions: number;
  skippedSessions: number;
  copiedFiles: number;
  /** Workplan files written into project folders. */
  projectStateFiles: number;
  /** Project folders named by the archive that this machine did not know; their workplans stay out. */
  skippedProjectRoots: string[];
  /** What happened to the archive's memory database; merge only adds what the local one lacks. */
  memoryDb: "restored" | "kept-local" | "not-in-archive";
  /** Consent-relevant configuration (servers, permission rules, allowlists) the archive wrote. */
  restoredConsentConfig: string[];
  /** Decision records (trust, seals, accepted snapshots) the archive carried and a restore never applies. */
  skippedDecisions: string[];
  /** Folder grants outside a project's own folder that stay off until the user confirms them. */
  pendingFolderGrants: PendingFolderGrant[];
  /** Records of the archive left out because they could not be read. */
  unreadableChats: number;
  unreadableProjects: number;
  unreadableWorkplans: number;
}

/**
 * Thrown by a step hook to model a killed process: the journal stays for the
 * next start instead of being rolled back on the spot.
 */
export class RestoreInterrupted extends Error {}

async function listStaged(stageDir: string): Promise<string[]> {
  const entries = await readdir(stageDir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(stageDir, path.join(entry.parentPath || stageDir, entry.name))
        .split(path.sep)
        .join("/")
    );
}

export interface ApplyRestoreInput {
  configDir: string;
  stageDir: string;
  manifest: MokunBackupManifest;
  mode: "merge" | "replace";
  /** Called after each journaled step; a throw models a crash (see `RestoreInterrupted`). */
  onStep?: (step: string) => void | Promise<void>;
}

/** Apply the verified tree in `stageDir`; all of it lands, or none of it stays. */
export async function applyRestore(input: ApplyRestoreInput): Promise<RestoreOutcome> {
  const { configDir, stageDir, mode } = input;
  const applier = new Applier(configDir, stageDir, mode, input.onStep);
  const archived = await foldStagedSidecars(stageDir, configDir, await listStaged(stageDir));
  await rm(applier.undoDir, { recursive: true, force: true });
  await mkdir(path.join(applier.undoDir, "files"), { recursive: true });
  await applier.save("start");
  try {
    const sessionsDir = path.join(configDir, "sessions");
    const touchesSessions = archived.some(
      (name) => name === SESSION_DB_BACKUP_PATH || SESSION_JSON_FILE.test(name)
    );
    const localIds = mode === "merge" ? storedSessionIdsIn(sessionsDir) : new Set<string>();
    if (touchesSessions) {
      openSessionDbFile(sessionDbPathFor(sessionsDir)).close();
      snapshotSessionDb(sessionsDir, path.join(applier.undoDir, UNDO_SESSIONS_SNAPSHOT));
      applier.journal.sessionsSnapshot = true;
      await applier.save("snapshot");
    }
    const screened = await screenStagedTree(applier, archived, localIds);
    let memoryDb: RestoreOutcome["memoryDb"] = "not-in-archive";
    if (archived.includes(MEMORY_DB_BACKUP_PATH)) memoryDb = await restoreMemoryDb(applier);
    const knownRoots = knownWorkspaceRoots(sessionsDir);
    const index = await mergeStagedProjectIndex(applier, screened.archived);
    const sessions = await restoreSessions(applier, screened.archived, localIds);
    const projectState = await restoreProjectState(applier, archived, input.manifest, knownRoots);
    applier.journal.state = "done";
    await applier.save("done");
    return {
      ...sessions,
      copiedFiles: sessions.copiedFiles + (memoryDb === "restored" ? 1 : 0) + Number(index.merged),
      restoredConsentConfig: [
        ...sessions.restoredConsentConfig,
        ...(index.grants ? [PROJECT_INDEX_BACKUP_PATH] : [])
      ],
      projectStateFiles: projectState.written,
      skippedProjectRoots: projectState.skippedRoots,
      memoryDb,
      skippedDecisions: archived.filter(isDecisionRecordPath),
      pendingFolderGrants: listPendingFolderGrants(configDir),
      ...screened.unreadable,
      unreadableWorkplans: projectState.unreadable
    };
  } catch (error) {
    if (!(error instanceof RestoreInterrupted))
      await rollbackFromJournal(configDir, applier.journal);
    throw error;
  }
}
