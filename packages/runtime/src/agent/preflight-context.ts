import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { execFileLearned } from "../platform/learned-exec.js";
import { isSourceCodePath } from "../project-knowledge/project-knowledge-helpers.js";
import { extractFileSkeleton, NO_DEFINITIONS } from "../symbols/file-skeleton.js";
import { hostGit } from "../tools/host-git.js";
import { gitChangedFiles } from "../tools/workspace/workspace-scan-utils.js";
import { opClass } from "../utils/learned-deadline.js";
import { latinEquivalentLength, segmentWords } from "../utils/text-segmentation.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Words that say nothing about this workspace match many files (or none). */
const MAX_SPECIFIC_KEYWORD_FILES = 3;

/** `text` without its trailing run of characters that are neither letters, digits, `_`, `/` nor `-`. */
function trimTrailingNonWord(text: string): string {
  let end = text.length;
  while (end > 0) {
    const pair = end > 1 ? text.slice(end - 2, end) : "";
    const unit = /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(pair) ? pair : text[end - 1]!;
    if (!/^[^\p{L}\p{N}_/-]$/u.test(unit)) break;
    end -= unit.length;
  }
  return text.slice(0, end);
}

/**
 * Search terms from the request, in any language and without a stopword
 * list: identifier-shaped tokens first (paths, snake_case, camelCase,
 * digits), then the longest words. Whether a word is specific is decided by
 * the workspace itself — see {@link buildPreflightContextPack}.
 */
export function preflightKeywordCandidates(message: string, max = 10): string[] {
  const identifierShaped = (word: string) => /[_./-]|\d|\p{Ll}\p{Lu}/u.test(word);
  const tokens: string[] = [];
  for (const piece of message.split(/\s+/u)) {
    const bare = trimTrailingNonWord(piece.replace(/^[^\p{L}\p{N}._/~-]+/u, ""));
    if (identifierShaped(bare)) tokens.push(bare);
    else tokens.push(...segmentWords(piece));
  }
  return [...new Set(tokens.filter((token) => latinEquivalentLength(token) >= 4))]
    .sort(
      (a, b) =>
        Number(identifierShaped(b)) - Number(identifierShaped(a)) ||
        latinEquivalentLength(b) - latinEquivalentLength(a)
    )
    .slice(0, max);
}

async function searchPaths(workspaceRoot: string, query: string, max = 4): Promise<string[]> {
  try {
    const { stdout } = await execFileLearned(
      "rg",
      // An explicit path: without one, rg searches STDIN when stdin is a pipe
      // (it is under execFile) and hangs until the timeout with no result.
      // `-e` keeps a keyword like "-foo" from being read as a flag.
      [
        "--files-with-matches",
        "-i",
        "--glob",
        "!node_modules",
        "--glob",
        "!.git",
        "-m",
        "1",
        "-e",
        query,
        "--",
        "."
      ],
      { cwd: workspaceRoot, maxBuffer: 256_000 },
      // Cap: the pre-flight pack sits in front of the model's first turn.
      { key: opClass("rg", "preflight"), priorMs: 4_000, ceilingMs: 15_000 }
    );
    const files = stdout
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^\.\//, ""))
      .filter(Boolean);
    return files.slice(0, max);
  } catch (error) {
    noteSuppressedError("preflight-context.searchPaths", error, "probe");
    return [];
  }
}

export interface PreflightContextOptions {
  workspaceRoot: string;
  userMessage: string;
  maxFiles?: number;
}

async function hasCommits(workspaceRoot: string): Promise<boolean> {
  try {
    await hostGit(["rev-parse", "--verify", "--quiet", "HEAD"], { cwd: workspaceRoot });
    return true;
  } catch (error) {
    noteSuppressedError("preflight-context.hasCommits", error, "probe");
    return false;
  }
}

export async function buildPreflightContextPack(
  options: PreflightContextOptions
): Promise<string | null> {
  const { workspaceRoot, userMessage } = options;
  const maxFiles = options.maxFiles ?? 6;
  const candidates = new Set<string>();

  // A keyword that hits more than a few files ("make", "please", "bitte" in a
  // comment) is not about this task: skip it, keep the specific ones.
  let specific = 0;
  for (const kw of preflightKeywordCandidates(userMessage)) {
    if (specific >= 6) break;
    const hits = await searchPaths(workspaceRoot, kw, MAX_SPECIFIC_KEYWORD_FILES + 1);
    if (hits.length === 0 || hits.length > MAX_SPECIFIC_KEYWORD_FILES) continue;
    specific++;
    for (const hit of hits) candidates.add(hit.replace(/^\.\//, ""));
  }

  // Files the message names come first; work in progress fills what is left.
  // An untracked file is not work in progress by itself (a scratch script, a
  // generated file): it enters only when a keyword of the message hits it.
  // Before the first commit git tracks nothing, so every file is still untracked.
  const trackedOnly = await hasCommits(workspaceRoot);
  for (const rel of await gitChangedFiles(workspaceRoot, { trackedOnly })) candidates.add(rel);

  // Only source code has a skeleton to offer: prose and data (a README, a
  // changelog, a locale table) read as "definitions" to the regex scan. A file
  // without one definition neither shows nor takes the place of one that has.
  const sections: string[] = [];
  for (const rel of candidates) {
    if (sections.length >= maxFiles) break;
    if (!isSourceCodePath(rel)) continue;
    try {
      const abs = path.join(workspaceRoot, rel);
      const s = await stat(abs);
      if (!s.isFile() || s.size > 120_000) continue;
      const content = await readFile(abs, "utf8");
      const skeleton = await extractFileSkeleton(content, abs);
      if (skeleton === NO_DEFINITIONS) continue;
      sections.push(`### ${rel}\n\`\`\`\n${skeleton.slice(0, 2_400)}\n\`\`\``);
    } catch (error) {
      noteSuppressedError("preflight-context.buildPreflightContextPack", error, "probe");
    }
  }

  if (sections.length === 0) return null;
  return [
    "## PRE-FLIGHT CONTEXT PACK",
    "Signatures (bodies left out) of files this message names or the work in progress touches.",
    "",
    ...sections
  ].join("\n");
}
