/**
 * Ripgrep-based search and glob utilities.
 *
 * Replaces naive JavaScript file reading with native `rg` (ripgrep),
 * which is orders of magnitude faster on large codebases.
 */

import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { isEscapingRelative } from "@mokun/core";

import { settleExecFailure } from "../platform/learned-exec.js";
import {
  CREDENTIAL_DOTENV_NAME,
  CREDENTIAL_EXTENSIONS,
  CREDENTIAL_FILE_NAMES
} from "../utils/redaction.js";
import { isGitIgnored, loadGitIgnoredEntries } from "../workspace/watch-noise-path.js";
import { normalizeRelPath } from "../workspace/workspace-scan-utils.js";
import { resolveTool, toolExecEnv } from "../utils/bundled-tools.js";
import {
  describeCut,
  startLearnedDeadline,
  opClass,
  type LearnedDeadlineSpec
} from "../utils/learned-deadline.js";
import { resolveFsSearchScope } from "./fs-search-scope.js";
import {
  completeLines,
  describeRgFailure,
  RG_MAX_BUFFER,
  RG_PRIOR_MS,
  rgFailureReason,
  shapeRgOutput,
  type RgExecError,
  type RgSearchMode
} from "./ripgrep-output.js";

const execAsync = promisify(execFile);

const RG = resolveTool("rg");

/**
 * Ignore profiles. `code` (workspace roots) skips build output; `folder`
 * (user-granted business folders) keeps `build/`, `dist/`, `coverage/` —
 * there they are ordinary folder names ("build/Protokoll.md"), not artifacts.
 */
export type RgIgnoreProfile = "code" | "folder";

const IGNORE_PROFILES: Record<RgIgnoreProfile, readonly string[]> = {
  code: [".git", "node_modules", "dist", "build", "coverage", ".next", ".nuxt", "*.lock", "*.log"],
  folder: [".git", "node_modules", ".mokun"]
};

export function rgIgnorePatterns(profile: RgIgnoreProfile = "code"): readonly string[] {
  return IGNORE_PROFILES[profile];
}

/**
 * Normalize a search scope so `rg` always gets a directory `cwd`.
 * Models routinely pass a file path as `path` — using that as cwd yields ENOTDIR.
 */
export async function resolveRgSearchTarget(
  absPath: string
): Promise<{ cwd: string; pathArgs: string[] } | { error: string }> {
  const scope = await resolveFsSearchScope(absPath);
  if (!scope.ok) {
    return { error: `(search error: ${scope.error})` };
  }
  return { cwd: scope.cwd, pathArgs: scope.targets };
}

/**
 * Globs are accepted relative to the workspace (or working folder) as well as
 * relative to the search scope, while rg matches them against its cwd (the
 * scope): a glob that starts with the scope's own path is rebased by dropping
 * that prefix. `!` negation and a leading `./` survive; any other glob is
 * untouched.
 */
export function rebaseGlobsToScope(
  globs: readonly string[],
  scopeAbs: string,
  bases: readonly (string | null | undefined)[]
): string[] {
  const prefixes = new Set<string>();
  const scope = path.resolve(scopeAbs);
  prefixes.add(scope.split(path.sep).join("/"));
  for (const base of bases) {
    if (!base) continue;
    const rel = path.relative(path.resolve(base), scope);
    if (rel && !isEscapingRelative(rel)) prefixes.add(rel.split(path.sep).join("/"));
  }
  const ordered = [...prefixes].sort((a, b) => b.length - a.length);
  return globs.map((glob) => {
    const negated = glob.startsWith("!");
    let body = (negated ? glob.slice(1) : glob).replace(/^(?:\.\/)+/, "");
    for (const prefix of ordered) {
      if (body.startsWith(`${prefix}/`)) {
        body = body.slice(prefix.length + 1);
        break;
      }
    }
    return negated ? `!${body}` : body;
  });
}

/**
 * Globs of the credential files a directory walk never returns lines of
 * (`utils/redaction.ts` owns the names). A file named as the search scope
 * itself is not walked, so a search the user approved for it still works.
 */
export const CREDENTIAL_CONTENT_GLOBS: readonly string[] = [
  `${CREDENTIAL_DOTENV_NAME}*`,
  ...CREDENTIAL_FILE_NAMES,
  ...CREDENTIAL_EXTENSIONS.map((extension) => `*${extension}`)
];

