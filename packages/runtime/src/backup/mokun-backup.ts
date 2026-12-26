/**
 * Zip export / import of the Mokun Application Support tree.
 *
 * Persistence lives here (runtime). Swift only picks a path via NSSavePanel.
 * With a password the archive is sealed (`backup-crypto.ts`) and keeps the
 * stored text exact; without one the session text is redacted lossily. The
 * restore verifies before it writes and applies all-or-nothing
 * (`backup-restore.ts`).
 */

import { constants as fsConstants } from "node:fs";
import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile
} from "node:fs/promises";
import path from "node:path";

import { isPathInside } from "@mokun/core";

import { snapshotSessionDb } from "../sessions/session-db-transfer.js";
import { isSqliteFile, snapshotSqliteFile } from "../utils/sqlite-file.js";
import { databaseOfSidecar, stageDatabase } from "./backup-databases.js";
import {
  assertUsablePassword,
  decryptBackupFile,
  encryptBackupFile,
  isEncryptedBackup
} from "./backup-crypto.js";
import {
  BACKUP_MANIFEST_NAME,
  BACKUP_SCHEMA_VERSION,
  MEMORY_DB_BACKUP_PATH,
  SESSION_DB_BACKUP_PATH,
  parseBackupManifest,
  redactBackupFileText,
  shouldSkipBackupExport,
  type BackupFileEntry,
  type BackupIncludeOptions,
  type BackupRedaction,
  type MokunBackupManifest
} from "./backup-include.js";
import { assertDatabasesRestorable, sha256OfFile, verifyBackupFiles } from "./backup-integrity.js";
import { prepareSessionSnapshot, stageProjectState } from "./backup-project-state.js";
import { applyRestore, type RestoreOutcome } from "./backup-restore.js";
import { recoverInterruptedRestore } from "./backup-restore-journal.js";
import {
  ARCHIVE_MAX_ENTRIES,
  extractZip,
  readZipDirectory,
  type ZipLimits
} from "../utils/zip-archive.js";
import { zipDirectorySync } from "../utils/zip-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { makeHostStagingDir } from "../platform/host-staging.js";

export interface ExportMokunBackupInput extends BackupIncludeOptions {
  configDir: string;
  destinationPath: string;
  /** Seals the archive and keeps the text exact; without it, secret-looking text is redacted. */
  password?: string;
}

export interface ExportMokunBackupResult {
  fileCount: number;
  bytes: number;
  destinationPath: string;
  encrypted: boolean;
  redaction: BackupRedaction;
}

export interface ImportMokunBackupInput {
  configDir: string;
  archivePath: string;
  mode: "merge" | "replace";
  /** Needed (and only used) for a password-protected archive. */
  password?: string;
  /** Test seam: see `RestoreInterrupted`. */
  onStep?: (step: string) => void | Promise<void>;
}

export type ImportMokunBackupResult = RestoreOutcome & { mode: "merge" | "replace" };

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, fsConstants.F_OK);
    return true;
  } catch (error) {
    noteSuppressedError("mokun-backup.pathExists", error, "probe");
    return false;
  }
}

function requireAbsolutePath(filePath: string, label: string): string {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) {
    throw new Error(`${label} must be an absolute path`);
  }
  return path.resolve(filePath);
}

/**
 * Zips the contents of `sourceDir` into `destinationPath`, replacing it: a
 * second export to the same path must not keep entries that no longer exist.
 */
export function zipDirectory(sourceDir: string, destinationPath: string): Promise<void> {
  zipDirectorySync(sourceDir, destinationPath);
  return Promise.resolve();
}

/** A backup may be as large as the data folder; the disk it lands on is the bound. */
async function restoreLimits(dir: string): Promise<ZipLimits> {
  const fsStat = await statfs(dir);
  return { maxEntries: ARCHIVE_MAX_ENTRIES, maxExpandedBytes: fsStat.bavail * fsStat.bsize };
}

function absFromDirent(entry: { name: string; parentPath?: string }, fallbackRoot: string): string {
  const parent = entry.parentPath?.trim() ? entry.parentPath : fallbackRoot;
  return path.join(parent, entry.name);
}

async function stageExportTree(
  configDir: string,
  stagingDir: string,
  options: BackupIncludeOptions,
  level: BackupRedaction
): Promise<number> {
  const entries = await readdir(configDir, { recursive: true, withFileTypes: true });
  let fileCount = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const abs = absFromDirent(entry, configDir);
    const relativePosix = path.relative(configDir, abs).split(path.sep).join("/");
    if (shouldSkipBackupExport(relativePosix, options)) continue;
    if (!isPathInside(configDir, abs)) continue;
    const database = databaseOfSidecar(abs);
    if (database !== null && isSqliteFile(database)) continue;
    const dest = path.join(stagingDir, ...relativePosix.split("/"));
    await mkdir(path.dirname(dest), { recursive: true });
    try {
      await stageExportFile(abs, dest, relativePosix, level);
      fileCount += 1;
    } catch (error) {
      // The app keeps running: temp files and journals come and go under the export.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      noteSuppressedError("mokun-backup.stageExportTree.vanished", error, "best-effort");
    }
  }
  return fileCount;
}

async function stageExportFile(
  source: string,
  dest: string,
  relativePosix: string,
  level: BackupRedaction
): Promise<void> {
  if (relativePosix.endsWith(".json") || relativePosix.endsWith(".jsonl")) {
    const text = await readFile(source, "utf8");
    await writeFile(dest, redactBackupFileText(relativePosix, text, level), "utf8");
  } else if (isSqliteFile(source)) {
    await stageDatabase(source, dest);
  } else {
    await copyFile(source, dest);
  }
}

