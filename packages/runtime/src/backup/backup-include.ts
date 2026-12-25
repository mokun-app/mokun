/**
 * Backup include / redaction helpers.
 *
 * Settings → Sync zip of Application Support/mokun. Reuses
 * `settings-redaction` + `ReplayRedactor`. Do not mint `backup-policy.ts`.
 */

import path from "node:path";

import { COMPANION_TOKEN_FILE, SECRET_BLOB_DIR } from "@mokun/core";

import { ReplayRedactor } from "../utils/redaction.js";
import { SECRET_STORE_CONSENT_FILE } from "../utils/secret-store-consent.js";
import { BROWSER_PANE_COOKIE_DIR } from "../tools/browser-pane/browser-pane-cookie-jar.js";
import {
  API_KEY_FIELDS,
  redactSessionRecordForPersistence,
  redactSettingsForPersistence
} from "../settings/settings-redaction.js";
import { isRecord } from "../utils/unknown-record.js";

export const BACKUP_MANIFEST_NAME = "mokun-backup.json";
/** 2 adds per-file checksums, the redaction level and the project state; 1 is still readable. */
export const BACKUP_SCHEMA_VERSION = 2;

export interface BackupIncludeOptions {
  includeLogs?: boolean;
  includeTraces?: boolean;
  includeLsp?: boolean;
}

/** What the archive holds of each file: checked before a restore writes anything. */
export interface BackupFileEntry {
  sha256: string;
  bytes: number;
}

/** A project folder whose `.mokun/` task state travels in the archive (`project-state/<id>/`). */
export interface BackupProjectEntry {
  id: string;
  root: string;
}

export interface MokunBackupManifest {
  schemaVersion: number;
  createdAt: string;
  includeLogs: boolean;
  includeTraces: boolean;
  includeLsp: boolean;
  /** Absent in version 1 archives, which cannot be verified. */
  files?: Record<string, BackupFileEntry>;
  /** `exact` keeps the text as stored; `secrets` has run the lossy secret redaction over it. */
  redaction?: "exact" | "secrets";
  projects?: BackupProjectEntry[];
}

export function toPosixRelative(relativePath: string): string {
  return relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function isUnsafeZipEntry(name: string): boolean {
  const normalized = toPosixRelative(name);
  if (!normalized) return true;
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) return true;
  return normalized.split("/").includes("..");
} /** Per-server MCP OAuth state (`provider/oauth/mcp-oauth-store.ts`) — tokens, sealed or not. */
const MCP_OAUTH_DIR = "mcp-oauth";

const MACHINE_BOUND_SECRET_FILES: readonly string[] = [
  "mcp-secrets.json",
  "credentials-local.json",
  "local-seal-salt"
];

/** Never copy from a zip or from disk into a backup. */
export function isSecretBackupPath(relativePosix: string): boolean {
  const posix = toPosixRelative(relativePosix);
  const parts = posix.split("/").filter(Boolean);
  const base = parts.at(-1) ?? "";
  // OAuth tokens are bound to this machine's secure-store key; a restored copy
  // would be undecryptable at best and a stale bearer token at worst.
  if (parts[0] === MCP_OAUTH_DIR) return true;
  // The browser pane's sign-ins: sealed under this machine's key, and cookies.
  if (parts[0] === BROWSER_PANE_COOKIE_DIR) return true;
  // DPAPI blobs (Windows secret store) open only under this Windows login.
  if (parts[0] === SECRET_BLOB_DIR) return true;
  // Sealed MCP credential values and the local-key store's files: bound to this machine's key.
  if (parts.length === 1 && MACHINE_BOUND_SECRET_FILES.includes(base)) return true;
  return base === COMPANION_TOKEN_FILE;
}

/**
 * Consent decisions: what the user trusted, accepted or sealed on this
 * machine. A backup neither carries them out nor restores them in, so a
 * crafted archive cannot pre-approve anything; the asks reappear on first use.
 * `backup-decision-records.inventory.test.ts` fails when the runtime defines a
 * trust / seal / accepted store that is missing here.
 */
export const DECISION_RECORD_FILES: readonly string[] = [
  "mcp-project-trust.json",
  "project-hooks-trust.json",
  "imported-hooks-trust.json",
  "skill-hook-trust.json",
  "agent-trust.json",
  "git-control-accepted.json",
  "mcp-allowed-tools.json",
  "project-settings-seal.json",
  // Restrictions remembered against a rewritten project file; a restore could drop them.
  "project-permission-rules-accepted.json",
  SECRET_STORE_CONSENT_FILE
];

