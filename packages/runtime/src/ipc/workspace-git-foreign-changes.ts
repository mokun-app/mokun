/**
 * Which files a chat changed were already open work when it first touched them:
 * a commit takes a file whole, so those carry somebody else's lines along.
 */

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import { MAX_RUNS } from "../checkpoints/checkpoint-active-run.js";
import { gitDeadline } from "../platform/learned-exec.js";
import { gitRead } from "../tools/git/git-read.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { mapBounded } from "./workspace-git-inspector.js";

/** A state of the file before one of the chat's runs. */
export interface FileStateBefore {
  existed: boolean;
  snapshotPath?: string;
}

export interface ChatFileHistory {
  /** How many runs of the chat are kept; at the cap, its first change to a file may be gone. */
  runs: number;
  versions(file: string): readonly FileStateBefore[];
}

/** Files compared at the same time. @provenance design */
const COMPARE_CONCURRENCY = 8;

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await gitRead(args, { cwd, learn: gitDeadline(args[0] ?? "git", 30_000) });
  return stdout;
}

/** `git ls-tree -z`: "mode type object\tpath" for each file the commit holds. */
async function committedBlobs(
  workspaceRoot: string,
  base: string,
  files: readonly string[]
): Promise<Map<string, string>> {
  const listed = await git(workspaceRoot, ["ls-tree", "-z", base, "--", ...files]);
  return new Map(
    listed.split("\0").flatMap((row): [string, string][] => {
      const [facts = "", file] = row.split("\t");
      const blob = facts.split(" ")[2];
      return file && blob ? [[file, blob]] : [];
    })
  );
}

/**
 * Whether git would store `data` as this blob, as it is or with its line endings normalized. Counted
 * here because the kept copy lies outside the project, where a contained git may not read.
 */
function isBlob(blob: string, data: Buffer): boolean {
  const algorithm = blob.length === 64 ? "sha256" : "sha1";
  const idOf = (body: Buffer) =>
    createHash(algorithm).update(`blob ${body.length}\0`).update(body).digest("hex");
  if (idOf(data) === blob) return true;
  const unix = Buffer.from(data.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
  return unix.length !== data.length && idOf(unix) === blob;
}

async function startedFromCommit(
  blob: string | undefined,
  versions: readonly FileStateBefore[]
): Promise<boolean> {
  for (const { existed, snapshotPath } of versions) {
    if (!existed && !blob) return true;
    if (existed && blob && snapshotPath && isBlob(blob, await readFile(snapshotPath))) return true;
  }
  return false;
}

/** Of `files`, those none of the chat's kept states equals the commit; one it kept no state of is not judged. */
export async function filesWithOtherChanges(
  workspaceRoot: string,
  base: string,
  files: readonly string[],
  history: ChatFileHistory
): Promise<Set<string>> {
  if (files.length === 0 || history.runs >= MAX_RUNS) return new Set();
  try {
    const blobs = await committedBlobs(workspaceRoot, base, files);
    const mixed = await mapBounded(files, COMPARE_CONCURRENCY, async (file) => {
      const versions = history.versions(file);
      if (versions.length === 0) return false;
      return !(await startedFromCommit(blobs.get(file), versions));
    });
    return new Set(files.filter((_, index) => mixed[index]));
  } catch (error) {
    noteSuppressedError("workspace-git-foreign-changes", error, "best-effort");
    return new Set();
  }
}
