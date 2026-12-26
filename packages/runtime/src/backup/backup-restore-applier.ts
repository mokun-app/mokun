/**
 * Puts one staged file or database in place, journaled so it can be undone.
 */
import path from "node:path";
import { realpath, mkdir, rm, rename } from "node:fs/promises";
import { isPathInside } from "@mokun/core";
import { isSqliteFile, snapshotSqliteFile, replaceSqliteContents } from "../utils/sqlite-file.js";
import { SQLITE_SIDECAR_SUFFIXES } from "./backup-databases.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  type RestoreJournal,
  undoDirFor,
  writeJournal,
  exists,
  moveFile
} from "./backup-restore-journal.js";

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

export class Applier {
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
      noteSuppressedError("backup-restore-applier.replaceDatabase", error, "best-effort");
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
