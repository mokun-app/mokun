/**
 * Persistence for one MCP server's OAuth state (`<configDir>/mcp-oauth/<id>.json`).
 *
 * With an OS secure store (`utils/os-secret-store.ts`) the secret part —
 * tokens, the registered client (may carry a DCR `client_secret`) and the
 * in-flight PKCE verifier — is sealed with AES-256-GCM under one data key that
 * lives only in the Keychain / Secret Service; the file keeps the sealed blob
 * plus non-secret metadata (discovery state, the registered loopback
 * redirect). Without a store the file stays the plaintext 0600 JSON it always
 * was.
 *
 * Migration of a plaintext file is crash-safe and idempotent: the key is
 * created (create-only) and read back first, the sealed document is verified
 * by decrypting it, and only then does tmp+rename replace the plaintext file.
 * A crash at any step leaves either the old plaintext file or the new sealed
 * one — never neither. The backup plane skips this directory entirely
 * (`backup/backup-include.ts` `isSecretBackupPath`).
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync } from "node:fs";
import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import type {
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens
} from "@modelcontextprotocol/client";

import type { OsSecretStore } from "../utils/os-secret-store.js";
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

/**
 * Everything the SDK's OAuth flow needs to survive a restart. Token/client
 * objects are stored verbatim so the SDK's `issuer` stamp (SEP-2352) round-trips.
 */
export interface PersistedOAuthState {
  clientInformation?: StoredOAuthClientInformation;
  tokens?: StoredOAuthTokens;
  codeVerifier?: string;
  discoveryState?: OAuthDiscoveryState;
  /** Loopback `redirectUrl` the client was registered against; a different port means re-register. */
  registeredRedirectUri?: string;
  /**
   * Never persisted: the file holds sealed secrets this process could not open
   * (key store denied or missing). Writes that carry no secret leave the file
   * alone, so a denied Keychain prompt never costs the stored sign-in.
   */
  secretsLocked?: boolean;
}

type SecretPart = Pick<PersistedOAuthState, "clientInformation" | "tokens" | "codeVerifier">;

interface SealedFile {
  version: 2;
  discoveryState?: OAuthDiscoveryState;
  registeredRedirectUri?: string;
  sealed: SealedBlob;
}

/** Secure-store account of the data key shared by every server's file. */
export const MCP_OAUTH_KEY_ACCOUNT = "mcp-oauth-data-key";

const FILE_SAFE_ID = /^[a-zA-Z0-9_-]+$/;
const sanitizedFileStem = (serverId: string): string => serverId.replace(/[^a-zA-Z0-9_-]/g, "_");

/**
 * A remote server's endpoint in comparable form: lowercase scheme and host, no
 * default port, no fragment, no trailing slash. Unparseable input is returned
 * trimmed, so a malformed URL still keys a state file of its own.
 */
