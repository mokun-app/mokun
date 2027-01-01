/**
 * Checkpoint entry model — what one manifest row means.
 *
 * Every entry restores the state its path had at the moment the entry was
 * recorded. Restores run in reverse record order, so a run's entries unwind
 * like a stack: several entries for one path (a delete, then a move onto it)
 * compose exactly.
 *
 * An entry's pre-image is held one of three ways:
 *  - a COPY in the run dir (`snapshot` for files, `linkTarget` for links,
 *    `children` for directories) — content writes (edit/overwrite/create);
 *  - a RELOCATION into the run's trash (`trash`) — delete / displaced move
 *    target: the original object itself was renamed away, O(1), any size;
 *  - a MOVE record (`movedTo`) — the original object now lives at `movedTo`
 *    and is renamed back.
 */

import { lstatSync, type Stats } from "node:fs";
import path from "node:path";

export type CheckpointEntryKind = "file" | "dir" | "symlink";

export interface Fingerprint {
  exists: boolean;
  sha256?: string;
}

/** Cheap identity of a pre-image, used to prune entries of writes that never happened. */
export interface StatSignature {
  kind: CheckpointEntryKind | "other";
  ino: number;
  size: number;
  mtimeMs: number;
}

export interface CheckpointFileEntry {
  /**
   * Workspace-relative path — or, for an entry under an extra write root
   * (session working folder outside the workspace), its absolute canonical path.
   */
  relPath: string;
  /** Whether something existed at the path when the entry was recorded. */
  existed: boolean;
  /** Pre-image kind when it existed. Absent on manifests written before directory support = file. */
  kind?: CheckpointEntryKind;
  /** Snapshot filename inside the run dir (a copied file pre-image). */
  snapshot?: string;
  /** Link target (when a symlink existed). */
  linkTarget?: string;
  /** Directory pre-image: the names it held. Restore removes anything else (exact). */
  children?: string[];
  /** The pre-image object itself was relocated into `<runDir>/trash/<trash>`. */
  trash?: string;
  /** The pre-image object was moved by the run to this path (same path form as `relPath`). */
  movedTo?: string;
  /** Entries recorded by one move share a group — undone as a unit. */
  group?: string;
  /**
   * Parent directories that did not exist before the write (deepest first) —
   * the write creates them implicitly, so restore removes them again when
   * they are left empty. Only on `existed: false`.
   */
  createdDirs?: string[];
  /** Pre-image stat identity at record time (pruning of writes that did not proceed). */
  preStat?: StatSignature;
  /** Last bytes the agent-owned write path produced; revert conflicts fail closed against it. */
  postWrite?: Fingerprint;
  /**
   * What the last shell command that changed the path left. It tells a later
   * change from Mokun's own (`checkpoint-changed-since.ts`); a command's window
   * can hold foreign edits, so it never allows a model revert.
   */
  shellWrite?: Fingerprint;
  /** `shellWrite` is as somebody committed it before the run took it over: no work of the run. */
  broughtByGit?: true;
}

/**
 * Copied pre-images are bounded (a copy costs disk and time). Deletes and
 * moves never copy — they relocate — so these caps only apply to content
 * writes and to the cross-volume fallback.
 * @provenance cap
 */
export const MAX_SNAPSHOT_BYTES = 256 * 1024 * 1024;
// @provenance cap
export const MAX_TREE_SNAPSHOT_ENTRIES = 2_000;
// @provenance cap
export const MAX_TREE_SNAPSHOT_BYTES = 256 * 1024 * 1024;

/** lstat, or null when nothing is there (a non-directory ancestor also means "not there"). */
export function lstatOrNull(absPath: string): Stats | null {
  try {
    return lstatSync(absPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw error;
  }
}

export function kindOf(stat: Stats): CheckpointEntryKind | "other" {
  if (stat.isSymbolicLink()) return "symlink";
  if (stat.isDirectory()) return "dir";
  if (stat.isFile()) return "file";
  return "other";
}

export function statSignature(stat: Stats): StatSignature {
  return { kind: kindOf(stat), ino: stat.ino, size: stat.size, mtimeMs: stat.mtimeMs };
}

export function sameSignature(a: StatSignature, b: StatSignature): boolean {
  return a.kind === b.kind && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs;
}

/**
 * The file name of a pre-image or a trashed object in a run: an extension no
 * tool claims as its own, so a test runner scanning the project neither reads
 * a pre-image as a `.snap` snapshot nor runs a deleted `*.test.ts` from trash.
 */
export function snapshotFileName(uniqueName: string): string {
  return `${uniqueName}.ckpt`;
}

/** True when the entry's pre-image can be put back (content availability; not current state). */
export function isEntryRestorable(entry: CheckpointFileEntry): boolean {
  if (!entry.existed) return true;
  if (entry.trash || entry.movedTo) return true;
  const kind = entry.kind ?? "file";
  if (kind === "dir") return true;
  if (kind === "symlink") return typeof entry.linkTarget === "string";
  return Boolean(entry.snapshot);
}

export function normalizeEntryPath(value: string): string {
  return path.normalize(value.trim());
}

/** Entries the path names directly, or that sit under it (directory subjects). */
export function isEntryUnder(entryRelPath: string, subjectRelPath: string): boolean {
  const entry = normalizeEntryPath(entryRelPath);
  const subject = normalizeEntryPath(subjectRelPath);
  return (
    entry === subject || entry.startsWith(subject.endsWith(path.sep) ? subject : subject + path.sep)
  );
}

export function formatMb(bytes: number): string {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

export interface RunFileRow {
  relPath: string;
  existed: boolean;
  restorable: boolean;
}

/** One row per path in first-touch order; a path is restorable only if every entry for it is. */
export function summarizeRunFiles(
  files: readonly CheckpointFileEntry[],
  keyOf: (relPath: string) => string
): RunFileRow[] {
  const rows = new Map<string, RunFileRow>();
  for (const entry of files) {
    const key = keyOf(entry.relPath);
    const row = rows.get(key);
    if (row) row.restorable &&= isEntryRestorable(entry);
    else
      rows.set(key, {
        relPath: entry.relPath,
        existed: entry.existed,
        restorable: isEntryRestorable(entry)
      });
  }
  return [...rows.values()];
}
