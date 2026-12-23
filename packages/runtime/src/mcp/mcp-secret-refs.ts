/**
 * Credentials of an MCP server entry as references. A credential `env` /
 * `headers` value (or a `.mcpb` field the manifest marks sensitive) never sits
 * in `mcp.json`: the file holds `${secret:<id>}`, the value lives in the
 * sealed vault (`mcp-secret-vault.ts`), and the reference is expanded only
 * when the server starts or is probed.
 *
 * Placeholders expanded at start time (single pass, so a value is never
 * expanded twice):
 *  - `${secret:<id>}`  a vault entry
 *  - `${env:NAME}` / `${NAME}` / `${NAME:-default}`  the Mokun process env,
 *    the user's explicit opt-in; NAME is upper case only, so
 *    `${workspaceFolder}` and `${user_config.x}` / `${__dirname}` (`.mcpb`)
 *    are never touched.
 */

import { randomBytes } from "node:crypto";

import { isCredentialEntryName, textHasSecret } from "../replay/redaction.js";
import { trimEnds } from "../utils/char-trim.js";

export interface McpSecretBearing {
  name: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
}

/**
 * `${secret:id}`, `${NAME}`, `${env:NAME}` and `${NAME:-default}`. A default
 * holds no brace, so the scan from each `${` stops at the next one: a text of
 * repeated unclosed `${A:-` is not rescanned to its end from every opening.
 */
const PLACEHOLDER =
  /\$\{(?:secret:([A-Za-z0-9._-]{1,128})|(?:env:)?([A-Z_][A-Z0-9_]*)(?::-([^{}]*))?)\}/g;
const SECRET_TOKEN = /\$\{secret:[A-Za-z0-9._-]{1,128}\}/;
const ENV_TOKEN = /\$\{(?:env:)?[A-Z_][A-Z0-9_]*(?::-[^{}]*)?\}/;
const ID_RANDOM_BYTES = 3; // @provenance design six hex characters keep ids readable and collisions improbable

export const mcpSecretToken = (id: string): string => `\${secret:${id}}`;

export class McpSecretMissingError extends Error {
  readonly code = "MCP_SECRET_MISSING";
  constructor(
    readonly serverName: string,
    readonly locations: string[],
    readonly kind: "secret" | "env"
  ) {
    const where = locations.join(", ");
    super(
      kind === "secret"
        ? `MCP server ${serverName}: the stored secret for ${where} is not on this machine. Enter it again in the server's settings.`
        : `MCP server ${serverName}: environment variable referenced by ${where} is not set in Mokun's environment.`
    );
    this.name = "McpSecretMissingError";
  }
}

const slug = (text: string): string =>
  trimEnds(text.toLowerCase().replace(/[^a-z0-9]+/g, "-"), "-").slice(0, 40) || "x";

export function mintMcpSecretId(serverName: string, entryKey: string): string {
  return `${slug(serverName)}.${slug(entryKey)}.${randomBytes(ID_RANDOM_BYTES).toString("hex")}`;
}

/** Does the text hold a `${secret:…}` reference? */
export const hasSecretToken = (text: string): boolean => SECRET_TOKEN.test(text);

export function isMcpCredentialEntry(key: string, value: string): boolean {
  if (value.trim() === "" || SECRET_TOKEN.test(value) || ENV_TOKEN.test(value)) return false;
  return isCredentialEntryName(key) || textHasSecret(value);
}

type Field = { text: string; at: string; set: (next: string) => void };

/** Every string of the entry that can carry a value: env, headers, args, url. */
function fields(server: McpSecretBearing): Field[] {
  const out: Field[] = [];
  for (const label of ["env", "headers"] as const) {
    const record = server[label];
    if (!record) continue;
    for (const key of Object.keys(record)) {
      out.push({ text: record[key]!, at: `${label}.${key}`, set: (next) => (record[key] = next) });
    }
  }
  server.args?.forEach((arg, index, args) => {
    out.push({ text: arg, at: `args[${index}]`, set: (next) => (args[index] = next) });
  });
  if (server.url !== undefined) {
    out.push({ text: server.url, at: "url", set: (next) => (server.url = next) });
  }
  return out;
}