export function canonicalMcpEndpoint(serverUrl: string): string {
  try {
    const url = new URL(serverUrl.trim());
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}${url.search}`;
  } catch (error) {
    noteSuppressedError("mcp-oauth-store.canonicalEndpoint", error, "probe");
    return serverUrl.trim();
  }
}

/** The name-keyed file every install had before state was bound to an endpoint. */
function nameKeyedPath(serverId: string, storageDir: string): string {
  if (FILE_SAFE_ID.test(serverId)) return path.join(storageDir, `${serverId}.json`);
  const hash = createHash("sha256").update(serverId).digest("hex").slice(0, 8);
  return path.join(storageDir, `${sanitizedFileStem(serverId)}-${hash}.json`);
}

/**
 * On-disk file for one server identity's cached OAuth client + tokens. State
 * belongs to name plus canonical endpoint: with `serverUrl` the file is
 * `<stem>.<hash of name and endpoint>.json` (a dot never occurs in a
 * name-keyed file name, so the two families cannot collide), and a server of
 * the same name at another URL never sees it. Without `serverUrl` this is the
 * name-keyed file, which only migration and `clearPersistedMcpOAuth` still
 * address. A name with characters outside the file-safe set keeps a sanitized
 * stem, so `a b` and `a.b` never share a file.
 */
export function mcpOAuthStoragePath(
  serverId: string,
  storageDir: string,
  serverUrl?: string
): string {
  if (serverUrl === undefined) return nameKeyedPath(serverId, storageDir);
  const hash = createHash("sha256")
    .update(`${serverId}\n${canonicalMcpEndpoint(serverUrl)}`)
    .digest("hex")
    .slice(0, 16);
  return path.join(storageDir, `${sanitizedFileStem(serverId)}.${hash}.json`);
}

/** The name an unsafe id's file had before the hash suffix; null for file-safe ids. */
function legacyMcpOAuthStoragePath(serverId: string, storageDir: string): string | null {
  return FILE_SAFE_ID.test(serverId)
    ? null
    : path.join(storageDir, `${sanitizedFileStem(serverId)}.json`);
}

/** Name-keyed files a server of this name may still own, newest layout first. */
export function nameKeyedCandidates(serverId: string, storageDir: string): string[] {
  const legacy = legacyMcpOAuthStoragePath(serverId, storageDir);
  return [nameKeyedPath(serverId, storageDir), ...(legacy ? [legacy] : [])];
}

function originOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    return new URL(value).origin;
  } catch (error) {
    noteSuppressedError("mcp-oauth-store.originOf", error, "probe");
    return null;
  }
}

/**
 * True only when the file's own discovery record names this endpoint's origin
 * (protected-resource identifier, the metadata URL found on it, or an
 * authorization server on that very origin, which then issued the tokens to
 * its own host). Tokens and
 * client registration carry just the authorization server's issuer, which a
 * server may name freely, so they prove nothing about who the state was
 * issued for; a file without a discovery record is unprovable.
 */
function nameKeyedFileBelongsTo(file: string, serverUrl: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    noteSuppressedError("mcp-oauth-store.nameKeyedFile", error, "probe");
    return false;
  }
  const discovery = isRecord(parsed) ? parsed.discoveryState : undefined;
  if (!isRecord(discovery)) return false;
  const resource = isRecord(discovery.resourceMetadata)
    ? discovery.resourceMetadata.resource
    : null;
  const wanted = originOf(serverUrl);
  return (
    wanted !== null &&
    [
      originOf(resource),
      originOf(discovery.resourceMetadataUrl),
      originOf(discovery.authorizationServerUrl)
    ].some((origin) => origin === wanted)
  );
}

/**
 * Move a name-keyed token file (either pre-identity layout) to the identity's
 * path so existing sign-ins survive. Only a file provably issued for this
 * endpoint moves; an unprovable one stays where it is, unread, and the server
 * signs in once more. The first identity to claim a file keeps it; renaming
 * (not copying) stops a sibling from also reading its tokens.
 */
export function adoptLegacyMcpOAuthFile(
  serverId: string,
  storageDir: string,
  serverUrl: string
): void {
  const current = mcpOAuthStoragePath(serverId, storageDir, serverUrl);
  if (existsSync(current)) return;
  for (const legacy of nameKeyedCandidates(serverId, storageDir)) {
    if (!existsSync(legacy)) continue;
    if (!nameKeyedFileBelongsTo(legacy, serverUrl)) {
      console.warn(
        `[mcp-oauth] ${path.basename(legacy)} does not record ${serverId}'s endpoint; signing in again instead of reusing it`
      );
      continue;
    }
    try {
      renameSync(legacy, current);
      return;
    } catch (error) {
      noteSuppressedError("mcp-oauth-store.adoptLegacy", error, "best-effort");
    }
  }
}

/**
 * Drop persisted OAuth client registration and tokens for a server identity
 * (`serverUrl` given) or for every file of that name (not given).
 * Delete-server must call this so a later re-add re-prompts consent.
 * Disable must not — silent reconnect is the point of a toggle.
 * A name-keyed file goes only when it belongs to the identity. Missing files
 * are a no-op (`false`). The shared data key stays: it seals other servers'
 * files and holds no credential by itself.
 */
export async function clearPersistedMcpOAuth(
  serverId: string,
  storageDir: string,
  serverUrl?: string
): Promise<boolean> {
  const named = nameKeyedCandidates(serverId, storageDir);
  const files =
    serverUrl === undefined
      ? named
      : [
          mcpOAuthStoragePath(serverId, storageDir, serverUrl),
          ...named.filter((file) => existsSync(file) && nameKeyedFileBelongsTo(file, serverUrl))
        ];
  let removed = false;
  for (const file of files) {
    try {
      await unlink(file);
      removed = true;
    } catch (err) {
      if (unknownErrorCode(err) !== "ENOENT") throw err;
    }
  }
  return removed;
}

function unseal(blob: SealedBlob, key: Buffer): SecretPart {
  const parsed = unsealJson(blob, key);
  return isRecord(parsed) ? (parsed as SecretPart) : {};
}

function isSealedFile(value: unknown): value is SealedFile {
  return isRecord(value) && value.version === 2 && isSealedBlob(value.sealed);
}

function secretPart(state: PersistedOAuthState): SecretPart {
  return {
    ...(state.clientInformation ? { clientInformation: state.clientInformation } : {}),
    ...(state.tokens ? { tokens: state.tokens } : {}),
    ...(state.codeVerifier ? { codeVerifier: state.codeVerifier } : {})
  };
}

