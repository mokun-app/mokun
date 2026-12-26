/**
 * Writing a sink file back: the anchor's bytes at its path, and what stands in
 * the way set aside rather than deleted.
 */

import {
  cpSync,
  lstatSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
  type Stats
} from "node:fs";
import path from "node:path";

import { getGlobalSkillDiscoveryDirs, getHomeDir } from "../../utils/skill-paths.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

function lstatOrUndefined(abs: string): Stats | undefined {
  try {
    return lstatSync(abs);
  } catch (error) {
    noteSuppressedError("sink-restore.lstat", error, "probe");
    return undefined;
  }
}

/** Where a path that is a link leads; undefined for a plain file and for a link that leads nowhere. */
export function linkTarget(abs: string): string | undefined {
  if (!lstatOrUndefined(abs)?.isSymbolicLink()) return undefined;
  try {
    return realpathSync(abs);
  } catch (error) {
    noteSuppressedError("sink-restore.linkTarget", error, "probe");
    return undefined;
  }
}

/** Where a file that must go is kept: a folder, or nowhere at all (`"delete"`). */
export type Hold = { dir: string | undefined } | "delete";

/**
 * The anchor's bytes at the path, written in place only where the path still
 * names the file that was anchored: through a link that was the link then
 * (`throughLink`), into the same file (`sameFile`). A link put there since
 * could point anywhere, and a file put there since can be another file's
 * second name. Whatever else is at the path is set aside first; its place is
 * returned.
 */
export function writeAnchor(
  abs: string,
  bytes: Buffer,
  inPlace: { throughLink: boolean; sameFile: boolean },
  hold: Hold
): string | undefined {
  const now = lstatOrUndefined(abs);
  const keep = now?.isSymbolicLink() ? inPlace.throughLink : now?.isFile() && inPlace.sameFile;
  const heldAt = now && !keep ? setAside(abs, hold) : undefined;
  try {
    writeFileSync(abs, bytes);
  } catch (error) {
    // A file made read-only is replaced: the folder decides who may do that.
    noteSuppressedError("sink-restore.writeAnchor", error, "best-effort");
    rmSync(abs, { force: true });
    writeFileSync(abs, bytes);
  }
  return heldAt;
}

let heldCount = 0;

/**
 * Moves what is at the path into the hold folder and returns its new place.
 * Deleted only where the caller has nowhere to keep anything; where a hold
 * folder was expected and the move fails, this throws and the file stays.
 */
export function setAside(abs: string, hold: Hold): string | undefined {
  if (!lstatOrUndefined(abs)) return undefined;
  if (hold === "delete") {
    rmSync(abs, { force: true, recursive: true });
    return undefined;
  }
  if (!hold.dir) throw new Error(`no folder to keep ${path.basename(abs)} in`);
  heldCount += 1;
  const heldAt = path.join(hold.dir, `${Date.now()}-${heldCount}-${path.basename(abs)}.held`);
  try {
    renameSync(abs, heldAt);
  } catch (error) {
    // Another volume: copied there, then removed here.
    noteSuppressedError("sink-restore.setAside", error, "best-effort");
    cpSync(abs, heldAt, { recursive: true, verbatimSymlinks: true });
    rmSync(abs, { force: true, recursive: true });
  }
  return heldAt;
}

/** The user's own skill and agent folders and their global instruction file: loaded in every project. */
export function standingHomeLocations(): { dirs: string[]; files: string[] } {
  const home = getHomeDir();
  if (!home) return { dirs: [], files: [] };
  return {
    dirs: [...getGlobalSkillDiscoveryDirs(), path.join(home, ".claude", "agents")],
    files: [path.join(home, ".mokun", "AGENTS.md")]
  };
}
