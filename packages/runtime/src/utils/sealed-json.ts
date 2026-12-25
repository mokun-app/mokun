/**
 * Bulk secrets the runtime keeps on disk, sealed with AES-256-GCM under a data
 * key that lives only in the OS secure store (`os-secret-store.ts`, which
 * holds SHORT values only). One owner for every such file: MCP OAuth state
 * (`provider/oauth/mcp-oauth-store.ts`) and the browser pane's cookie jar
 * (`tools/browser-pane/browser-pane-cookie-jar.ts`), each under its own key
 * account.
 */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import type { OsSecretStore } from "./os-secret-store.js";
import { writeFileAtomicAsync } from "./atomic-write.js";
import { noteSuppressedError } from "./unknown-error.js";
import { isRecord } from "./unknown-record.js";

export interface SealedBlob {
  alg: "aes-256-gcm";
  keyAccount: string;
  iv: string;
  tag: string;
  data: string;
}

const KEY_BYTES = 32; // @provenance external AES-256-GCM key size

/** Per store, per key account: one read (or one mint) per process. */
const keyCache = new WeakMap<OsSecretStore, Map<string, Promise<Buffer>>>();

function cacheFor(store: OsSecretStore): Map<string, Promise<Buffer>> {
  let accounts = keyCache.get(store);
  if (!accounts) {
    accounts = new Map();
    keyCache.set(store, accounts);
  }
  return accounts;
}

function decodeKey(hex: string | undefined): Buffer | null {
  if (!hex || !/^[0-9a-f]{64}$/i.test(hex)) return null;
  return Buffer.from(hex, "hex");
}

/** The data key of `account`, or null when the store holds none. */
export async function readSealKey(store: OsSecretStore, account: string): Promise<Buffer | null> {
  const cached = cacheFor(store).get(account);
  if (cached) return cached;
  const key = decodeKey(await store.get(account));
  if (key) cacheFor(store).set(account, Promise.resolve(key));
  return key;
}

/**
 * Get-or-create the data key. Create-only + read-back: when two runtimes mint
 * the first key at once, both end up using whichever value the store kept.
 */
export async function ensureSealKey(store: OsSecretStore, account: string): Promise<Buffer> {
  const accounts = cacheFor(store);
  const cached = accounts.get(account);
  if (cached) return cached;
  const pending = (async () => {
    const existing = decodeKey(await store.get(account));
    if (existing) return existing;
    await store.add(account, randomBytes(KEY_BYTES).toString("hex"));
    const stored = decodeKey(await store.get(account));
    if (!stored) throw new Error(`Secure store did not return the ${account} key after writing it`);
    return stored;
  })();
  accounts.set(account, pending);
  pending.catch((error: unknown) => {
    noteSuppressedError("sealed-json.ensureSealKey", error, "probe");
    return accounts.delete(account);
  });
  return pending;
}

export function sealJson(value: unknown, key: Buffer, keyAccount: string): SealedBlob {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return {
    alg: "aes-256-gcm",
    keyAccount,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64")
  };
}

/** Throws when the blob was not sealed under `key` (GCM authentication). */
export function unsealJson(blob: SealedBlob, key: Buffer): unknown {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(blob.iv, "base64"));
  decipher.setAuthTag(Buffer.from(blob.tag, "base64"));
  const text = Buffer.concat([
    decipher.update(Buffer.from(blob.data, "base64")),
    decipher.final()
  ]).toString("utf8");
  return JSON.parse(text) as unknown;
}

export function isSealedBlob(value: unknown): value is SealedBlob {
  return (
    isRecord(value) &&
    value.alg === "aes-256-gcm" &&
    typeof value.iv === "string" &&
    typeof value.tag === "string" &&
    typeof value.data === "string"
  );
}

/** Owner-only and atomic (tmp + rename): a crash never leaves a half-written file. */
export async function writeOwnerOnlyFileAtomic(filePath: string, text: string): Promise<void> {
  await writeFileAtomicAsync(filePath, text, { mode: 0o600 });
}
