/**
 * Chromium-family cookie stores (Chrome, Arc, Brave, Edge, Vivaldi, Chromium).
 *
 * Values are encrypted per OS:
 *  - macOS `v10`: AES-128-CBC, key = PBKDF2-SHA1(Keychain "<X> Safe Storage"
 *    password, "saltysalt", 1003). Reading the password makes macOS ask the
 *    user for their login password once ("Allow").
 *  - Linux `v10`: the same with the fixed password "peanuts", 1 round;
 *    `v11`: the Secret Service password of the browser, 1 round.
 *  - Windows `v10`: AES-256-GCM under the DPAPI-sealed key in `Local State`.
 *    `v20` (app-bound encryption) is only readable by the browser itself and
 *    counts as unreadable.
 * Store version ≥ 24 prefixes the plaintext with SHA-256(host) (32 bytes).
 */

import { createDecipheriv, pbkdf2Sync } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  findOnPath,
  runSecretCommand,
  windowsDpapiUnprotect,
  type SecretCommandResult
} from "../../../utils/os-secret-store.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import {
  integer,
  isUsableCookie,
  liveExpiry,
  ownPartitionKey,
  sameSiteOf,
  text,
  withCopiedDatabase
} from "./browser-cookie-store-file.js";
import {
  BrowserCookieImportError,
  type BrowserCookieRead,
  type BrowserCookieSource,
  type PaneCookie
} from "./browser-cookie-types.js";

/** Decryption keys of one profile; absent ones make their values unreadable. */
export interface ChromiumCookieKeys {
  cbcV10?: Buffer;
  cbcV11?: Buffer;
  gcmV10?: Buffer;
}

/** Microseconds between 1601-01-01 (Chromium's epoch) and 1970-01-01. */
const WINDOWS_EPOCH_OFFSET_SECONDS = 11_644_473_600; // @provenance external Chromium/Windows epoch (1601-01-01)
const CBC_IV = Buffer.alloc(16, " ");
const HOST_HASH_BYTES = 32; // @provenance external SHA-256 host hash Chromium prepends to the plaintext
/** The Keychain prompt waits for the user; stay under the IPC action deadline. */
const KEYCHAIN_PROMPT_TIMEOUT_MS = 90_000;
const MACOS_SECURITY = "/usr/bin/security";

export function deriveChromiumCbcKey(password: string, iterations: number): Buffer {
  return pbkdf2Sync(password, "saltysalt", iterations, 16, "sha1");
}

/** Plaintext of one `encrypted_value`, or null when no key opens it. */
export function decryptChromiumValue(
  encrypted: Buffer,
  keys: ChromiumCookieKeys,
  hostHashPrefix: boolean
): string | null {
  if (encrypted.length < 3) return null;
  const version = encrypted.subarray(0, 3).toString("latin1");
  const body = encrypted.subarray(3);
  let plain: Buffer;
  try {
    if (keys.gcmV10 && version === "v10") {
      if (body.length < 12 + 16) return null;
      const decipher = createDecipheriv("aes-256-gcm", keys.gcmV10, body.subarray(0, 12));
      decipher.setAuthTag(body.subarray(body.length - 16));
      plain = Buffer.concat([
        decipher.update(body.subarray(12, body.length - 16)),
        decipher.final()
      ]);
    } else {
      const key = version === "v10" ? keys.cbcV10 : version === "v11" ? keys.cbcV11 : undefined;
      if (!key) return null;
      const decipher = createDecipheriv("aes-128-cbc", key, CBC_IV);
      plain = Buffer.concat([decipher.update(body), decipher.final()]);
    }
  } catch (error) {
    noteSuppressedError("chromium-cookie-reader.decrypt", error, "probe");
    return null;
  }
  if (hostHashPrefix) {
    if (plain.length < HOST_HASH_BYTES) return null;
    plain = plain.subarray(HOST_HASH_BYTES);
  }
  return plain.toString("utf8");
}

export type ChromiumSecretRunner = (
  command: string,
  args: string[],
  stdin?: string,
  timeoutMs?: number
) => Promise<SecretCommandResult>;

export interface ChromiumKeyEnv {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  run?: ChromiumSecretRunner;
  fileExists?: (filePath: string) => boolean;
}

async function macosKeys(
  source: BrowserCookieSource,
  run: ChromiumSecretRunner
): Promise<ChromiumCookieKeys> {
  const service = source.safeStorage?.keychainService ?? "Chrome Safe Storage";
  const result = await run(
    MACOS_SECURITY,
    ["find-generic-password", "-w", "-s", service],
    undefined,
    KEYCHAIN_PROMPT_TIMEOUT_MS
  );
  const password = result.stdout.replace(/\n$/, "");
  if (result.code !== 0 || !password) {
    throw new BrowserCookieImportError(
      "keychain_denied",
      `macOS did not unlock "${service}". Choose Allow when macOS asks for your login password.`
    );
  }
  return { cbcV10: deriveChromiumCbcKey(password, 1003) };
}

