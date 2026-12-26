/**
 * Writing a sink file back: the anchor's bytes at its path, and what stands in
 * the way set aside rather than deleted.
 */

import { lstatSync, realpathSync, renameSync, rmSync, writeFileSync, type Stats } from "node:fs";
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

/**
 * The anchor's bytes at the path. Through a link only where `throughLink` says
 * the path is still the link it was when it was anchored: a link put there
 * since could point anywhere. Whatever else is at the path now is set aside
 * first; its place is returned.
 */
export function writeAnchor(
  abs: string,
  bytes: Buffer,
  throughLink: boolean,
  holdDir: string | undefined
): string | undefined {
  const now = lstatOrUndefined(abs);
  const keep = now?.isFile() === true || (now?.isSymbolicLink() === true && throughLink);
  const heldAt = now && !keep ? setAside(abs, holdDir) : undefined;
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
 * Moves what is at the path into `holdDir` and returns its new place; deletes
 * it where there is nowhere to keep it.
 */
export function setAside(abs: string, holdDir: string | undefined): string | undefined {
  if (!lstatOrUndefined(abs)) return undefined;
  if (holdDir) {
    try {
      heldCount += 1;
      const heldAt = path.join(holdDir, `${Date.now()}-${heldCount}-${path.basename(abs)}.held`);
      renameSync(abs, heldAt);
      return heldAt;
    } catch (error) {
      noteSuppressedError("sink-restore.setAside", error, "best-effort");
    }
  }
  rmSync(abs, { force: true, recursive: true });
  return undefined;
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