async function checksumsOf(stagingDir: string): Promise<Record<string, BackupFileEntry>> {
  const entries = await readdir(stagingDir, { recursive: true, withFileTypes: true });
  const files: Record<string, BackupFileEntry> = {};
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const abs = absFromDirent(entry, stagingDir);
    files[path.relative(stagingDir, abs).split(path.sep).join("/")] = {
      sha256: await sha256OfFile(abs),
      bytes: (await stat(abs)).size
    };
  }
  return files;
}

/** Move a finished file next to its final name first, so a failed export never leaves half a backup. */
async function deliver(finished: string, destinationPath: string): Promise<void> {
  const partial = `${destinationPath}.partial`;
  try {
    await copyFile(finished, partial);
    await rename(partial, destinationPath);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

export async function exportMokunBackup(
  input: ExportMokunBackupInput
): Promise<ExportMokunBackupResult> {
  const configDir = requireAbsolutePath(input.configDir, "configDir");
  const destinationPath = requireAbsolutePath(input.destinationPath, "destinationPath");
  if (isPathInside(configDir, destinationPath) || destinationPath === configDir) {
    throw new Error("Backup zip must be saved outside the Mokun data folder");
  }
  if (!(await pathExists(configDir))) {
    throw new Error("Mokun data folder is missing");
  }
  const encrypted = typeof input.password === "string" && input.password !== "";
  if (encrypted) assertUsablePassword(input.password!);
  const level: BackupRedaction = encrypted ? "exact" : "secrets";
  await mkdir(path.dirname(destinationPath), { recursive: true });
  await recoverInterruptedRestore(configDir);

  const options: BackupIncludeOptions = {
    includeLogs: input.includeLogs === true,
    includeTraces: input.includeTraces === true,
    includeLsp: input.includeLsp === true
  };
  const workDir = await makeHostStagingDir("mokun-backup-export-");
  const stagingDir = path.join(workDir, "tree");
  try {
    let fileCount = await stageExportTree(configDir, stagingDir, options, level);
    // Both databases: one consistent snapshot each, never a copy of the live
    // db/-wal/-shm files.
    const snapshot = path.join(stagingDir, ...SESSION_DB_BACKUP_PATH.split("/"));
    let roots: string[] = [];
    if (snapshotSessionDb(path.join(configDir, "sessions"), snapshot)) {
      fileCount += 1;
      roots = prepareSessionSnapshot(snapshot, level);
    }
    const memorySnapshot = path.join(stagingDir, MEMORY_DB_BACKUP_PATH);
    if (snapshotSqliteFile(path.join(configDir, MEMORY_DB_BACKUP_PATH), memorySnapshot)) {
      fileCount += 1;
    }
    const state = await stageProjectState(stagingDir, configDir, roots, level);
    fileCount += state.fileCount;
    const manifest: MokunBackupManifest = {
      schemaVersion: BACKUP_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      includeLogs: options.includeLogs === true,
      includeTraces: options.includeTraces === true,
      includeLsp: options.includeLsp === true,
      files: await checksumsOf(stagingDir),
      redaction: level,
      projects: state.projects
    };
    await writeFile(
      path.join(stagingDir, BACKUP_MANIFEST_NAME),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8"
    );
    const archive = path.join(workDir, "archive.zip");
    await zipDirectory(stagingDir, archive);
    if (encrypted) {
      const sealed = path.join(workDir, "archive.sealed");
      await encryptBackupFile(archive, sealed, input.password!);
      await deliver(sealed, destinationPath);
    } else {
      await deliver(archive, destinationPath);
    }
    const bytes = (await stat(destinationPath)).size;
    return { fileCount: fileCount + 1, bytes, destinationPath, encrypted, redaction: level };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

export async function importMokunBackup(
  input: ImportMokunBackupInput
): Promise<ImportMokunBackupResult> {
  const configDir = requireAbsolutePath(input.configDir, "configDir");
  const archivePath = requireAbsolutePath(input.archivePath, "archivePath");
  const mode = input.mode === "replace" ? "replace" : "merge";
  if (!(await pathExists(archivePath))) {
    throw new Error("Backup zip was not found");
  }
  await mkdir(configDir, { recursive: true });
  await recoverInterruptedRestore(configDir);

  // Beside the data folder, so the final moves are renames on one volume.
  const workDir = await mkdtemp(path.join(path.dirname(configDir), ".mokun-restore-"));
  try {
    let zipPath = archivePath;
    if (await isEncryptedBackup(archivePath)) {
      zipPath = path.join(workDir, "archive.zip");
      await decryptBackupFile(archivePath, zipPath, input.password);
    }
    const limits = await restoreLimits(workDir);
    const names = readZipDirectory(zipPath, limits).map((entry) => entry.name);
    if (!names.includes(BACKUP_MANIFEST_NAME)) {
      throw new Error("Not a Mokun backup (missing mokun-backup.json).");
    }
    const stageDir = path.join(workDir, "stage");
    await mkdir(stageDir);
    extractZip(zipPath, stageDir, limits);
    const manifest = parseBackupManifest(
      JSON.parse(await readFile(path.join(stageDir, BACKUP_MANIFEST_NAME), "utf8")) as unknown
    );
    await verifyBackupFiles(stageDir, manifest);
    await assertDatabasesRestorable(stageDir);
    const outcome = await applyRestore({
      configDir,
      stageDir,
      manifest,
      mode,
      ...(input.onStep ? { onStep: input.onStep } : {})
    });
    return { ...outcome, mode };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
