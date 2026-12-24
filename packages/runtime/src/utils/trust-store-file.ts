/**
 * Per-user trust stores in Mokun's global config dir: the file helpers every
 * trust store shares, and the key a workspace is filed under.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "./atomic-write.js";

export function workspaceTrustKey(workspaceRoot: string): string {
  return crypto.createHash("sha256").update(workspaceRoot).digest("hex").slice(0, 16);
}

/**
 * Read a per-user trust store from Mokun's global config dir. Trust decisions
 * live there, never in the workspace: a cloned repo must not ship its own
 * consent. Missing or unreadable → `fallback()` (callers treat it as untrusted).
 */
export function readTrustStoreFile<T>(configDir: string, fileName: string, fallback: () => T): T {
  try {
    return JSON.parse(fs.readFileSync(path.join(configDir, fileName), "utf8")) as T;
  } catch {
    return fallback();
  }
}

/** Atomic, owner-only (0600) write of a trust store in Mokun's global config dir. */
export function writeTrustStoreFile(configDir: string, fileName: string, store: unknown): void {
  const file = path.join(configDir, fileName);
  writeFileAtomic(file, JSON.stringify(store, null, 2), { mode: 0o600 });
}
