/**
 * Applying a verified, extracted backup: every file lands by rename from a
 * staging folder beside the data folder, the old content of what it replaces
 * moves into `<data folder>.restore-undo`, and a journal in that folder says
 * how to put everything back. A crash (or an error) between any two steps is
 * undone from the journal at the next start (`recoverInterruptedRestore`), so
 * a restore either completes or leaves the old data as it was. A completed
 * restore keeps the undo folder as a one-step way back (`undoMokunRestore`).
 */
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile
} from "node:fs/promises";
import path from "node:path";

import { isPathInside } from "@mokun/core";

import { isValidSessionId } from "../chat/session-id.js";
import { openSessionDbFile, sessionDbPathFor } from "../agent/session-db.js";
import {
  replaceSessionsFromFiles,
  restoreSessionRows,
  snapshotSessionDb,
  storedSessionIdsIn
} from "../agent/session-db-transfer.js";
import { MemoryStore } from "../memory/memory-store.js";
import { mergeMemoryDatabase } from "../memory/memory-store-merge.js";
import { isSqliteFile, replaceSqliteContents, snapshotSqliteFile } from "../utils/sqlite-file.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import {
  BACKUP_MANIFEST_NAME,
  MEMORY_DB_BACKUP_PATH,
  SESSION_DB_BACKUP_PATH,
  isConsentConfigPath,
  isDecisionRecordPath,
  isDerivedSessionPageIndexPath,
  isKnowledgeIndexPath,
  isMemoryDbAsideFile,
  isMemoryDbFile,
  isSecretBackupPath,
  isSessionDbFile,
  isUnsafeZipEntry,
  type MokunBackupManifest
} from "./backup-include.js";
import { SQLITE_SIDECAR_SUFFIXES, foldStagedSidecars } from "./backup-databases.js";
import { PROJECT_INDEX_BACKUP_PATH, mergeProjectIndex } from "./backup-project-index.js";
import {
  PENDING_GRANTS_FILE,
  listPendingFolderGrants,
  saveRestoredGrants,
  type PendingFolderGrant
} from "./restored-grant-store.js";
import { withholdRestoredGrants } from "./restored-grant-withhold.js";
import {
  PROJECT_STATE_DIR,
  isDirectory,
  isProjectStatePath,
  knownWorkspaceRoots
} from "./backup-project-state.js";
import {
  RESTORED_ROOT_FILE,
  RESTORED_WORKPLANS_DIR,
  restoredWorkplansDir,
  sweepStaleRestoredWorkplans
} from "../agent/workplan/restored-workplans.js";
import { rootIdentity } from "../project-state/project-state-dir.js";
import { workplanFileIsReadable } from "../agent/workplan/store.js";
import { openHarnessOwnedDirSync } from "../tools/workspace-write/harness-fs.js";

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
}

/**
 * Thrown by a step hook to model a killed process: the journal stays for the
 * next start instead of being rolled back on the spot.
 */
export class RestoreInterrupted extends Error {}

interface RestoreJournal {
  state: "applying" | "done";
  /**
   * `undo` names the original kept under `files/`; null when there was none.
   * A `database` original is a snapshot, put back through SQLite's locking.
   */
  files: Array<{ dest: string; undo: string | null; database?: boolean }>;
  sessionsSnapshot: boolean;
  sessionsTouched: boolean;
  memory: { existed: boolean; aside: string | null } | null;
}

const JOURNAL_NAME = "journal.json";
const UNDO_SESSIONS_SNAPSHOT = "sessions.db";

export function undoDirFor(configDir: string): string {
  return `${configDir}.restore-undo`;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await lstat(filePath);
    return true;
  } catch (error) {
    noteSuppressedError("backup-restore.exists", error, "probe");
    return false;
  }
}

async function moveFile(from: string, to: string): Promise<void> {
  try {
    await rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    const partial = `${to}.restore-partial`;
    await copyFile(from, partial);
    await rename(partial, to);
    await rm(from, { force: true });
  }
}

async function readJournal(undoDir: string): Promise<RestoreJournal | null> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path.join(undoDir, JOURNAL_NAME), "utf8"));
  } catch (error) {
    noteSuppressedError("backup-restore.readJournal", error, "probe");
    return null;
  }
  return journalFromJson(raw);
}

