/**
 * Values behind the `${secret:<id>}` references of `mcp.json`
 * (`mcp-secret-refs.ts`), in `<configDir>/mcp-secrets.json`: one AES-256-GCM
 * blob (`utils/sealed-json.ts`) under the data key `mcp-secrets-data-key`,
 * held by the injected `OsSecretStore` (the OS store, or the local-key store
 * the user consented to). Without a store the values live in this process's
 * memory only; nothing secret is ever written in the clear.
 *
 * Several runtimes share the config dir: every write re-reads the file and
 * applies its change to what is there now; writes of one process run in turn.
 * The backup plane never carries the file (`backup/backup-include.ts`).
 */

import { readFile, unlink } from "node:fs/promises";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

import {
  hasMcpPlaceholders,
  mcpSecretRefIds,
  resolveMcpServerSecrets,
  type McpSecretBearing
} from "./mcp-secret-refs.js";
import { sharedSealingStore, type OsSecretStore } from "../utils/os-secret-store.js";
import {
  ensureSealKey,
  isSealedBlob,
  readSealKey,
  sealJson,
  unsealJson,
  writeOwnerOnlyFileAtomic,
  type SealedBlob
} from "../utils/sealed-json.js";
import {
  noteSuppressedError,
  unknownErrorCode,
  unknownErrorMessage
} from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";

export const MCP_SECRETS_FILE = "mcp-secrets.json";
/** Secure-store account of the vault's data key. */
export const MCP_SECRETS_KEY_ACCOUNT = "mcp-secrets-data-key";

export type McpSecretPersistence = "sealed" | "memory";
type Values = Record<string, string>;

export interface McpSecretVault {
  get(ids: readonly string[]): Promise<Values>;
  putMany(values: Readonly<Values>): Promise<void>;
  delete(ids: readonly string[]): Promise<void>;
  persistence(): McpSecretPersistence;
  /** Kind of the store holding the data key; `null` in memory mode. */
  storeKind(): OsSecretStore["kind"] | null;
}

export interface McpSecretVaultOptions {
  configDir: string;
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

/**
 * What the file holds. `unopenable`: sealed under a key this machine does not
 * have. `storeUnavailable`: the store did not answer now (a locked keyring
 * whose prompt was dismissed or timed out); the file may be fine.
 */
type Disk = { values: Values; state: "ok" | "unopenable" | "storeUnavailable" };

async function readDisk(
  file: string,
  store: OsSecretStore | null,
  warnStoreUnavailable: (error: unknown) => void
): Promise<Disk> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (unknownErrorCode(error) === "ENOENT") return { values: {}, state: "ok" };
    console.warn(`[mcp-secrets] unreadable ${MCP_SECRETS_FILE}: ${unknownErrorMessage(error)}`);
    return { values: {}, state: "unopenable" };
  }
  if (!isRecord(parsed) || !isSealedBlob(parsed.sealed)) {
    console.warn(`[mcp-secrets] ${MCP_SECRETS_FILE} is not a sealed document`);
    return { values: {}, state: "unopenable" };
  }
  let key: Buffer | null;
  try {
    key = store ? await readSealKey(store, MCP_SECRETS_KEY_ACCOUNT) : null;
  } catch (error) {
    warnStoreUnavailable(error);
    return { values: {}, state: "storeUnavailable" };
  }
  try {
    if (!key) throw new Error("data key missing from the secure store");
    return { values: stringValues(unsealJson(parsed.sealed, key)), state: "ok" };
  } catch (error) {
    console.warn(`[mcp-secrets] cannot open ${MCP_SECRETS_FILE}: ${unknownErrorMessage(error)}`);
    return { values: {}, state: "unopenable" };
  }
}

async function sealedDocument(values: Values, current: OsSecretStore): Promise<string> {
  const key = await ensureSealKey(current, MCP_SECRETS_KEY_ACCOUNT);
  const sealed: SealedBlob = sealJson(values, key, MCP_SECRETS_KEY_ACCOUNT);
  const text = JSON.stringify({ version: 1, sealed }, null, 2);
  const reopened = unsealJson((JSON.parse(text) as { sealed: SealedBlob }).sealed, key);
  if (JSON.stringify(reopened) !== JSON.stringify(values)) {
    throw new Error("Sealed MCP secret document failed read-back");
  }
  return text;
}

