/**
 * Workplans a backup restore could not place yet: the archive named a project
 * folder this machine did not know, so its plans wait under the data folder
 * (`restored-workplans/<project id>/`, with the folder they belong to in
 * `root.json`) until a conversation opens that folder (`store.ts`).
 */
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import { projectStateId, rootIdentity } from "../../project-state/project-state-dir.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";

export const RESTORED_WORKPLANS_DIR = "restored-workplans";
export const RESTORED_ROOT_FILE = "root.json";

export function restoredWorkplansDir(configDir: string, root: string): string {
  return path.join(configDir, RESTORED_WORKPLANS_DIR, projectStateId(rootIdentity(root)));
}

/**
 * How long a staged folder waits for its project to be opened. A restore is a
 * one-off event; a project nobody opens within a month is not one the user
 * works in, and the archive still holds the plans.
 * @provenance design
 */
const STAGED_WORKPLAN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Removes staged folders whose restore is older than {@link STAGED_WORKPLAN_MAX_AGE_MS}. */
export function sweepStaleRestoredWorkplans(configDir: string, nowMs: number = Date.now()): void {
  const base = path.join(configDir, RESTORED_WORKPLANS_DIR);
  try {
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(base, entry.name);
      const stamp = statSync(path.join(dir, RESTORED_ROOT_FILE), { throwIfNoEntry: false });
      const written = stamp ?? statSync(dir);
      if (nowMs - written.mtimeMs > STAGED_WORKPLAN_MAX_AGE_MS) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  } catch (error) {
    noteSuppressedError("restored-workplans.sweep", error, "best-effort");
  }
}

/** Whether the staged folder of `root` records exactly `root` as its project. */
export function stagedRootMatches(stagedDir: string, root: string): boolean {
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(path.join(stagedDir, RESTORED_ROOT_FILE), "utf8")
    );
    return (
      isRecord(parsed) &&
      typeof parsed.root === "string" &&
      rootIdentity(parsed.root) === rootIdentity(root)
    );
  } catch (error) {
    noteSuppressedError("restored-workplans.stagedRootMatches", error, "probe");
    return false;
  }
}
