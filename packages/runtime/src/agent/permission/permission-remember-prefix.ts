import os from "node:os";
import nodePath from "node:path";

import {
  overlapsDeferredExecution,
  resolveDeferredExecutionPaths
} from "../../tools/shell-sandbox/cache-paths.js";
import { trimTrailing } from "../../utils/char-trim.js";

/**
 * Folder prefix offered as "always allow" for an out-of-workspace write. A file
 * directly in the home folder (or above it) is remembered as that file: the
 * folder would be the whole home, far wider than the one answer given. The same
 * holds for a folder that is, lies inside or holds a deferred-execution
 * location (startup files, login-started programs, `PATH` directories,
 * credential stores — the sandbox's own list), and for anything inside a home
 * dot-entry: tool configs there (`~/.claude`, `~/.vscode`, …) run code in ways
 * no list keeps up with, so they fail closed. `~/.local/share` (app data),
 * iCloud Drive and other cloud-synced folders are ordinary work folders.
 */
export function pathPrefixForRemembering(
  path: string,
  home = os.homedir(),
  deferred: readonly string[] = resolveDeferredExecutionPaths({ homeDir: home })
): string {
  const normalized = path.replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash <= 0) return normalized;
  const folder = normalized.slice(0, lastSlash);
  const homeDir = trimTrailing(home.replace(/\\/g, "/"), "/");
  const coversHome = homeDir === folder || homeDir.startsWith(`${folder}/`);
  if (coversHome) return normalized;
  const underHome = folder.startsWith(`${homeDir}/`) ? folder.slice(homeDir.length + 1) : "";
  const inDotEntry = underHome.startsWith(".") && !`${underHome}/`.startsWith(".local/share/");
  if (inDotEntry) return normalized;
  return overlapsDeferredExecution(nodePath.resolve(folder), deferred) ? normalized : folder;
}
