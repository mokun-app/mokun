/**
 * Whether a shell line records a commit in the project's history. A repository
 * the line starts itself, the scratch folder and any place outside the project
 * are not the user's history.
 */

import path from "node:path";

import { canonicalizeSandboxPath } from "../../sandbox/cache-paths.js";
import { splitShellCommandSegments } from "../../sandbox/shell/shell-command-segments.js";
import { withoutGlobalOptions } from "../../sandbox/shell/shell-global-options.js";
import { commandLineWords, commandOf } from "../../sandbox/shell/shell-safety-commands.js";
import { physicalPath } from "./shell-workspace-removal.js";

/** The folder a `git` call works in: every `-C` in turn, from where the line stands. */
function gitFolder(args: readonly string[], from: string): string {
  let folder = from;
  args.forEach((arg, i) => {
    if (arg === "-C" && args[i + 1]) folder = physicalPath(folder, args[i + 1]!);
  });
  return folder;
}

export function commitsInProject(
  command: string,
  workspaceRoot: string,
  startDirectory: string = workspaceRoot
): boolean {
  const root = canonicalizeSandboxPath(path.resolve(workspaceRoot));
  const own = path.join(root, ".mokun");
  const inside = (folder: string, target: string) =>
    target === folder || target.startsWith(`${folder}${path.sep}`);
  let at = canonicalizeSandboxPath(path.resolve(startDirectory));
  const started: string[] = [];
  for (const segment of splitShellCommandSegments(command)) {
    const call = commandOf(commandLineWords(segment));
    if (call?.word === "cd" && call.args[0]) at = physicalPath(at, call.args[0]);
    if (call?.word !== "git") continue;
    const [, verb, operand] = withoutGlobalOptions(["git", ...call.args]);
    const folder = gitFolder(call.args.slice(0, call.args.indexOf(verb ?? "")), at);
    if (verb === "init") {
      started.push(operand && !operand.startsWith("-") ? physicalPath(folder, operand) : folder);
    }
    if (verb !== "commit" || !inside(root, folder) || inside(own, folder)) continue;
    if (!started.some((repository) => repository !== root && inside(repository, folder))) {
      return true;
    }
  }
  return false;
}
