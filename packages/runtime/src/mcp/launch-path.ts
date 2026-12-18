import { statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

const WORKSPACE_FOLDER_TOKEN = "${workspaceFolder}";

const EXPLICIT_RELATIVE = /^(\.{1,2}([\\/]|$))/;
const FLAG_WITH_VALUE = /^(--?[A-Za-z][\w-]*=)(.+)$/s;

/**
 * `~`, `${workspaceFolder}` and explicit relative spellings in a stdio launch
 * word. A word that is `.`, `..` or starts with `./` / `../` (alone or as the
 * value of `--flag=`) names a project path and resolves against the workspace;
 * bare words (`src`, `@scope/pkg`, `3000`) are package names, subcommands or
 * values and stay untouched. The spawn and the launch digest (which finds the
 * scripts a repo server runs) both expand through this, so the file that is
 * pinned is the file that starts.
 */
export function expandMcpLaunchPath(value: string, workspaceRoot: string): string {
  const home =
    value === "~" || value.startsWith("~/") ? path.join(os.homedir(), value.slice(1)) : value;
  const expanded = home.split(WORKSPACE_FOLDER_TOKEN).join(workspaceRoot);
  if (EXPLICIT_RELATIVE.test(expanded)) return path.resolve(workspaceRoot, expanded);
  const flag = FLAG_WITH_VALUE.exec(expanded);
  if (flag && EXPLICIT_RELATIVE.test(flag[2]!)) {
    return flag[1]! + path.resolve(workspaceRoot, flag[2]!);
  }
  return expanded;
}

/**
 * Where a stdio server starts when its own config picks a folder: an explicit
 * `cwd` (relative ones resolve against the workspace) or `startInProject`.
 * `undefined` leaves the Mokun-owned spawn folder, which project files cannot
 * steer. Both come from the config that launches the server; for a repo
 * server they are part of the launch digest, so they never bypass trust.
 */
export function resolveMcpLaunchCwd(
  server: { cwd?: string; startInProject?: boolean },
  workspaceRoot: string
): string | undefined {
  if (server.cwd) {
    const expanded = expandMcpLaunchPath(server.cwd, workspaceRoot);
    return path.resolve(workspaceRoot, expanded);
  }
  return server.startInProject === true ? workspaceRoot : undefined;
}

function isDirectory(candidate: string): boolean {
  try {
    return statSync(candidate).isDirectory();
  } catch (error) {
    noteSuppressedError("launch-path.isDirectory", error, "probe");
    return false;
  }
}

/**
 * The folders a stdio launch names outright: every argument (or `--flag=`
 * value) that is an absolute or `~` path to an existing directory. The user
 * wrote them into the server's own config, so the server was already given
 * them; `roots/list` must not take them away again.
 */
export function launchNamedFolders(
  args: readonly string[],
  isDir: (candidate: string) => boolean = isDirectory
): string[] {
  const folders = new Set<string>();
  for (const arg of args) {
    const word = FLAG_WITH_VALUE.exec(arg)?.[2] ?? arg;
    const expanded =
      word === "~" || word.startsWith("~/") ? path.join(os.homedir(), word.slice(1)) : word;
    if (path.isAbsolute(expanded) && isDir(expanded)) folders.add(path.normalize(expanded));
  }
  return [...folders];
}
