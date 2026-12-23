/**
 * The ledger of imports: for every batch exactly what it created, so an undo
 * removes that and nothing else. A small JSON file in Mokun's config dir,
 * written after each phase of a commit so an interrupted one can still be undone.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { walkFiles } from "../chat/chat-file-walk.js";
import { CHAT_PROJECT_MANIFEST, CHATS_DIR } from "../chat/chat-session-layout.js";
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
  /** `files`: a digest per file the project held once created (`projectFileDigests`). */
  projects: Array<{ id: string; root: string; files?: Record<string, string> }>;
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

/** The manifest as far as the user's edits go: the write stamp alone changes nothing. */
function manifestText(raw: string): string {
  const manifest = asRecord(JSON.parse(raw));
  if (!manifest) return raw;
  const { updatedAt: _stamp, ...content } = manifest;
  return JSON.stringify(content);
}

/** Undefined when the file cannot be read: it then matches nothing. */
function fileDigest(file: string, isManifest: boolean): string | undefined {
  try {
    const content = isManifest
      ? manifestText(fs.readFileSync(file, "utf8"))
      : fs.readFileSync(file);
    return createHash("sha256").update(content).digest("hex");
  } catch (error) {
    noteSuppressedError("import-ledger.fileDigest", error, "probe");
    return undefined;
  }
}

/** A digest per file of a project (manifest included), leaving out the folders of `chatIds`. */
export function projectFileDigests(
  root: string,
  chatIds: ReadonlySet<string> = new Set()
): Record<string, string> {
  const digests: Record<string, string> = {};
  const add = (file: string, ref: string): void => {
    digests[ref] = fileDigest(file, ref === CHAT_PROJECT_MANIFEST) ?? "";
  };
  const manifest = path.join(root, CHAT_PROJECT_MANIFEST);
  if (fs.existsSync(manifest)) add(manifest, CHAT_PROJECT_MANIFEST);
  walkFiles(
    root,
    "",
    (file, ref) => add(file, ref.slice(1)),
    (ref) => ref.startsWith(`/${CHATS_DIR}/`) && chatIds.has(ref.split("/")[2] ?? "")
  );
  return digests;
}

/**
 * Whether a project holds a file that is new or changed since it was created.
 * Without recorded digests every file but the manifest counts as one.
 */
export function projectHasOtherFiles(
  project: ImportBatchRecord["projects"][number],
  chatIds: ReadonlySet<string>
): boolean {
  const { files } = project;
  return Object.entries(projectFileDigests(project.root, chatIds)).some(([ref, digest]) =>
    files ? !digest || files[ref] !== digest : ref !== CHAT_PROJECT_MANIFEST
  );
}

/** Insert or replace one batch record; a replaced one keeps its place. */
export function putImportBatch(configDir: string, record: ImportBatchRecord): void {
  updateFileAtomic(ledgerPath(configDir), (current) => {
    const file = parse(current);
    const known = file.batches.some((batch) => batch.batchId === record.batchId);
    const batches = known
      ? file.batches.map((batch) => (batch.batchId === record.batchId ? record : batch))
      : [...file.batches, record];
    return JSON.stringify({ ...file, batches });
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
