/**
 * Session file primitives — persistence roots, envelope read/write, quarantine
 * and read-modify-write. Extracted from `session-store.ts` (which keeps the
 * save / load / list / delete operations) to keep both under the ≥650 ratchet.
 */
import path from "node:path";
import { existsSync, readFileSync, renameSync } from "node:fs";
import { getGlobalConfigDirFromEnv } from "@mokun/core";
import { writeVersionedStoreSync } from "../utils/storage-kit.js";
import { isValidSessionId, resolveSessionFilePath } from "../chat/session-id.js";
import { isValidSessionData } from "./session-data-shape.js";
import { SessionStoreTranscriptCache } from "./session-store-transcript-cache.js";
import type { SessionData } from "./session-store.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

/** Session files use the storage-kit envelope (`schemaVersion` + `data`). */
export const SESSION_SCHEMA_VERSION = 1;
export const sessionTranscriptCache = new SessionStoreTranscriptCache();

export function getSessionsDir(): string {
  return path.join(getGlobalConfigDirFromEnv(), "sessions");
}

function getLegacySessionsDir(): string {
  const home = process.env.HOME || process.env.USERPROFILE || "";
  return path.join(home, ".mokun", "sessions");
}

export function getSessionSearchDirs(): string[] {
  return Array.from(new Set([getSessionsDir(), getLegacySessionsDir()]));
}

export function findSessionFile(id: string): string | null {
  if (!isValidSessionId(id)) return null;
  const preferred = resolveSessionFilePath(getSessionsDir(), id);
  if (existsSync(preferred)) return preferred;
  const legacy = resolveSessionFilePath(getLegacySessionsDir(), id);
  if (existsSync(legacy)) return legacy;
  return preferred;
}

/** Read session JSON — versioned envelope or bare legacy SessionData. */
export function readSessionData(
  filePath: string,
  options: { quarantine?: boolean } = {}
): SessionData | null {
  const quarantine = options.quarantine !== false;
  if (!existsSync(filePath)) return null;
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf-8");
  } catch (error) {
    noteSuppressedError("session-file-io.readSessionData", error, "probe");
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    if (quarantine) quarantineSessionFile(filePath);
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.schemaVersion === "number") {
    if (obj.schemaVersion > SESSION_SCHEMA_VERSION) return null;
    if (obj.schemaVersion < SESSION_SCHEMA_VERSION) {
      // No older versioned schemas yet — refuse rather than guess.
      return null;
    }
    if (isValidSessionData(obj.data)) return obj.data;
    if (quarantine) quarantineSessionFile(filePath);
    return null;
  }
  // Bare pre–storage-kit session JSON — accepted and rewritten on next save.
  return isValidSessionData(parsed) ? parsed : null;
}

export function writeSessionData(filePath: string, data: SessionData): void {
  writeVersionedStoreSync(filePath, SESSION_SCHEMA_VERSION, data, {
    validate: isValidSessionData,
    legacy: isValidSessionData
  });
}

function quarantineSessionFile(filePath: string): void {
  try {
    renameSync(filePath, `${filePath}.corrupt-${Date.now()}`);
  } catch (error) {
    // Quarantine is itself a best-effort step over an already-corrupt file:
    // racing writers or a vanished source make the rename fail benignly. The
    // original stays untouched either way — never treated as deletion success.
    console.error(`[session] could not quarantine ${filePath}: ${unknownErrorMessage(error)}`);
  }
}
