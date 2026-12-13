/**
 * Where approved skill-hook packages are snapshotted (`skill-hook-snapshot.ts`).
 *
 *   ~/.mokun/skill-hook-snapshots/<workspaceTrustKey>/<safe skill id>/<hash>/package
 *
 * A host-owned root outside every path the shell sandbox may write (pinned in
 * `skill-hook-trust-store.test.ts`), and — unlike Mokun's config dir on macOS
 * (`~/Library/Application Support/mokun`) — free of whitespace for a normal
 * home directory, so a script that expands `$CLAUDE_SKILL_DIR` unquoted still
 * finds itself. Hook COMMANDS never depend on that: placeholders are inserted
 * quoted (`skill-hook-command.ts`). It sits beside `~/.mokun/run` (runtime
 * leases, which the sandbox hides) but is its own directory: snapshots are
 * readable, only never writable, from the sandbox.
 */

import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";

import { skillHookWorkspaceKey } from "./skill-hook-trust-store.js";

export const SKILL_HOOK_SNAPSHOTS_DIR = "skill-hook-snapshots";
export const SKILL_HOOK_SNAPSHOT_PACKAGE_DIR = "package";
export const SKILL_HOOK_TRUST_HASH_RE = /^sha256:([0-9a-f]{64})$/;

/** `<home>/.mokun/skill-hook-snapshots` (same HOME resolution as the trust store). */
export function defaultSkillHookSnapshotsRoot(
  homeDir: string = process.env.HOME || os.homedir()
): string {
  return path.join(homeDir, ".mokun", SKILL_HOOK_SNAPSHOTS_DIR);
}

/** Filesystem-safe, collision-free directory name for a skill id. */
function skillSegment(skillId: string): string {
  const readable = skillId.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 48);
  const digest = createHash("sha256").update(skillId).digest("hex").slice(0, 12);
  return `${readable}-${digest}`;
}

/** Every snapshot of one skill in one workspace lives under this directory. */
export function skillSnapshotsDir(
  snapshotsRoot: string,
  workspaceRoot: string,
  skillId: string
): string {
  return path.join(snapshotsRoot, skillHookWorkspaceKey(workspaceRoot), skillSegment(skillId));
}

/** Snapshot directory of one approved version, or undefined for a malformed hash. */
export function skillHookSnapshotDir(
  snapshotsRoot: string,
  workspaceRoot: string,
  skillId: string,
  trustHash: string
): string | undefined {
  const hex = SKILL_HOOK_TRUST_HASH_RE.exec(trustHash)?.[1];
  return hex ? path.join(skillSnapshotsDir(snapshotsRoot, workspaceRoot, skillId), hex) : undefined;
}

/** The package copy `${CLAUDE_SKILL_DIR}` means for one approved version. */
export function skillHookSnapshotPackageDir(
  snapshotsRoot: string,
  workspaceRoot: string,
  skillId: string,
  trustHash: string
): string | undefined {
  const dir = skillHookSnapshotDir(snapshotsRoot, workspaceRoot, skillId, trustHash);
  return dir ? path.join(dir, SKILL_HOOK_SNAPSHOT_PACKAGE_DIR) : undefined;
}
