/** Where a test runner's binary is: the user's PATH, `node_modules/.bin`, or a given path. */

import { existsSync } from "node:fs";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { buildUserToolEnv, findUserTool } from "../platform/user-tool-env.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export async function isExecutable(binPath: string): Promise<boolean> {
  try {
    await access(binPath, constants.X_OK);
    return true;
  } catch (error) {
    noteSuppressedError("project-test-binaries.isExecutable", error, "probe");
    return false;
  }
}

/** Where `name` resolves on the PATH the user's own tools see, without running it. */
export function binaryOnPath(name: string): Promise<string | null> {
  return Promise.resolve(findUserTool(name, buildUserToolEnv()));
}

/** `node_modules/.bin/<name>` of the workspace or of an ancestor (hoisted workspaces). */
export function resolveNodeBin(workspaceRoot: string, name: string): string | null {
  for (let dir = path.resolve(workspaceRoot); ; dir = path.dirname(dir)) {
    const binPath = path.join(dir, "node_modules", ".bin", name);
    if (existsSync(binPath)) return binPath;
    if (path.dirname(dir) === dir) return null;
  }
}
