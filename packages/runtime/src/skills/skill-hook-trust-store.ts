/**
 * User-level consent for skill `hooks:` — never a repo file.
 *
 * Skill hooks run commands without the model's per-call approval (inside the
 * agent's shell sandbox when it is on), so the record that allows them must be
 * something neither a cloned repo nor the model can write.
 * It lives beside the MCP project-trust store in Mokun's global config dir
 * (`skill-hook-trust.json`, 0600 atomic writes via the shared trust-store
 * helpers of `utils/trust-store-file.ts`),
 * keyed by `workspaceTrustKey(<real workspace root>)` → skill id → trust hash
 * (`computeSkillHookTrustHash`: real package path + hooks block + package
 * contents). That directory is not writable from the OS shell sandbox — only
 * its `skill-state/` child is (pinned in `skill-hook-trust-store.test.ts`).
 *
 * Readers fail closed: a missing, unreadable, or malformed file trusts nothing.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

import {
  readTrustStoreFile,
  workspaceTrustKey,
  writeTrustStoreFile
} from "../utils/trust-store-file.js";
import { isRecord } from "../utils/unknown-record.js";

export const SKILL_HOOK_TRUST_FILE = "skill-hook-trust.json";
const TRUST_HASH_RE = /^sha256:[0-9a-f]{64}$/;

interface SkillHookTrustFile {
  version: 1;
  /** workspaceTrustKey → skill id → trust hash. */
  trustedByWorkspace: Record<string, Record<string, string>>;
}

/** Mokun's global config dir (same resolver as `gui-server.ts` / skill-state). */
export function defaultSkillHookTrustDir(): string {
  return getGlobalConfigDirFromEnv({ homeDir: process.env.HOME || os.homedir() });
}

export function skillHookTrustFilePath(configDir = defaultSkillHookTrustDir()): string {
  return path.join(configDir, SKILL_HOOK_TRUST_FILE);
}

/** Real workspace root, so a symlinked checkout keys the same consent (and snapshots). */
export function skillHookWorkspaceKey(workspaceRoot: string): string {
  const resolved = path.resolve(workspaceRoot);
  try {
    return workspaceTrustKey(fs.realpathSync(resolved));
  } catch {
    return workspaceTrustKey(resolved); // unresolvable: keyed by spelling, trusts nothing yet
  }
}

function readStore(configDir: string): SkillHookTrustFile {
  const empty: SkillHookTrustFile = { version: 1, trustedByWorkspace: {} };
  const parsed = readTrustStoreFile<unknown>(configDir, SKILL_HOOK_TRUST_FILE, () => empty);
  if (!isRecord(parsed) || parsed["version"] !== 1 || !isRecord(parsed["trustedByWorkspace"])) {
    return empty;
  }
  const trustedByWorkspace: SkillHookTrustFile["trustedByWorkspace"] = {};
  for (const [key, skills] of Object.entries(parsed["trustedByWorkspace"])) {
    if (!isRecord(skills)) continue;
    const valid: Record<string, string> = {};
    for (const [skillId, hash] of Object.entries(skills)) {
      if (skillId && typeof hash === "string" && TRUST_HASH_RE.test(hash)) valid[skillId] = hash;
    }
    trustedByWorkspace[key] = valid;
  }
  return { version: 1, trustedByWorkspace };
}

/** Whether the user approved exactly this trust hash for this skill in this workspace. */
export function isSkillHookTrusted(
  workspaceRoot: string,
  skillId: string,
  trustHash: string,
  configDir = defaultSkillHookTrustDir()
): boolean {
  if (!TRUST_HASH_RE.test(trustHash)) return false;
  return (
    readStore(configDir).trustedByWorkspace[skillHookWorkspaceKey(workspaceRoot)]?.[skillId] ===
    trustHash
  );
}

/** Skill id → approved trust hash for one workspace. */
export function listSkillHookTrust(
  workspaceRoot: string,
  configDir = defaultSkillHookTrustDir()
): Record<string, string> {
  return {
    ...(readStore(configDir).trustedByWorkspace[skillHookWorkspaceKey(workspaceRoot)] ?? {})
  };
}

/** Record the user's approval (replaces any earlier hash for that skill). */
export function grantSkillHookTrust(
  workspaceRoot: string,
  skillId: string,
  trustHash: string,
  configDir = defaultSkillHookTrustDir()
): void {
  if (!skillId || !TRUST_HASH_RE.test(trustHash)) {
    throw new Error("grantSkillHookTrust needs a skill id and a sha256 trust hash");
  }
  const store = readStore(configDir);
  const key = skillHookWorkspaceKey(workspaceRoot);
  store.trustedByWorkspace[key] = {
    ...(store.trustedByWorkspace[key] ?? {}),
    [skillId]: trustHash
  };
  writeTrustStoreFile(configDir, SKILL_HOOK_TRUST_FILE, store);
}

/** Withdraw consent for one skill in one workspace. Returns whether an entry existed. */
export function revokeSkillHookTrust(
  workspaceRoot: string,
  skillId: string,
  configDir = defaultSkillHookTrustDir()
): boolean {
  const store = readStore(configDir);
  const key = skillHookWorkspaceKey(workspaceRoot);
  const skills = store.trustedByWorkspace[key];
  if (!skills || !(skillId in skills)) return false;
  delete skills[skillId];
  if (Object.keys(skills).length === 0) delete store.trustedByWorkspace[key];
  writeTrustStoreFile(configDir, SKILL_HOOK_TRUST_FILE, store);
  return true;
}
