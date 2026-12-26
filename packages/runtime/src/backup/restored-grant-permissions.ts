/**
 * Folder access kept outside the projects: the folders remembered from "always
 * allow", and the path rules of the user's permission file, whose allow answers
 * the path-boundary question the same way.
 */

import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { loadAllowedPathEntries, saveAllowedPathEntries } from "../permissions/path-allowlist.js";
import { absoluteGlob } from "../tools/approval/permission-path-match.js";
import { parsePermissionRule } from "../permissions/permission-rule-parse.js";
import { isRecord } from "../utils/unknown-record.js";
import { ownedGrant, passes, setAsideUnlessActive, type Sieve } from "./restored-grant-sieve.js";
import { readJsonRecord, type RestoredGrant } from "./restored-grant-store.js";

const ALLOWED_PATHS_FILE = "allowed-write-paths.json";
const PERMISSIONS_FILE = "permissions.json";
/** Stands for whichever workspace a relative rule is evaluated in. */
const ANY_WORKSPACE = "/any-workspace";

export interface PermissionSieveInput {
  configDir: string;
  stageDir: string;
  mode: "merge" | "replace";
  archived: string[];
}

const landing = (input: PermissionSieveInput, file: string): boolean =>
  input.mode === "replace" || !existsSync(path.join(input.configDir, file));

function allowedGrant(entry: {
  pathPrefix: string;
  access: "read" | "write";
  project?: string;
}): RestoredGrant {
  return {
    ...ownedGrant({ type: "app", id: "", roots: [] }, "allowed-path", entry.pathPrefix),
    access: entry.access,
    ...(entry.project ? { project: entry.project } : {})
  };
}

function sieveAllowedPaths(sieve: Sieve, input: PermissionSieveInput): void {
  if (!input.archived.includes(ALLOWED_PATHS_FILE)) return;
  const lands = landing(input, ALLOWED_PATHS_FILE);
  const entries = loadAllowedPathEntries(input.stageDir);
  const kept = entries.filter((entry) => {
    const roots = entry.project ? [entry.project] : [];
    return passes(sieve, { type: "app", id: "", roots }, allowedGrant(entry), lands);
  });
  if (kept.length !== entries.length) saveAllowedPathEntries(input.stageDir, kept);
}

/** True for an allow rule that lets a file tool or an upload reach outside the workspace. */
function reachesOutside(raw: string): boolean {
  const pattern = parsePermissionRule(raw, "allow", "user")?.pattern;
  if (pattern?.kind === "file") return true;
  if (pattern?.kind !== "path") return false;
  const glob = path.posix.normalize(absoluteGlob(pattern.glob, ANY_WORKSPACE));
  return !glob.startsWith(`${ANY_WORKSPACE}/`);
}

function ruleGrant(raw: string): RestoredGrant {
  return {
    ...ownedGrant({ type: "app", id: "", roots: [] }, "permission-rule", raw.trim()),
    access: raw.trim().startsWith("Read(") ? "read" : "write"
  };
}

function allowRules(dir: string): {
  file: Record<string, unknown>;
  permissions: Record<string, unknown>;
  allow: unknown[];
} | null {
  const file = readJsonRecord(path.join(dir, PERMISSIONS_FILE));
  const permissions = file?.permissions;
  if (!file || !isRecord(permissions) || !Array.isArray(permissions.allow)) return null;
  return { file, permissions, allow: permissions.allow };
}

async function sievePermissionRules(sieve: Sieve, input: PermissionSieveInput): Promise<void> {
  if (!input.archived.includes(PERMISSIONS_FILE)) return;
  const staged = allowRules(input.stageDir);
  if (!staged) return;
  const lands = landing(input, PERMISSIONS_FILE);
  const kept = staged.allow.filter(
    (raw) =>
      typeof raw !== "string" ||
      !reachesOutside(raw) ||
      setAsideUnlessActive(sieve, ruleGrant(raw), lands)
  );
  if (kept.length === staged.allow.length) return;
  const next = { ...staged.file, permissions: { ...staged.permissions, allow: kept } };
  const text = JSON.stringify(next, null, 2);
  await writeFile(path.join(input.stageDir, PERMISSIONS_FILE), text, "utf8");
}

export async function sievePermissions(sieve: Sieve, input: PermissionSieveInput): Promise<void> {
  sieveAllowedPaths(sieve, input);
  await sievePermissionRules(sieve, input);
}

/** The remembered folders and allow rules this machine holds. */
export function permissionGrantsHere(configDir: string): RestoredGrant[] {
  const remembered = loadAllowedPathEntries(configDir).flatMap((entry) => {
    const grant = allowedGrant(entry);
    // A folder remembered for writing covers reading it too.
    return [grant, { ...grant, access: "read" as const }];
  });
  const rules = (allowRules(configDir)?.allow ?? []).flatMap((raw) =>
    typeof raw === "string" ? [ruleGrant(raw)] : []
  );
  return [...remembered, ...rules];
}