/** A journal read back from disk; entries it cannot read are dropped so the rest still undoes. */
export function journalFromJson(raw: unknown): RestoreJournal | null {
  if (!isRecord(raw) || !Array.isArray(raw.files)) return null;
  const memory = isRecord(raw.memory) ? raw.memory : null;
  return {
    state: raw.state === "done" ? "done" : "applying",
    files: raw.files.flatMap((entry: unknown) =>
      isRecord(entry) && typeof entry.dest === "string"
        ? [
            {
              dest: entry.dest,
              undo: typeof entry.undo === "string" ? entry.undo : null,
              ...(entry.database === true ? { database: true } : {})
            }
          ]
        : []
    ),
    sessionsSnapshot: raw.sessionsSnapshot === true,
    sessionsTouched: raw.sessionsTouched === true,
    memory: memory
      ? {
          existed: memory.existed === true,
          aside: typeof memory.aside === "string" ? memory.aside : null
        }
      : null
  };
}

async function writeJournal(undoDir: string, journal: RestoreJournal): Promise<void> {
  const file = path.join(undoDir, JOURNAL_NAME);
  await writeFile(`${file}.partial`, JSON.stringify(journal), "utf8");
  await rename(`${file}.partial`, file);
}

/** Put everything the journal lists back, then drop the undo folder. */
async function rollbackFromJournal(configDir: string, journal: RestoreJournal): Promise<void> {
  const undoDir = undoDirFor(configDir);
  for (const entry of [...journal.files].reverse()) {
    if (entry.undo === null) {
      await rm(entry.dest, { force: true });
      continue;
    }
    const kept = path.join(undoDir, "files", entry.undo);
    // A missing copy means the original never left its place.
    if (!(await exists(kept))) continue;
    if (entry.database) {
      await replaceSqliteContents(kept, entry.dest);
      continue;
    }
    await rm(entry.dest, { recursive: true, force: true });
    await moveFile(kept, entry.dest);
  }
  if (journal.sessionsTouched && journal.sessionsSnapshot) {
    const live = sessionDbPathFor(path.join(configDir, "sessions"));
    await replaceSqliteContents(path.join(undoDir, UNDO_SESSIONS_SNAPSHOT), live);
  }
  if (journal.memory) {
    const live = path.join(configDir, MEMORY_DB_BACKUP_PATH);
    const aside = journal.memory.aside ? path.join(configDir, journal.memory.aside) : null;
    if (!journal.memory.existed) {
      for (const suffix of ["", "-wal", "-shm"]) await rm(`${live}${suffix}`, { force: true });
    } else if (aside && (await exists(aside))) {
      await replaceSqliteContents(aside, live);
    }
  }
  await rm(undoDir, { recursive: true, force: true });
}

/** Undo a restore a crash cut short; true when there was one. */
export async function recoverInterruptedRestore(configDir: string): Promise<boolean> {
  const journal = await readJournal(undoDirFor(configDir));
  if (journal?.state !== "applying") return false;
  await rollbackFromJournal(configDir, journal);
  return true;
}

/** Put the data back as it was before the last completed restore. */
export async function undoMokunRestore(configDir: string): Promise<void> {
  const journal = await readJournal(undoDirFor(configDir));
  if (!journal) throw new Error("There is no restore to undo.");
  await rollbackFromJournal(configDir, journal);
}

const SESSION_JSON_FILE = /^sessions\/[^/]+\.json$/;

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

/**
 * A symlinked parent redirects a write out of `base`: a link planted inside
 * the data (or project) folder must not carry a restore out of it. A link at
 * the file itself is moved aside like any other original, not followed.
 */
async function assertInside(base: string, dest: string, relativePosix: string): Promise<void> {
  const parent = await realpath(path.dirname(dest));
  const root = await realpath(base);
  if (parent !== root && !isPathInside(root, parent)) {
    throw new Error(`Refusing to restore through a link out of the data folder: ${relativePosix}`);
  }
}

class Applier {
  readonly journal: RestoreJournal = {
    state: "applying",
    files: [],
    sessionsSnapshot: false,
    sessionsTouched: false,
    memory: null
  };

  constructor(
    readonly configDir: string,
    readonly stageDir: string,
    readonly mode: "merge" | "replace",
    readonly onStep: ((step: string) => void | Promise<void>) | undefined
  ) {}

  get undoDir(): string {
    return undoDirFor(this.configDir);
  }

  async save(step: string): Promise<void> {
    await writeJournal(this.undoDir, this.journal);
    await this.onStep?.(step);
  }

