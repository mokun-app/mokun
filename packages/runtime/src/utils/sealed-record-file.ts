/**
 * One small secret record on disk, such as a sign-in: sealed under a data key
 * in the OS secure store like the other bulk secrets (`sealed-json.ts`).
 * Without a store nothing is written and the record stays in memory.
 */

import { readFile, unlink } from "node:fs/promises";

import type { OsSecretStore } from "./os-secret-store.js";
import {
  ensureSealKey,
  isSealedBlob,
  readSealKey,
  sealJson,
  unsealJson,
  writeOwnerOnlyFileAtomic,
  type SealedBlob
} from "./sealed-json.js";
import { noteSuppressedError, unknownErrorCode, unknownErrorMessage } from "./unknown-error.js";
import { isRecord } from "./unknown-record.js";

interface SealedFile {
  version: 1;
  sealed: SealedBlob;
}

export interface SealedRecordOptions<T> {
  file: string;
  /** Names the record in the log. */
  label: string;
  /** The data key's account in the secure store. */
  keyAccount: string;
  /** Asked for each time: the user may allow a local key while the app runs. */
  secretStore: () => OsSecretStore | null | undefined;
  parse: (value: unknown) => T | undefined;
}

function isSealedFile(value: unknown): value is SealedFile {
  return isRecord(value) && value.version === 1 && isSealedBlob(value.sealed);
}

export class SealedRecordFile<T> {
  constructor(private readonly options: SealedRecordOptions<T>) {}

  /** Whether a record outlives this process. */
  canKeep(): boolean {
    return Boolean(this.options.secretStore());
  }

  async read(): Promise<T | undefined> {
    const { file, label, keyAccount, parse } = this.options;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      if (unknownErrorCode(error) !== "ENOENT") {
        noteSuppressedError("sealed-record-file.read", error, "probe");
      }
      return undefined;
    }
    if (!isSealedFile(parsed)) return parse(parsed);
    const secretStore = this.options.secretStore();
    if (!secretStore) return undefined;
    try {
      const key = await readSealKey(secretStore, keyAccount);
      if (!key) throw new Error("data key missing from the secure store");
      return parse(unsealJson(parsed.sealed, key));
    } catch (error) {
      console.warn(
        `[${label}] cannot open the stored sign-in (${unknownErrorMessage(error)}); sign in again`
      );
      return undefined;
    }
  }

  async write(record: T): Promise<void> {
    const { file, label, keyAccount } = this.options;
    const secretStore = this.options.secretStore();
    if (!secretStore) return;
    try {
      const key = await ensureSealKey(secretStore, keyAccount);
      const doc: SealedFile = { version: 1, sealed: sealJson(record, key, keyAccount) };
      await writeOwnerOnlyFileAtomic(file, JSON.stringify(doc, null, 2));
    } catch (error) {
      console.warn(
        `[${label}] secure store unavailable (${unknownErrorMessage(error)}); the sign-in stays in memory`
      );
    }
  }

  async remove(): Promise<void> {
    try {
      await unlink(this.options.file);
    } catch (error) {
      if (unknownErrorCode(error) !== "ENOENT") throw error;
    }
  }
}
