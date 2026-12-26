/**
 * Restoring the chats and the plain files of the data folder.
 */
import path from "node:path";
import { isValidSessionId } from "../workspace/session-id.js";
import {
  BACKUP_MANIFEST_NAME,
  isSecretBackupPath,
  isDecisionRecordPath,
  isDerivedSessionPageIndexPath,
  isSessionDbFile,
  isMemoryDbFile,
  isMemoryDbAsideFile,
  isKnowledgeIndexPath,
  SESSION_DB_BACKUP_PATH,
  isConsentConfigPath
} from "./backup-include.js";
import { PENDING_GRANTS_FILE } from "./restored-grant-store.js";
import { PROJECT_STATE_DIR } from "./backup-project-state.js";
import { isUnsafeZipEntry } from "../utils/zip-archive.js";
import { restoreSessionRows, replaceSessionsFromFiles } from "../sessions/session-db-transfer.js";
import type { Applier } from "./backup-restore-applier.js";
import type { RestoreOutcome } from "./backup-restore.js";
import { exists } from "./backup-restore-journal.js";

export const SESSION_JSON_FILE = /^sessions\/[^/]+\.json$/;

function sessionIdFromRelative(relativePosix: string): string | null {
  const match = /^sessions\/([^/]+?)(?:\.events)?\.(json|jsonl)$/.exec(relativePosix);
  // Only a file named like a session id is one; anything else under sessions/ is a plain file.
  return isValidSessionId(match?.[1]) ? match[1] : null;
}

/** Paths a restore never writes as files: secrets, consent decisions, derived indexes, the databases and project state. */
function isNeverRestoredPath(relativePosix: string): boolean {
  return (
    relativePosix === BACKUP_MANIFEST_NAME ||
    relativePosix === PENDING_GRANTS_FILE ||
    relativePosix.startsWith(`${PROJECT_STATE_DIR}/`) ||
    isSecretBackupPath(relativePosix) ||
    isDecisionRecordPath(relativePosix) ||
    isDerivedSessionPageIndexPath(relativePosix) ||
    isSessionDbFile(relativePosix) ||
    isMemoryDbFile(relativePosix) ||
    isMemoryDbAsideFile(relativePosix) ||
    isKnowledgeIndexPath(relativePosix) ||
    isUnsafeZipEntry(relativePosix)
  );
}

export async function restoreSessions(
  applier: Applier,
  archived: string[],
  localIds: Set<string>
): Promise<
  Pick<
    RestoreOutcome,
    "importedSessions" | "skippedSessions" | "copiedFiles" | "restoredConsentConfig"
  >
> {
  const { configDir, mode, journal } = applier;
  const sessionsDir = path.join(configDir, "sessions");
  const imported = new Set<string>();
  const skipped = new Set<string>();
  const jsonOnlyFiles: string[] = [];
  let copiedFiles = 0;
  const restoredConsentConfig: string[] = [];
  // Rows first: the session database is restored as rows (never as a file
  // over a live WAL database); the per-session JSON copies follow.
  if (archived.includes(SESSION_DB_BACKUP_PATH)) {
    journal.sessionsTouched = true;
    await applier.save("journal:sessions");
    const counts = restoreSessionRows(
      sessionsDir,
      path.join(applier.stageDir, ...SESSION_DB_BACKUP_PATH.split("/")),
      mode
    );
    for (const id of counts.restored) imported.add(id);
    for (const id of counts.kept) skipped.add(id);
    await applier.onStep?.("sessions-rows");
  }
  for (const relativePosix of archived) {
    if (isNeverRestoredPath(relativePosix)) continue;
    const dest = path.join(configDir, ...relativePosix.split("/"));
    const sessionId = sessionIdFromRelative(relativePosix);
    const present = await exists(dest);
    if (sessionId && localIds.has(sessionId)) {
      skipped.add(sessionId);
      continue;
    }
    if (present && mode === "merge") {
      if (sessionId) skipped.add(sessionId);
      continue;
    }
    if (sessionId) {
      journal.sessionsTouched = true;
    }
    await applier.place(relativePosix, dest, configDir);
    if (isConsentConfigPath(relativePosix)) restoredConsentConfig.push(relativePosix);
    if (!sessionId) copiedFiles += 1;
    // Merge counts a copied file: the list feed imports it later. Replace
    // counts rows only: the snapshot's, and the files imported below.
    else if (mode === "merge") imported.add(sessionId);
    else if (SESSION_JSON_FILE.test(relativePosix) && !imported.has(sessionId)) {
      jsonOnlyFiles.push(path.join(sessionsDir, `${sessionId}.json`));
    }
  }
  // A session only the archive's JSON carries replaces the local row of its id.
  for (const id of replaceSessionsFromFiles(sessionsDir, jsonOnlyFiles)) imported.add(id);
  await applier.onStep?.("sessions-files");
  return {
    importedSessions: imported.size,
    skippedSessions: [...skipped].filter((id) => !imported.has(id)).length,
    copiedFiles,
    restoredConsentConfig
  };
}
