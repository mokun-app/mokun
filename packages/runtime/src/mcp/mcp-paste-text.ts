/**
 * Whatever a server's README tells the user to paste, read into server
 * entries: the JSON shapes `mcp-config-normalize.ts` owns, a bare remote URL,
 * an install link (`cursor://…`, `vscode:mcp/install?…`, the web redirect
 * badges) or a one-line install command (`claude mcp add …`,
 * `code --add-mcp '…'`, `codex mcp add …`, `npx -y pkg`). Every form ends in
 * the same normalizer, so a field the JSON reader understands is never
 * dropped by a link or a command line.
 */

import { tokenizeSegment } from "../sandbox/shell/shell-command-segments.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { normalizeMcpServerEntry, normalizeMcpServers } from "./mcp-config-normalize.js";
import type { NormalizedMcpServer } from "./mcp-config-normalize.js";
import { trimTrailing } from "../utils/char-trim.js";

/** Pasted text in any supported form → its servers, or `undefined` when it is none of them. */
export function parsePastedMcpText(
  text: string,
  defaultEnabled: boolean
): NormalizedMcpServer[] | undefined {
  const trimmed = text.trim().replace(/^\$\s+/, "");
  if (!trimmed) return undefined;
  const json = parseJson(trimmed);
  if (json !== undefined) return normalizeMcpServers(json, defaultEnabled);
  const link = serverFromLink(trimmed);
  if (link) return fromObject(link.name, link.server, defaultEnabled);
  return serversFromCommandLine(trimmed, defaultEnabled);
}

function parseJson(text: string): unknown {
  if (!text.startsWith("{") && !text.startsWith("[")) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    noteSuppressedError("mcp-paste-text.parseJson", error, "probe");
    return undefined;
  }
}

function fromObject(
  name: string | undefined,
  server: Record<string, unknown>,
  defaultEnabled: boolean
): NormalizedMcpServer[] {
  const named = typeof server.name === "string" && server.name.trim() ? server.name.trim() : name;
  return [normalizeMcpServerEntry(named || serverNameFor(server), server, defaultEnabled)];
}

// ── Links ────────────────────────────────────────────────────────────────────

interface LinkedServer {
  name: string | undefined;
  server: Record<string, unknown>;
}

/**
 * An install link carries the server object either as its whole query
 * (`vscode:mcp/install?{…}`) or as `config` beside a `name` (Cursor, the
 * VS Code redirect badges, LM Studio), plain or base64. A bare http(s) address
 * is a remote server of its own.
 */
function serverFromLink(text: string): LinkedServer | undefined {
  if (/\s/.test(text)) return undefined;
  let url: URL;
  try {
    url = new URL(text);
  } catch (error) {
    noteSuppressedError("mcp-paste-text.serverFromLink", error, "probe");
    return undefined;
  }
  const config = url.searchParams.get("config");
  if (config !== null) {
    const server = decodeConfig(config);
    return server ? { name: url.searchParams.get("name") ?? undefined, server } : undefined;
  }
  const query = url.search.startsWith("?") ? decodeURIComponentSafe(url.search.slice(1)) : "";
  const inline = query ? parseJson(query) : undefined;
  if (isRecord(inline)) return { name: undefined, server: inline };
  if (url.protocol === "https:" || url.protocol === "http:") {
    return { name: remoteServerName(url), server: remoteServer(url) };
  }
  return undefined;
}

function decodeConfig(value: string): Record<string, unknown> | undefined {
  const direct = parseJson(value.trim());
  if (isRecord(direct)) return direct;
  const base64 = value.trim().replace(/-/g, "+").replace(/_/g, "/").replace(/ /g, "+");
  const decoded = parseJson(Buffer.from(base64, "base64").toString("utf8").trim());
  return isRecord(decoded) ? decoded : undefined;
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch (error) {
    noteSuppressedError("mcp-paste-text.decodeURIComponentSafe", error, "probe");
    return value;
  }
}

/** A path ending in `/sse` is the legacy SSE endpoint; everything else speaks Streamable HTTP. */
function remoteServer(url: URL, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const sse = /\/sse\/?$/.test(url.pathname);
  return { url: url.toString(), type: sse ? "sse" : "http", ...extra };
}