export interface RgSearchOptions {
  maxMatches?: number;
  contextLines?: number;
  binary?: boolean;
  /** "content" (default) returns matching lines, "files" paths, "count" per-file totals. */
  mode?: RgSearchMode;
  /** Treat the query as a regular expression instead of a literal string. */
  regex?: boolean;
  /** Force case-sensitive matching. Default is smart-case (see below). */
  caseSensitive?: boolean;
  /** Only search paths matching these globs (e.g. `["*.ts", "src/**"]`). */
  include?: string[];
  /** Skip paths matching these globs, on top of the built-in ignore list. */
  exclude?: string[];
  /** Built-in ignore set (default `code`). */
  ignoreProfile?: RgIgnoreProfile;
  /**
   * Globs another lane searches (documents: the document plane). Applied after
   * `include`, so an include cannot re-admit their raw bytes.
   */
  ownedElsewhere?: string[];
  /** Directories (workspace root, working folder) that `include` / `exclude` globs may be relative to. */
  globBases?: string[];
}

/**
 * Search file contents using ripgrep.
 * `root` may be a directory or a single file (file scopes search to that file).
 *
 * Deliberate defaults, chosen for small local models:
 *  - **Literal** matching. Models search for `foo(bar)` and `config.get` far more
 *    often than they write a regex, and an unescaped literal either throws a
 *    regex parse error or silently matches the wrong thing. Regex is opt-in.
 *  - **Smart case** (`-S`): case-insensitive until the query contains an
 *    uppercase character, so `TurnStepSnapshot` no longer drags in unrelated
 *    lowercase prose while `todo` still matches `TODO`.
 *  - **No context lines** unless asked for: surrounding lines were over half of
 *    all search bytes, and a model that needs them reads the file anyway.
 */
export async function rgSearch(
  root: string,
  query: string,
  options?: RgSearchOptions
): Promise<string> {
  const maxMatches = options?.maxMatches ?? 60;
  const contextLines = options?.contextLines ?? 0;
  const mode: RgSearchMode = options?.mode ?? "content";

  const target = await resolveRgSearchTarget(root);
  if ("error" in target) return target.error;

  const args: string[] = ["--no-heading", "--color", "never"];

  // Output shape. `-l`/`-c` suppress match bodies, so context and per-file caps
  // only make sense in content mode — passing them together yields a
  // bare file list while the tool contract promised matching lines.
  if (mode === "files") {
    args.push("-l");
  } else if (mode === "count") {
    args.push("-c");
  } else {
    args.push("-n", "--null", `-C${contextLines}`, "--max-count", String(maxMatches));
    // A minified bundle or lockfile line would otherwise land whole in the result.
    args.push("--max-columns", String(RG_MAX_COLUMNS), "--max-columns-preview");
  }

  if (options?.caseSensitive) args.push("-s");
  else args.push("-S");

  if (!options?.regex) args.push("-F");
  // rg rejects a newline in the pattern unless it may match across lines.
  if (query.includes("\n")) args.push("-U");

  for (const pattern of rgIgnorePatterns(options?.ignoreProfile)) {
    args.push("-g", `!${pattern}`);
  }
  const scopeGlobs = (globs: string[] | undefined): string[] =>
    rebaseGlobsToScope(
      (globs ?? []).map((glob) => glob.trim()).filter(Boolean),
      root,
      options?.globBases ?? []
    );
  for (const pattern of scopeGlobs(options?.exclude)) args.push("-g", `!${pattern}`);
  for (const pattern of scopeGlobs(options?.include)) args.push("-g", pattern);
  // Case-insensitive: `SCAN.PDF` belongs to the document plane like `scan.pdf`.
  for (const pattern of options?.ownedElsewhere ?? []) args.push("--iglob", `!${pattern}`);
  for (const pattern of CREDENTIAL_CONTENT_GLOBS) args.push("--iglob", `!${pattern}`);

  args.push("--", query, ...target.pathArgs);

  const run = startLearnedDeadline(RG_DEADLINES.search);
  try {
    const { stdout } = await execAsync(RG, args, {
      cwd: target.cwd,
      timeout: run.deadline.ms,
      maxBuffer: RG_MAX_BUFFER,
      env: toolExecEnv()
    });
    run.settle("ok");
    return shapeRgOutput(stdout, mode, maxMatches);
  } catch (error: unknown) {
    settleExecFailure(run, error);
    return describeRgFailure(error as RgExecError, mode, maxMatches, describeCut(run.deadline));
  }
}

