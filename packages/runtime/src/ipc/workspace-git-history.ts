/** The commits of the checked-out branch, and one of them with its files; read only. */

import { gitDeadline } from "../platform/learned-exec.js";
import { hostGitLearned, NO_DIFF_PROGRAMS } from "../workspace/host-git.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { isInsideWorkTree, parseNumstat } from "./workspace-git-inspector.js";

export interface GitHistoryCommit {
  id: string;
  shortId: string;
  title: string;
  author: string;
  /** When it was written, in ms. */
  time: number;
  /** No remote branch has it yet. Always false in a repository without a remote. */
  unpushed: boolean;
}

export interface GitHistoryFile {
  path: string;
  /** git's letter: `A`, `M`, `D` or `T`. */
  status: string;
  /** Empty for a binary file and for one that is `tooLarge`. */
  patch: string;
  insertions: number;
  deletions: number;
  tooLarge?: true;
}

export type GitHistory =
  | { success: true; repo: boolean; commits: GitHistoryCommit[]; more: boolean }
  | { success: false; error: string };

export type GitHistoryDetail =
  | {
      success: true;
      /** The message below the title. */
      body: string;
      files: GitHistoryFile[];
      /** The commit in words, as an attachment of the next message carries it. */
      about: string;
    }
  | { success: false; error: string };

/** Commits one answer lists; the next ones follow with `skip`. @provenance design */
const PAGE_COMMITS = 100;
/** Bytes git may print for one list or one commit. @provenance cap */
const OUTPUT_MAX_BYTES = 32 * 1024 * 1024;
/** Patch text of one commit a client gets; the files beyond are named without it. @provenance cap */
const PATCH_BUDGET_CHARS = 2_000_000;
/** Patch text of one file; a generated file must not use up the commit's budget. @provenance cap */
const FILE_PATCH_CHARS = 400_000;
/** Files the attachment names. @provenance cap */
const ABOUT_FILES = 200;

/** Patch text the attachment carries, so a question about a commit is answered from the change. @provenance cap */
const ABOUT_PATCH_CHARS = 60_000;

const COMMIT_ID = /^[0-9a-f]{7,64}$/;
/** The fields of one commit, each ended by NUL. */
const FIELDS = "%H%x00%h%x00%an%x00%at%x00%s%x00%b%x00";
// @provenance derived
const FIELD_COUNT = 6;

/** A commit as git prints it, with the message below its title. */
type LoggedCommit = Omit<GitHistoryCommit, "unpushed"> & { body: string };

async function git(root: string, args: string[]): Promise<string> {
  // `args[0]` is a literal git verb at every call site.
  const { stdout } = await hostGitLearned(
    args,
    { cwd: root, maxBuffer: OUTPUT_MAX_BYTES },
    gitDeadline(args[0] ?? "git", 30_000)
  );
  return stdout;
}

export function isCommitId(value: unknown): value is string {
  return typeof value === "string" && COMMIT_ID.test(value);
}

function parseLog(text: string): LoggedCommit[] {
  const fields = text.split("\0");
  const commits: LoggedCommit[] = [];
  for (let i = 0; i + FIELD_COUNT <= fields.length; i += FIELD_COUNT) {
    const [id, shortId, author, seconds, title, body] = fields.slice(i, i + FIELD_COUNT);
    if (!id?.trim()) break;
    commits.push({
      id: id.trim(),
      shortId: shortId ?? "",
      title: title ?? "",
      author: author ?? "",
      time: Number(seconds) * 1000,
      body: body?.trim() ?? ""
    });
  }
  return commits;
}

async function headExists(root: string): Promise<boolean> {
  return git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]).then(
    () => true,
    () => false
  );
}

/** The commits no remote branch has; empty without a remote, where nothing can be pushed. */
async function unpushedIds(root: string): Promise<ReadonlySet<string>> {
  if ((await git(root, ["for-each-ref", "--count=1", "refs/remotes"])) === "") return new Set();
  const ids = await git(root, ["rev-list", "HEAD", "--not", "--remotes"]);
  return new Set(ids.split("\n").filter(Boolean));
}

/** `query` in a message or an author's name, or at the start of an id. */
function matches(commit: LoggedCommit, query: string) {
  return (
    commit.id.startsWith(query) ||
    commit.title.toLowerCase().includes(query) ||
    commit.body.toLowerCase().includes(query) ||
    commit.author.toLowerCase().includes(query)
  );
}

