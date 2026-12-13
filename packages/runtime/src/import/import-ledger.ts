/**
 * The ledger of imports: for every batch exactly what it created, so an undo
 * removes that and nothing else. A small JSON file in Mokun's config dir,
 * written after each phase of a commit so an interrupted one can still be undone.
 */
import fs from "node:fs";
import path from "node:path";

import { updateFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import type { ImportApp } from "./import-bundle.js";

export interface ImportBatchRecord {
  batchId: string;
  app: ImportApp;
  /** ISO time the commit started. */
  createdAt: string;
  /** Memories created, with the project folder whose memory holds each (`root`: the Mokun Chat space). */
  memories: Array<{ id: string; root: string }>;
  projects: Array<{ id: string; root: string }>;
  sessionIds: string[];
}

interface LedgerFile {
  version: 1;
  batches: ImportBatchRecord[];
}

const LEDGER_DIR = "imports";
const LEDGER_FILE = "ledger.json";

function ledgerPath(configDir: string): string {
  return path.join(configDir, LEDGER_DIR, LEDGER_FILE);
}

function parse(text: string | undefined): LedgerFile {
  if (!text) return { version: 1, batches: [] };
  try {
    const raw = asRecord(JSON.parse(text));
    const batches = Array.isArray(raw?.batches) ? (raw.batches as ImportBatchRecord[]) : [];
    return { version: 1, batches: batches.filter((batch) => typeof batch?.batchId === "string") };
  } catch (error) {
    noteSuppressedError("import-ledger.parse", error, "probe");
    return { version: 1, batches: [] };
  }
}

export function readImportLedger(configDir: string): ImportBatchRecord[] {
  try {
    return parse(fs.readFileSync(ledgerPath(configDir), "utf8")).batches;
  } catch (error) {
    noteSuppressedError("import-ledger.read", error, "probe");
    return [];
  }
}

/** Insert or replace one batch record. */
export function putImportBatch(configDir: string, record: ImportBatchRecord): void {
  updateFileAtomic(ledgerPath(configDir), (current) => {
    const file = parse(current);
    const batches = file.batches.filter((batch) => batch.batchId !== record.batchId);
    return JSON.stringify({ ...file, batches: [...batches, record] });
  });
}

export function removeImportBatch(configDir: string, batchId: string): void {
  updateFileAtomic(ledgerPath(configDir), (current) => {
    if (current === undefined) return undefined;
    const file = parse(current);
    return JSON.stringify({
      ...file,
      batches: file.batches.filter((batch) => batch.batchId !== batchId)
    });
  });
}
