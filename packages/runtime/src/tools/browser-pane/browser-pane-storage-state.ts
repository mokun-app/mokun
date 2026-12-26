/**
 * The pane's full storage snapshot (cookies + origins), sealed beside its
 * cookie jar file. Whether it may be written or read is the jar's decision.
 */

import { readFile, rm } from "node:fs/promises";
import path from "node:path";

import type { OsSecretStore } from "../../utils/os-secret-store.js";
import {
  ensureSealKey,
  isSealedBlob,
  readSealKey,
  sealJson,
  unsealJson,
  writeOwnerOnlyFileAtomic,
  type SealedBlob
} from "../../utils/sealed-json.js";
import { noteSuppressedError, unknownErrorCode } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";

export const BROWSER_PANE_STORAGE_KEY_ACCOUNT = "browser-pane-storage-key";
/** Version of the cookie jar file and of the storage snapshot file. */
export const FILE_VERSION = 1;

interface StorageStateFile {
  version: typeof FILE_VERSION;
  sealed: SealedBlob;
}

/** The sealed storage snapshot lives beside its jar file. */
function storageStatePathOf(jarFilePath: string): string {
  return path.join(path.dirname(jarFilePath), "storage-state.json");
}

export async function writeStorageSnapshot(
  jarFilePath: string,
  store: OsSecretStore,
  state: unknown
): Promise<void> {
  try {
    const key = await ensureSealKey(store, BROWSER_PANE_STORAGE_KEY_ACCOUNT);
    const doc: StorageStateFile = {
      version: FILE_VERSION,
      sealed: sealJson(state, key, BROWSER_PANE_STORAGE_KEY_ACCOUNT)
    };
    await writeOwnerOnlyFileAtomic(storageStatePathOf(jarFilePath), JSON.stringify(doc));
  } catch (error) {
    noteSuppressedError("browser-pane-storage-state.storage-save", error, "best-effort");
  }
}

/** The snapshot as JSON, or none (no file, unreadable, or no data key). */
export async function readStorageSnapshot(
  jarFilePath: string,
  store: OsSecretStore
): Promise<string | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(storageStatePathOf(jarFilePath), "utf8"));
  } catch (error) {
    if (unknownErrorCode(error) !== "ENOENT") {
      noteSuppressedError("browser-pane-storage-state.storage-load", error, "probe");
    }
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== FILE_VERSION || !isSealedBlob(parsed.sealed)) {
    return null;
  }
  try {
    const key = await readSealKey(store, BROWSER_PANE_STORAGE_KEY_ACCOUNT);
    if (!key) return null;
    const state = unsealJson(parsed.sealed, key);
    return typeof state === "object" && state !== null ? JSON.stringify(state) : null;
  } catch (error) {
    noteSuppressedError("browser-pane-storage-state.storage-load", error, "probe");
    return null;
  }
}

export async function removeStorageSnapshot(jarFilePath: string): Promise<void> {
  try {
    await rm(storageStatePathOf(jarFilePath), { force: true });
  } catch (error) {
    noteSuppressedError("browser-pane-storage-state.storage-remove", error, "best-effort");
  }
}
