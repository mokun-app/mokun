/**
 * What a restore checks before it writes a single file: every archived file
 * matches the manifest's checksum, and the two databases open, pass SQLite's
 * own integrity check and do not come from a newer Mokun than this one.
 */
import { createHash } from "node:crypto";
import { createReadStream, rmSync, type Stats } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { openSessionDbFile } from "../agent/session/session-db.js";
import { MemoryStore } from "../memory/memory-store.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  BACKUP_MANIFEST_NAME,
  MEMORY_DB_BACKUP_PATH,
  SESSION_DB_BACKUP_PATH,
  type MokunBackupManifest
} from "./backup-include.js";
import { makeHostStagingDirSync } from "../platform/host-staging.js";

export async function sha256OfFile(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function statOrNull(filePath: string): Promise<Stats | null> {
  try {
    return await lstat(filePath);
  } catch (error) {
    noteSuppressedError("backup-integrity.statOrNull", error, "probe");
    return null;
  }
}

async function listFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(root, path.join(entry.parentPath || root, entry.name))
        .split(path.sep)
        .join("/")
    );
}

/**
 * Compare the extracted tree with the manifest. A version 1 archive has no
 * checksums and is accepted as it is; from version 2 on, a missing, changed,
 * resized or extra file refuses the whole restore.
 */
export async function verifyBackupFiles(
  extractDir: string,
  manifest: MokunBackupManifest
): Promise<void> {
  if (!manifest.files) return;
  const present = (await listFiles(extractDir)).filter((name) => name !== BACKUP_MANIFEST_NAME);
  const listed = new Set(Object.keys(manifest.files));
  const extra = present.find((name) => !listed.has(name));
  if (extra) throw new Error(`The backup contains a file its manifest does not list: ${extra}.`);
  for (const [name, entry] of Object.entries(manifest.files)) {
    const abs = path.join(extractDir, ...name.split("/"));
    const info = await statOrNull(abs);
    if (!info?.isFile()) throw new Error(`The backup is incomplete: ${name} is missing.`);
    if (info.size !== entry.bytes || (await sha256OfFile(abs)) !== entry.sha256) {
      throw new Error(`The backup is damaged or was changed: ${name} does not match its checksum.`);
    }
  }
}

function withReadOnlyDb<T>(file: string, label: string, fn: (db: DatabaseSync) => T): T {
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(file, { readOnly: true });
  } catch {
    throw new Error(`The ${label} in this backup cannot be opened.`);
  }
  try {
    const check = db.prepare("PRAGMA integrity_check").all() as Array<Record<string, unknown>>;
    if (check.length !== 1 || Object.values(check[0]!)[0] !== "ok") {
      throw new Error(`The ${label} in this backup is damaged.`);
    }
    return fn(db);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("The ")) throw error;
    throw new Error(`The ${label} in this backup cannot be read.`);
  } finally {
    db.close();
  }
}

/** The shape this Mokun writes: a fresh database created through the real open path. */
function currentShape<T>(create: (file: string) => void, read: (db: DatabaseSync) => T): T {
  const dir = makeHostStagingDirSync("mokun-backup-probe-");
  try {
    const file = path.join(dir, "probe.db");
    create(file);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return read(db);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const userVersionOf = (db: DatabaseSync): number =>
  (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;

const memoryColumnsOf = (db: DatabaseSync): string[] =>
  (db.prepare("PRAGMA table_info(memories)").all() as Array<{ name: string }>).map((c) => c.name);

/** Refuse a snapshot that is damaged or newer than the session database this Mokun migrates. */
export function assertSessionSnapshotRestorable(file: string): void {
  const supported = currentShape((probe) => openSessionDbFile(probe).close(), userVersionOf);
  withReadOnlyDb(file, "chat database", (db) => {
    const version = userVersionOf(db);
    if (version > supported) {
      throw new Error(
        `The chats in this backup come from a newer Mokun (database version ${version}; this Mokun reads up to ${supported}). Update Mokun to restore it.`
      );
    }
  });
}

/**
 * Refuse a snapshot that is newer than this Mokun (a column of `memories` its
 * own schema does not have) or unversioned, from a release whose table shapes
 * are no longer converted: restoring it would swap in a database the store
 * cannot open.
 */
export function assertMemorySnapshotRestorable(file: string): void {
  const current = currentShape(
    (probe) => new MemoryStore({ dbPath: probe }).close(),
    (db) => ({ columns: new Set(memoryColumnsOf(db)), version: userVersionOf(db) })
  );
  withReadOnlyDb(file, "memory database", (db) => {
    const columns = memoryColumnsOf(db);
    if (columns.some((column) => !current.columns.has(column))) {
      throw new Error(
        "The memories in this backup come from a newer Mokun. Update Mokun to restore it."
      );
    }
    if (columns.length > 0 && userVersionOf(db) < current.version) {
      throw new Error(
        "The memories in this backup come from an older Mokun release whose format this version no longer reads, so they were not restored and nothing was changed."
      );
    }
  });
}

/** Both checks, for the databases the extracted tree carries. */
export async function assertDatabasesRestorable(extractDir: string): Promise<void> {
  const present = new Set(await listFiles(extractDir));
  if (present.has(SESSION_DB_BACKUP_PATH)) {
    assertSessionSnapshotRestorable(path.join(extractDir, ...SESSION_DB_BACKUP_PATH.split("/")));
  }
  if (present.has(MEMORY_DB_BACKUP_PATH)) {
    assertMemorySnapshotRestorable(path.join(extractDir, MEMORY_DB_BACKUP_PATH));
  }
}