/** `mcp.notion.com` → `notion`, `api.example.dev/mcp` → `example`. */
function remoteServerName(url: URL): string {
  const labels = url.hostname.split(".").filter(Boolean);
  const meaningful = labels.length > 2 ? labels.slice(0, -1) : labels.slice(0, 1);
  const generic = new Set(["mcp", "www", "api", "server"]);
  const picked = meaningful.filter((label) => !generic.has(label)).at(-1) ?? labels[0];
  return slug(picked ?? "remote-server");
}

// ── Command lines ────────────────────────────────────────────────────────────

/** Client CLIs whose `mcp add` reads `[options] <name> <command-or-url> [args…]`. */
const MCP_ADD_CLIS = new Set(["claude", "gemini", "qwen", "codex"]);
const JSON_FLAG_CLIS = new Set(["code", "code-insiders", "cursor"]);

function serversFromCommandLine(
  text: string,
  defaultEnabled: boolean
): NormalizedMcpServer[] | undefined {
  if (text.split(/\r?\n/).filter((line) => !line.trimEnd().endsWith("\\")).length > 1) {
    return undefined;
  }
  const words = tokenizeSegment(text);
  const [cli, sub, verb] = words;
  if (!cli) return undefined;
  if (MCP_ADD_CLIS.has(cli) && sub === "mcp" && verb === "add-json") {
    const server = parseJson(words[4] ?? "");
    return isRecord(server) ? fromObject(words[3], server, defaultEnabled) : undefined;
  }
  if (MCP_ADD_CLIS.has(cli) && sub === "mcp" && verb === "add") {
    const added = readMcpAdd(words.slice(3));
    return added ? fromObject(added.name, added.server, defaultEnabled) : undefined;
  }
  if (JSON_FLAG_CLIS.has(cli)) {
    const at = words.indexOf("--add-mcp");
    const server = at >= 0 ? parseJson(words[at + 1] ?? "") : undefined;
    return isRecord(server) ? fromObject(undefined, server, defaultEnabled) : undefined;
  }
  return launchCommand(words, defaultEnabled);
}

interface McpAddOptions {
  transport?: string;
  env: Record<string, string>;
  headers: Record<string, string>;
  oauth: Record<string, unknown>;
  url?: string;
  positional: string[];
}

const VALUE_FLAGS: Readonly<Record<string, keyof McpAddOptions | "skip">> = {
  "-t": "transport",
  "--transport": "transport",
  "-e": "env",
  "--env": "env",
  "-H": "headers",
  "--header": "headers",
  "--url": "url",
  "-s": "skip",
  "--scope": "skip",
  "--client-id": "oauth",
  "--client-secret": "oauth",
  "--callback-port": "oauth",
  "--bearer-token-env-var": "skip"
};

/** Options before `--` may sit on either side of the name; after `--` every word is the launch. */
function readMcpAddOptions(words: string[]): McpAddOptions {
  const options: McpAddOptions = { env: {}, headers: {}, oauth: {}, positional: [] };
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]!;
    if (word === "--" || launchStarted(options.positional)) {
      options.positional.push(...words.slice(word === "--" ? i + 1 : i));
      break;
    }
    const [flag, inlineValue] = word.startsWith("--") ? splitOnce(word, "=") : [word, undefined];
    const target = VALUE_FLAGS[flag];
    if (!target) {
      if (!word.startsWith("-")) options.positional.push(word);
      continue;
    }
    const value = inlineValue ?? words[++i] ?? "";
    applyOption(options, target, flag, value);
  }
  return options;
}

/** Name plus a program: every later word belongs to that program. A remote URL takes no arguments. */
function launchStarted(positional: readonly string[]): boolean {
  return positional.length >= 2 && !/^https?:\/\//.test(positional[1]!);
}

function applyOption(
  options: McpAddOptions,
  target: keyof McpAddOptions | "skip",
  flag: string,
  value: string
): void {
  if (target === "transport") options.transport = value;
  else if (target === "url") options.url = value;
  else if (target === "env") {
    const [key, entry] = splitOnce(value, "=");
    if (key) options.env[key] = entry ?? "";
  } else if (target === "headers") {
    const [key, entry] = splitOnce(value, ":");
    if (key) options.headers[key.trim()] = (entry ?? "").trim();
  } else if (target === "oauth") {
    const field =
      flag === "--client-id"
        ? "clientId"
        : flag === "--client-secret"
          ? "clientSecret"
          : "callbackPort";
    options.oauth[field] = field === "callbackPort" ? Number(value) : value;
  }
}

