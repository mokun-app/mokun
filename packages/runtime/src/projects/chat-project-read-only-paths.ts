/** A chat project's read-only context paths: what a client may store and how the list changes. */

import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { findChatProject, saveChatProject } from "../chat/chat-project-index.js";

const MAX_PROJECT_ASSETS = 50; // @provenance cap

/** Whitelist read-only path entries (never trust arbitrary client JSON). */
export function sanitizeReadOnlyPaths(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  const out: unknown[] = [];
  for (const entry of value.slice(0, MAX_PROJECT_ASSETS)) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.path !== "string" || record.path.length === 0) continue;
    // Every entry carries the identity the clients key rows on (id, createdAt).
    out.push({
      id: typeof record.id === "string" && record.id ? record.id : randomBytes(6).toString("hex"),
      label:
        typeof record.label === "string" ? record.label : path.basename(record.path) || record.path,
      path: record.path,
      enabled: typeof record.enabled === "boolean" ? record.enabled : true,
      ...(typeof record.isDirectory === "boolean" ? { isDirectory: record.isDirectory } : {}),
      createdAt: typeof record.createdAt === "number" ? record.createdAt : Date.now() / 1000
    });
  }
  return out;
}

/**
 * The read-only path list with `sourcePath` appended. The client supplies a
 * path from the native picker grant (same trust model as session
 * `attachDocument`); files and directories are both allowed. De-dupes by
 * path; bounded by the shared asset cap. `entries` is absent when nothing
 * changes (an error, or a path already listed).
 */
export function withReadOnlyPath(
  existingEntries: unknown,
  sourcePath: string,
  label?: string
): { success: boolean; path?: string; entries?: unknown[]; error?: string } {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(sourcePath);
  } catch {
    return { success: false, error: "path not found" };
  }
  const existing: unknown[] = Array.isArray(existingEntries) ? existingEntries : [];
  if (existing.length >= MAX_PROJECT_ASSETS) {
    return { success: false, error: "read-only path list is full" };
  }
  const entry = sanitizeReadOnlyPaths([
    {
      path: sourcePath,
      ...(label ? { label } : {}),
      isDirectory: stat.isDirectory()
    }
  ])[0];
  if (
    !entry ||
    typeof entry !== "object" ||
    typeof (entry as { path?: unknown }).path !== "string"
  ) {
    return { success: false, error: "invalid path" };
  }
  const resolvedPath = (entry as { path: string }).path;
  const duplicate = existing.some(
    (item) => item && typeof item === "object" && (item as { path?: unknown }).path === resolvedPath
  );
  if (duplicate) return { success: true, path: resolvedPath };
  return { success: true, path: resolvedPath, entries: [...existing, entry] };
}

/** Drop one read-only path entry from a project's manifest. */
export function removeChatProjectReadOnlyPath(
  configDir: string,
  id: string,
  entryPath: string
): { success: boolean; error?: string } {
  const record = findChatProject(configDir, id);
  if (!record) return { success: false, error: "project not found" };
  const entries = Array.isArray(record.readOnlyPaths) ? record.readOnlyPaths : [];
  const next = entries.filter(
    (entry) =>
      !(entry && typeof entry === "object" && (entry as { path?: unknown }).path === entryPath)
  );
  if (next.length === entries.length) return { success: false, error: "path not listed" };
  saveChatProject(configDir, { ...record, readOnlyPaths: next, updatedAt: Date.now() / 1000 });
  return { success: true };
}

/** Append a read-only context path to a project's manifest (`withReadOnlyPath`). */
export function attachChatProjectReadOnlyPath(
  configDir: string,
  id: string,
  sourcePath: string,
  label?: string
): { success: boolean; path?: string; error?: string } {
  const record = findChatProject(configDir, id);
  if (!record) return { success: false, error: "project not found" };
  const { entries, ...result } = withReadOnlyPath(record.readOnlyPaths, sourcePath, label);
  if (entries) {
    saveChatProject(configDir, { ...record, readOnlyPaths: entries, updatedAt: Date.now() / 1000 });
  }
  return result;
}
