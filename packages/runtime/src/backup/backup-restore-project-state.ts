/**
 * Restoring workplans into project folders, and parking those of unknown folders.
 */
import path from "node:path";
import type { MokunBackupManifest } from "./backup-include.js";
import {
  RESTORED_WORKPLANS_DIR,
  sweepStaleRestoredWorkplans,
  restoredWorkplansDir,
  RESTORED_ROOT_FILE
} from "../agent/workplan/restored-workplans.js";
import { PROJECT_STATE_DIR, isDirectory, isProjectStatePath } from "./backup-project-state.js";
import { rootIdentity } from "../project-state/project-state-dir.js";
import { workplanFileIsReadable } from "../agent/workplan/store.js";
import { openHarnessOwnedDirSync } from "../utils/harness-fs.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { writeFile } from "node:fs/promises";
import type { Applier } from "./backup-restore-applier.js";
import { exists } from "./backup-restore-journal.js";

/**
 * Workplans return only to project folders this machine knew before the
 * restore; the archive's own root list decides nothing. The plans of any other
 * root wait under the data folder (`restored-workplans.ts`) after the same
 * validation, and are reported as skipped until a conversation opens that folder.
 */
export async function restoreProjectState(
  applier: Applier,
  archived: string[],
  manifest: MokunBackupManifest,
  knownRoots: ReadonlySet<string>
): Promise<{ written: number; skippedRoots: string[]; unreadable: number }> {
  let written = 0;
  let unreadable = 0;
  const skippedRoots: string[] = [];
  // A replace restore is the new truth: plans staged by an earlier restore go
  // aside (undoable); a merge only drops staging nobody opened for long.
  if (applier.mode === "replace") {
    await applier.setAside(path.join(applier.configDir, RESTORED_WORKPLANS_DIR));
  } else {
    sweepStaleRestoredWorkplans(applier.configDir);
  }
  for (const project of manifest.projects ?? []) {
    const prefix = `${PROJECT_STATE_DIR}/${project.id}/`;
    const staged = archived.filter((name) => name.startsWith(prefix));
    const known = knownRoots.has(rootIdentity(project.root));
    if (!known) {
      if (await stageUnknownProject(applier, project.root, prefix, staged)) {
        skippedRoots.push(project.root);
      }
      continue;
    }
    if (!(await isDirectory(project.root))) continue;
    for (const name of staged) {
      const rel = name.slice(prefix.length);
      if (!isProjectStatePath(rel)) continue;
      const dest = path.join(project.root, ...rel.split("/"));
      if (applier.mode === "merge" && (await exists(dest))) continue;
      // Counted only here, where the plan would otherwise have been written.
      if (!workplanFileIsReadable(path.join(applier.stageDir, ...name.split("/")))) {
        unreadable += 1;
        continue;
      }
      try {
        openHarnessOwnedDirSync(project.root, path.posix.dirname(rel));
      } catch (error) {
        noteSuppressedError("backup-restore-project-state.projectStateDir", error, "best-effort");
        continue;
      }
      await applier.place(name, dest, project.root);
      written += 1;
    }
  }
  return { written, skippedRoots, unreadable };
}

/** Parks the valid workplans of a folder this machine does not know; true when any were kept. */
async function stageUnknownProject(
  applier: Applier,
  root: string,
  prefix: string,
  staged: string[]
): Promise<boolean> {
  const resolved = path.resolve(root);
  const dir = restoredWorkplansDir(applier.configDir, resolved);
  let kept = 0;
  for (const name of staged) {
    const rel = name.slice(prefix.length);
    if (!isProjectStatePath(rel)) continue;
    if (!workplanFileIsReadable(path.join(applier.stageDir, ...name.split("/")))) continue;
    const dest = path.join(dir, ...rel.split("/"));
    if (applier.mode === "merge" && (await exists(dest))) continue;
    await applier.place(name, dest, applier.configDir);
    kept += 1;
  }
  if (kept === 0) return staged.length > 0;
  const rootRel = `${prefix}${RESTORED_ROOT_FILE}`;
  const rootStage = path.join(applier.stageDir, ...rootRel.split("/"));
  await writeFile(rootStage, JSON.stringify({ root: resolved }), "utf8");
  await applier.place(rootRel, path.join(dir, RESTORED_ROOT_FILE), applier.configDir);
  return true;
}