async function writeDisk(file: string, values: Values, store: OsSecretStore | null): Promise<void> {
  if (Object.keys(values).length === 0) {
    await unlink(file).catch((error: unknown) => {
      if (unknownErrorCode(error) !== "ENOENT") throw error;
    });
    return;
  }
  if (!store) throw new Error("No secure store to seal MCP secrets with");
  await writeOwnerOnlyFileAtomic(file, await sealedDocument(values, store));
}

export function createMcpSecretVault(options: McpSecretVaultOptions): McpSecretVault {
  const file = path.join(options.configDir, MCP_SECRETS_FILE);
  const currentStore = (): OsSecretStore | null =>
    typeof options.store === "function" ? options.store() : options.store;
  const memory: Values = {};
  let warnedUnavailable = false;
  const warnStoreUnavailable = (error: unknown): void => {
    noteSuppressedError("mcp-secret-vault.store", error, "best-effort");
    if (warnedUnavailable) return;
    warnedUnavailable = true;
    console.warn(
      `[mcp-secrets] could not reach the secure store (${unknownErrorMessage(error)}); values stay in memory for this session`
    );
  };
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const result = queue.then(run);
    queue = result.catch((error: unknown) => {
      noteSuppressedError("mcp-secret-vault.queue", error, "best-effort");
    });
    return result;
  };

  async function modify(change: (values: Values) => void): Promise<void> {
    const store = currentStore();
    if (!store) return change(memory);
    const disk = await readDisk(file, store, warnStoreUnavailable);
    if (disk.state === "storeUnavailable") return change(memory);
    if (disk.state === "unopenable") {
      throw new Error(
        `${MCP_SECRETS_FILE} holds secrets this machine cannot open; remove the file to start over`
      );
    }
    // Values held in memory before the store became available move into it.
    Object.assign(disk.values, memory);
    change(disk.values);
    try {
      await writeDisk(file, disk.values, store);
    } catch (error) {
      warnStoreUnavailable(error);
      change(memory);
      return;
    }
    for (const id of Object.keys(memory)) delete memory[id];
  }

  return {
    persistence: () => (currentStore() ? "sealed" : "memory"),
    storeKind: () => currentStore()?.kind ?? null,
    get: (ids) =>
      inTurn(async () => {
        const store = currentStore();
        const values = store
          ? { ...(await readDisk(file, store, warnStoreUnavailable)).values, ...memory }
          : memory;
        const out: Values = {};
        for (const id of ids) if (Object.hasOwn(values, id)) out[id] = values[id]!;
        return out;
      }),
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

let shared: McpSecretVault | undefined;

/** The process's vault: this machine's config dir and OS store. */
export function sharedMcpSecretVault(): McpSecretVault {
  shared ??= createMcpSecretVault({
    configDir: getGlobalConfigDirFromEnv(),
    store: () => sharedSealingStore(getGlobalConfigDirFromEnv())
  });
  return shared;
}

/** Reads stored values by id; the default is the shared vault, tests inject their own. */
export type McpSecretLookup = (ids: string[]) => Promise<Record<string, string>>;

/**
 * The entry with its placeholders expanded, for the moment a server starts or
 * is probed. An entry without a placeholder is returned as is and never
 * touches the vault (no Keychain prompt); `${env:…}` alone does not either.
 */
export async function expandMcpLaunchSecrets<T extends McpSecretBearing>(
  server: T,
  lookup?: McpSecretLookup
): Promise<T> {
  if (!hasMcpPlaceholders(server)) return server;
  const ids = mcpSecretRefIds(server);
  const stored =
    ids.length === 0 ? {} : await (lookup ?? ((wanted) => sharedMcpSecretVault().get(wanted)))(ids);
  return resolveMcpServerSecrets(server, stored);
}
