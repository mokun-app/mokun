/** The files git reports as changed in a workspace: staged, unstaged and untracked. */

import { gitRead } from "./git-read.js";

export interface ChangedFiles {
  staged: string[];
  unstaged: string[];
  untracked: string[];
}

/**
 * @param diffOptions options of the two `git diff` reads; `--relative` names the
 *   files from the workspace folder and leaves out what lies outside it.
 */
export async function readChangedFiles(
  workspaceRoot: string,
  diffOptions: readonly string[] = []
): Promise<ChangedFiles> {
  // NUL-separated: git quotes names with spaces or non-ASCII bytes on a line-based listing.
  const names = async (args: string[]): Promise<string[]> => {
    const { stdout } = await gitRead([...args, "-z"], {
      cwd: workspaceRoot,
      maxBuffer: 512 * 1024
    });
    return stdout.split("\0").filter(Boolean);
  };
  const [staged, unstaged, untracked] = await Promise.all([
    names(["diff", "--cached", "--name-only", ...diffOptions]),
    names(["diff", "--name-only", ...diffOptions]),
    names(["ls-files", "--others", "--exclude-standard"])
  ]);
  return { staged, unstaged, untracked };
}
