/**
 * Fetch a GitHub repository at a ref — the one GitHub source fetcher for skill
 * installs (`skill-source-fetcher.ts`) and Claude plugin installs
 * (`claude-plugin-installer.ts`).
 *
 * A `/tree/<…>` URL is ambiguous: branch names may contain slashes
 * (`release/v1`), so `tree/release/v1/plugins/x` splits into ref and directory
 * only against the remote's real refs. `git ls-remote` lists them (no API
 * token, no rate limit) and the longest ref prefix wins; a leading commit hash
 * is fetched directly. The clone is shallow; the commit it landed on is
 * reported for provenance.
 */

import { existsSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";

import {
  GIT_NETWORK_CEILING_MS,
  execFileLearned,
  gitDeadline
} from "../../platform/learned-exec.js";
import { buildUserToolEnv } from "../../platform/user-tool-env.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { HOST_GIT_FETCH_ENV, hostGitFetchArgs } from "../../workspace/host-git.js";
import { isPathInsideRoot } from "../../utils/path-inside-root.js";
import { makeHostStagingDirSync } from "../../platform/host-staging.js";
import { trimTrailing } from "../../utils/char-trim.js";

/**
 * Deadline a skill-repository git call (`ls-remote`, `fetch`, `clone`) starts with, until the
 * machine's own durations replace it.
 * @provenance prior
 */
const SKILL_FETCH_PRIOR_MS = 120_000;

export interface GitHubRepoSource {
  owner: string;
  repo: string;
  repoUrl: string;
  /** Path segments after `/tree/` or `/blob/` (empty when the URL has none). */
  treeSegments: string[];
}

export interface RemoteRefs {
  /** Branch and tag names (`main`, `release/v1`, `v1.2.0`). */
  names: Set<string>;
  /** Default branch, when the remote reported `HEAD`'s target. */
  head?: string;
  /** The commit each name points to; `HEAD` for the default branch. */
  commits: Map<string, string>;
}

export interface FetchedGitHubRepo {
  owner: string;
  repo: string;
  repoUrl: string;
  /** Resolved ref ("" = the remote default branch, name unknown). */
  ref: string;
  /** Directory inside the repository ("" = root), POSIX. */
  dir: string;
  commit?: string;
  cloneDir: string;
  /** Absolute path of `dir` inside the clone, symlink-checked. */
  sourceDir: string;
  /** Temp root to remove when done. */
  cleanupDir: string;
}

/** Runs `git <args>` and resolves with stdout. Tests inject a local-repo runner. */
export type GitRunner = (args: string[], cwd?: string) => Promise<string>;

const OWNER_RE = /^[A-Za-z0-9-]+$/;
const REPO_RE = /^[A-Za-z0-9._-]+$/;
const COMMIT_RE = /^[0-9a-f]{7,40}$/i;

/** A percent-decoded path segment, or null for a malformed escape (not a usable source). */
function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch (error) {
    noteSuppressedError("github-repo-fetch.decode-segment", error, "probe");
    return null;
  }
}

/**
 * `https://github.com/o/r`, `github.com/o/r`, `o/r` — each optionally with
 * `.git` and `/tree|blob/<ref>[/<dir>]`. Query strings and fragments are
 * ignored. Anything else (another host, `/pulls`) is not a source.
 */