  /** Move the staged file into place; what it replaces goes to the undo folder first. */
  async place(relativePosix: string, dest: string, base: string): Promise<void> {
    if (!isPathInside(base, dest)) {
      throw new Error(`Refusing to restore outside the data folder: ${relativePosix}`);
    }
    await mkdir(path.dirname(dest), { recursive: true });
    await assertInside(base, dest, relativePosix);
    const staged = path.join(this.stageDir, ...relativePosix.split("/"));
    if (isSqliteFile(staged)) {
      if (isSqliteFile(dest) && (await this.replaceDatabase(staged, dest))) {
        await this.onStep?.(`file:${relativePosix}`);
        return;
      }
      // A journal left beside the destination would be replayed into the new file.
      for (const suffix of SQLITE_SIDECAR_SUFFIXES) await this.setAside(`${dest}${suffix}`);
    }
    const had = await exists(dest);
    const undo = had ? String(this.journal.files.length) : null;
    this.journal.files.push({ dest, undo });
    await this.save(`journal:${relativePosix}`);
    if (undo !== null) await moveFile(dest, path.join(this.undoDir, "files", undo));
    await moveFile(staged, dest);
    await this.onStep?.(`file:${relativePosix}`);
  }

  /**
   * Swap a live database's contents, which peers holding it open see as a
   * commit; false when the local one is too broken to snapshot for the undo.
   */
  private async replaceDatabase(staged: string, dest: string): Promise<boolean> {
    const undo = String(this.journal.files.length);
    const kept = path.join(this.undoDir, "files", undo);
    try {
      snapshotSqliteFile(dest, `${kept}.partial`);
    } catch (error) {
      noteSuppressedError("backup-restore.replaceDatabase", error, "best-effort");
      await rm(`${kept}.partial`, { force: true });
      return false;
    }
    await rename(`${kept}.partial`, kept);
    this.journal.files.push({ dest, undo, database: true });
    await this.save("journal:database");
    await replaceSqliteContents(staged, dest);
    return true;
  }

  /** Move a file or folder of the data folder to the undo folder (a replace restore's old content). */
  async setAside(dest: string): Promise<void> {
    if (!(await exists(dest))) return;
    const undo = String(this.journal.files.length);
    this.journal.files.push({ dest, undo });
    await this.save("journal:aside");
    await moveFile(dest, path.join(this.undoDir, "files", undo));
    await this.onStep?.("aside");
  }
}

/**
 * The memory database: merge adds what the local one lacks, replace swaps the
 * contents. Either keeps the old database aside, newest only.
 */
async function restoreMemoryDb(applier: Applier): Promise<"restored" | "kept-local"> {
  const { configDir, mode, journal } = applier;
  const dest = path.join(configDir, MEMORY_DB_BACKUP_PATH);
  const snapshot = path.join(applier.stageDir, MEMORY_DB_BACKUP_PATH);
  const hasLocal = await exists(dest);
  // The staged snapshot is ours alone: bring it to the current schema first,
  // because the swap lands under stores that already run on `dest`.
  new MemoryStore({ dbPath: snapshot }).close();
  const aside = hasLocal ? `${MEMORY_DB_BACKUP_PATH}.bak-${Date.now()}` : null;
  journal.memory = { existed: hasLocal, aside };
  await applier.save("journal:memory");
  if (aside) snapshotSqliteFile(dest, path.join(configDir, aside));
  let outcome: "restored" | "kept-local" = "restored";
  if (hasLocal && mode === "merge") {
    if (!mergeMemoryDatabase(dest, snapshot)) outcome = "kept-local";
  } else {
    await replaceSqliteContents(snapshot, dest);
  }
  if (aside) {
    for (const name of await readdir(configDir)) {
      if (name !== aside && isMemoryDbAsideFile(name)) await rm(path.join(configDir, name));
    }
  }
  await applier.onStep?.("memory");
  return outcome;
}

/**
 * Before anything of the staged tree is applied: take the outside folder grants
 * out of it and put the list of what waits for the user in place.
 */
async function holdBackFolderGrants(
  applier: Applier,
  archived: string[],
  localChatIds: ReadonlySet<string>
): Promise<void> {
  const { configDir, stageDir, mode } = applier;
  const waiting = await withholdRestoredGrants({
    configDir,
    stageDir,
    mode,
    archived,
    localChatIds
  });
  const dest = path.join(configDir, PENDING_GRANTS_FILE);
  if (waiting.length === 0 && !(await exists(dest))) return;
  saveRestoredGrants(stageDir, waiting);
  await applier.place(PENDING_GRANTS_FILE, dest, configDir);
}

