/**
 * Host-owned snapshots of approved skill-hook packages.
 *
 * Eligible skills live in the workspace, which the sandboxed model can write,
 * so a check of the live package followed by a spawn from it is a race the
 * model can win (swap `scripts/check.sh` in between). Approved hooks therefore
 * never run from the workspace: when the user approves a package, Mokun copies
 * it to (`skill-hook-snapshot-paths.ts`)
 *
 *   ~/.mokun/skill-hook-snapshots/<workspaceTrustKey>/<safe skill id>/<hash>/
 *     package/        the copy `${CLAUDE_SKILL_DIR}` points at
 *     snapshot.json   { version, skillId, trustHash, sourceDir }
 *
 * — outside every path the shell sandbox may write (pinned in
 * `skill-hook-trust-store.test.ts`). That protection holds only while the
 * shell sandbox is on and enforces per-spawn write roots (Seatbelt / bwrap);
 * skill hooks themselves run inside that sandbox (`hooks/skill-hook-spawn.ts`),
 * so they cannot write the copy either.
 * The copy is verified by construction: its digest is computed from the bytes
 * actually written and must reproduce the approved trust hash, otherwise it is
 * discarded. Links are copied verbatim and then resolved by the kernel inside
 * the copy: a link that dangles or resolves outside the copied package makes
 * the package unpinnable (a dangling link could later be completed from a
 * writable place — a post-approval swap). The package listing and its bounds
 * are `skill-hook-package-digest.ts`'s, so the digest covers everything the
 * snapshot holds. A new approval for a skill prunes its older snapshots;
 * revoking consent removes them.
 */

import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  isExecutableMode,
  listSkillHookPackage,
  readSkillHookPackageFile,
  SKILL_HOOK_PACKAGE_MAX_BYTES,
  SkillHookPackageDigest
} from "./skill-hook-package-digest.js";
import {
  SKILL_HOOK_SNAPSHOT_PACKAGE_DIR as PACKAGE_DIR,
  SKILL_HOOK_TRUST_HASH_RE as TRUST_HASH_RE,
  skillHookSnapshotDir,
  skillSnapshotsDir
} from "./skill-hook-snapshot-paths.js";
import { skillHookTrustHashFor, type SkillHookOwner } from "./skill-hooks.js";
import { isPathInsideRoot } from "../utils/path-inside-root.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

export {
  defaultSkillHookSnapshotsRoot,
  skillHookSnapshotDir,
  skillHookSnapshotPackageDir
} from "./skill-hook-snapshot-paths.js";

const MANIFEST_FILE = "snapshot.json";

interface SnapshotManifest {
  version: 1;
  skillId: string;
  trustHash: string;
  sourceDir: string;
}

function readManifest(dir: string): SnapshotManifest | undefined {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST_FILE), "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object") return undefined;
    const m = parsed as Record<string, unknown>;
    return m["version"] === 1 &&
      typeof m["skillId"] === "string" &&
      typeof m["trustHash"] === "string" &&
      typeof m["sourceDir"] === "string"
      ? (parsed as SnapshotManifest)
      : undefined;
  } catch (error) {
    noteSuppressedError("skill-hook-snapshot.readManifest", error, "probe");
    return undefined; // missing or unreadable manifest: no snapshot
  }
}

/**
 * The package copy of an approved version, when its snapshot is complete and
 * recorded for exactly this skill + trust hash; otherwise undefined.
 */
export function readSkillHookSnapshot(
  snapshotsRoot: string,
  workspaceRoot: string,
  skillId: string,
  trustHash: string
): string | undefined {
  const dir = skillHookSnapshotDir(snapshotsRoot, workspaceRoot, skillId, trustHash);
  if (!dir) return undefined;
  const manifest = readManifest(dir);
  if (manifest?.skillId !== skillId || manifest.trustHash !== trustHash) return undefined;
  const packageDir = path.join(dir, PACKAGE_DIR);
  try {
    return fs.lstatSync(packageDir).isDirectory() ? packageDir : undefined;
  } catch (error) {
    noteSuppressedError("skill-hook-snapshot.readSkillHookSnapshot", error, "probe");
    return undefined;
  }
}

export type SkillHookSnapshotResult =
  | { ok: true; packageDir: string }
  | { ok: false; reason: "changed" | "unpinnable" | "failed"; detail: string };

function removeTree(target: string): void {
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch (error) {
    console.warn(`[hooks] could not remove ${target}: ${unknownErrorMessage(error)}`);
  }
}

