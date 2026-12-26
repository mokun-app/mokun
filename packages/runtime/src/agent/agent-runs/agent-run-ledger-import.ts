// ── Legacy ledger import ────────────────────────────────────────────────────
// Older builds kept the ledger as one JSON document (`ledger.json`). When the
// database is created, that document is read once into it.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";

import { noteSuppressedError } from "../../utils/unknown-error.js";

import type { LedgerRun } from "./agent-run-ledger-doc.js";
import { INSERT_RUN, runParams } from "./agent-run-ledger-rows.js";

export function legacyLedgerPath(configDir: string): string {
  return path.join(configDir, "agent-runs", "ledger.json");
}

type Dict = Record<string, unknown>;

const asDict = (value: unknown): Dict =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {};

function isRun(value: unknown): value is LedgerRun {
  const run = asDict(value);
  return (
    typeof run.sessionId === "string" &&
    typeof run.agent === "string" &&
    typeof run.projectRoot === "string" &&
    typeof run.startedAt === "number" &&
    typeof run.status === "string"
  );
}

/** `<root>\n<agent>\n<rest>` → its three parts (`rest` may hold newlines); undefined for a malformed key. */
function splitKey(key: string): [string, string, string] | undefined {
  const first = key.indexOf("\n");
  const second = key.indexOf("\n", first + 1);
  if (first < 0 || second < 0) return undefined;
  return [key.slice(0, first), key.slice(first + 1, second), key.slice(second + 1)];
}

function readLegacy(file: string): Dict {
  try {
    return asDict(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    noteSuppressedError("agent-run-ledger-import.import-read", error, "probe");
    return {};
  }
}

/** Insert every `[key, ...params]` of `entries` (keys split into root/agent/rest) with `sql`. */
function insertKeyed(
  db: DatabaseSync,
  sql: string,
  map: unknown,
  params: (rest: string, value: unknown) => SQLInputValue[] | undefined
): void {
  const statement = db.prepare(sql);
  for (const [key, value] of Object.entries(asDict(map))) {
    const parts = splitKey(key);
    if (!parts) continue;
    const rest = params(parts[2], value);
    if (rest) statement.run(parts[0], parts[1], ...rest);
  }
}

/**
 * Reads `file` into `db` (inside the caller's transaction). A missing or
 * damaged file imports nothing. Entries the file holds in an unexpected shape
 * are skipped one by one.
 */
export function importLegacyLedger(
  db: DatabaseSync,
  file: string,
  capSeen: (triggerKey: string) => void
): void {
  if (!existsSync(file)) return;
  const doc = readLegacy(file);
  const insertRun = db.prepare(INSERT_RUN);
  for (const run of Array.isArray(doc.runs) ? doc.runs : []) {
    if (isRun(run)) insertRun.run(...runParams(run));
  }
  insertKeyed(
    db,
    "INSERT OR IGNORE INTO schedule_cursors (project_root, agent, trigger_key, at) VALUES (?, ?, ?, ?)",
    doc.lastScheduledAt,
    (trigger, at) => (typeof at === "string" ? [trigger, at] : undefined)
  );
  insertKeyed(
    db,
    "INSERT OR IGNORE INTO same_chats (project_root, agent, session_id) VALUES (?, ?, ?)",
    doc.sameChats,
    (_, id) => (typeof id === "string" ? [id] : undefined)
  );
  insertKeyed(
    db,
    "INSERT OR IGNORE INTO grant_use (project_root, agent, rule, at) VALUES (?, ?, ?, ?)",
    doc.grantUsedAt,
    (rule, at) => (typeof at === "number" ? [rule, at] : undefined)
  );
  insertKeyed(
    db,
    "INSERT OR IGNORE INTO allowed_reads (project_root, agent, hits) VALUES (?, ?, ?)",
    doc.allowedReads,
    (_, hits) => [JSON.stringify(asDict(hits))]
  );
  const pause = db.prepare("INSERT OR IGNORE INTO pauses (pause_key, paused, at) VALUES (?, ?, ?)");
  for (const [key, entry] of Object.entries(asDict(doc.paused))) {
    const { paused, at } = asDict(entry);
    if (typeof paused === "boolean" && typeof at === "number") pause.run(key, paused ? 1 : 0, at);
  }
  const seen = db.prepare(
    "INSERT OR IGNORE INTO seen_files (trigger_key, file, size, mtime_ms) VALUES (?, ?, ?, ?)"
  );
  for (const [trigger, files] of Object.entries(asDict(doc.seenFiles))) {
    for (const [name, entry] of Object.entries(asDict(files))) {
      if (Array.isArray(entry) && typeof entry[0] === "number" && typeof entry[1] === "number") {
        seen.run(trigger, name, entry[0], entry[1]);
      }
    }
    capSeen(trigger);
  }
}