export function parseGitHubRepoSource(input: string): GitHubRepoSource | null {
  const trimmed = trimTrailing((input.split(/[?#]/)[0] ?? "").trim(), "/");
  if (!trimmed) return null;
  const withoutScheme = trimmed.replace(/^https?:\/\//i, "");
  const hasHost = /^[A-Za-z0-9.-]+\.[A-Za-z]{2,}\//.test(withoutScheme);
  if (hasHost && !/^(?:www\.)?github\.com\//i.test(withoutScheme)) return null;
  if (!hasHost && /^https?:/i.test(trimmed)) return null;
  const rest = hasHost ? withoutScheme.slice(withoutScheme.indexOf("/") + 1) : withoutScheme;
  const parts = rest.split("/").filter(Boolean);
  const owner = parts[0] ?? "";
  const repo = (parts[1] ?? "").replace(/\.git$/i, "");
  if (!OWNER_RE.test(owner) || !REPO_RE.test(repo)) return null;
  let treeSegments: string[] = [];
  if (parts.length > 2) {
    const kind = parts[2]?.toLowerCase();
    if ((kind !== "tree" && kind !== "blob") || parts.length < 4) return null;
    const decoded = parts.slice(3).map(decodeSegment);
    if (decoded.includes(null)) return null;
    treeSegments = decoded as string[];
    if (treeSegments.some((segment) => segment === ".." || segment === ".")) return null;
  }
  return { owner, repo, repoUrl: `https://github.com/${owner}/${repo}.git`, treeSegments };
}

/** Parse `git ls-remote --symref` output. */
export function parseLsRemote(stdout: string): RemoteRefs {
  const names = new Set<string>();
  const commits = new Map<string, string>();
  let head: string | undefined;
  for (const line of stdout.split("\n")) {
    const symref = /^ref:\s+refs\/heads\/(\S+)\s+HEAD$/.exec(line.trim());
    if (symref) {
      head = symref[1];
      continue;
    }
    const match = /^([0-9a-f]{40})\s+(?:(HEAD)|refs\/(?:heads|tags)\/(.+?)(?:\^\{\})?)$/.exec(
      line.trim()
    );
    if (!match?.[1]) continue;
    // An annotated tag lists its own object first, then the commit as `<tag>^{}`.
    commits.set(match[2] ?? match[3] ?? "", match[1]);
    if (match[3]) names.add(match[3]);
  }
  return { names, commits, ...(head ? { head } : {}) };
}

/**
 * Split tree segments into ref + directory: the longest prefix that names a
 * branch or tag; else a leading commit hash; else null (unknown ref).
 */
export function resolveTreeRef(
  segments: readonly string[],
  refs: RemoteRefs
): { ref: string; dir: string; isCommit: boolean } | null {
  if (segments.length === 0) return { ref: refs.head ?? "", dir: "", isCommit: false };
  for (let length = segments.length; length >= 1; length -= 1) {
    const ref = segments.slice(0, length).join("/");
    if (refs.names.has(ref)) {
      return { ref, dir: segments.slice(length).join("/"), isCommit: false };
    }
  }
  const first = segments[0] ?? "";
  if (first === "HEAD") {
    return { ref: refs.head ?? "", dir: segments.slice(1).join("/"), isCommit: false };
  }
  if (COMMIT_RE.test(first)) {
    return { ref: first, dir: segments.slice(1).join("/"), isCommit: true };
  }
  return null;
}

/** `allowLocalFile` is for a test that points the remote at a local repository. */
export function gitRunner(options: { allowLocalFile?: boolean } = {}): GitRunner {
  return async (args, cwd) => {
    try {
      const { stdout } = await execFileLearned(
        "git",
        hostGitFetchArgs(args, options),
        { cwd, maxBuffer: 8 * 1024 * 1024, env: buildUserToolEnv(HOST_GIT_FETCH_ENV) },
        gitDeadline(`skill-${args[0] ?? "git"}`, SKILL_FETCH_PRIOR_MS, GIT_NETWORK_CEILING_MS)
      );
      return stdout;
    } catch (error) {
      const err = error as { message?: string; stderr?: string | Buffer };
      const stderr =
        typeof err.stderr === "string"
          ? err.stderr
          : Buffer.isBuffer(err.stderr)
            ? err.stderr.toString("utf8")
            : "";
      const detail = (stderr || err.message || String(error)).trim().slice(0, 400);
      throw new Error(`git ${args[0] ?? ""} failed: ${detail}`);
    }
  };
}

export const defaultGitRunner: GitRunner = gitRunner();

/** A repository subpath inside the clone — lexically and after resolving symlinks. */
export function resolveRepoSubPath(cloneDir: string, subPath: string): string {
  const lexical = path.resolve(cloneDir, subPath);
  if (!isPathInsideRoot(path.resolve(cloneDir), lexical)) {
    throw new Error(`Path escapes the repository: ${subPath}`);
  }
  if (!existsSync(lexical)) {
    throw new Error(`Path not found in repository: ${subPath}`);
  }
  if (!isPathInsideRoot(realpathSync(cloneDir), realpathSync(lexical))) {
    throw new Error(`Path escapes the repository (symlink): ${subPath}`);
  }
  return lexical;
}

/** The commit `input` (a GitHub URL) points to right now, without fetching the files. */
export async function remoteGitHubCommit(
  input: string,
  git: GitRunner = defaultGitRunner
): Promise<string | undefined> {
  const source = parseGitHubRepoSource(input);
  if (!source) return undefined;
  const [first = ""] = source.treeSegments;
  if (/^[0-9a-f]{40}$/.test(first)) return first;
  const refs = parseLsRemote(await git(["ls-remote", "--symref", source.repoUrl]));
  const resolved = resolveTreeRef(source.treeSegments, refs);
  return resolved ? refs.commits.get(resolved.ref || "HEAD") : undefined;
}

/** Shallow-fetch `input` (a GitHub URL) at its ref into a temp directory. */
export async function fetchGitHubRepo(
  input: string,
  options: { git?: GitRunner; tempPrefix?: string } = {}
): Promise<FetchedGitHubRepo> {
  const source = parseGitHubRepoSource(input);
  if (!source) {
    throw new Error(`Unsupported URL (expected a GitHub repository URL): ${input}`);
  }
  const git = options.git ?? defaultGitRunner;
  const refs = parseLsRemote(await git(["ls-remote", "--symref", source.repoUrl]));
  const resolved = resolveTreeRef(source.treeSegments, refs);
  if (!resolved) {
    throw new Error(
      `No branch or tag of ${source.owner}/${source.repo} matches "${source.treeSegments.join("/")}"`
    );
  }

  const cleanupDir = makeHostStagingDirSync(options.tempPrefix ?? "mokun-github-");
  const cloneDir = path.join(cleanupDir, "repo");
  try {
    if (resolved.isCommit) {
      await git(["init", "-q", cloneDir]);
      await git(["remote", "add", "origin", source.repoUrl], cloneDir);
      await git(["fetch", "-q", "--depth", "1", "origin", resolved.ref], cloneDir);
      await git(["checkout", "-q", "FETCH_HEAD"], cloneDir);
    } else {
      const args = ["clone", "-q", "--depth", "1", "--single-branch"];
      if (resolved.ref) args.push("--branch", resolved.ref);
      await git([...args, source.repoUrl, cloneDir]);
    }
    const commit = (await git(["rev-parse", "HEAD"], cloneDir)).trim();
    const sourceDir = resolved.dir ? resolveRepoSubPath(cloneDir, resolved.dir) : cloneDir;
    return {
      owner: source.owner,
      repo: source.repo,
      repoUrl: source.repoUrl,
      ref: resolved.ref,
      dir: resolved.dir,
      ...(/^[0-9a-f]{40}$/.test(commit) ? { commit } : {}),
      cloneDir,
      sourceDir,
      cleanupDir
    };
  } catch (error) {
    rmSync(cleanupDir, { recursive: true, force: true });
    throw error;
  }
}