/** Copy the package into `targetPackageDir`, returning the digest of what was written. */
function copyPackage(realDir: string, targetPackageDir: string): SkillHookSnapshotResult | string {
  const listing = listSkillHookPackage(realDir);
  if (!listing.ok) return { ok: false, reason: "unpinnable", detail: listing.reason };
  const digest = new SkillHookPackageDigest();
  let bytes = 0;
  fs.mkdirSync(targetPackageDir, { recursive: true, mode: 0o700 });
  for (const entry of listing.entries) {
    const dest = path.join(targetPackageDir, ...entry.rel.split("/"));
    fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
    if (entry.link !== undefined) {
      fs.symlinkSync(entry.link, dest);
      digest.addLink(entry.rel, entry.link);
      continue;
    }
    const content = readSkillHookPackageFile(entry.abs);
    bytes += content.length;
    if (bytes > SKILL_HOOK_PACKAGE_MAX_BYTES) {
      return { ok: false, reason: "unpinnable", detail: "the package grew past the copy limit" };
    }
    const executable = isExecutableMode(entry.stat.mode);
    fs.writeFileSync(dest, content, { mode: executable ? 0o700 : 0o600, flag: "wx" });
    digest.addFile(entry.rel, executable, content);
  }
  const escaping = findEscapingCopiedLink(listing.entries, targetPackageDir);
  if (escaping) return { ok: false, reason: "unpinnable", detail: escaping };
  return digest.digest();
}

/**
 * Kernel resolution of every copied link inside the copy: each must exist and
 * stay inside it. Lexical checks miss `d -> .` + `a -> d/d/../../x`, and a
 * link that only dangles now could be completed later from a writable place.
 */
function findEscapingCopiedLink(
  entries: readonly { rel: string; link?: string }[],
  targetPackageDir: string
): string | undefined {
  const realPackage = fs.realpathSync(targetPackageDir);
  for (const entry of entries) {
    if (entry.link === undefined) continue;
    let real: string;
    try {
      real = fs.realpathSync(path.join(targetPackageDir, ...entry.rel.split("/")));
    } catch {
      return `\`${entry.rel}\` is a link that does not resolve inside the copied package`;
    }
    if (!isPathInsideRoot(realPackage, real)) {
      return `\`${entry.rel}\` links outside the copied package`;
    }
  }
  return undefined;
}

/**
 * Snapshot the live package of `skill` for the approved `trustHash`. Succeeds
 * only when the copy reproduces that hash byte for byte; a package edited
 * since the user saw it yields `changed` and leaves nothing behind.
 */
export function createSkillHookSnapshot(input: {
  skill: SkillHookOwner;
  trustHash: string;
  workspaceRoot: string;
  snapshotsRoot: string;
}): SkillHookSnapshotResult {
  const { skill, trustHash, workspaceRoot, snapshotsRoot } = input;
  const finalDir = skillHookSnapshotDir(snapshotsRoot, workspaceRoot, skill.id, trustHash);
  if (!finalDir || !skill.hooks) {
    return { ok: false, reason: "failed", detail: "no hooks or malformed trust hash" };
  }
  const staging = `${finalDir}.staging-${randomBytes(4).toString("hex")}`;
  try {
    const realDir = fs.realpathSync(skill.sourceDir);
    const copied = copyPackage(realDir, path.join(staging, PACKAGE_DIR));
    if (typeof copied !== "string") {
      removeTree(staging);
      return copied;
    }
    if (skillHookTrustHashFor(realDir, skill.hooks, copied) !== trustHash) {
      removeTree(staging);
      return { ok: false, reason: "changed", detail: "the package changed after it was shown" };
    }
    const manifest: SnapshotManifest = {
      version: 1,
      skillId: skill.id,
      trustHash,
      sourceDir: realDir
    };
    fs.writeFileSync(path.join(staging, MANIFEST_FILE), JSON.stringify(manifest, null, 2), {
      mode: 0o600
    });
    removeTree(finalDir);
    fs.renameSync(staging, finalDir);
    return { ok: true, packageDir: path.join(finalDir, PACKAGE_DIR) };
  } catch (error) {
    removeTree(staging);
    return {
      ok: false,
      reason: "failed",
      detail: unknownErrorMessage(error)
    };
  }
}

/** Remove a skill's snapshots in one workspace, except the one for `keepTrustHash`. */
export function pruneSkillHookSnapshots(
  snapshotsRoot: string,
  workspaceRoot: string,
  skillId: string,
  keepTrustHash?: string
): void {
  const dir = skillSnapshotsDir(snapshotsRoot, workspaceRoot, skillId);
  const keep = keepTrustHash ? TRUST_HASH_RE.exec(keepTrustHash)?.[1] : undefined;
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch (error) {
    noteSuppressedError("skill-hook-snapshot.pruneSkillHookSnapshots", error, "probe");
    return; // nothing snapshotted for this skill
  }
  for (const name of names) {
    if (name !== keep) removeTree(path.join(dir, name));
  }
}

/** Source path recorded when a version was snapshotted (for listings), if any. */
export function describeSkillHookSnapshot(
  snapshotsRoot: string,
  workspaceRoot: string,
  skillId: string,
  trustHash: string
): { sourceDir: string } | undefined {
  const dir = skillHookSnapshotDir(snapshotsRoot, workspaceRoot, skillId, trustHash);
  const manifest = dir ? readManifest(dir) : undefined;
  return manifest?.trustHash === trustHash ? { sourceDir: manifest.sourceDir } : undefined;
}
