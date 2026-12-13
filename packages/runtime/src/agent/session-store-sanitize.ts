/**
 * Credential scrubbing of persisted chats: the one-time migration over session
 * files, and the rewrite of a legacy archive file on its first load.
 */

import path from "node:path";
import { existsSync, readdirSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { redactSessionRecordForPersistence } from "../utils/settings-redaction.js";
import {
  findSessionFile,
  getSessionSearchDirs,
  readSessionData,
  writeSessionData
} from "./session-file-io.js";
import { takePendingSourceSanitize } from "./session-db-import.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Scrub credentials older builds persisted into the session files of `dirs`.
 * Parses every transcript, so it is a one-time migration per directory
 * (`packages/cli/src/gui/migrations.ts`), never a per-boot pass: current saves
 * and loads redact on their own.
 */
export function sanitizeSavedSessions(dirs: readonly string[] = getSessionSearchDirs()): {
  scanned: number;
  sanitized: number;
} {
  let scanned = 0;
  let sanitized = 0;
  for (const dir of new Set(dirs.map((entry) => path.resolve(entry)))) {
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".json")) continue;
      const filePath = path.join(dir, file);
      try {
        const data = readSessionData(filePath);
        if (!data) continue;
        scanned++;
        const safe = redactSessionRecordForPersistence(data);
        if (JSON.stringify(data.settings ?? null) === JSON.stringify(safe.settings ?? null)) {
          continue;
        }
        writeSessionData(filePath, safe);
        sanitized++;
      } catch (error) {
        // invalid/corrupt sessions are handled by loadSession
        noteSuppressedError("session-store.sanitizeSavedSessions", error, "probe");
      }
    }
  }
  return { scanned, sanitized };
}

/**
 * The JSON-era load contract: a legacy archive file with plaintext
 * credentials is rewritten redacted — once, on load only (peek never writes).
 */
export function applyPendingSourceSanitize(db: DatabaseSync, id: string): void {
  try {
    const source = findSessionFile(id);
    if (!source || !existsSync(source)) return;
    if (!takePendingSourceSanitize(db, source)) return;
    const data = readSessionData(source);
    if (!data) return;
    const safe = redactSessionRecordForPersistence(data);
    writeSessionData(source, safe);
  } catch (error) {
    noteSuppressedError("session-store.applyPendingSourceSanitize", error, "probe");
  }
}
