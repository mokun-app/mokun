import { gitDeadline } from "../platform/learned-exec.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { hostGitLearned } from "../workspace/host-git.js";

/** How many entries, newest first, are read for their files. @provenance cap */
const MAX_READ_STASHES = 20;

async function stashGit(root: string, args: string[]): Promise<string> {
  const { stdout } = await hostGitLearned(
    ["stash", ...args],
    { cwd: root, maxBuffer: 16 * 1024 * 1024 },
    gitDeadline("stash", 30_000)
  );
  return stdout;
}

/** How many entries the repository's stash holds; 0 outside one. */
export async function stashCount(root: string): Promise<number> {
  try {
    return (await stashGit(root, ["list", "--format=%gd"])).split("\n").filter(Boolean).length;
  } catch (error) {
    noteSuppressedError("workspace-git-stashed.count", error, "probe");
    return 0;
  }
}

/**
 * Of `files` (relative to `root`), those an entry put on the stash since `sinceMs` holds: their
 * change is put aside, not gone. Empty outside a repository.
 */
export async function filesStashedSince(
  root: string,
  files: readonly string[],
  sinceMs: number
): Promise<string[]> {
  if (files.length === 0) return [];
  try {
    const since = Math.floor(sinceMs / 1000);
    const entries = (await stashGit(root, ["list", "--format=%ct"]))
      .split("\n")
      .filter(Boolean)
      .map((madeAt, index) => ({ ref: `stash@{${index}}`, madeAt: Number(madeAt) }))
      .filter((entry) => entry.madeAt >= since)
      .slice(0, MAX_READ_STASHES);
    const held = await Promise.all(
      entries.map(({ ref }) =>
        stashGit(root, ["show", "--include-untracked", "--name-only", "--relative", "-z", ref])
      )
    );
    const stashed = new Set(held.flatMap((names) => names.split("\0")));
    return files.filter((file) => stashed.has(file.replaceAll("\\", "/")));
  } catch (error) {
    noteSuppressedError("workspace-git-stashed.files", error, "probe");
    return [];
  }
}