/**
 * Cap: what a hung or pathologically slow rg may cost one search call.
 * @provenance cap
 */
const RG_CEILING_MS = 60_000;
export const RG_DEADLINES = {
  search: { key: opClass("rg", "search"), priorMs: RG_PRIOR_MS, ceilingMs: RG_CEILING_MS },
  files: { key: opClass("rg", "files"), priorMs: RG_PRIOR_MS, ceilingMs: RG_CEILING_MS }
} satisfies Record<string, LearnedDeadlineSpec>;
/**
 * Cap: characters of one matched or context line; longer lines end in rg's own
 * "[... omitted end of long line]" marker.
 * @provenance cap
 */
const RG_MAX_COLUMNS = 400;
export interface RgGlobResult {
  /** Up to `maxMatches` paths, relative to the searched root. */
  files: string[];
  /** Paths found before the cut (a lower bound when `incomplete`). */
  total: number;
  /** Why the listing is partial or failed (timeout, output limit, rg error); undefined when complete. */
  incomplete?: string;
  /** Matches left out of `files` and `total` because git ignores them. */
  ignored?: number;
}

/**
 * The matches git does not ignore. rg takes a glob that matches a folder
 * (`**\/*`) as leave to enter an ignored one. A pattern or scope that names
 * ignored files only asks for just those, so they all stay.
 */
async function withoutGitIgnored(
  root: string,
  matches: string[]
): Promise<{ files: string[]; ignored: number }> {
  if (matches.length === 0) return { files: matches, ignored: 0 };
  const entries = await loadGitIgnoredEntries(root);
  const files = matches.filter((file) => !isGitIgnored(entries, normalizeRelPath(file)));
  return files.length === 0
    ? { files: matches, ignored: 0 }
    : { files, ignored: matches.length - files.length };
}

/**
 * Find files matching a glob pattern using ripgrep. A cut at `maxMatches` shows
 * in `total`; a run that stopped early or failed says why in `incomplete` —
 * neither may pass as a complete (or empty) listing.
 */
export async function rgGlob(
  root: string,
  pattern: string,
  maxMatches?: number,
  options: { ignoreProfile?: RgIgnoreProfile; globBases?: string[] } = {}
): Promise<RgGlobResult> {
  const limit = maxMatches ?? 120;
  const [scopePattern = pattern] = rebaseGlobsToScope([pattern], root, options.globBases ?? []);

  const args: string[] = ["--files", "--glob", scopePattern, "--color", "never"];

  for (const ig of rgIgnorePatterns(options.ignoreProfile)) {
    args.push("-g", `!${ig}`);
  }

  // A missing directory would surface as ENOENT from the spawn, indistinguishable from a missing rg.
  const isDirectory = await stat(root).then(
    (info) => info.isDirectory(),
    () => false
  );
  if (!isDirectory) return { files: [], total: 0, incomplete: `${root} is not a directory` };

  let stdout = "";
  let incomplete: string | undefined;
  const run = startLearnedDeadline(RG_DEADLINES.files);
  try {
    ({ stdout } = await execAsync(RG, args, {
      cwd: root,
      timeout: run.deadline.ms,
      maxBuffer: RG_MAX_BUFFER,
      env: toolExecEnv()
    }));
    run.settle("ok");
  } catch (error: unknown) {
    settleExecFailure(run, error);
    const err = error as RgExecError;
    if (err.code === "ENOENT") {
      return {
        files: [],
        total: 0,
        incomplete: "ripgrep (rg) not found — install it for fast search"
      };
    }
    incomplete = rgFailureReason(err, describeCut(run.deadline)) ?? undefined;
    stdout = completeLines(err.stdout ?? "");
  }

  const found = stdout.trim() ? stdout.trim().split("\n") : [];
  const { files, ignored } =
    options.ignoreProfile === "folder"
      ? { files: found, ignored: 0 }
      : await withoutGitIgnored(root, found);
  return {
    files: files.slice(0, limit),
    total: files.length,
    ...(ignored > 0 ? { ignored } : {}),
    ...(incomplete ? { incomplete } : {})
  };
}
