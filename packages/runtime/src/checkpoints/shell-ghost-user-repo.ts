/**
 * What the user's checkout around a workspace says, read only: where it is, and
 * whether its index ids equal the working-tree bytes.
 */
import path from "node:path";
import { existsSync, realpathSync, readFileSync } from "node:fs";
import { gitDeadline } from "../platform/learned-exec.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { runGit, GHOST_COMMAND_CEILING_MS } from "./shell-ghost-git.js";

interface UserRepo {
  top: string;
  commonDir: string;
  indexPath: string;
}

/**
 * What `git rev-parse` said about a workspace, keyed by the nearest `.git`
 * above it. A `git init` or a removed checkout moves that marker (or removes the
 * git dir), which retires the memo; the spawn runs once per workspace instead
 * of once per mutating shell command.
 */
const revParseMemo = new Map<string, { marker: string | null; repo: UserRepo | null }>();

/** A `.git` marker exists but `git rev-parse` failed: neither a repo nor definitely not one. */
export const PROBE_INCONCLUSIVE = Symbol("probe-inconclusive");
/**
 * Workspaces whose `git rev-parse` result is memoized before the memo is cleared.
 * @provenance cap
 */
const MAX_REV_PARSE_MEMOS = 32;

function nearestGitMarker(realRoot: string): string | null {
  for (let dir = realRoot; ; dir = path.dirname(dir)) {
    const marker = path.join(dir, ".git");
    if (existsSync(marker)) return marker;
    if (path.dirname(dir) === dir) return null;
  }
}

async function revParseUserRepo(
  realRoot: string
): Promise<UserRepo | typeof PROBE_INCONCLUSIVE | null> {
  const marker = nearestGitMarker(realRoot);
  const memo = revParseMemo.get(realRoot);
  if (memo && memo.marker === marker && (!memo.repo || existsSync(memo.repo.commonDir))) {
    return memo.repo;
  }
  const probe = await runGit(
    ["rev-parse", "--show-toplevel", "--git-common-dir", "--git-path", "index"],
    {
      cwd: realRoot,
      learn: gitDeadline("ghost-rev-parse", 15_000, GHOST_COMMAND_CEILING_MS)
    }
  );
  let repo: UserRepo | null = null;
  const [top, commonDir, indexPath] = probe.code === 0 ? probe.stdout.split(/\r?\n/) : [];
  if (top && commonDir && indexPath) {
    repo = {
      top: realpathSync.native(top),
      commonDir: path.resolve(realRoot, commonDir),
      indexPath: path.resolve(realRoot, indexPath)
    };
  }
  // A failed probe under a `.git` marker (unreadable repo, ownership refusal)
  // says nothing about the layout: it is neither remembered nor acted on.
  if (!repo && marker) return PROBE_INCONCLUSIVE;
  if (revParseMemo.size >= MAX_REV_PARSE_MEMOS) revParseMemo.clear();
  revParseMemo.set(realRoot, { marker, repo });
  return repo;
}

export async function probeUserRepo(
  realRoot: string
): Promise<UserRepo | typeof PROBE_INCONCLUSIVE | null> {
  const repo = await revParseUserRepo(realRoot);
  if (!repo || repo === PROBE_INCONCLUSIVE) return repo;
  const scope = path.relative(repo.top, realRoot);
  if (scope) {
    // A workspace the checkout ignores (a chat folder under an ignored dir)
    // is snapshotted standalone — the user's ignore rules would hide it all.
    const ignored = await runGit(["check-ignore", "-q", "--", scope], { cwd: repo.top });
    if (ignored.code === 0) return null;
  }
  return repo;
}

const CONVERTING_ATTRIBUTE_RE =
  process.platform === "win32"
    ? /filter=|(?:^|\s)ident(?:\s|$)|working-tree-encoding=|eol=crlf|(?:^|\s)text(?:[=\s]|$)/m
    : /filter=|(?:^|\s)ident(?:\s|$)|working-tree-encoding=|eol=crlf/m;

/**
 * The user's index ids equal the working-tree bytes of stat-clean files: no
 * attribute or config converts content between the two.
 */
export async function indexIsByteFaithful(user: UserRepo): Promise<boolean> {
  const config = await runGit(["config", "--get-regexp", "^core\\.(autocrlf|eol)$"], {
    cwd: user.top
  });
  if (/core\.autocrlf\s+(true|input)|core\.eol\s+crlf/i.test(config.stdout)) return false;
  const listed = await runGit(["ls-files", "-z", "--", ".gitattributes", "*/.gitattributes"], {
    cwd: user.top,
    env: { GIT_LITERAL_PATHSPECS: "0" }
  });
  if (listed.code !== 0) return false;
  const files = listed.stdout
    .split("\0")
    .filter(Boolean)
    .map((rel) => path.join(user.top, rel));
  files.push(path.join(user.commonDir, "info", "attributes"));
  if (files.length > 200) return false;
  for (const file of files) {
    let text = "";
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      noteSuppressedError("shell-ghost-user-repo.indexIsByteFaithful", error, "probe");
      continue;
    }
    if (CONVERTING_ATTRIBUTE_RE.test(text)) return false;
  }
  return true;
}
