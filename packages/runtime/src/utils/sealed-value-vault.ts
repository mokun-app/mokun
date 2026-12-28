/**
 * Named secret values in one file of the config dir: one AES-256-GCM blob
 * (`sealed-json.ts`) under a data key held by the injected `OsSecretStore`
 * (the OS store, or the local-key store the user consented to). Without a
 * store the values live in this process's memory only; nothing secret is ever
 * written in the clear.
 *
 * Several runtimes share the config dir: every write re-reads the file and
 * applies its change to what is there now; writes of one process run in turn.
 * The backup plane never carries such a file (`backup/backup-include.ts`).
 */

import { readFile, unlink } from "node:fs/promises";
import path from "node:path";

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

export type VaultPersistence = "sealed" | "memory";
type Values = Record<string, string>;

export interface SealedValueVault {
  get(ids: readonly string[]): Promise<Values>;
  /** Everything stored; empty when the file cannot be opened. */
  all(): Promise<Values>;
  putMany(values: Readonly<Values>): Promise<void>;
  delete(ids: readonly string[]): Promise<void>;
  persistence(): VaultPersistence;
  /** Kind of the store holding the data key; `null` in memory mode. */
  storeKind(): OsSecretStore["kind"] | null;
}

export interface SealedValueVaultOptions {
  file: string;
  /** Names the vault in the log. */
  label: string;
  /** Secure-store account of the vault's data key. */
  keyAccount: string;
  /** A function is asked per operation, so a consent given mid-run applies at the next one. */
  store: OsSecretStore | null | (() => OsSecretStore | null);
}

function stringValues(raw: unknown): Values {
  const out: Values = {};
  if (isRecord(raw)) {
    for (const [id, value] of Object.entries(raw)) if (typeof value === "string") out[id] = value;
  }
  return out;
}

type VaultPlace = Pick<SealedValueVaultOptions, "file" | "label" | "keyAccount">;

/**
 * What the file holds. `unopenable`: sealed under a key this machine does not
 * have. `storeUnavailable`: the store did not answer now (a locked keyring
 * whose prompt was dismissed or timed out); the file may be fine.
 */
type Disk = { values: Values; state: "ok" | "unopenable" | "storeUnavailable" };

async function readDisk(
  { file, label, keyAccount }: VaultPlace,
  store: OsSecretStore | null,
  warnStoreUnavailable: (error: unknown) => void
): Promise<Disk> {
  const name = path.basename(file);
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (unknownErrorCode(error) === "ENOENT") return { values: {}, state: "ok" };
    console.warn(`[${label}] unreadable ${name}: ${unknownErrorMessage(error)}`);
    return { values: {}, state: "unopenable" };
  }
  if (!isRecord(parsed) || !isSealedBlob(parsed.sealed)) {
    console.warn(`[${label}] ${name} is not a sealed document`);
    return { values: {}, state: "unopenable" };
  }
  let key: Buffer | null;
  try {
    key = store ? await readSealKey(store, keyAccount) : null;
  } catch (error) {
    warnStoreUnavailable(error);
    return { values: {}, state: "storeUnavailable" };
  }
  try {
    if (!key) throw new Error("data key missing from the secure store");
    return { values: stringValues(unsealJson(parsed.sealed, key)), state: "ok" };
  } catch (error) {
    console.warn(`[${label}] cannot open ${name}: ${unknownErrorMessage(error)}`);
    return { values: {}, state: "unopenable" };
  }
}

async function sealedDocument(
  values: Values,
  current: OsSecretStore,
  keyAccount: string
): Promise<string> {
  const key = await ensureSealKey(current, keyAccount);
  const sealed: SealedBlob = sealJson(values, key, keyAccount);
  const text = JSON.stringify({ version: 1, sealed }, null, 2);
  const reopened = unsealJson((JSON.parse(text) as { sealed: SealedBlob }).sealed, key);
  if (JSON.stringify(reopened) !== JSON.stringify(values)) {
    throw new Error("Sealed document failed read-back");
  }
  return text;
}

async function writeDisk(
  { file, keyAccount }: VaultPlace,
  values: Values,
  store: OsSecretStore | null
): Promise<void> {
  if (Object.keys(values).length === 0) {
    await unlink(file).catch((error: unknown) => {
      if (unknownErrorCode(error) !== "ENOENT") throw error;
    });
    return;
  }
  if (!store) throw new Error("No secure store to seal the values with");
  await writeOwnerOnlyFileAtomic(file, await sealedDocument(values, store, keyAccount));
}

export function createSealedValueVault(options: SealedValueVaultOptions): SealedValueVault {
  const { file, label } = options;
  const currentStore = (): OsSecretStore | null =>
    typeof options.store === "function" ? options.store() : options.store;
  const memory: Values = {};
  let warnedUnavailable = false;
  const warnStoreUnavailable = (error: unknown): void => {
    noteSuppressedError("sealed-value-vault.store", error, "best-effort");
    if (warnedUnavailable) return;
    warnedUnavailable = true;
    console.warn(
      `[${label}] could not reach the secure store (${unknownErrorMessage(error)}); values stay in memory for this session`
    );
  };
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const result = queue.then(run);
    queue = result.catch((error: unknown) => {
      noteSuppressedError("sealed-value-vault.queue", error, "best-effort");
    });
    return result;
  };

  async function modify(change: (values: Values) => void): Promise<void> {
    const store = currentStore();
    if (!store) return change(memory);
    const disk = await readDisk(options, store, warnStoreUnavailable);
    if (disk.state === "storeUnavailable") return change(memory);
    if (disk.state === "unopenable") {
      throw new Error(
        `${path.basename(file)} holds secrets this machine cannot open; remove the file to start over`
      );
    }
    // Values held in memory before the store became available move into it.
    Object.assign(disk.values, memory);
    change(disk.values);
    try {
      await writeDisk(options, disk.values, store);
    } catch (error) {
      warnStoreUnavailable(error);
      change(memory);
      return;
    }
    for (const id of Object.keys(memory)) delete memory[id];
  }

  async function stored(): Promise<Values> {
    const store = currentStore();
    if (!store) return memory;
    return { ...(await readDisk(options, store, warnStoreUnavailable)).values, ...memory };
  }

  return {
    persistence: () => (currentStore() ? "sealed" : "memory"),
    storeKind: () => currentStore()?.kind ?? null,
    get: async (ids) => {
      const values = await inTurn(stored);
      const out: Values = {};
      for (const id of ids) if (Object.hasOwn(values, id)) out[id] = values[id]!;
      return out;
    },
    all: () => inTurn(async () => ({ ...(await stored()) })),
    putMany: (incoming) =>
      inTurn(() =>
        modify((values) => {
          Object.assign(values, incoming);
        })
      ),
    delete: (ids) =>
      inTurn(() =>
        modify((values) => {
          for (const id of ids) delete values[id];
        })
      )
  };
}
