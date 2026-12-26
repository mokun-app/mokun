/**
 * Secret findings for a setup-bundle export. Detection is the redaction
 * owner's (`utils/redaction.ts`: `findSecretPaths`, `textHasSecret`,
 * `isCredentialEntryName`) plus the shell-write shape check
 * (`looksLikeSecretAssignment`) — no detector of its own.
 *
 * Two kinds of finding:
 *  - blocked: an MCP env / header value that is a credential. It never
 *    travels; the entry keeps its name with an empty value and lists it in
 *    `secretsRemoved` so the importer knows what to fill in.
 *  - decision: anything else that looks secret (a skill file, a command, the
 *    hooks, an MCP argument or URL). The export is not written until the user
 *    chose include or exclude for each one.
 */

import { lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { findSecretPaths, isCredentialEntryName, textHasSecret } from "../utils/redaction.js";
import { looksLikeSecretAssignment } from "../tools/shell/shell-secret-exposure.js";
import { hasSecretToken } from "../mcp/mcp-secret-refs.js";
import { setupItemId, type SetupItemKind, type SetupMcpServer } from "./setup-bundle-format.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type SetupSecretDecision = "include" | "exclude";

export interface SetupSecretFinding {
  /** `<itemId>#<location>` — the key of a decision. */
  id: string;
  itemId: string;
  kind: SetupItemKind;
  itemName: string;
  /** File inside the item (`scripts/deploy.sh`) or config path (`env.API_KEY`). */
  location: string;
  blocked: boolean;
  message: string;
}

const MAX_SCANNED_FILE_BYTES = 2 * 1024 * 1024; // @provenance cap
const SKIPPED_DIRS = new Set([".git", "node_modules"]);
/** `${VAR}` / `$VAR` — a reference to the importer's environment, not a value. */
const ENV_REFERENCE_RE = /^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/;

export function textLooksSecret(text: string): boolean {
  return textHasSecret(text) || looksLikeSecretAssignment(text);
}

function finding(
  kind: SetupItemKind,
  name: string,
  location: string,
  blocked: boolean,
  message: string
): SetupSecretFinding {
  const itemId = setupItemId(kind, name);
  return { id: `${itemId}#${location}`, itemId, kind, itemName: name, location, blocked, message };
}

/** Regular files under `root` (sorted POSIX relative paths); links, `.git` and `node_modules` skipped. */
export function listBundleFiles(root: string, relative = ""): string[] {
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(path.join(root, relative), { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("setup-bundle-secrets.listBundleFiles", error, "probe");
    return []; // unreadable folder: nothing to scan or copy
  }
  const out: string[] = [];
  for (const entry of entries) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory() && !SKIPPED_DIRS.has(entry.name))
      out.push(...listBundleFiles(root, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out.sort();
}

function readTextIfSmall(file: string): string | null {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > MAX_SCANNED_FILE_BYTES) return null;
    const buffer = readFileSync(file);
    return buffer.includes(0) ? null : buffer.toString("utf8");
  } catch (error) {
    noteSuppressedError("setup-bundle-secrets.readTextIfSmall", error, "probe");
    return null; // vanished or unreadable: nothing to report
  }
}

/** Decision findings for the files of a skill / command / agent / hooks item. */
export function scanItemFiles(
  kind: SetupItemKind,
  name: string,
  root: string,
  files: readonly string[]
): SetupSecretFinding[] {
  return files.flatMap((rel) => {
    const text = readTextIfSmall(path.join(root, ...rel.split("/")));
    if (text === null) return [];
    let structured = false;
    if (rel.endsWith(".json")) {
      try {
        structured = findSecretPaths(JSON.parse(text)).length > 0;
      } catch {
        structured = false;
      }
    }
    if (!structured && !textLooksSecret(text)) return [];
    return [finding(kind, name, rel, false, `${rel} looks like it contains a secret.`)];
  });
}

/**
 * The entry as it may travel, plus its findings. Remote servers carry only
 * name, transport, URL and non-secret headers (OAuth state never lives in the
 * entry); credential env / header values are blocked.
 */
export function sanitizeSetupMcpServer(server: SetupMcpServer): {
  server: SetupMcpServer;
  findings: SetupSecretFinding[];
} {
  const findings: SetupSecretFinding[] = [];
  const removed: string[] = [];
  const clean = (record: Record<string, string> | undefined, label: "env" | "headers") => {
    if (!record) return undefined;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(record)) {
      const secret =
        value !== "" &&
        (hasSecretToken(value) ||
          (!ENV_REFERENCE_RE.test(value.trim()) &&
            (isCredentialEntryName(key) || textLooksSecret(value) || /^bearer\s/i.test(value))));
      if (secret) {
        removed.push(key);
        findings.push(
          finding(
            "mcp",
            server.name,
            `${label}.${key}`,
            true,
            `${label} ${key} is a credential and is left out.`
          )
        );
        out[key] = "";
      } else {
        out[key] = value;
      }
    }
    return out;
  };
  const remote = typeof server.url === "string" && server.url.trim() !== "";
  const headers = clean(server.headers, "headers");
  const env = remote ? undefined : clean(server.env, "env");
  const sanitized: SetupMcpServer = {
    name: server.name,
    transport: server.transport,
    ...(server.enabled !== undefined ? { enabled: server.enabled } : {}),
    ...(server.timeoutMs !== undefined ? { timeoutMs: server.timeoutMs } : {}),
    ...(remote ? { url: server.url } : {}),
    ...(!remote && server.command ? { command: server.command } : {}),
    ...(!remote && server.args ? { args: [...server.args] } : {}),
    ...(env && Object.keys(env).length > 0 ? { env } : {}),
    ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
    ...(server.disabledTools?.length ? { disabledTools: [...server.disabledTools] } : {}),
    ...(removed.length > 0 ? { secretsRemoved: removed } : {})
  };
  for (const at of findSecretPaths({
    command: sanitized.command,
    args: sanitized.args,
    url: sanitized.url
  })) {
    findings.push(
      finding(
        "mcp",
        server.name,
        at,
        false,
        `${at} of MCP server ${server.name} looks like it contains a secret.`
      )
    );
  }
  return { server: sanitized, findings };
}

/** Decision findings without a decision — the export waits for these. */
export function undecidedFindings(
  findings: readonly SetupSecretFinding[],
  decisions: Readonly<Record<string, SetupSecretDecision>> | undefined
): SetupSecretFinding[] {
  return findings.filter((item) => !item.blocked && !decisions?.[item.id]);
}

export function isExcluded(
  decisions: Readonly<Record<string, SetupSecretDecision>> | undefined,
  findingId: string
): boolean {
  return decisions?.[findingId] === "exclude";
}