export function isDecisionRecordPath(relativePosix: string): boolean {
  return DECISION_RECORD_FILES.includes(toPosixRelative(relativePosix));
}

/**
 * User configuration that widens what the agent may do (servers, permission
 * rules, allowlists, endpoints). Restored as before; the result names which
 * of these came from the archive so a client can say so.
 */
export const CONSENT_CONFIG_FILES: readonly string[] = [
  "mcp.json",
  "permissions.json",
  "shell-allowed-commands.json",
  "allowed-write-paths.json",
  "sandbox-grants.json",
  "provider-settings.json"
];

export function isConsentConfigPath(relativePosix: string): boolean {
  return CONSENT_CONFIG_FILES.includes(toPosixRelative(relativePosix));
}

/** The session JSON is the sole backup source for the rebuildable page index. */
export function isDerivedSessionPageIndexPath(relativePosix: string): boolean {
  return /^sessions\/[^/]+\.json\.pages\.sqlite(?:-(?:wal|shm|journal))?$/.test(
    toPosixRelative(relativePosix)
  );
}

/**
 * The session database and its WAL files: never copied as files — export
 * stages a `VACUUM INTO` snapshot, restore copies rows (`session-db-transfer.ts`).
 */
export const SESSION_DB_BACKUP_PATH = "sessions/sessions.db";

export function isSessionDbFile(relativePosix: string): boolean {
  return /^sessions\/sessions\.db(?:-(?:wal|shm|journal))?$/.test(toPosixRelative(relativePosix));
}

/**
 * The memory database and its WAL files: same rule — a `VACUUM INTO` snapshot
 * out, `replaceSqliteContents` in (`utils/sqlite-file.ts`).
 */
export const MEMORY_DB_BACKUP_PATH = "memories.db";

export function isMemoryDbFile(relativePosix: string): boolean {
  return /^memories\.db(?:-(?:wal|shm|journal))?$/.test(toPosixRelative(relativePosix));
}

/**
 * The copy of the previous memory database a replace-restore keeps aside
 * (`memories.db.bak-<timestamp>`): local rescue data, never part of a backup.
 */
const MEMORY_DB_ASIDE = /^memories\.db\.bak-\d+$/;

export function isMemoryDbAsideFile(relativePosix: string): boolean {
  return MEMORY_DB_ASIDE.test(toPosixRelative(relativePosix));
}

/** A workspace's knowledge index and its copies: derived from the sources, rebuilt on demand. */
export function isKnowledgeIndexPath(relativePosix: string): boolean {
  return path.posix.basename(toPosixRelative(relativePosix)).startsWith("project-knowledge.db");
}

/** Bulky trees skipped on export unless the user opts in. */
export function isBulkyBackupPath(
  relativePosix: string,
  options: BackupIncludeOptions = {}
): boolean {
  const parts = toPosixRelative(relativePosix).split("/").filter(Boolean);
  const root = parts[0] ?? "";
  if (root === "logs" && !options.includeLogs) return true;
  if (root === "traces" && !options.includeTraces) return true;
  if (root === "lsp" && !options.includeLsp) return true;
  return false;
}

export function shouldSkipBackupExport(
  relativePosix: string,
  options: BackupIncludeOptions = {}
): boolean {
  if (isUnsafeZipEntry(relativePosix)) return true;
  if (isSecretBackupPath(relativePosix)) return true;
  if (isDecisionRecordPath(relativePosix)) return true;
  const posix = toPosixRelative(relativePosix);
  if (posix === BACKUP_MANIFEST_NAME) return true;
  // Page indexes are derived from session JSON and may contain duplicate
  // transcript bodies; restore rebuilds them from the authoritative file.
  if (isDerivedSessionPageIndexPath(posix)) return true;
  if (isSessionDbFile(posix) || isMemoryDbFile(posix) || isMemoryDbAsideFile(posix)) return true;
  if (isKnowledgeIndexPath(posix)) return true;
  return isBulkyBackupPath(relativePosix, options);
}

function looksLikeAppSettings(value: Record<string, unknown>): boolean {
  if (typeof value.themeId === "string" || typeof value.agentMode === "string") return true;
  return API_KEY_FIELDS.some((field) => field in value);
}

