/** The index file of one project: its format, reading and writing it. */

import { stat } from "node:fs/promises";
import path from "node:path";

import { HARNESS_FILE_MAX_BYTES } from "../utils/harness-fs.js";
import { projectStatePath, readProjectStateText } from "../project-state/project-state-dir.js";
import { writeFileAtomicAsync } from "../utils/atomic-write.js";
import { fitIndexToByteCap } from "./index-persist-cap.js";
import type { FileIndexEntry } from "./types.js";

const INDEX_DIR = "symbol-index";
const INDEX_FILE = "index.json";

interface PersistentIndex {
  version: number;
  files: Record<string, FileIndexEntry>;
}

/** The stored entries, none without an index of this version. Throws on an unreadable one. */
export function readPersistedEntries(projectRoot: string): Array<[string, FileIndexEntry]> {
  const raw = readProjectStateText(
    projectRoot,
    path.join(INDEX_DIR, INDEX_FILE),
    HARNESS_FILE_MAX_BYTES
  );
  if (raw === null) return [];
  const parsed = JSON.parse(raw) as PersistentIndex;
  return parsed.version === 1 && parsed.files ? Object.entries(parsed.files) : [];
}

/** Writes the index, leaving out the largest files when it would exceed what a read accepts. */
export async function persistIndex(
  projectRoot: string,
  entries: Map<string, FileIndexEntry>,
  onDropped: (count: number) => void
): Promise<void> {
  // A removed workspace is not resurrected just to hold its cache.
  await stat(projectRoot);
  const { files, dropped } = fitIndexToByteCap(entries, HARNESS_FILE_MAX_BYTES);
  if (dropped.length > 0) onDropped(dropped.length);
  const payload: PersistentIndex = { version: 1, files };
  const indexPath = path.join(projectStatePath(projectRoot, INDEX_DIR), INDEX_FILE);
  await writeFileAtomicAsync(indexPath, JSON.stringify(payload), { durable: false });
}