async function linuxKeys(
  source: BrowserCookieSource,
  env: NodeJS.ProcessEnv,
  run: ChromiumSecretRunner,
  fileExists: (filePath: string) => boolean
): Promise<ChromiumCookieKeys> {
  const keys: ChromiumCookieKeys = { cbcV10: deriveChromiumCbcKey("peanuts", 1) };
  const secretTool = env.DBUS_SESSION_BUS_ADDRESS
    ? findOnPath("secret-tool", env.PATH, fileExists)
    : null;
  const application = source.safeStorage?.linuxApplication;
  if (secretTool && application) {
    try {
      const result = await run(secretTool, ["lookup", "application", application]);
      const password = result.stdout.replace(/\n$/, "");
      if (result.code === 0 && password) keys.cbcV11 = deriveChromiumCbcKey(password, 1);
    } catch (error) {
      noteSuppressedError("chromium-cookie-reader.secret-tool", error);
    }
  }
  return keys;
}

async function windowsKeys(source: BrowserCookieSource): Promise<ChromiumCookieKeys> {
  const userDataDir = source.userDataDir ?? path.dirname(path.dirname(source.cookiesPath));
  let encryptedKey: string | undefined;
  try {
    const state: unknown = JSON.parse(readFileSync(path.join(userDataDir, "Local State"), "utf8"));
    const osCrypt = isRecord(state) ? state.os_crypt : undefined;
    if (isRecord(osCrypt) && typeof osCrypt.encrypted_key === "string")
      encryptedKey = osCrypt.encrypted_key;
  } catch (error) {
    noteSuppressedError("chromium-cookie-reader.local-state", error);
  }
  const sealed = encryptedKey ? Buffer.from(encryptedKey, "base64") : null;
  if (!sealed || sealed.subarray(0, 5).toString("latin1") !== "DPAPI") {
    throw new BrowserCookieImportError(
      "unsupported",
      `${source.browserName} keeps no readable cookie key on this computer.`
    );
  }
  try {
    return { gcmV10: await windowsDpapiUnprotect(sealed.subarray(5)) };
  } catch (error) {
    throw new BrowserCookieImportError(
      "keychain_denied",
      `Windows did not unlock ${source.browserName}'s cookie key: ${unknownErrorMessage(error)}`
    );
  }
}

/** The OS step that unlocks a profile's cookie values (may show a system prompt). */
export async function resolveChromiumCookieKeys(
  source: BrowserCookieSource,
  input: ChromiumKeyEnv = {}
): Promise<ChromiumCookieKeys> {
  const platform = input.platform ?? process.platform;
  const run = input.run ?? runSecretCommand;
  if (platform === "darwin") return macosKeys(source, run);
  if (platform === "win32") return windowsKeys(source);
  return linuxKeys(source, input.env ?? process.env, run, input.fileExists ?? existsSync);
}

function sameSiteKind(value: number): "strict" | "lax" | "none" {
  if (value === 2) return "strict";
  if (value === 0) return "none";
  return "lax";
}

/** Rows of a copied `Cookies` database with the profile's keys. */
export function readChromiumCookieStore(
  source: BrowserCookieSource,
  keys: ChromiumCookieKeys,
  nowMs: number = Date.now()
): BrowserCookieRead {
  return withCopiedDatabase(source.cookiesPath, source.browserName, (db) => {
    const meta = db.prepare("SELECT value FROM meta WHERE key = 'version'");
    meta.setReadBigInts(true);
    const version = integer((meta.get() as Record<string, unknown> | undefined)?.value);
    const statement = db.prepare("SELECT * FROM cookies");
    statement.setReadBigInts(true);
    const cookies: PaneCookie[] = [];
    let unreadable = 0;
    for (const row of statement.all() as Array<Record<string, unknown>>) {
      // Partitioned (CHIPS) cookies belong to one embedding site; only a site's own is usable.
      const partition = text(row.top_frame_site_key);
      const partitionKey = partition ? ownPartitionKey(text(row.host_key), partition) : null;
      if (partition && !partitionKey) continue;
      let value = text(row.value);
      const encrypted = row.encrypted_value;
      if (!value && encrypted instanceof Uint8Array && encrypted.length > 0) {
        const plain = decryptChromiumValue(Buffer.from(encrypted), keys, version >= 24);
        if (plain === null) {
          unreadable += 1;
          continue;
        }
        value = plain;
      }
      const persistent = row.is_persistent === undefined ? true : integer(row.is_persistent) !== 0;
      const expiresUtc = integer(row.expires_utc);
      const expires = liveExpiry(
        persistent && expiresUtc > 0 ? expiresUtc / 1e6 - WINDOWS_EPOCH_OFFSET_SECONDS : -1,
        nowMs
      );
      if (expires === null) continue;
      const secure = integer(row.is_secure) !== 0;
      const cookie: PaneCookie = {
        name: text(row.name),
        value,
        domain: text(row.host_key),
        path: text(row.path) || "/",
        expires,
        httpOnly: integer(row.is_httponly) !== 0,
        secure,
        sameSite: sameSiteOf(sameSiteKind(integer(row.samesite)), secure),
        ...(partitionKey ? { partitionKey } : {})
      };
      if (isUsableCookie(cookie)) cookies.push(cookie);
    }
    return { cookies, unreadable };
  });
}
