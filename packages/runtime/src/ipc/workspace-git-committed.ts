/** Which files a commit on the checked-out branch changed since a moment, read only. */

import { gitDeadline } from "../platform/learned-exec.js";
import { hostGitLearned } from "../workspace/host-git.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Of `files` (relative to `root`), those a commit changed since `sinceMs`. A merge counts with
 * everything it brought in, whenever its own commits were made. Empty outside a repository.
 */
export async function filesCommittedSince(
  root: string,
  files: readonly string[],
  sinceMs: number
): Promise<string[]> {
  if (files.length === 0) return [];
  const since = `--since=@${Math.floor(sinceMs / 1000)}`;
  const args = ["log", "--first-parent", "-m", since, "--name-only", "--format=", "-z"];
  try {
    const { stdout } = await hostGitLearned(
      [...args, "--relative"],
      { cwd: root, maxBuffer: 16 * 1024 * 1024 },
      gitDeadline("log", 30_000)
    );
    const committed = new Set(stdout.split("\0").map((name) => name.trim()));
    return files.filter((file) => committed.has(file.replaceAll("\\", "/")));
  } catch (error) {
    noteSuppressedError("workspace-git-committed.log", error, "probe");
    return [];
  }
}