function cloneServer<T extends McpSecretBearing>(server: T): T {
  return {
    ...server,
    ...(server.args ? { args: [...server.args] } : {}),
    ...(server.env ? { env: { ...server.env } } : {}),
    ...(server.headers ? { headers: { ...server.headers } } : {})
  };
}

export interface SealMcpSecretsOptions {
  /** Values (`.mcpb` fields marked `sensitive`) replaced wherever they occur, embedded too. */
  sensitiveValues?: readonly string[];
  /** Test seam: replaces `mintMcpSecretId`. */
  mintId?: (serverName: string, entryKey: string) => string;
}

/** The entry with credential values turned into references, plus the values to store. */
export function sealMcpServerSecrets<T extends McpSecretBearing>(
  server: T,
  options: SealMcpSecretsOptions = {}
): { server: T; secrets: Record<string, string> } {
  const mint = options.mintId ?? mintMcpSecretId;
  const next = cloneServer(server);
  const secrets: Record<string, string> = {};
  const idOfValue = new Map<string, string>();
  const idFor = (value: string, entryKey: string): string => {
    let id = idOfValue.get(value);
    if (!id) {
      id = mint(server.name, entryKey);
      idOfValue.set(value, id);
      secrets[id] = value;
    }
    return id;
  };
  const sensitive = [...new Set(options.sensitiveValues ?? [])]
    .filter((value) => value !== "")
    .sort((a, b) => b.length - a.length);
  for (const field of fields(next)) {
    let text = field.text;
    for (const value of sensitive) {
      if (text.includes(value)) {
        text = text.split(value).join(mcpSecretToken(idFor(value, field.at.replace(/^\w+\./, ""))));
      }
    }
    if (text === field.text && /^(?:env|headers)\./.test(field.at)) {
      const key = field.at.slice(field.at.indexOf(".") + 1);
      if (isMcpCredentialEntry(key, text)) text = mcpSecretToken(idFor(text, key));
    }
    if (text !== field.text) field.set(text);
  }
  return { server: next, secrets };
}

/** Ids of every `${secret:…}` the entry holds. */
export function mcpSecretRefIds(server: McpSecretBearing): string[] {
  const ids = new Set<string>();
  for (const { text } of fields(server)) {
    for (const match of text.matchAll(PLACEHOLDER)) if (match[1]) ids.add(match[1]);
  }
  return [...ids];
}

/** The references a value holds, as tokens without any default: what a start would fill in. */
export function mcpPlaceholderTokens(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) =>
    match[1] ? mcpSecretToken(match[1]) : `\${env:${match[2]}}`
  );
}

/** Cheap gate: a server without a placeholder never touches the vault. */
export function hasMcpPlaceholders(server: McpSecretBearing): boolean {
  return fields(server).some(
    ({ text }) => text.includes("${") && new RegExp(PLACEHOLDER).test(text)
  );
}

/** The entry with every placeholder expanded; throws `McpSecretMissingError` naming locations only. */
export function resolveMcpServerSecrets<T extends McpSecretBearing>(
  server: T,
  stored: Readonly<Record<string, string>>,
  env: NodeJS.ProcessEnv = process.env
): T {
  const next = cloneServer(server);
  const missing = { secret: [] as string[], env: [] as string[] };
  for (const field of fields(next)) {
    const failed: { kind?: "secret" | "env" } = {};
    const text = field.text.replace(
      new RegExp(PLACEHOLDER),
      (whole, id: string | undefined, name: string | undefined, fallback: string | undefined) => {
        if (id) {
          if (Object.hasOwn(stored, id)) return stored[id]!;
          failed.kind = "secret";
          return whole;
        }
        const value = env[name!];
        if (value !== undefined && value !== "") return value;
        if (fallback !== undefined) return fallback;
        failed.kind = "env";
        return whole;
      }
    );
    if (failed.kind) missing[failed.kind].push(field.at);
    else if (text !== field.text) field.set(text);
  }
  if (missing.secret.length) throw new McpSecretMissingError(server.name, missing.secret, "secret");
  if (missing.env.length) throw new McpSecretMissingError(server.name, missing.env, "env");
  return next;
}
