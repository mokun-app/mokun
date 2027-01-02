/**
 * Harness-owned directories must not be committed, and Mokun must not edit the
 * user's tracked `.gitignore` to say so. Mokun creates its local-state
 * directories in every code workspace, so this plane lists them in the
 * repository's local exclude file (`info/exclude`), which git reads like a
 * `.gitignore` that is never committed. What a team shares from
 * them (`SHARED_HARNESS_ENTRIES`) is left to git: new files there show up like
 * any other.
 *
 * Source of truth for the directory names is `HARNESS_OWNED_DIRECTORIES`.
 */

import { constants } from "node:fs";
import { lstat, mkdir, open, readFile } from "node:fs/promises";
import path from "node:path";

import ignoreModule, { type Ignore } from "ignore";

import { gitDeadline } from "../platform/learned-exec.js";
import { hostGitLearned } from "./host-git.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { SHARED_HARNESS_ENTRIES } from "./harness-owned-directory-names.js";
import { HARNESS_OWNED_DIRECTORIES } from "./harness-owned-paths.js";
import { trimTrailing } from "../utils/char-trim.js";
import { writeFileAtomic } from "../utils/atomic-write.js";

/** The package is CommonJS: its export is the factory, typed differently per module mode. */
const newIgnore = ignoreModule as unknown as () => Ignore;

type OwnedDirectory = (typeof HARNESS_OWNED_DIRECTORIES)[number];

export const HARNESS_EXCLUDE_COMMENT = "# Mokun (generated local state)";

/**
 * The patterns for one directory. Git never looks into a folder that is ignored
 * itself, so a directory with shared entries has its contents ignored instead,
 * at any depth: the project can be a subfolder of its repository.
 */
function patternsFor(dir: OwnedDirectory): string[] {
  const shared = SHARED_HARNESS_ENTRIES[dir];
  return shared.length === 0
    ? [`${dir}/`]
    : [`**/${dir}/*`, ...shared.map((entry) => `!**/${dir}/${entry}`)];
}

/** `content` with the lines that hide a whole directory brought up to date, where Mokun wrote them. */
function withSharedEntriesVisible(content: string): string {
  let inBlock = false;
  return content
    .split("\n")
    .flatMap((line) => {
      if (line === HARNESS_EXCLUDE_COMMENT) inBlock = true;
      else if (line.startsWith("#")) inBlock = false;
      const dir = HARNESS_OWNED_DIRECTORIES.find((name) => line === `${name}/`);
      return inBlock && dir ? patternsFor(dir) : [line];
    })
    .join("\n");
}

/** True when the pattern text ignores `dir` as git would, unless a later negation undoes it. */
export function excludeCoversDirectory(content: string, dir: string): boolean {
  return newIgnore()
    .add(content)
    .ignores(`${trimTrailing(dir, "/")}/entry`);
}

/** The block to append to `content`, or `undefined` when every directory is already covered. */
export function harnessExcludeAddition(
  content: string
): { text: string; added: string[] } | undefined {
  const added = HARNESS_OWNED_DIRECTORIES.filter(
    (dir) => !excludeCoversDirectory(content, dir)
  ).flatMap(patternsFor);
  if (added.length === 0) return undefined;
  const lines = content.includes(HARNESS_EXCLUDE_COMMENT)
    ? added
    : [HARNESS_EXCLUDE_COMMENT, ...added];
  const lead = content.length === 0 ? "" : `${content.endsWith("\n") ? "" : "\n"}\n`;
  return { text: `${lead}${lines.join("\n")}\n`, added };
}

export interface HarnessExcludeEnsureResult {
  applied: boolean;
  added: string[];
}

const NOT_APPLIED: HarnessExcludeEnsureResult = { applied: false, added: [] };

/**
 * Keep harness-owned directories out of git through the repository's
 * `info/exclude`. A linked worktree shares the common directory's file. A
 * non-git folder is left alone. Never throws — a permission hiccup must not
 * stall project open or a code-mode send.
 */
export async function ensureHarnessOwnedExclude(
  workspaceRoot: string
): Promise<HarnessExcludeEnsureResult> {
  const root = workspaceRoot.trim();
  if (!root) return NOT_APPLIED;
  try {
    const excludePath = await resolveExcludePath(root);
    if (!excludePath) return NOT_APPLIED;
    const existing = await readExclude(excludePath);
    if (existing === undefined) return NOT_APPLIED;
    const kept = withSharedEntriesVisible(existing);
    const addition = harnessExcludeAddition(kept);
    if (kept !== existing) writeFileAtomic(excludePath, `${kept}${addition?.text ?? ""}`);
    else if (addition) await appendExclude(excludePath, addition.text);
    else return NOT_APPLIED;
    return { applied: true, added: addition?.added ?? [] };
  } catch (error) {
    noteSuppressedError("harness-owned-exclude", error, "best-effort");
    return NOT_APPLIED;
  }
}

async function appendExclude(excludePath: string, text: string): Promise<void> {
  await mkdir(path.dirname(excludePath), { recursive: true });
  // O_NOFOLLOW: a linked exclude file would take the block into whatever it points at.
  const handle = await open(
    excludePath,
    constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW
  );
  try {
    await handle.writeFile(text, "utf8");
  } finally {
    await handle.close();
  }
}

/** Where git reads local excludes from `root`; `undefined` outside a repository. */
async function resolveExcludePath(root: string): Promise<string | undefined> {
  try {
    const { stdout } = await hostGitLearned(
      ["rev-parse", "--git-path", "info/exclude"],
      { cwd: root },
      gitDeadline("rev-parse", 5000)
    );
    const out = stdout.trim();
    return out ? path.resolve(root, out) : undefined;
  } catch (error) {
    noteSuppressedError("harness-owned-exclude.resolve", error, "probe");
    return undefined;
  }
}

/** The file text ("" when absent); `undefined` for a link or a non-regular file. */
async function readExclude(excludePath: string): Promise<string | undefined> {
  try {
    const info = await lstat(excludePath);
    if (info.isSymbolicLink() || !info.isFile()) return undefined;
    return await readFile(excludePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}