/** Merge only: the archive's projects join a local index. Replace places the file like any other. */
async function mergeStagedProjectIndex(
  applier: Applier,
  archived: string[]
): Promise<{ merged: boolean; grants: boolean }> {
  const unchanged = { merged: false, grants: false };
  const dest = path.join(applier.configDir, ...PROJECT_INDEX_BACKUP_PATH.split("/"));
  if (applier.mode !== "merge" || !archived.includes(PROJECT_INDEX_BACKUP_PATH)) return unchanged;
  if (!(await exists(dest))) return unchanged;
  const staged = path.join(applier.stageDir, ...PROJECT_INDEX_BACKUP_PATH.split("/"));
  const merge = mergeProjectIndex(
    await readFile(dest, "utf8"),
    await readFile(staged, "utf8"),
    applier.configDir
  );
  if (!merge) return unchanged;
  await writeFile(staged, merge.text, "utf8");
  await applier.place(PROJECT_INDEX_BACKUP_PATH, dest, applier.configDir);
  return { merged: true, grants: merge.grants };
}

async function restoreSessions(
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

/**
 * Workplans return only to project folders this machine knew before the
 * restore; the archive's own root list decides nothing. The plans of any other
 * root wait under the data folder (`restored-workplans.ts`) after the same
 * validation, and are reported as skipped until a conversation opens that folder.
 */
async function restoreProjectState(
  applier: Applier,
  archived: string[],
  manifest: MokunBackupManifest,
  knownRoots: ReadonlySet<string>
): Promise<{ written: number; skippedRoots: string[] }> {
  let written = 0;
  const skippedRoots: string[] = [];
  // A replace restore is the new truth: plans staged by an earlier restore go
  // aside (undoable); a merge only drops staging nobody opened for long.
  if (applier.mode === "replace") {
    await applier.setAside(path.join(applier.configDir, RESTORED_WORKPLANS_DIR));
  } else {
    sweepStaleRestoredWorkplans(applier.configDir);
  }
  for (const project of manifest.projects ?? []) {
    const prefix = `${PROJECT_STATE_DIR}/${project.id}/`;
    const staged = archived.filter((name) => name.startsWith(prefix));
    const known = knownRoots.has(rootIdentity(project.root));
    if (!known) {
      if (await stageUnknownProject(applier, project.root, prefix, staged)) {
        skippedRoots.push(project.root);
      }
      continue;
    }
    if (!(await isDirectory(project.root))) continue;
    for (const name of staged) {
      const rel = name.slice(prefix.length);
      if (!isProjectStatePath(rel)) continue;
      if (!workplanFileIsReadable(path.join(applier.stageDir, ...name.split("/")))) continue;
      const dest = path.join(project.root, ...rel.split("/"));
      if (applier.mode === "merge" && (await exists(dest))) continue;
      try {
        openHarnessOwnedDirSync(project.root, path.posix.dirname(rel));
      } catch (error) {
        noteSuppressedError("backup-restore.projectStateDir", error, "best-effort");
        continue;
      }
      await applier.place(name, dest, project.root);
      written += 1;
    }
  }
  return { written, skippedRoots };
}

/** Parks the valid workplans of a folder this machine does not know; true when any were kept. */
async function stageUnknownProject(
  applier: Applier,
  root: string,
  prefix: string,
  staged: string[]
): Promise<boolean> {
  const resolved = path.resolve(root);
  const dir = restoredWorkplansDir(applier.configDir, resolved);
  let kept = 0;
  for (const name of staged) {
    const rel = name.slice(prefix.length);
    if (!isProjectStatePath(rel)) continue;
    if (!workplanFileIsReadable(path.join(applier.stageDir, ...name.split("/")))) continue;
    const dest = path.join(dir, ...rel.split("/"));
    if (applier.mode === "merge" && (await exists(dest))) continue;
    await applier.place(name, dest, applier.configDir);
    kept += 1;
  }
  if (kept === 0) return staged.length > 0;
  const rootRel = `${prefix}${RESTORED_ROOT_FILE}`;
  const rootStage = path.join(applier.stageDir, ...rootRel.split("/"));
  await writeFile(rootStage, JSON.stringify({ root: resolved }), "utf8");
  await applier.place(rootRel, path.join(dir, RESTORED_ROOT_FILE), applier.configDir);
  return true;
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
    await holdBackFolderGrants(applier, archived, localIds);
    let memoryDb: RestoreOutcome["memoryDb"] = "not-in-archive";
    if (archived.includes(MEMORY_DB_BACKUP_PATH)) memoryDb = await restoreMemoryDb(applier);
    const knownRoots = knownWorkspaceRoots(sessionsDir);
    const index = await mergeStagedProjectIndex(applier, archived);
    const sessions = await restoreSessions(applier, archived, localIds);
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
      pendingFolderGrants: listPendingFolderGrants(configDir)
    };
  } catch (error) {
    if (!(error instanceof RestoreInterrupted))
      await rollbackFromJournal(configDir, applier.journal);
    throw error;
  }
}