export function hasSecrets(state: PersistedOAuthState): boolean {
  return Boolean(state.clientInformation || state.tokens || state.codeVerifier);
}

/** Seal + verify (decrypt the exact document about to be written). */
function sealedDocument(state: PersistedOAuthState, key: Buffer): string {
  const doc: SealedFile = {
    version: 2,
    ...(state.discoveryState ? { discoveryState: state.discoveryState } : {}),
    ...(state.registeredRedirectUri ? { registeredRedirectUri: state.registeredRedirectUri } : {}),
    sealed: sealJson(secretPart(state), key, MCP_OAUTH_KEY_ACCOUNT)
  };
  const text = JSON.stringify(doc, null, 2);
  const roundTrip: unknown = JSON.parse(text);
  if (!isSealedFile(roundTrip)) throw new Error("Sealed MCP OAuth document failed validation");
  const reopened = unseal(roundTrip.sealed, key);
  if (JSON.stringify(reopened) !== JSON.stringify(secretPart(state))) {
    throw new Error("Sealed MCP OAuth document failed read-back");
  }
  return text;
}

/**
 * Write one server's state. With a store, secrets are sealed; when the store
 * fails, the 0600 plaintext file is the fallback — losing a freshly rotated
 * refresh token would be worse than the at-rest exposure we had before.
 */
export async function writeMcpOAuthState(
  storagePath: string,
  held: PersistedOAuthState,
  store: OsSecretStore | null | undefined
): Promise<void> {
  if (held.secretsLocked && !hasSecrets(held)) return;
  const state: PersistedOAuthState = { ...held };
  delete state.secretsLocked;
  if (store && hasSecrets(state)) {
    try {
      const key = await ensureSealKey(store, MCP_OAUTH_KEY_ACCOUNT);
      await writeOwnerOnlyFileAtomic(storagePath, sealedDocument(state, key));
      return;
    } catch (error) {
      console.warn(
        `[mcp-oauth] secure store unavailable (${unknownErrorMessage(error)}); keeping ${path.basename(storagePath)} as owner-only plaintext`
      );
    }
  }
  await writeOwnerOnlyFileAtomic(storagePath, JSON.stringify(state, null, 2));
}

/**
 * Read one server's state. A sealed file whose key cannot be read yields only
 * its discovery metadata, marked `secretsLocked` (the file stays until a new
 * authorization replaces it). A plaintext file
 * with secrets is migrated into the store when one is available.
 */
export async function readMcpOAuthState(
  storagePath: string,
  store: OsSecretStore | null | undefined
): Promise<PersistedOAuthState> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(storagePath, "utf8"));
  } catch (error) {
    if (unknownErrorCode(error) !== "ENOENT") {
      console.warn(`[mcp-oauth] unreadable ${path.basename(storagePath)}:`, error);
    }
    return {};
  }
  if (isSealedFile(parsed)) {
    const plain = {
      ...(parsed.discoveryState ? { discoveryState: parsed.discoveryState } : {}),
      ...(parsed.registeredRedirectUri
        ? { registeredRedirectUri: parsed.registeredRedirectUri }
        : {})
    };
    if (!store) {
      console.warn(
        `[mcp-oauth] ${path.basename(storagePath)} is sealed but no secure store is available`
      );
      return { ...plain, secretsLocked: true };
    }
    try {
      const key = await readSealKey(store, MCP_OAUTH_KEY_ACCOUNT);
      if (!key) throw new Error("data key missing from the secure store");
      return { ...plain, ...unseal(parsed.sealed, key) };
    } catch (error) {
      console.warn(
        `[mcp-oauth] cannot open ${path.basename(storagePath)} (${unknownErrorMessage(error)}); sign-in needed; the file is kept`
      );
      return { ...plain, secretsLocked: true };
    }
  }
  if (!isRecord(parsed)) return {};
  const state = parsed as PersistedOAuthState;
  if (store && hasSecrets(state)) await migratePlaintext(storagePath, state, store);
  return state;
}

async function migratePlaintext(
  storagePath: string,
  state: PersistedOAuthState,
  store: OsSecretStore
): Promise<void> {
  try {
    const key = await ensureSealKey(store, MCP_OAUTH_KEY_ACCOUNT);
    await writeOwnerOnlyFileAtomic(storagePath, sealedDocument(state, key));
  } catch (error) {
    // The plaintext file is untouched; the next load retries.
    console.warn(
      `[mcp-oauth] migration of ${path.basename(storagePath)} deferred: ${unknownErrorMessage(error)}`
    );
  }
}
