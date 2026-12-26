/** Credential scrubbing of a legacy archive file on its first load. */

import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { redactSessionRecordForPersistence } from "../settings/settings-redaction.js";
import { findSessionFile, readSessionData, writeSessionData } from "./session-file-io.js";
import { takePendingSourceSanitize } from "./session-db-import.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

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
    noteSuppressedError("session-store-sanitize.applyPendingSourceSanitize", error, "probe");
  }
}
