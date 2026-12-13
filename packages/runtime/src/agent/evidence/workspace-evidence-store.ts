import path from "node:path";
import { readVersionedStore, writeVersionedStore } from "../../utils/storage-kit.js";
import { EvidenceLedger } from "./evidence-ledger.js";
import type { EvidenceRecord } from "./types.js";

const SCHEMA_VERSION = 2;
const MAX_RECORDS = 500; // @provenance cap

/** Small durable adapter: evidence can survive a restart but remains hash-gated. */
export class WorkspaceEvidenceStore {
  private readonly filePath: string;

  constructor(workspaceRoot: string) {
    this.filePath = path.join(workspaceRoot, ".mokun", "evidence-ledger.json");
  }

  async loadInto(ledger: EvidenceLedger): Promise<void> {
    const records = await readVersionedStore<EvidenceRecord[]>(this.filePath, {
      schemaVersion: SCHEMA_VERSION,
      validate: isEvidenceRecordArray,
      // v1 inlined `records` next to schemaVersion instead of under `data`.
      migrate: migrateEvidence
    });
    if (records) ledger.hydrate(records.filter(isEvidenceRecord).slice(-MAX_RECORDS));
  }

  /**
   * Merge, never replace: concurrent chats in one checkout each flush their own
   * ledger, and a whole-file write would drop the records the other one added
   * since this ledger loaded. Records are immutable and keyed by id; flushes
   * of one file are serialized in-process so the read-merge-write is atomic.
   */
  async save(ledger: EvidenceLedger): Promise<void> {
    const previous = saveChains.get(this.filePath) ?? Promise.resolve();
    const run = previous.then(
      () => this.mergeAndWrite(ledger),
      () => this.mergeAndWrite(ledger)
    );
    saveChains.set(this.filePath, run);
    try {
      await run;
    } finally {
      if (saveChains.get(this.filePath) === run) saveChains.delete(this.filePath);
    }
  }

  private async mergeAndWrite(ledger: EvidenceLedger): Promise<void> {
    const onDisk = await readVersionedStore<EvidenceRecord[]>(this.filePath, {
      schemaVersion: SCHEMA_VERSION,
      validate: isEvidenceRecordArray,
      migrate: migrateEvidence
    });
    const byId = new Map<string, EvidenceRecord>();
    for (const record of (onDisk ?? []).filter(isEvidenceRecord)) byId.set(record.id, record);
    for (const record of ledger.all()) byId.set(record.id, record);
    const merged = [...byId.values()].sort((a, b) => a.at - b.at).slice(-MAX_RECORDS);
    await writeVersionedStore(this.filePath, SCHEMA_VERSION, merged, {
      validate: isEvidenceRecordArray,
      migrate: migrateEvidence
    });
  }
}

/** In-process serialization of flushes per evidence file. */
const saveChains = new Map<string, Promise<void>>();

function isEvidenceRecordArray(value: unknown): value is EvidenceRecord[] {
  return Array.isArray(value) && value.every(isEvidenceRecord);
}

function isEvidenceRecord(value: unknown): value is EvidenceRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<EvidenceRecord>;
  return (
    typeof record.id === "string" &&
    typeof record.checkId === "string" &&
    typeof record.checkVersion === "string" &&
    Array.isArray(record.subject) &&
    (record.outcome === "pass" ||
      record.outcome === "fail" ||
      record.outcome === "partial" ||
      record.outcome === "skip" ||
      record.outcome === "unknown") &&
    typeof record.summary === "string" &&
    typeof record.at === "number" &&
    Boolean(
      record.identity &&
      typeof record.identity === "object" &&
      typeof record.identity.epoch === "string" &&
      typeof record.identity.checkArgsHash === "string" &&
      record.identity.subjectHashes &&
      typeof record.identity.subjectHashes === "object"
    )
  );
}

function migrateEvidence(payload: Record<string, unknown>): EvidenceRecord[] | null {
  return Array.isArray(payload.records) ? payload.records.filter(isEvidenceRecord) : null;
}
