/**
 * "Share my setup" bundle (`.mokun-setup`, a zip): the portable part of a
 * Mokun setup — chosen user skills, command files, named agents, MCP server
 * entries without secrets, and optionally the user's hooks.
 *
 *   mokun-setup.json      manifest (this module)
 *   skills/<dir>/…        skill packages, as installed
 *   commands/<name>.md    user command files (`agent/command-files.ts`)
 *   agents/<file>.md      user agent definitions (`agent/sub-agent/agent-definitions.ts`)
 *   hooks.json            the user's hooks (Mokun format), optional
 *
 * MCP entries live inline in the manifest. Export: `setup-bundle-export.ts`;
 * secret findings: `setup-bundle-secrets.ts`; preview:
 * `setup-bundle-preview.ts`; import: `setup-bundle-import.ts`. Unlike the whole-tree backup (`mokun-backup.ts`)
 * nothing machine-local travels: no sessions, memories, settings or tokens.
 */

import path from "node:path";

import { isRecord } from "../utils/unknown-record.js";

export const SETUP_BUNDLE_MANIFEST = "mokun-setup.json";
export const SETUP_BUNDLE_SCHEMA_VERSION = 1;
/** Provenance ledger of imported bundles, in the config dir. */
export const SETUP_IMPORT_LEDGER = "setup-imports.json";
export const SETUP_BUNDLE_MAX_BYTES = 64 * 1024 * 1024; // @provenance cap

export type SetupItemKind = "skill" | "command" | "agent" | "mcp" | "hooks";

/** An MCP server entry as it travels: no secret values, no OAuth state. */
export interface SetupMcpServer {
  name: string;
  transport: string;
  enabled?: boolean;
  timeoutMs?: number;
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  disabledTools?: string[];
  /** Env / header names whose secret value was left out — the importer fills them. */
  secretsRemoved?: string[];
}

export interface SetupBundleManifest {
  schemaVersion: number;
  createdAt: string;
  name?: string;
  skills: Array<{ name: string; dir: string; description?: string }>;
  commands: Array<{ name: string; file: string }>;
  agents: Array<{ name: string; file: string }>;
  mcpServers: SetupMcpServer[];
  hooks?: { file: string; commandCount: number };
}

/** Stable id of one bundle item (`skill:pdf`, `mcp:github`, `hooks`) — used by decisions. */
export function setupItemId(kind: SetupItemKind, name?: string): string {
  return kind === "hooks" ? "hooks" : `${kind}:${name ?? ""}`;
}

const SAFE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.@ -]{0,127}$/;

/** A manifest path: relative, POSIX, inside its folder, no `..`. */
function safeRelative(value: unknown, folder: string): string | null {
  if (typeof value !== "string") return null;
  const posix = value.replace(/\\/g, "/");
  if (!posix.startsWith(`${folder}/`) || posix.split("/").some((part) => part === ".." || !part)) {
    return null;
  }
  return path.posix.normalize(posix) === posix ? posix : null;
}

function stringRecord(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") out[key] = entry;
  }
  return out;
}

function stringList(value: unknown): string[] | undefined {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : undefined;
}

function parseMcpServer(raw: unknown): SetupMcpServer | null {
  if (!isRecord(raw) || typeof raw["name"] !== "string" || !SAFE_NAME_RE.test(raw["name"])) {
    return null;
  }
  const transport = typeof raw["transport"] === "string" ? raw["transport"] : "stdio";
  const env = stringRecord(raw["env"]);
  const headers = stringRecord(raw["headers"]);
  const args = stringList(raw["args"]);
  const disabledTools = stringList(raw["disabledTools"]);
  const secretsRemoved = stringList(raw["secretsRemoved"]);
  return {
    name: raw["name"],
    transport,
    ...(typeof raw["enabled"] === "boolean" ? { enabled: raw["enabled"] } : {}),
    ...(typeof raw["timeoutMs"] === "number" ? { timeoutMs: raw["timeoutMs"] } : {}),
    ...(typeof raw["command"] === "string" ? { command: raw["command"] } : {}),
    ...(args ? { args } : {}),
    ...(typeof raw["url"] === "string" ? { url: raw["url"] } : {}),
    ...(env ? { env } : {}),
    ...(headers ? { headers } : {}),
    ...(disabledTools ? { disabledTools } : {}),
    ...(secretsRemoved?.length ? { secretsRemoved } : {})
  };
}

/** Validate a manifest; every path stays inside its folder of the bundle. */
export function parseSetupBundleManifest(raw: unknown): SetupBundleManifest {
  if (!isRecord(raw) || raw["schemaVersion"] !== SETUP_BUNDLE_SCHEMA_VERSION) {
    throw new Error("Not a Mokun setup bundle (missing or unsupported mokun-setup.json).");
  }
  const list = (key: string) => (Array.isArray(raw[key]) ? (raw[key] as unknown[]) : []);
  const named = (folder: string, fileKey: string) =>
    list(folder).flatMap((entry) => {
      if (!isRecord(entry) || typeof entry["name"] !== "string") return [];
      if (!SAFE_NAME_RE.test(entry["name"])) return [];
      const rel = safeRelative(entry[fileKey], folder);
      if (!rel) return [];
      const description = typeof entry["description"] === "string" ? entry["description"] : "";
      return [{ name: entry["name"], rel, description }];
    });
  const hooks =
    isRecord(raw["hooks"]) && raw["hooks"]["file"] === "hooks.json" ? raw["hooks"] : null;
  return {
    schemaVersion: SETUP_BUNDLE_SCHEMA_VERSION,
    createdAt: typeof raw["createdAt"] === "string" ? raw["createdAt"] : "",
    ...(typeof raw["name"] === "string" && raw["name"].trim() ? { name: raw["name"].trim() } : {}),
    skills: named("skills", "dir").map(({ name, rel, description }) => ({
      name,
      dir: rel,
      ...(description ? { description } : {})
    })),
    commands: named("commands", "file").map(({ name, rel }) => ({ name, file: rel })),
    agents: named("agents", "file").map(({ name, rel }) => ({ name, file: rel })),
    mcpServers: list("mcpServers")
      .map(parseMcpServer)
      .filter((server): server is SetupMcpServer => server !== null),
    ...(hooks
      ? {
          hooks: {
            file: "hooks.json",
            commandCount: typeof hooks["commandCount"] === "number" ? hooks["commandCount"] : 0
          }
        }
      : {})
  };
}
