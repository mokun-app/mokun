/**
 * The author identity a commit needs, recovered from the account's own global
 * git config when the process's environment cannot see it (a launcher or
 * sandbox with another HOME). Only `user.name` / `user.email` cross over:
 * credential helpers, URL rewrites and every other global setting stay where
 * they are, so the host call never inherits more than the identity.
 */

import os from "node:os";
import path from "node:path";

import { gitDeadline } from "../platform/learned-exec.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { hostToolEnv, runHostProgram } from "../workspace/host-git.js";

const IDENTITY_KEYS = [
  ["user.name", "NAME"],
  ["user.email", "EMAIL"]
] as const;

function accountHome(): string {
  try {
    return os.userInfo().homedir;
  } catch (error) {
    noteSuppressedError("host-git-identity.accountHome", error, "probe");
    return os.homedir();
  }
}

async function readKey(file: string, key: string, cwd: string): Promise<string | undefined> {
  try {
    const { stdout } = await runHostProgram(
      "git",
      ["config", "--file", file, "--includes", "--get", key],
      { cwd, learn: gitDeadline("config-read", 5000) }
    );
    return stdout.trim() || undefined;
  } catch (error) {
    noteSuppressedError("host-git-identity.readKey", error, "probe");
    return undefined;
  }
}

/** True when the git a host call starts reads another global config than the account's own. */
function globalConfigIsHidden(homeDir: string): boolean {
  const env = hostToolEnv();
  if (env.GIT_CONFIG_GLOBAL !== undefined) return true;
  return !env.HOME || path.resolve(env.HOME) !== path.resolve(homeDir);
}

/** `GIT_AUTHOR_*` / `GIT_COMMITTER_*` from the account's global config, or null when the global config is visible to git anyway or names no complete identity. */
export async function globalGitIdentityEnv(
  cwd: string,
  homeDir: string = accountHome()
): Promise<Record<string, string> | null> {
  // A visible global config that names no identity is the user's answer, not a gap to fill.
  if (!globalConfigIsHidden(homeDir)) return null;
  const files = [path.join(homeDir, ".gitconfig"), path.join(homeDir, ".config", "git", "config")];
  const found: Record<string, string> = {};
  for (const [key, suffix] of IDENTITY_KEYS) {
    for (const file of files) {
      const value = await readKey(file, key, cwd);
      if (value) {
        found[`GIT_AUTHOR_${suffix}`] = value;
        found[`GIT_COMMITTER_${suffix}`] = value;
        break;
      }
    }
  }
  return Object.keys(found).length === 4 ? found : null;
}
