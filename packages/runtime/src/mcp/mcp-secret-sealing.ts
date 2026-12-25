import { isRecord } from "../utils/unknown-record.js";
import { mcpSecretRefIds, sealMcpServerSecrets } from "./mcp-secret-refs.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { parsePastedMcpText } from "./mcp-paste-text.js";
import { sharedMcpSecretVault, type McpSecretVault } from "./mcp-secret-vault.js";

type Vault = Pick<McpSecretVault, "putMany" | "get" | "delete">;

export interface SealForWriteOptions {
  vault?: Vault;
  /** Values (`.mcpb` fields marked sensitive) replaced wherever they occur, embedded too. */
  sensitiveValues?: readonly string[];
  /** The stored entry an edit replaces: a credential re-entered under a key that holds a reference keeps that reference. */
  existing?: { env?: Record<string, string>; headers?: Record<string, string> } | undefined;
}
type RawServer = Record<string, unknown>;

/** The entries of a pasted document in whichever shape the normalizer reads, by name. */
function rawEntries(doc: unknown): Array<[string, RawServer]> {
  if (Array.isArray(doc)) {
    return doc
      .filter(isRecord)
      .map((entry) => [typeof entry.name === "string" ? entry.name : "unnamed", entry]);
  }
  if (!isRecord(doc)) return [];
  for (const key of ["mcpServers", "servers"] as const) {
    const group = doc[key];
    if (isRecord(group)) {
      return Object.entries(group).filter((pair): pair is [string, RawServer] => isRecord(pair[1]));
    }
    if (Array.isArray(group)) return rawEntries(group);
  }
  return [[typeof doc.name === "string" ? doc.name : "mcp-server", doc]];
}

function stringRecord(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) if (typeof entry === "string") out[key] = entry;
  return out;
}

/** `apiKey` / `bearerToken` become the Authorization header the normalizer would make of them. */
function foldTokenFields(entry: RawServer): void {
  for (const key of ["apiKey", "bearerToken"] as const) {
    const token = entry[key];
    if (typeof token !== "string" || !token) continue;
    entry.headers = { ...(stringRecord(entry.headers) ?? {}), Authorization: `Bearer ${token}` };
    delete entry[key];
  }
}

const WHOLE_REF = /^\$\{secret:([A-Za-z0-9._-]{1,128})\}$/;

/** A fresh reference over a key that held one takes the old id back, so the file text does not change. */
function reuseStoredIds(
  sealed: { env?: Record<string, string>; headers?: Record<string, string> },
  existing: SealForWriteOptions["existing"],
  secrets: Record<string, string>
): void {
  const unused = new Set(Object.keys(secrets));
  const values = { ...secrets };
  for (const label of ["env", "headers"] as const) {
    const record = sealed[label];
    for (const key of Object.keys(record ?? {})) {
      const fresh = WHOLE_REF.exec(record![key]!)?.[1];
      const old = WHOLE_REF.exec(existing?.[label]?.[key] ?? "")?.[1];
      if (!fresh || !old || fresh === old || !(fresh in values)) continue;
      secrets[old] = values[fresh]!;
      record![key] = existing![label]![key]!;
    }
  }
  for (const id of unused) {
    const used = [sealed.env, sealed.headers].some((r) =>
      Object.values(r ?? {}).some((text) => text.includes(`\${secret:${id}}`))
    );
    if (!used) delete secrets[id];
  }
}

function sealRawEntry(
  name: string,
  entry: RawServer,
  secrets: Record<string, string>,
  options: SealForWriteOptions
): void {
  foldTokenFields(entry);
  const env = stringRecord(entry.env);
  const headers = stringRecord(entry.headers);
  const args = Array.isArray(entry.args)
    ? entry.args.filter((arg): arg is string => typeof arg === "string")
    : undefined;
  if (!env && !headers && !args) return;
  const sealed = sealMcpServerSecrets(
    {
      name,
      ...(env ? { env } : {}),
      ...(headers ? { headers } : {}),
      ...(args ? { args } : {})
    },
    options.sensitiveValues ? { sensitiveValues: options.sensitiveValues } : {}
  );
  const local: Record<string, string> = {};
  Object.assign(local, sealed.secrets);
  if (options.existing) reuseStoredIds(sealed.server, options.existing, local);
  if (sealed.server.env) entry.env = sealed.server.env;
  if (sealed.server.headers) entry.headers = sealed.server.headers;
  if (args && sealed.server.args) entry.args = sealed.server.args;
  Object.assign(secrets, local);
}

/** The pasted text with credentials as references, and the values those references need. */
function sealedText(
  serverJson: string,
  options: SealForWriteOptions
): { text: string; secrets: Record<string, string> } {
  let doc: unknown;
  try {
    doc = JSON.parse(serverJson);
  } catch (error) {
    noteSuppressedError("mcp-secret-sealing.parse", error, "probe");
    doc = undefined;
  }
  const secrets: Record<string, string> = {};
  let text: string;
  if (doc !== undefined) {
    for (const [name, entry] of rawEntries(doc)) sealRawEntry(name, entry, secrets, options);
    text = JSON.stringify(doc);
  } else {
    const servers = parsePastedMcpText(serverJson, true);
    if (!servers) return { text: serverJson, secrets };
    const entries: Record<string, RawServer> = {};
    for (const server of servers) {
      const { name, ...rest } = server;
      entries[name] = rest;
      sealRawEntry(name, entries[name], secrets, options);
    }
    text = JSON.stringify({ mcpServers: entries });
  }
  return Object.keys(secrets).length === 0 ? { text: serverJson, secrets } : { text, secrets };
}

/**
 * The pasted server text of a write with its credential `env` / `headers`
 * values turned into `${secret:…}` references, the values stored in the vault
 * first. JSON keeps its own shape (an edit that leaves a field out still
 * keeps the stored one); a link or install command is read by the manager's
 * normalizer and written as `mcpServers`. Text without a credential comes
 * back as is. The vault may hold values in memory only: they are then
 * forgotten when Mokun quits, which is the user's choice without a store.
 */
export async function sealServerJsonForWrite(
  serverJson: string,
  options: SealForWriteOptions = {}
): Promise<string> {
  const { text, secrets } = sealedText(serverJson, options);
  if (Object.keys(secrets).length > 0) {
    await (options.vault ?? sharedMcpSecretVault()).putMany(secrets);
  }
  return text;
}

/**
 * Seals the text, then runs the write. A write that throws (unknown server,
 * name clash) leaves the vault as it was: ids minted for it are deleted and a
 * reused id gets its earlier value back.
 */
export async function writeSealedServerJson<T>(
  serverJson: string,
  options: SealForWriteOptions,
  write: (sealed: string) => T
): Promise<T> {
  const { text, secrets } = sealedText(serverJson, options);
  const ids = Object.keys(secrets);
  if (ids.length === 0) return write(text);
  const vault = options.vault ?? sharedMcpSecretVault();
  const before = await vault.get(ids);
  await vault.putMany(secrets);
  try {
    return write(text);
  } catch (error) {
    await vault.delete(ids.filter((id) => !(id in before)));
    if (Object.keys(before).length > 0) await vault.putMany(before);
    throw error;
  }
}

/** Vault ids the old entry referenced and the new one does not. */
export function droppedSecretIds(
  before: Parameters<typeof mcpSecretRefIds>[0],
  after?: Parameters<typeof mcpSecretRefIds>[0]
): string[] {
  const kept = new Set(after ? mcpSecretRefIds(after) : []);
  return mcpSecretRefIds(before).filter((id) => !kept.has(id));
}
