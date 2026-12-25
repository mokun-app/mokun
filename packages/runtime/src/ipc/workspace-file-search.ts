/**
 * Quick-open file search for GUI clients (⌘P / explorer filter).
 *
 * One ranking for every client: a per-client matcher would rank the same query
 * differently per window. The runtime owns the candidate list (gitignore-aware via
 * `git ls-files`, bounded walk otherwise) and the scorer; clients render the
 * returned match positions.
 *
 * The scorer is fzf-v1 shaped — forward scan to the first full match, backward
 * scan to the tightest window, then score that window — so it stays O(path)
 * per candidate instead of a DP over every alignment.
 */

import { readdirSync } from "node:fs";
import path from "node:path";

import { gitDeadline } from "../platform/learned-exec.js";
import { hostGitLearned } from "../workspace/host-git.js";
import { WATCH_NOISE_DIRECTORY_NAMES } from "../workspace/watch-noise-path.js";
import { LruMap } from "../utils/lru-map.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export const DEFAULT_SEARCH_LIMIT = 50; // @provenance design
export const MAX_SEARCH_LIMIT = 500; // @provenance cap
/**
 * Candidate ceiling — beyond it a workspace is a monorepo dump, not a project.
 * @provenance cap
 */
export const MAX_SEARCH_CANDIDATES = 60_000;
/** Without a watcher revision the cached list still expires. */
const CANDIDATE_CACHE_TTL_MS = 30_000; // @provenance design

export interface FuzzyPathMatch {
  path: string;
  score: number;
  /** Indices into `path` of the matched query characters (ascending). */
  positions: number[];
}

export interface SearchWorkspaceFilesResult {
  success: true;
  results: FuzzyPathMatch[];
  /** Candidates considered (after the cap). */
  candidateCount: number;
  /** True when the candidate list hit MAX_SEARCH_CANDIDATES. */
  truncated: boolean;
}

const SCORE_MATCH = 16;
const BONUS_BOUNDARY = 10;
const BONUS_CAMEL = 8;
const BONUS_CONSECUTIVE = 6;
const BONUS_FIRST_CHAR = 6;
const BONUS_BASENAME = 12;
const BONUS_BASENAME_PREFIX = 24;
const BONUS_BASENAME_EXACT = 60;
const PENALTY_GAP_START = 3;
const PENALTY_GAP_EXTENSION = 1;

function isBoundaryChar(ch: string): boolean {
  return ch === "/" || ch === "_" || ch === "-" || ch === "." || ch === " " || ch === "\\";
}

function isUpper(ch: string): boolean {
  return ch >= "A" && ch <= "Z";
}

function isLower(ch: string): boolean {
  return ch >= "a" && ch <= "z";
}

function positionBonus(text: string, index: number): number {
  if (index === 0) return BONUS_BOUNDARY;
  const prev = text[index - 1]!;
  const current = text[index]!;
  if (isBoundaryChar(prev)) return BONUS_BOUNDARY;
  if (isLower(prev) && isUpper(current)) return BONUS_CAMEL;
  return 0;
}

/**
 * Match one whitespace-free token as a subsequence of `lower` (lower-cased)
 * starting at `from`. Returns the tightest window's positions or null.
 */