/** One page of the branch's commits, newest first. A search reads the whole branch. */
export async function loadGitHistory(
  root: string,
  options: { query?: string; skip?: number } = {}
): Promise<GitHistory> {
  try {
    if (!(await isInsideWorkTree(root)))
      return { success: true, repo: false, commits: [], more: false };
    if (!(await headExists(root))) return { success: true, repo: true, commits: [], more: false };
    const query = options.query?.trim().toLowerCase() ?? "";
    const skip = Math.max(0, options.skip ?? 0);
    const window = query ? [] : [`--skip=${skip}`, `--max-count=${PAGE_COMMITS + 1}`];
    const [text, unpushed] = await Promise.all([
      git(root, ["log", ...window, `--format=${FIELDS}`, "HEAD", "--"]),
      unpushedIds(root)
    ]);
    const found = parseLog(text);
    const listed = query ? found.filter((commit) => matches(commit, query)).slice(skip) : found;
    return {
      success: true,
      repo: true,
      commits: listed
        .slice(0, PAGE_COMMITS)
        .map(({ body: _body, ...commit }) => ({ ...commit, unpushed: unpushed.has(commit.id) })),
      more: listed.length > PAGE_COMMITS
    };
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}

/** What a commit changed against its first parent; a merge shows what it brought in. */
const SHOWN = ["-m", "--first-parent", "--no-renames", "--no-relative", "--format="];

/**
 * The patch of each file in git's order. A line starting with `diff --git` opens
 * one: inside a hunk every line starts with a sign or a space.
 */
export function splitPatches(text: string): string[] {
  return text.split(/^(?=diff --git )/m).filter((part) => part.startsWith("diff --git "));
}

async function patches(root: string, id: string): Promise<string[] | undefined> {
  try {
    return splitPatches(
      await git(root, ["show", ...SHOWN, ...NO_DIFF_PROGRAMS, "--color=never", "-p", id, "--"])
    );
  } catch (error) {
    // More than one answer holds: the files are still listed.
    if ((error as { code?: unknown }).code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
      return undefined;
    throw error;
  }
}

async function historyFiles(root: string, id: string): Promise<GitHistoryFile[]> {
  const [statusText, numstatText, parts] = await Promise.all([
    git(root, ["show", ...SHOWN, "--name-status", "-z", id, "--"]),
    git(root, ["show", ...SHOWN, "--numstat", "-z", id, "--"]),
    patches(root, id)
  ]);
  const counts = parseNumstat(numstatText.trimStart(), "");
  const tokens = statusText.trimStart().split("\0");
  const files: GitHistoryFile[] = [];
  let left = PATCH_BUDGET_CHARS;
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const path = tokens[i + 1]!;
    const patch = parts?.[i / 2] ?? "";
    const fits = parts !== undefined && patch.length <= Math.min(left, FILE_PATCH_CHARS);
    if (fits) left -= patch.length;
    files.push({
      path,
      status: tokens[i]!.slice(0, 1),
      patch: fits ? patch : "",
      insertions: counts[path]?.insertions ?? 0,
      deletions: counts[path]?.deletions ?? 0,
      ...(fits ? {} : { tooLarge: true as const })
    });
  }
  return files;
}

function aboutCommit(commit: LoggedCommit, files: readonly GitHistoryFile[]): string {
  const named = files
    .slice(0, ABOUT_FILES)
    .map((file) => `${file.status} ${file.path} +${file.insertions} -${file.deletions}`);
  const rest = files.length - named.length;
  let left = ABOUT_PATCH_CHARS;
  const shown = files.filter((file) => {
    if (!file.patch || file.patch.length > left) return false;
    left -= file.patch.length;
    return true;
  });
  const missing = files.length - shown.length;
  return [
    `Commit ${commit.id}`,
    `Author: ${commit.author}`,
    `Date: ${new Date(commit.time).toISOString()}`,
    "",
    commit.title,
    ...(commit.body ? ["", commit.body] : []),
    "",
    "Files:",
    ...named,
    ...(rest > 0 ? [`and ${rest} more`] : []),
    "",
    ...shown.map((file) => file.patch),
    ...(missing > 0
      ? [
          `The change of ${missing === 1 ? "1 file" : `${missing} files`} is not included here: git show ${commit.id}`
        ]
      : []),
    ""
  ].join("\n");
}

export async function loadGitHistoryCommit(root: string, id: unknown): Promise<GitHistoryDetail> {
  if (!isCommitId(id)) return { success: false, error: "A commit id is required." };
  try {
    const [head, files] = await Promise.all([
      git(root, ["log", "-1", `--format=${FIELDS}`, id, "--"]),
      historyFiles(root, id)
    ]);
    const [commit] = parseLog(head);
    if (!commit) return { success: false, error: `No commit ${id}.` };
    return { success: true, body: commit.body, files, about: aboutCommit(commit, files) };
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}
