/**
 * The sink census: which files under a folder take effect on their own
 * (`persistent-instruction-sinks.ts`), found on disk by the names the file
 * system gives them — never by how a tool call spelled a path.
 *
 * A folder is listed again only when its own change time moved (an entry was
 * added, removed or renamed), so a census after a tool step costs one `lstat`
 * per folder.
 */

import { lstatSync, readdirSync, realpathSync, statSync, type Dirent, type Stats } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  autoRunKindOfPath,
  isStandingInstructionPath,
  mayNameSink,
  type AutoRunKind
} from "./persistent-instruction-sinks.js";

/** What makes a file a sink; a file can be both (a skill folder's `package.json`). */
export interface SinkClass {
  /** A later run loads the file as instructions. */
  standing: boolean;
  /** The file runs without the user starting it. */
  autoRun?: AutoRunKind;
}

export interface CensusFile {
  /** The path the census reached the file by. */
  abs: string;
  sink: SinkClass;
}

/** Folders whose content is another program's store: a package cache, the repository database. */
const SKIPPED_DIRS = new Set(["node_modules", ".git"]);

/**
 * A folder changed this recently is listed again at the next census: a second
 * change inside one tick of a coarse file-system clock (2 s on FAT) leaves the
 * change time where it was.
 * @provenance external
 */
const HOT_DIR_MS = 2_000;

/** Folders listed between two yields to the event loop (about 10 ms of listing). */
// @provenance measured
const DIRS_PER_SLICE = 512;

/**
 * Folders one census visits. A census of an unchanged tree costs 1.8 µs per
 * folder (13 ms for 7,500 folders holding 96,000 files; the first one 370 ms),
 * so a tree at the cap is checked in about 90 ms after each step.
 * @provenance measured
 */
const MAX_CENSUS_DIRS = 50_000;

/**
 * A name as a case-folding, normalization-folding file system compares it:
 * compatibility forms composed, then folded through upper case (the long s and
 * the Kelvin sign open the files their plain letters name).
 */
export function foldedName(name: string): string {
  return name.normalize("NFKC").toUpperCase().toLowerCase();
}

/** The sink class of a path, every segment folded as the file system folds it. */
export function sinkClassOfPath(abs: string): SinkClass | undefined {
  const folded = abs
    .split(/[\\/]+/)
    .map(foldedName)
    .join("/");
  const standing = isStandingInstructionPath(folded);
  const autoRun = autoRunKindOfPath(folded);
  if (!standing && !autoRun) return undefined;
  return { standing, ...(autoRun ? { autoRun } : {}) };
}

interface DirEntry {
  mtimeMs: number;
  /** Moves with every change of the folder's own record: a change time set back by hand still shows here. */
  ctimeMs: number;
  ino: number;
  listedAt: number;
  dirs: string[];
  files: CensusFile[];
  /** Listing failed: the folder is listed again at every census (a permission change moves no change time). */
  unreadable: boolean;
}

function lstatOrUndefined(target: string): Stats | undefined {
  try {
    return lstatSync(target);
  } catch (error) {
    noteSuppressedError("sink-census.lstat", error, "probe");
    return undefined;
  }
}

function realpathOrUndefined(target: string): string | undefined {
  try {
    return realpathSync(target);
  } catch (error) {
    noteSuppressedError("sink-census.realpath", error, "probe");
    return undefined;
  }
}

function isDirectoryThroughLinks(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch (error) {
    noteSuppressedError("sink-census.stat", error, "probe");
    return false;
  }
}

/** The sink files under one folder, kept current across calls. */
export class SinkCensus {
  private readonly dirs = new Map<string, DirEntry>();

  constructor(private readonly root: string) {}

  /**
   * Lists what changed since the last call and returns every sink file under
   * the root. Folders are visited level by level, so a tree past
   * `MAX_CENSUS_DIRS` is covered from the top down and its deepest folders
   * are not.
   */
  async take(): Promise<CensusFile[]> {
    const seen = new Set<string>();
    const visitedReal = new Set<string>();
    let level = [this.root];
    while (level.length > 0 && seen.size < MAX_CENSUS_DIRS) {
      const below: string[] = [];
      for (const dir of level.slice(0, MAX_CENSUS_DIRS - seen.size)) {
        if (seen.has(dir)) continue;
        seen.add(dir);
        const entry = this.refresh(dir, visitedReal);
        if (entry) below.push(...entry.dirs);
        if (seen.size % DIRS_PER_SLICE === 0) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }
      level = below;
    }
    for (const known of [...this.dirs.keys()]) if (!seen.has(known)) this.dirs.delete(known);
    return [...this.dirs.values()].flatMap((entry) => entry.files);
  }

  private refresh(dir: string, visitedReal: Set<string>): DirEntry | undefined {
    const stat = lstatOrUndefined(dir);
    const followed = stat?.isSymbolicLink() ? realpathOrUndefined(dir) : dir;
    const real = stat?.isSymbolicLink() && followed ? lstatOrUndefined(followed) : stat;
    if (!followed || !real?.isDirectory()) {
      this.dirs.delete(dir);
      return undefined;
    }
    // A folder is entered through links once: a link to its own ancestor ends there.
    if (stat?.isSymbolicLink()) {
      const realKey = `${real.dev}:${real.ino}`;
      if (visitedReal.has(realKey)) {
        this.dirs.delete(dir);
        return undefined;
      }
      visitedReal.add(realKey);
    }
    const known = this.dirs.get(dir);
    const settled =
      known !== undefined && !known.unreadable && known.listedAt - known.mtimeMs > HOT_DIR_MS;
    const same =
      known?.mtimeMs === real.mtimeMs && known.ctimeMs === real.ctimeMs && known.ino === real.ino;
    if (known && settled && same) return known;
    const listed = this.list(dir, real);
    this.dirs.set(dir, listed);
    return listed;
  }

  private list(dir: string, stat: Stats): DirEntry {
    const entry: DirEntry = {
      mtimeMs: stat.mtimeMs,
      ctimeMs: stat.ctimeMs,
      ino: stat.ino,
      listedAt: Date.now(),
      dirs: [],
      files: [],
      unreadable: false
    };
    let names: Dirent[];
    try {
      names = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("sink-census.list", error, "probe");
      entry.unreadable = true;
      return entry;
    }
    // Inside a sink folder every file is one; elsewhere only a file whose own name can make it one.
    const everyFile = sinkClassOfPath(path.join(dir, "probe")) !== undefined;
    for (const name of names) this.place(entry, dir, name, everyFile);
    return entry;
  }

  private place(entry: DirEntry, dir: string, name: Dirent, everyFile: boolean): void {
    const abs = path.join(dir, name.name);
    if (name.isDirectory()) {
      if (!SKIPPED_DIRS.has(name.name)) entry.dirs.push(abs);
      return;
    }
    // A link to a folder is walked under the link's own name: what lies behind it is loaded
    // under that name, whatever the folder is called where it really is.
    if (name.isSymbolicLink() && isDirectoryThroughLinks(abs)) {
      entry.dirs.push(abs);
      return;
    }
    if (!everyFile && !name.isSymbolicLink() && !mayNameSink(foldedName(name.name))) return;
    const sink = sinkClassOfPath(abs);
    if (sink) entry.files.push({ abs, sink });
  }
}
