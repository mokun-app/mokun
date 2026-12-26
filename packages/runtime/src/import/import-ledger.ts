/**
 * The ledger of imports: for every batch exactly what it created, so an undo
 * removes that and nothing else. A small JSON file in Mokun's config dir,
 * written after each phase of a commit so an interrupted one can still be undone.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { walkFiles } from "../chat/chat-file-walk.js";
import { CHAT_PROJECT_MANIFEST, CHATS_DIR } from "../workspace/chat-session-layout.js";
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
  projects: ImportedProjectRecord[];
  sessionIds: string[];
}

export interface ImportedProjectRecord {
  id: string;
  root: string;
  /** A digest per file the project held once created (`projectFileDigests`). */
  files?: Record<string, string>;
  /** Without `files`: the time (ms) by which the import had written this project (`boundProjectWrites`). */
  writtenBy?: number;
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

/** `walkFiles` skip for the folders of the chats in `chatIds`. */
function isChatFolderOf(chatIds: ReadonlySet<string>): (ref: string) => boolean {
  return (ref) => ref.startsWith(`/${CHATS_DIR}/`) && chatIds.has(ref.split("/")[2] ?? "");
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
  walkFiles(root, "", (file, ref) => add(file, ref.slice(1)), isChatFolderOf(chatIds));
  return digests;
}

/** A manifest time (seconds) in ms; undefined when the manifest or the field is missing. */
function manifestTime(root: string, field: "createdAt" | "updatedAt"): number | undefined {
  try {
    const raw = fs.readFileSync(path.join(root, CHAT_PROJECT_MANIFEST), "utf8");
    const seconds = asRecord(JSON.parse(raw))?.[field];
    return typeof seconds === "number" ? Math.floor(seconds * 1000) : undefined;
  } catch (error) {
    noteSuppressedError("import-ledger.manifestTime", error, "probe");
    return undefined;
  }
}

/**
 * For projects without digests: a commit creates a batch's projects one after
 * the other, so each was fully written when a later one of the batch was
 * created. The last one has no such bound. Read before any project is deleted.
 */
export function boundProjectWrites(
  projects: readonly ImportedProjectRecord[]
): ImportedProjectRecord[] {
  return projects.map((project, index) => {
    if (project.files || project.writtenBy !== undefined) return project;
    for (const later of projects.slice(index + 1)) {
      const writtenBy = manifestTime(later.root, "createdAt");
      if (writtenBy !== undefined) return { ...project, writtenBy };
    }
    return project;
  });
}

/**
 * The change time, not the modification time: copying or moving a file into the
 * project keeps its old modification time.
 */
function changedSince(project: ImportedProjectRecord, chatIds: ReadonlySet<string>): boolean {
  const { root, writtenBy } = project;
  let changed = writtenBy !== undefined && (manifestTime(root, "updatedAt") ?? 0) > writtenBy;
  walkFiles(
    root,
    "",
    (_file, _ref, stat) => {
      changed ||= writtenBy === undefined || Math.floor(stat.ctimeMs) > writtenBy;
    },
    isChatFolderOf(chatIds)
  );
  return changed;
}

/** Whether a project holds a file that is new or changed since the import. */
export function projectHasOtherFiles(
  project: ImportedProjectRecord,
  chatIds: ReadonlySet<string>
): boolean {
  const { files } = project;
  if (!files) return changedSince(project, chatIds);
  return Object.entries(projectFileDigests(project.root, chatIds)).some(
    ([ref, digest]) => !digest || files[ref] !== digest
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
