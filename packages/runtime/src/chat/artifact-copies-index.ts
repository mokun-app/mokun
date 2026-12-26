import fs from "node:fs";
import path from "node:path";

import { mokunConfigDir } from "../utils/config-dir.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { hasLineage, removeLineage } from "../tools/artifact/artifact-lineage.js";

/**
 * The reverse side of lineage: which copies a source unit has. A lineage lives
 * with the copy, so a source cannot know its copies without scanning every
 * project — and it must never be written into (a chat, a workspace). The index
 * sits in Mokun's config dir, is appended by `design/design-unit-copy.ts`
 * `writeUnitLineage` (the one lineage writer) and drops a record when its copy
 * is gone. It is a cache of facts the copies themselves hold: a missing record
 * hides a "newer version" fact, nothing else.
 */

export const COPIES_INDEX_FILE = "design-copies.json";

/**
 * Most copies the index keeps; the oldest go first (a dump bound, copies are few).
 * @provenance cap
 */
const MAX_INDEXED_COPIES = 2000;

export interface CopyRecord {
  /** Absolute root of the copy: the folder its lineage is written into. */
  copyRoot: string;
  /** Absolute root the source unit is read from (a chat session root or a workspace). */
  sourceRoot: string;
  /** The copied unit, relative to `sourceRoot`. */
  unit: string;
  /** Version hash of the copy's folder when it was taken; a later hash that differs means the copy changed. */
  copyHash: string;
  at: string;
}

function indexFile(): string {
  return path.join(mokunConfigDir(), COPIES_INDEX_FILE);
}

function normalizeRecord(raw: unknown): CopyRecord | null {
  if (!isRecord(raw)) return null;
  const { copyRoot, sourceRoot, unit, copyHash, at } = raw;
  if (
    typeof copyRoot !== "string" ||
    !path.isAbsolute(copyRoot) ||
    typeof sourceRoot !== "string" ||
    !path.isAbsolute(sourceRoot) ||
    typeof unit !== "string" ||
    !unit ||
    typeof copyHash !== "string" ||
    typeof at !== "string"
  ) {
    return null;
  }
  return { copyRoot, sourceRoot, unit, copyHash, at };
}

function readRecords(): CopyRecord[] {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(indexFile(), "utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      noteSuppressedError("artifact-copies-index.read", error, "probe");
    }
    return [];
  }
  const list = isRecord(raw) && Array.isArray(raw.copies) ? raw.copies : [];
  return list.flatMap((entry) => normalizeRecord(entry) ?? []);
}

function writeRecords(records: readonly CopyRecord[]): void {
  fs.mkdirSync(mokunConfigDir(), { recursive: true });
  writeFileAtomic(indexFile(), JSON.stringify({ version: 1, copies: records }, null, 2));
}

/** Record a copy; a copy taken again at the same root replaces its record. */
export function recordCopy(record: CopyRecord): void {
  const kept = readRecords().filter((entry) => entry.copyRoot !== record.copyRoot);
  writeRecords([...kept, record].slice(-MAX_INDEXED_COPIES));
}

/** Cut a copy's link: its lineage record goes, and so does its index entry (a source then no longer lists it). */
export function disconnectCopy(copyRoot: string): void {
  removeLineage(copyRoot);
  const records = readRecords();
  const kept = records.filter((entry) => entry.copyRoot !== path.resolve(copyRoot));
  if (kept.length !== records.length) writeRecords(kept);
}

/**
 * A record is written while its copy is still staged and renamed into place a moment later: it is not pruned before then.
 * @provenance design
 */
const PENDING_COPY_GRACE_MS = 60_000;

const copyExists = (record: CopyRecord): boolean =>
  Date.now() - Date.parse(record.at) < PENDING_COPY_GRACE_MS || hasLineage(record.copyRoot);

/** What a listing asks the index: copies by source unit, or the record of one copy. */
export interface CopiesIndex {
  ofSource(sourceRoot: string, unit: string): CopyRecord[];
  ofCopy(copyRoot: string): CopyRecord | undefined;
}

/** The index as it is now, records of vanished copies dropped (and the file rewritten when any were). */
export function loadCopiesIndex(): CopiesIndex {
  const all = readRecords();
  const live = all.filter(copyExists);
  if (live.length !== all.length) {
    try {
      writeRecords(live);
    } catch (error) {
      noteSuppressedError("artifact-copies-index.prune", error, "best-effort");
    }
  }
  return {
    ofSource: (sourceRoot, unit) =>
      live.filter((entry) => entry.sourceRoot === sourceRoot && entry.unit === unit),
    ofCopy: (copyRoot) => live.find((entry) => entry.copyRoot === copyRoot)
  };
}
