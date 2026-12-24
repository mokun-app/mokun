/**
 * How an installed skill folder is put in place, and what becomes of the one it
 * replaces. Every install leaves a record with a digest of the files it wrote,
 * so a later one can tell an untouched copy from the user's own work.
 */

import { createHash, randomBytes } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { INSTALL_STAGING_PREFIX } from "./skill-package-source.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** The install record in a skill folder; not part of the skill's content. */
export const SKILL_PROVENANCE_FILE = ".mokun-skill-provenance.json";

/** Folder in a skill root that keeps what an install replaced; no walk reads it as skills. */
const REPLACED_DIR = `${INSTALL_STAGING_PREFIX}replaced`;

/**
 * Entries that are not the skill's content: what the system writes by itself,
 * and a repository's own store (`hasOwnRepository` still protects that).
 */
const UNCOUNTED_ENTRIES: ReadonlySet<string> = new Set([
  ".DS_Store",
  "Thumbs.db",
  "desktop.ini",
  "__pycache__",
  ".git"
]);

/** The record of a package or folder the user installed from their own disk. */
export const LOCAL_INSTALL_ORIGIN = { provider: "local" } as const;

/** Whether `file` is the record of a local install; unreadable or unknown is no. */
export function isLocalInstallRecord(file: string): boolean {
  try {
    const parsed = JSON.parse(readFileSync(file, "utf-8")) as { provider?: unknown } | null;
    return parsed?.provider === LOCAL_INSTALL_ORIGIN.provider;
  } catch (error) {
    noteSuppressedError("skill-install-swap.isLocalInstallRecord", error, "probe");
    return false;
  }
}

const hasRepository = (folder: string): boolean => existsSync(path.join(folder, ".git"));

/** A digest of what a skill folder holds, without the install record and uncounted entries. */
export function skillContentDigest(root: string): string {
  const hash = createHash("sha256");
  for (const rel of readdirSync(root, { recursive: true, encoding: "utf-8" }).sort()) {
    if (rel === SKILL_PROVENANCE_FILE) continue;
    if (rel.split(path.sep).some((part) => UNCOUNTED_ENTRIES.has(part))) continue;
    const full = path.join(root, rel);
    const stat = lstatSync(full);
    hash.update(`${rel.split(path.sep).join("/")}\0`);
    if (stat.isFile()) hash.update(`${stat.mode & 0o111 ? "x" : "-"}\0`).update(readFileSync(full));
    else if (stat.isSymbolicLink()) hash.update(readlinkSync(full));
  }
  return hash.digest("hex");
}

/** Whether the replaced folder holds anything the new one does not; unreadable counts as yes. */
function differs(previous: string, installed: string): boolean {
  // A repository the install did not bring is history the digest does not see.
  if (hasRepository(previous) && !isUntouchedInstall(previous)) return true;
  try {
    return skillContentDigest(previous) !== skillContentDigest(installed);
  } catch (error) {
    noteSuppressedError("skill-install-swap.differs", error, "probe");
    return true;
  }
}

/**
 * Whether the folder still holds exactly what an install wrote. No record, a
 * record without a digest or an unreadable one, or a repository the install did
 * not bring: it may be the user's work.
 */
function isUntouchedInstall(folder: string): boolean {
  const record = path.join(folder, SKILL_PROVENANCE_FILE);
  if (!existsSync(record)) return false;
  try {
    const parsed = JSON.parse(readFileSync(record, "utf-8")) as {
      contentDigest?: unknown;
      repository?: unknown;
    };
    if (hasRepository(folder) && parsed.repository !== true) return false;
    return parsed.contentDigest === skillContentDigest(folder);
  } catch (error) {
    noteSuppressedError("skill-install-swap.isUntouchedInstall", error, "probe");
    return false;
  }
}

/**
 * Where a replaced folder goes: the first free name. An untouched install may
 * take the place of a kept one that is untouched too; a folder the user wrote
 * or changed is never overwritten.
 */
function replacedSlot(dir: string, name: string, untouched: boolean): string {
  for (let n = 1; ; n += 1) {
    // `~` is no skill id character, so a counter cannot meet another skill's name.
    const slot = path.join(dir, n === 1 ? name : `${name}~${n}`);
    if (!lstatSync(slot, { throwIfNoEntry: false })) return slot;
    if (untouched && isUntouchedInstall(slot)) return slot;
  }
}

/**
 * A skill folder of the same name may be the user's own work, so one that
 * differs is moved aside instead of deleted. Of the untouched installs only the
 * latest replaced one is kept.
 */
function keepReplaced(previous: string, installPath: string): void {
  const dir = path.join(path.dirname(installPath), REPLACED_DIR);
  mkdirSync(dir, { recursive: true });
  const kept = replacedSlot(dir, path.basename(installPath), isUntouchedInstall(previous));
  rmSync(kept, { recursive: true, force: true });
  renameSync(previous, kept);
  console.warn(`[skills] ${installPath} was replaced; the earlier folder is kept at ${kept}`);
}

function writeInstallRecord(folder: string, origin: object): void {
  const record = path.join(folder, SKILL_PROVENANCE_FILE);
  // A package may bring its own record, even as a link: it is never written through.
  rmSync(record, { recursive: true, force: true });
  const content = {
    ...origin,
    contentDigest: skillContentDigest(folder),
    ...(hasRepository(folder) ? { repository: true } : {})
  };
  writeFileSync(record, `${JSON.stringify(content, null, 2)}\n`, "utf-8");
}

/**
 * Put `skillRoot` at `installPath` without a moment in which neither the old
 * nor the new copy exists: copy beside the target, swap by rename, and put the
 * old copy back if the swap fails. A failed copy leaves the installed skill
 * as it was. The old copy is kept (`keepReplaced`) unless the new one equals it.
 * `origin` says where the skill came from and goes into the install record.
 */
export function replaceInstalledSkill(
  skillRoot: string,
  installPath: string,
  origin: object
): void {
  const stamp = randomBytes(4).toString("hex");
  const staged = path.join(path.dirname(installPath), `${INSTALL_STAGING_PREFIX}${stamp}-new`);
  const previous = path.join(path.dirname(installPath), `${INSTALL_STAGING_PREFIX}${stamp}-old`);
  try {
    // verbatimSymlinks: keep in-package relative links relative instead of
    // re-pointing them at the (soon deleted) staging directory.
    cpSync(skillRoot, staged, { recursive: true, verbatimSymlinks: true });
    writeInstallRecord(staged, origin);
    const hadPrevious = existsSync(installPath);
    if (hadPrevious) renameSync(installPath, previous);
    try {
      renameSync(staged, installPath);
    } catch (error) {
      if (hadPrevious) renameSync(previous, installPath);
      throw error;
    }
    if (hadPrevious && differs(previous, installPath)) keepReplaced(previous, installPath);
    rmSync(previous, { recursive: true, force: true });
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}
