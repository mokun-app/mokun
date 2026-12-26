/**
 * Restoring the stores a plain file copy cannot: the memory database and the project index.
 */
import path from "node:path";
import { MEMORY_DB_BACKUP_PATH, isMemoryDbAsideFile } from "./backup-include.js";
import { MemoryStore } from "../memory/memory-store.js";
import { snapshotSqliteFile, replaceSqliteContents } from "../utils/sqlite-file.js";
import { mergeMemoryDatabase } from "../memory/memory-store-merge.js";
import { readdir, rm, readFile, writeFile } from "node:fs/promises";
import { PROJECT_INDEX_BACKUP_PATH, mergeProjectIndex } from "./backup-project-index.js";
import type { Applier } from "./backup-restore-applier.js";
import { exists } from "./backup-restore-journal.js";

/**
 * The memory database: merge adds what the local one lacks, replace swaps the
 * contents. Either keeps the old database aside, newest only.
 */
export async function restoreMemoryDb(applier: Applier): Promise<"restored" | "kept-local"> {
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

/** Merge only: the archive's projects join a local index. Replace places the file like any other. */
export async function mergeStagedProjectIndex(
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