function readMcpAdd(words: string[]): LinkedServer | undefined {
  const options = readMcpAddOptions(words);
  const [name, target, ...args] = options.positional;
  const url = options.url ?? (target && /^https?:\/\//.test(target) ? target : undefined);
  const extras: Record<string, unknown> = {
    ...(Object.keys(options.env).length > 0 ? { env: options.env } : {}),
    ...(Object.keys(options.headers).length > 0 ? { headers: options.headers } : {}),
    ...(Object.keys(options.oauth).length > 0 ? { oauth: options.oauth } : {})
  };
  if (url) {
    const remote = remoteServer(new URL(url), extras);
    if (options.transport && options.transport !== "stdio") remote.type = options.transport;
    return { name, server: remote };
  }
  if (!name || !target) return undefined;
  return { name, server: { command: target, args, ...extras } };
}

function splitOnce(value: string, separator: string): [string, string | undefined] {
  const at = value.indexOf(separator);
  return at < 0 ? [value, undefined] : [value.slice(0, at), value.slice(at + 1)];
}

const ENV_ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;

/** `KEY=v npx -y pkg …` → a stdio server; leading assignments become its env. */
function launchCommand(
  words: string[],
  defaultEnabled: boolean
): NormalizedMcpServer[] | undefined {
  const env: Record<string, string> = {};
  let at = 0;
  for (; at < words.length; at += 1) {
    const match = ENV_ASSIGNMENT.exec(words[at]!);
    if (!match) break;
    env[match[1]!] = match[2]!;
  }
  const [command, ...args] = words.slice(at);
  if (!command || !isLaunchWord(command) || args.some(endsLikeSentence)) return undefined;
  const server = { command, args, ...(Object.keys(env).length > 0 ? { env } : {}) };
  return fromObject(undefined, server, defaultEnabled);
}

/**
 * A program name (lower case, as executables are spelled) or a path to one.
 * Capitalised first words and sentence-final punctuation are how a pasted
 * sentence differs from a launch line in any script that has case.
 */
function isLaunchWord(word: string): boolean {
  if (!/^[A-Za-z0-9_.~/\\:+-]+$/.test(word) || /^[-:]/.test(word)) return false;
  return /[/\\]/.test(word) || word === word.toLowerCase();
}

function endsLikeSentence(word: string): boolean {
  return /[^./\\][.!?,;]$/.test(word);
}

// ── Names ────────────────────────────────────────────────────────────────────

/**
 * A name for a server its paste did not name: the remote host, else the
 * package or image it launches (`@scope/server-files@1` → `files`,
 * `ghcr.io/acme/acme-mcp-server` → `acme`).
 */
export function serverNameFor(server: Record<string, unknown>): string {
  const url = typeof server.url === "string" ? server.url : undefined;
  if (url) {
    try {
      return remoteServerName(new URL(url));
    } catch (error) {
      noteSuppressedError("mcp-paste-text.serverNameFor", error, "probe");
      return "remote-server";
    }
  }
  const args = Array.isArray(server.args)
    ? server.args.filter((arg): arg is string => typeof arg === "string")
    : [];
  const candidates = args.filter((arg) => !arg.startsWith("-") && !arg.includes("="));
  const picked =
    candidates.find((arg) => /mcp/i.test(arg)) ??
    candidates.find((arg) => /[@/]/.test(arg)) ??
    (typeof server.command === "string" ? server.command : undefined);
  return packageSlug(picked ?? "mcp-server");
}

function packageSlug(reference: string): string {
  const base = reference
    .replace(/\\/g, "/")
    .replace(/^@[^/]+\//, "")
    .split("/")
    .at(-1)!
    .replace(/(.)@.*$/, "$1")
    .replace(/:[^:]*$/, "")
    .replace(/\.(m?js|py|exe)$/i, "");
  const trimmed = base
    .replace(/^(mcp[-_]server[-_]|server[-_]|mcp[-_])/i, "")
    .replace(/([-_]mcp[-_]server|[-_]mcp|[-_]server)$/i, "");
  return slug(trimmed || base || "mcp-server");
}

function slug(value: string): string {
  const cleaned = trimTrailing(
    value
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+/, ""),
    "-"
  );
  return cleaned || "mcp-server";
}
