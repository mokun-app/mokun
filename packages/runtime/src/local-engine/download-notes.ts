/**
 * What is unfinished in a model folder, noted in the folder itself: downloads
 * go on after a restart, and on another computer when the folder is on a drive
 * that moved.
 */

import path from "node:path";

import { readVersionedStoreOutcomeSync, writeVersionedStoreSync } from "../utils/storage-kit.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import type { GgufFile } from "./gguf-files.js";
import { isHubRepo } from "./hub-library.js";

/** @provenance contract */
const SCHEMA_VERSION = 1;

export interface ModelDownload {
  /** The model's id once it is here. */
  id: string;
  repo: string;
  commit: string;
  /** Side files first: the model shows up when its last file has arrived. */
  files: GgufFile[];
  /** The files come only with the user's sign-in at the hub. */
  gated?: boolean;
}

export interface FolderNotes {
  downloads: ModelDownload[];
  /** Ids of those the user stopped: they wait for the user, the others go on by themselves. */
  paused?: string[];
  /** Hash of each file fetched, by its path in the folder: the same file is not fetched twice. */
  hashes: Record<string, string>;
}

function isModelDownload(value: unknown): value is ModelDownload {
  const { id, repo, commit, files, gated } = asRecord(value) ?? {};
  return (
    typeof id === "string" &&
    typeof repo === "string" &&
    isHubRepo(repo) &&
    typeof commit === "string" &&
    (gated === undefined || typeof gated === "boolean") &&
    Array.isArray(files) &&
    files.every((entry) => {
      const file = asRecord(entry);
      return typeof file?.path === "string" && typeof file.size === "number";
    })
  );
}

/** The folder may be on a drive that was elsewhere: its notes are checked like any outside data. */
const isFolderNotes = (value: unknown): value is FolderNotes => {
  const notes = asRecord(value);
  const hashes = asRecord(notes?.hashes);
  return (
    Array.isArray(notes?.downloads) &&
    notes.downloads.every(isModelDownload) &&
    (notes.paused === undefined ||
      (Array.isArray(notes.paused) && notes.paused.every((id) => typeof id === "string"))) &&
    hashes !== undefined &&
    Object.values(hashes).every((hash) => typeof hash === "string")
  );
};

const notesFileOf = (dir: string) => path.join(dir, ".mokun.json");

export function readNotes(dir: string): FolderNotes {
  const outcome = readVersionedStoreOutcomeSync<FolderNotes>(notesFileOf(dir), {
    schemaVersion: SCHEMA_VERSION,
    validate: isFolderNotes
  });
  return outcome.state === "ok" ? outcome.data : { downloads: [], hashes: {} };
}

/** Whether the folder has downloads that run or can be continued. */
export const hasDownloads = (dir: string): boolean => readNotes(dir).downloads.length > 0;

export function writeNotes(dir: string, notes: FolderNotes): void {
  try {
    writeVersionedStoreSync(notesFileOf(dir), SCHEMA_VERSION, notes, { validate: isFolderNotes });
  } catch (error) {
    noteSuppressedError("model-downloads.notes", error, "best-effort");
  }
}
