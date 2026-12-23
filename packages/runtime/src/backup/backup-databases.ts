/**
 * SQLite files anywhere in the data folder move as one consistent file: a
 * `VACUUM INTO` snapshot out, SQLite's own locking in. Their `-wal` / `-shm` /
 * `-journal` files are never archived or restored beside another database,
 * which would replay them into it.
 */
import { copyFile, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

import { isSqliteFile, snapshotSqliteFile } from "../utils/sqlite-file.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export const SQLITE_SIDECAR_SUFFIXES = ["-wal", "-shm", "-journal"] as const;

/** The database path `file` is a sidecar of by name, or null. */
export function databaseOfSidecar(file: string): string | null {
  const suffix = SQLITE_SIDECAR_SUFFIXES.find((candidate) => file.endsWith(candidate));
  return suffix ? file.slice(0, -suffix.length) : null;
}

/**
 * Stage one database for export. One SQLite cannot rewrite (damaged, or using
 * modules this build lacks) is copied as it is, together with its sidecars.
 */
export async function stageDatabase(source: string, dest: string): Promise<void> {
  try {
    snapshotSqliteFile(source, dest);
  } catch (error) {
    noteSuppressedError("backup-databases.stageDatabase", error, "best-effort");
    await rm(dest, { force: true });
    await copyFile(source, dest);
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      await copyFile(`${source}${suffix}`, `${dest}${suffix}`).catch((missing: unknown) => {
        noteSuppressedError("backup-databases.stageDatabase.sidecar", missing, "probe");
      });
    }
  }
}

function foldWal(database: string): void {
  try {
    const db = new DatabaseSync(database);
    try {
      db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    } finally {
      db.close();
    }
  } catch (error) {
    noteSuppressedError("backup-databases.foldWal", error, "best-effort");
  }
}

/**
 * Archives may carry a database as loose files. Each staged sidecar of a
 * database (staged, or already at its destination) is folded into the staged
 * one and dropped; returns the names that are left to restore.
 */
export async function foldStagedSidecars(
  stageDir: string,
  configDir: string,
  names: string[]
): Promise<string[]> {
  const staged = (name: string) => path.join(stageDir, ...name.split("/"));
  const sidecars = names.filter((name) => {
    const database = databaseOfSidecar(name);
    if (database === null) return false;
    return (
      isSqliteFile(staged(database)) || isSqliteFile(path.join(configDir, ...database.split("/")))
    );
  });
  const folded = new Set(
    sidecars.map((name) => databaseOfSidecar(name)!).filter((name) => isSqliteFile(staged(name)))
  );
  for (const database of folded) foldWal(staged(database));
  for (const name of sidecars) await rm(staged(name), { force: true });
  const dropped = new Set(sidecars);
  return names.filter((name) => !dropped.has(name));
}
