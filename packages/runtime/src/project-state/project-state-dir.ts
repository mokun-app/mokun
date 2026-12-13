/**
 * Where Mokun keeps a project's volatile, regenerable state (checkpoints and
 * the shell snapshot repository, scratch, caches): in Mokun's own data folder,
 * `<config dir>/projects/<project id>/`, never in the project. Test runners,
 * compilers and linters scan whatever sits in the project folder, whatever an
 * ignore file says, so a pre-image of `a.test.ts` there gets run.
 *
 * What the user authors (settings, permission rules, hooks, MCP config, agent
 * definitions, skills, conventions) and what the user opens (deliverables) stay
 * in the project's `.mokun` folder. This module is the one resolver for the moved
 * state; no other module spells the location.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { mokunConfigDir } from "../tools/document/config-dir.js";
import {
  canonicalizeFsPath,
  protectedWriteTargetReason
} from "../tools/workspace-write/path-identity.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Folder of the per-project state directories inside the config dir. */
export const PROJECT_STATE_DIR_NAME = "projects";
/** Names the project folder a state directory belongs to. */
export const PROJECT_STATE_ROOT_FILE = "root.json";
/** Run folders of the checkpoint plane, inside the state directory. */
export const CHECKPOINT_STATE_ENTRY = "checkpoints";
/** The shell snapshot repository, inside the state directory. */
export const GHOST_STATE_ENTRY = "ghost";

/** The id a project folder has in an archive, in the staging folder and in its state directory name. */
export function projectStateId(root: string): string {
  return createHash("sha256").update(root).digest("hex").slice(0, 16);
}

/** The folder itself, links followed (a project root is opened, not deleted); unchanged when absent. */
export function followedRoot(root: string): string {
  try {
    return realpathSync(root);
  } catch (error) {
    noteSuppressedError("project-state-dir.followedRoot", error, "probe");
    return path.resolve(root);
  }
}

/** One spelling per project folder: a symlink, `/private` prefix or volume case does not make another. */
export function rootIdentity(root: string): string {
  return canonicalizeFsPath(followedRoot(root)).key;
}

/** The state directory of `root`; not created. */
export function projectStateDir(root: string, configDir: string = mokunConfigDir()): string {
  return path.join(configDir, PROJECT_STATE_DIR_NAME, projectStateId(rootIdentity(root)));
}

/** `projectStateDir` with its folder created and named in `root.json`, so an orphaned one can be told from a live one. */
export function ensureProjectStateDir(root: string, configDir: string = mokunConfigDir()): string {
  const dir = projectStateDir(root, configDir);
  mkdirSync(dir, { recursive: true });
  const rootFile = path.join(dir, PROJECT_STATE_ROOT_FILE);
  if (!existsSync(rootFile)) {
    try {
      writeFileAtomic(rootFile, JSON.stringify({ root: followedRoot(root) }), { durable: false });
    } catch (error) {
      noteSuppressedError("project-state-dir.rootFile", error, "best-effort");
    }
  }
  return dir;
}

/** A named entry (`checkpoints`, `tmp`, ...) of the project's state directory; not created. */
export function projectStatePath(
  root: string,
  entry: string,
  configDir: string = mokunConfigDir()
): string {
  return path.join(projectStateDir(root, configDir), entry);
}

/**
 * Text of a file in the project's state dir, or null when it is missing or
 * larger than `maxBytes` (a cache then reads as absent and is rebuilt). The
 * folder is Mokun's own, so unlike a read below the workspace it needs no
 * link confinement.
 */
export function readProjectStateText(
  root: string,
  entry: string,
  maxBytes: number,
  configDir: string = mokunConfigDir()
): string | null {
  const file = projectStatePath(root, entry, configDir);
  try {
    if (statSync(file).size > maxBytes) return null;
    return readFileSync(file, "utf8");
  } catch (error) {
    noteSuppressedError("project-state-dir.readProjectStateText", error, "probe");
    return null;
  }
}

/**
 * `protectedWriteTargetReason` plus the moved state: a write root that
 * contains the data folder (a granted home) must not let a file tool reach
 * the rewind store of a project.
 */
export function protectedWriteReason(
  target: string,
  writeRoots: readonly string[],
  configDir: string = mokunConfigDir()
): string | null {
  const legacy = protectedWriteTargetReason(target, writeRoots);
  if (legacy) return legacy;
  const subject = canonicalizeFsPath(target);
  const state = canonicalizeFsPath(path.join(configDir, PROJECT_STATE_DIR_NAME));
  if (subject.key === state.key || subject.key.startsWith(state.key + path.sep)) {
    return "it is inside Mokun's project state";
  }
  if (state.key.startsWith(subject.key + path.sep)) {
    return "it contains Mokun's project state";
  }
  return null;
}