function matchToken(lower: string, token: string, from: number): number[] | null {
  let t = 0;
  let end = -1;
  for (let i = from; i < lower.length; i += 1) {
    if (lower[i] === token[t]) {
      t += 1;
      if (t === token.length) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return null;
  // Backward pass: shrink to the tightest window ending at `end`.
  const positions: number[] = new Array<number>(token.length);
  t = token.length - 1;
  for (let i = end; i >= from && t >= 0; i -= 1) {
    if (lower[i] === token[t]) {
      positions[t] = i;
      t -= 1;
    }
  }
  return positions;
}

function scorePositions(text: string, positions: number[], basenameStart: number): number {
  let score = 0;
  let previous = -2;
  for (let k = 0; k < positions.length; k += 1) {
    const index = positions[k]!;
    score += SCORE_MATCH + positionBonus(text, index);
    if (index >= basenameStart) score += BONUS_BASENAME;
    if (k === 0 && index === basenameStart) score += BONUS_FIRST_CHAR;
    if (index === previous + 1) score += BONUS_CONSECUTIVE;
    else if (previous >= 0) {
      const gap = index - previous - 1;
      score -= PENALTY_GAP_START + gap * PENALTY_GAP_EXTENSION;
    }
    previous = index;
  }
  return score;
}

/**
 * Lower-cased `text` with its UTF-16 length unchanged, so match positions in it
 * are indices into the original. A character whose lower case has another
 * length (`İ` becomes `i` plus a combining dot) folds to the first character
 * of its lower case when that one fits, else stays as it is.
 */
export function lowerPreservingLength(text: string): string {
  const lower = text.toLowerCase();
  if (lower.length === text.length) return lower;
  let folded = "";
  for (const char of text) {
    const lowered = char.toLowerCase();
    if (lowered.length === char.length) {
      folded += lowered;
      continue;
    }
    const first = String.fromCodePoint(lowered.codePointAt(0)!);
    folded += first.length === char.length ? first : char;
  }
  return folded;
}

/** Lower-cased, backslash-normalized whitespace tokens of a query (empty for a blank one). */
function queryTokens(query: string): string[] {
  return lowerPreservingLength(query)
    .split(/\s+/)
    .map((token) => token.replace(/\\/g, "/"))
    .filter(Boolean);
}

/** Every token char in order is necessary for a match, so this rejects most candidates cheaply. */
function containsInOrder(lower: string, tokens: readonly string[]): boolean {
  let from = 0;
  for (const token of tokens) {
    for (let i = 0; i < token.length; i += 1) {
      from = lower.indexOf(token[i]!, from) + 1;
      if (from === 0) return false;
    }
  }
  return true;
}

function scoreTokens(
  tokens: readonly string[],
  candidate: string,
  lower: string
): FuzzyPathMatch | null {
  if (!containsInOrder(lower, tokens)) return null;
  const basenameStart = candidate.lastIndexOf("/") + 1;
  const basenameLower = lower.slice(basenameStart);

  const positions: number[] = [];
  let cursor = 0;
  for (let t = 0; t < tokens.length; t += 1) {
    const token = tokens[t]!;
    const isLast = t === tokens.length - 1;
    let matched: number[] | null = null;
    if (isLast && !token.includes("/") && cursor <= basenameStart) {
      matched = matchToken(lower, token, basenameStart);
    }
    matched ??= matchToken(lower, token, cursor);
    if (!matched) return null;
    positions.push(...matched);
    cursor = matched[matched.length - 1]! + 1;
  }

  let score = scorePositions(candidate, positions, basenameStart);
  const joined = tokens.join("");
  if (basenameLower === joined) score += BONUS_BASENAME_EXACT;
  else if (basenameLower.startsWith(tokens[tokens.length - 1]!)) score += BONUS_BASENAME_PREFIX;
  // Prefer shallower, shorter paths among equals.
  score -= Math.floor(candidate.length / 8);
  return { path: candidate, score, positions };
}

/**
 * Score `candidate` against `query`. Whitespace separates tokens that must all
 * match, in order. The basename is tried first for the last token (a query is
 * usually "dir-ish hints then the file name"), then the whole path.
 */
export function scoreFuzzyPath(query: string, candidate: string): FuzzyPathMatch | null {
  const tokens = queryTokens(query);
  return tokens.length === 0
    ? null
    : scoreTokens(tokens, candidate, lowerPreservingLength(candidate));
}

/**
 * Rank candidates; stable for equal scores (shorter path, then lexical).
 * `lowered` holds each candidate's `lowerPreservingLength` form when the caller keeps it.
 */
export function rankFuzzyPaths(
  query: string,
  candidates: readonly string[],
  limit = DEFAULT_SEARCH_LIMIT,
  lowered?: readonly string[]
): FuzzyPathMatch[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return [];
  const matches: FuzzyPathMatch[] = [];
  candidates.forEach((candidate, index) => {
    const match = scoreTokens(
      tokens,
      candidate,
      lowered?.[index] ?? lowerPreservingLength(candidate)
    );
    if (match) matches.push(match);
  });
  matches.sort(
    (a, b) =>
      b.score - a.score ||
      a.path.length - b.path.length ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  );
  return matches.slice(0, limit);
}

interface CandidateCacheEntry {
  revision: number;
  at: number;
  files: string[];
  /** `files` lower-cased once, so a keystroke does not redo it per candidate. */
  lowered: string[];
  truncated: boolean;
}

/**
 * Roots whose candidate list stays cached (up to `MAX_SEARCH_CANDIDATES`
 * paths each): the project's checkout plus the session worktrees searched
 * since. A dropped root lists again at its next search.
 * @provenance cap
 */
export const MAX_CACHED_SEARCH_ROOTS = 8;

const candidateCache = new LruMap<string, CandidateCacheEntry>(MAX_CACHED_SEARCH_ROOTS);

async function gitCandidates(root: string): Promise<string[] | null> {
  try {
    const { stdout } = await hostGitLearned(
      [
        "-c",
        "core.quotepath=off",
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
        "--deduplicate"
      ],
      { cwd: root, maxBuffer: 64 * 1024 * 1024 },
      gitDeadline("ls-files", 5_000)
    );
    return stdout.split("\0").filter(Boolean);
  } catch (error) {
    noteSuppressedError("workspace-file-search.gitCandidates", error, "probe");
    return null;
  }
}

function walkCandidates(root: string, cap: number): string[] {
  const files: string[] = [];
  const queue: Array<{ abs: string; rel: string }> = [{ abs: root, rel: "" }];
  while (queue.length > 0 && files.length < cap) {
    const current = queue.shift()!;
    let dirents;
    try {
      dirents = readdirSync(current.abs, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("workspace-file-search.walkCandidates", error, "probe");
      continue;
    }
    for (const dirent of dirents) {
      const rel = current.rel ? `${current.rel}/${dirent.name}` : dirent.name;
      if (dirent.isDirectory()) {
        if (!WATCH_NOISE_DIRECTORY_NAMES.has(dirent.name)) {
          queue.push({ abs: path.join(current.abs, dirent.name), rel });
        }
        continue;
      }
      if (dirent.name === ".DS_Store") continue;
      files.push(rel);
      if (files.length >= cap) break;
    }
  }
  return files;
}

/**
 * Workspace file candidates, cached per root until the change-feed revision
 * moves (or the TTL passes when no watcher reports revisions).
 */
export async function workspaceSearchCandidates(
  root: string,
  revision = 0
): Promise<CandidateCacheEntry> {
  const key = path.resolve(root);
  const cached = candidateCache.get(key);
  const now = Date.now();
  if (cached && cached.revision === revision && now - cached.at < CANDIDATE_CACHE_TTL_MS) {
    return cached;
  }
  const listed = (await gitCandidates(key)) ?? walkCandidates(key, MAX_SEARCH_CANDIDATES + 1);
  const truncated = listed.length > MAX_SEARCH_CANDIDATES;
  const files = truncated ? listed.slice(0, MAX_SEARCH_CANDIDATES) : listed;
  const entry = { revision, at: now, files, lowered: files.map(lowerPreservingLength), truncated };
  candidateCache.set(key, entry);
  return entry;
}

export async function searchWorkspaceFiles(
  root: string,
  query: string,
  options: { limit?: number; revision?: number } = {}
): Promise<SearchWorkspaceFilesResult> {
  const limit = Math.min(
    Math.max(Number.isInteger(options.limit) ? options.limit! : DEFAULT_SEARCH_LIMIT, 1),
    MAX_SEARCH_LIMIT
  );
  const { files, lowered, truncated } = await workspaceSearchCandidates(
    root,
    options.revision ?? 0
  );
  return {
    success: true,
    results: query.trim() ? rankFuzzyPaths(query, files, limit, lowered) : [],
    candidateCount: files.length,
    truncated
  };
}

/** Test hook. */
export function clearWorkspaceSearchCache(): void {
  candidateCache.clear();
}