/**
 * `exact` only removes what is deliberately never exported (API key fields);
 * `secrets` also replaces secret-looking text with numbered placeholders, which
 * is lossy: a restored chat shows `<SECRET_n>` where the text was.
 */
export type BackupRedaction = "exact" | "secrets";

export function redactBackupJsonValue(value: unknown, level: BackupRedaction = "secrets"): unknown {
  let next = value;
  if (isRecord(next) && looksLikeAppSettings(next)) {
    next = redactSettingsForPersistence(next);
  }
  if (isRecord(next) && isRecord(next.settings)) {
    next = redactSessionRecordForPersistence(next);
  }
  // Session files are a storage-kit envelope (`schemaVersion` + `data.settings`).
  if (isRecord(next) && isRecord(next.data)) {
    const data = next.data;
    if (isRecord(data.settings)) {
      next = { ...next, data: redactSessionRecordForPersistence(data) };
    }
  }
  return level === "secrets" ? new ReplayRedactor().redact(next) : next;
}

/** `exact` leaves a document byte-identical unless a deliberately excluded field changed it. */
function reserialize(
  raw: string,
  original: string,
  level: BackupRedaction,
  write: (value: unknown) => string
): string {
  const parsed: unknown = JSON.parse(raw);
  const redacted = redactBackupJsonValue(parsed, level);
  if (level === "exact" && JSON.stringify(redacted) === JSON.stringify(parsed)) return original;
  return write(redacted);
}

export function redactBackupFileText(
  relativePosix: string,
  text: string,
  level: BackupRedaction = "secrets"
): string {
  const posix = toPosixRelative(relativePosix);
  const redactText = (raw: string): string =>
    level === "secrets" ? new ReplayRedactor().redact(raw) : raw;
  if (posix.endsWith(".jsonl")) {
    return text
      .split("\n")
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;
        try {
          return reserialize(trimmed, line, level, (value) => JSON.stringify(value));
        } catch {
          return redactText(line);
        }
      })
      .join("\n");
  }
  if (posix.endsWith(".json")) {
    try {
      return reserialize(text, text, level, (value) => `${JSON.stringify(value, null, 2)}\n`);
    } catch {
      return redactText(text);
    }
  }
  return text;
}

export function parseBackupManifest(raw: unknown): MokunBackupManifest {
  const version = isRecord(raw) ? raw.schemaVersion : undefined;
  if (!isRecord(raw) || typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new Error("Not a Mokun backup (missing or unsupported mokun-backup.json).");
  }
  if (version > BACKUP_SCHEMA_VERSION) {
    throw new Error(
      `This backup was made by a newer Mokun (backup format ${version}; this Mokun reads up to ${BACKUP_SCHEMA_VERSION}). Update Mokun to restore it.`
    );
  }
  const createdAt = typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString();
  return {
    schemaVersion: version,
    createdAt,
    includeLogs: raw.includeLogs === true,
    includeTraces: raw.includeTraces === true,
    includeLsp: raw.includeLsp === true,
    ...(version >= 2 ? { files: parseFileEntries(raw.files) } : {}),
    ...(raw.redaction === "exact" || raw.redaction === "secrets"
      ? { redaction: raw.redaction }
      : {}),
    ...(Array.isArray(raw.projects) ? { projects: parseProjects(raw.projects) } : {})
  };
}

function parseFileEntries(raw: unknown): Record<string, BackupFileEntry> {
  if (!isRecord(raw)) throw new Error("Not a Mokun backup (the file list is missing).");
  const files: Record<string, BackupFileEntry> = {};
  for (const [name, entry] of Object.entries(raw)) {
    if (
      isUnsafeZipEntry(name) ||
      !isRecord(entry) ||
      typeof entry.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry.sha256) ||
      typeof entry.bytes !== "number"
    ) {
      throw new Error(`Not a Mokun backup (bad file list entry: ${name}).`);
    }
    files[name] = { sha256: entry.sha256, bytes: entry.bytes };
  }
  return files;
}

function parseProjects(raw: unknown[]): BackupProjectEntry[] {
  return raw.flatMap((entry) =>
    isRecord(entry) &&
    typeof entry.id === "string" &&
    /^[0-9a-f]{16}$/.test(entry.id) &&
    typeof entry.root === "string" &&
    path.isAbsolute(entry.root)
      ? [{ id: entry.id, root: entry.root }]
      : []
  );
}
