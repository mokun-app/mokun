import { accessSync, constants, statSync } from "node:fs";

import { findOnPath } from "../utils/os-secret-store.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isCredentialEnvKey, stripHostOnlyEnv } from "./host-only-env.js";
import { getLoginShellEnv, type LoginShellEnvDeps } from "./login-shell-env.js";

/** The user-tool environment, safe to hand to a child process. */
export function buildUserToolEnv(
  extra: Record<string, string> = {},
  deps?: LoginShellEnvDeps
): NodeJS.ProcessEnv {
  return childSafeEnv({ ...getLoginShellEnv(deps), ...extra });
}

/** `env` without the runtime's host-only keys and without credentials: what any child may see. */
export function childSafeEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const safe = stripHostOnlyEnv(env);
  for (const key of Object.keys(safe)) {
    if (isCredentialEnvKey(key)) delete safe[key];
  }
  return safe;
}

/** A variable by upper-case name; Windows spells it `Path` and ignores case. */
export function envValue(
  env: NodeJS.ProcessEnv,
  name: "PATH" | "PATHEXT",
  platform: NodeJS.Platform
): string | undefined {
  if (platform !== "win32") return env[name];
  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

/** A regular file the process may execute (on Windows the extension decides, not the mode). */
export function isExecutableFile(candidate: string): boolean {
  try {
    if (!statSync(candidate).isFile()) return false;
    accessSync(candidate, constants.X_OK);
    return true;
  } catch (error) {
    noteSuppressedError("user-tool-env.isExecutableFile", error, "probe");
    return false;
  }
}

export interface FindUserToolOptions {
  platform?: NodeJS.Platform;
  /** Test seam — production stats the filesystem. */
  isFile?: (candidate: string) => boolean;
}

/**
 * Where a command name resolves in a tool environment, or null. The one answer
 * to "is `node` / `npm` / `go` available" for every check: the PATH the user's
 * tools see (never the host process's), with the Windows `Path` spelling and
 * PATHEXT (`node` is `node.exe`).
 */
export function findUserTool(
  name: string,
  env: NodeJS.ProcessEnv,
  options: FindUserToolOptions = {}
): string | null {
  const platform = options.platform ?? process.platform;
  const pathExt = envValue(env, "PATHEXT", platform);
  return findOnPath(name, envValue(env, "PATH", platform), options.isFile ?? isExecutableFile, {
    platform,
    ...(pathExt ? { pathExt } : {})
  });
}
