/**
 * Persisted "always allow this folder" answers, scoped by access: a write
 * remember covers reads and writes; a read remember covers reads only (it
 * never silently becomes write consent).
 *
 * The sibling of `shell-allowlist-policy.ts`, for the other half of the threat
 * model: *writing outside the workspace is allowed —
 * but only after a question, with an "always allow this path" button.* The
 * question existed as a `PathBoundaryVerdict` of `ask` and `PolicyRule` already
 * understood `pathPrefix`, but nothing could ever create such a rule, so the ask
 * was decided as a refusal everywhere it was raised.
 *
 * Deliberately NOT modelled on the shell allowlist in one respect: there is no
 * "flagged commands can never be remembered" carve-out here. A folder is a
 * folder — the user picked it, it does not become more dangerous on the
 * fiftieth write the way `rm -rf` does on the fiftieth click.
 */

import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import type { PolicyAccess, PolicyRule } from "./policy-engine.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { trimTrailing } from "../utils/char-trim.js";

const ALLOWED_WRITE_PATHS_FILE = "allowed-write-paths.json";

export interface AllowedPathEntry {
  pathPrefix: string;
  access: PolicyAccess;
  /** Project the answer was given in; absent (older entries) = every project. */
  project?: string;
}

function filePath(configDir: string): string {
  return path.join(configDir, ALLOWED_WRITE_PATHS_FILE);
}

/** Tolerant v2 decode: `{path, access}` rows; a legacy bare string carries no access and loads as read. */
function normalizeAllowedPathEntries(value: unknown): AllowedPathEntry[] {
  if (!Array.isArray(value)) return [];
  const out: AllowedPathEntry[] = [];
  for (const raw of value) {
    let pathPrefix: string | undefined;
    // Fail closed: consent that never named its access must not grant writes.
    let access: PolicyAccess = "read";
    let project: string | undefined;
    if (typeof raw === "string") {
      pathPrefix = raw;
    } else if (raw && typeof raw === "object") {
      const record = raw as {
        path?: unknown;
        pathPrefix?: unknown;
        access?: unknown;
        project?: unknown;
      };
      // In-memory entries carry `pathPrefix`; the on-disk v2 row used `path`.
      const rawPath = typeof record.path === "string" ? record.path : record.pathPrefix;
      if (typeof rawPath === "string") pathPrefix = rawPath;
      if (record.access === "read" || record.access === "write") access = record.access;
      if (typeof record.project === "string" && record.project.trim()) project = record.project;
    }
    if (!pathPrefix) continue;
    const trimmed = trimTrailing(pathPrefix.trim(), "/");
    if (!trimmed) continue;
    const existing = out.findIndex(
      (entry) => entry.pathPrefix === trimmed && entry.project === project
    );
    const entry: AllowedPathEntry = {
      pathPrefix: trimmed,
      access,
      ...(project ? { project } : {})
    };
    if (existing >= 0) {
      // Same folder remembered for both kinds keeps the stronger consent.
      if (access === "write") out[existing] = entry;
      continue;
    }
    out.push(entry);
  }
  return out;
}

export function loadAllowedPathEntries(configDir: string): AllowedPathEntry[] {
  const target = filePath(configDir);
  if (!existsSync(target)) return [];
  try {
    const raw = JSON.parse(readFileSync(target, "utf8")) as unknown;
    if (Array.isArray(raw)) return normalizeAllowedPathEntries(raw);
    if (raw && typeof raw === "object") {
      return normalizeAllowedPathEntries(
        (raw as { allowedWritePaths?: unknown }).allowedWritePaths
      );
    }
  } catch (error) {
    // A corrupt file must not disable writing inside the workspace; the boundary
    // simply falls back to asking again.
    noteSuppressedError("path-allowlist.loadAllowedPathEntries", error);
  }
  return [];
}

export function saveAllowedPathEntries(configDir: string, entries: AllowedPathEntry[]): void {
  mkdirSync(configDir, { recursive: true });
  writeFileAtomic(
    filePath(configDir),
    JSON.stringify(
      {
        schemaVersion: 2,
        allowedWritePaths: normalizeAllowedPathEntries([...entries])
      },
      null,
      2
    )
  );
}

/** Stable id so re-remembering the same folder (in the same project) replaces rather than appends. */
export function pathAllowRuleId(
  pathPrefix: string,
  access: PolicyAccess = "write",
  project?: string
): string {
  return `allow-${access}-path${project ? `@${project}` : ""}:${pathPrefix}`;
}

/**
 * The project a remembered folder is tied to: none for a READ of the OS temp
 * folder (scratch output, logs — never part of one project), else `project`.
 */
export function rememberedProjectFor(
  pathPrefix: string,
  access: PolicyAccess,
  project: string
): string | undefined {
  if (access !== "read") return project;
  const tempRoots = ["/tmp", "/var/tmp", os.tmpdir()].flatMap((root) => {
    try {
      return [root, realpathSync(root)];
    } catch (error) {
      noteSuppressedError("path-allowlist.rememberedProjectFor", error, "probe");
      return [root];
    }
  });
  const candidate = path.resolve(pathPrefix);
  const inTemp = tempRoots.some(
    (root) => candidate === root || candidate.startsWith(root + path.sep)
  );
  return inTemp ? undefined : project;
}

/** The remembered folders that answer for `project`: its own, and the ones remembered for every project. */
export function allowedPathEntriesForProject(
  entries: readonly AllowedPathEntry[],
  project: string
): AllowedPathEntry[] {
  return entries.filter((entry) => entry.project === undefined || entry.project === project);
}

export function buildPathAllowRules(entries: readonly AllowedPathEntry[]): PolicyRule[] {
  return normalizeAllowedPathEntries([...entries]).map((entry) => ({
    id: pathAllowRuleId(entry.pathPrefix, entry.access, entry.project),
    decision: "allow" as const,
    pathPrefix: entry.pathPrefix,
    access: entry.access,
    ...(entry.project ? { project: entry.project } : {})
  }));
}
