/**
 * Marks on the files a download or clone brought, by what they are on disk:
 * the file's identity (it survives a move, a rename and a second name) and
 * its bytes (they survive a copy). A path is only where the file was found.
 */

import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, statSync, type Stats } from "node:fs";
import path from "node:path";

import {
  ensureProjectStateDir,
  readProjectStateText
} from "../../project-state/project-state-dir.js";
import { writeFileAtomic } from "../../utils/atomic-write.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { sinkClassOfPath } from "./sink-census.js";
import { buildShingleHashes, shingleOverlap } from "./tool-result-provenance.js";

/** What names one file or folder for as long as it exists: a reused inode number has another birth time. */
export interface FileIdentity {
  dev: number;
  ino: number;
  birthtimeMs: number;
}

export function identityOf(stat: Stats): FileIdentity {
  return { dev: stat.dev, ino: stat.ino, birthtimeMs: stat.birthtimeMs };
}

function identityKey(identity: FileIdentity): string {
  return `${identity.dev}:${identity.ino}:${identity.birthtimeMs}`;
}

export function contentKey(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Entries of one arrived folder that are marked; a clone of this size takes
 * about 0.2 s to list.
 * @provenance cap
 */
const MAX_TREE_ENTRIES = 100_000;
/**
 * Bytes of one arrived folder that are read for their content mark.
 * @provenance cap
 */
const MAX_TREE_HASHED_BYTES = 33_554_432;
/** Largest file whose content is marked: the size of the largest sink file kept (`sink-watch.ts`). */
// @provenance cap
const MAX_HASHED_FILE_BYTES = 1_048_576;
/** How far a file system's clock may lag the process clock (2 s on FAT). */
// @provenance external
const CLOCK_SLACK_MS = 2_000;
/** Marks kept, oldest dropped first. */
// @provenance cap
const MAX_MARKS = 200_000;
/** Shingles kept of arrived files nobody read yet: the size of the ledger's own store (`untrusted-shingle-store.ts`). */
// @provenance cap
const MAX_UNREAD_SHINGLES = 131_072;

export interface ForeignMarkStore {
  load(): string | undefined;
  save(serialized: string): void;
}

const STORE_ENTRY = "foreign-files.json";
/** Largest store read back: `MAX_STORED_MARKS` keys of either kind. */
// @provenance derived
const MAX_STORE_BYTES = 16_777_216;
/** Marks of each kind written to the store, newest kept. */
// @provenance cap
const MAX_STORED_MARKS = 100_000;

/**
 * The project's marks in its state folder: they belong to the files on disk,
 * so every chat of the project shares them.
 */
export function projectForeignMarkStore(workspaceRoot: string): ForeignMarkStore {
  return {
    load: () => readProjectStateText(workspaceRoot, STORE_ENTRY, MAX_STORE_BYTES) ?? undefined,
    save: (serialized) => {
      try {
        const file = path.join(ensureProjectStateDir(workspaceRoot), STORE_ENTRY);
        writeFileAtomic(file, serialized, { durable: false });
      } catch (error) {
        noteSuppressedError("foreign-marks.save", error, "best-effort");
      }
    }
  };
}

function statOf(abs: string, follow: boolean): Stats | undefined {
  try {
    return follow ? statSync(abs) : lstatSync(abs);
  } catch (error) {
    noteSuppressedError("foreign-marks.stat", error, "probe");
    return undefined;
  }
}

function namesIn(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch (error) {
    noteSuppressedError("foreign-marks.list", error, "probe");
    return [];
  }
}

function boundedAdd(set: Set<string>, key: string): void {
  set.add(key);
  if (set.size > MAX_MARKS) set.delete(set.values().next().value!);
}

export class ForeignMarks {
  private readonly identities = new Set<string>();
  private readonly contents = new Set<string>();
  /**
   * Shingles of single arrived files. The ledger holds what the model read; a
   * file it never opened can still be copied in part, and is found here.
   */
  private readonly unread: Uint32Array[] = [];
  private unreadIndex: Uint32Array | undefined;
  private store: ForeignMarkStore | undefined;

  /** Marks outlive the chat: a file moved before a restart is still the file that arrived. */
  attach(store: ForeignMarkStore): void {
    this.store = store;
    const serialized = store.load();
    if (!serialized) return;
    try {
      const { identities, contents } = JSON.parse(serialized) as Record<string, unknown>;
      for (const key of Array.isArray(identities) ? identities : []) {
        if (typeof key === "string") boundedAdd(this.identities, key);
      }
      for (const key of Array.isArray(contents) ? contents : []) {
        if (typeof key === "string") boundedAdd(this.contents, key);
      }
    } catch (error) {
      noteSuppressedError("foreign-marks.attach", error, "best-effort");
    }
  }

  /**
   * A file or folder arrived from outside: mark it and everything under it.
   * A folder is marked only when it is a repository made since `since` — a
   * command that names another folder as its destination brought nothing into it.
   */
  noteArrival(abs: string, since?: number): void {
    const stat = statOf(abs, true);
    if (!stat) return;
    if (stat.isDirectory()) {
      // A folder that arrived is a repository made by the step that names it.
      const made = since !== undefined && stat.birthtimeMs >= since - CLOCK_SLACK_MS;
      if (!made || !statOf(path.join(abs, ".git"), false)) return;
      this.markTree(abs);
    } else this.noteUnread(this.markFile(abs, stat, { left: MAX_HASHED_FILE_BYTES }));
    this.store?.save(
      JSON.stringify({
        identities: [...this.identities].slice(-MAX_STORED_MARKS),
        contents: [...this.contents].slice(-MAX_STORED_MARKS)
      })
    );
  }

  /** Text that is foreign whatever file holds it (a sink file found inside an arrived folder). */
  noteContent(text: string): void {
    boundedAdd(this.contents, contentKey(text));
  }

  private noteUnread(bytes: Buffer | undefined): void {
    const hashes = bytes ? buildShingleHashes(bytes.toString("utf8")) : new Uint32Array(0);
    if (hashes.length === 0) return;
    this.unread.push(hashes);
    this.unreadIndex = undefined;
    let total = this.unreadTotal();
    while (total > MAX_UNREAD_SHINGLES && this.unread.length > 1) {
      total -= this.unread.shift()!.length;
    }
  }

  get holdsUnread(): boolean {
    return this.unread.length > 0;
  }

  /** The share of `text` found in arrived files nobody read (`shingleOverlap`). */
  unreadOverlap(text: string): number {
    if (this.unread.length === 0) return 0;
    this.unreadIndex ??= Uint32Array.from(this.unread.flatMap((entry) => [...entry])).sort();
    return shingleOverlap(text, this.unreadIndex).ratio;
  }

  /** Marks the file and returns its bytes when they were read. */
  private markFile(abs: string, stat: Stats, budget: { left: number }): Buffer | undefined {
    boundedAdd(this.identities, identityKey(identityOf(stat)));
    if (!stat.isFile() || stat.size > MAX_HASHED_FILE_BYTES || stat.size > budget.left) {
      return undefined;
    }
    try {
      const bytes = readFileSync(abs);
      boundedAdd(this.contents, contentKey(bytes));
      budget.left -= stat.size;
      return bytes;
    } catch (error) {
      noteSuppressedError("foreign-marks.read", error, "probe");
      return undefined;
    }
  }

  private markTree(root: string): void {
    const budget = { left: MAX_TREE_HASHED_BYTES };
    const queue = [root];
    // The texts of a folder nobody read yet: its sink files first, then the rest while there is room.
    const others: Buffer[] = [];
    let entries = 0;
    for (
      let dir = queue.pop();
      dir !== undefined && entries < MAX_TREE_ENTRIES;
      dir = queue.pop()
    ) {
      const stat = statOf(dir, false);
      if (!stat?.isDirectory()) continue;
      boundedAdd(this.identities, identityKey(identityOf(stat)));
      for (const name of namesIn(dir)) {
        const abs = path.join(dir, name);
        const entry = statOf(abs, false);
        entries += 1;
        if (!entry) continue;
        if (entry.isDirectory()) {
          queue.push(abs);
          continue;
        }
        const bytes = this.markFile(abs, entry, budget);
        if (bytes && sinkClassOfPath(abs)) this.noteUnread(bytes);
        else if (bytes) others.push(bytes);
      }
    }
    for (const bytes of others) {
      if (this.unreadTotal() >= MAX_UNREAD_SHINGLES) break;
      this.noteUnread(bytes);
    }
  }

  private unreadTotal(): number {
    return this.unread.reduce((sum, entry) => sum + entry.length, 0);
  }

  /** The file was put back or confirmed by the user: what it holds from here is no longer what arrived. */
  release(identity: FileIdentity | undefined): void {
    if (identity) this.identities.delete(identityKey(identity));
  }

  /** Whether the file is one that arrived, or holds exactly what one held. */
  holds(identity: FileIdentity | undefined, text?: string): boolean {
    if (identity && this.identities.has(identityKey(identity))) return true;
    return text !== undefined && this.contents.has(contentKey(text));
  }

  /**
   * The arrived folder a path lies in: the outermost ancestor that is marked
   * (every folder below it is marked too), wherever it has been moved to since.
   */
  arrivedFolderOf(abs: string): string | undefined {
    let outermost: string | undefined;
    for (let dir = path.dirname(abs); ; dir = path.dirname(dir)) {
      const stat = statOf(dir, false);
      if (stat?.isDirectory() && this.identities.has(identityKey(identityOf(stat))))
        outermost = dir;
      if (path.dirname(dir) === dir) return outermost;
    }
  }
}
