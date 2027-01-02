/** The commits on the checked-out branch since a moment, and the files they changed, read only. */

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
  const changed = await logSince(root, sinceMs, ["-m", "--name-only", "--format=", "--relative"]);
  const committed = new Set(changed);
  return files.filter((file) => committed.has(file.replaceAll("\\", "/")));
}

export interface LocalCommit {
  /** Abbreviated. */
  hash: string;
  subject: string;
}

/** The commits made on the checked-out branch since `sinceMs`, newest first. */
export async function commitsSince(root: string, sinceMs: number): Promise<LocalCommit[]> {
  const lines = await logSince(root, sinceMs, ["--format=%h %s"]);
  return lines.map((line) => {
    const end = line.indexOf(" ");
    return { hash: line.slice(0, end), subject: line.slice(end + 1) };
  });
}

/** The NUL-separated records of a log since `sinceMs`; empty outside a repository. */
async function logSince(
  root: string,
  sinceMs: number,
  format: readonly string[]
): Promise<string[]> {
  const since = `--since=@${Math.floor(sinceMs / 1000)}`;
  try {
    const { stdout } = await hostGitLearned(
      ["log", "--first-parent", since, "-z", ...format],
      { cwd: root, maxBuffer: 16 * 1024 * 1024 },
      gitDeadline("log", 30_000)
    );
    return stdout
      .split("\0")
      .map((record) => record.trim())
      .filter(Boolean);
  } catch (error) {
    noteSuppressedError("workspace-git-committed.log", error, "probe");
    return [];
  }
}
