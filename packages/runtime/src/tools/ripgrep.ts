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
} from "../replay/redaction.js";
import { resolveTool, toolExecEnv } from "../utils/bundled-tools.js";
import {
  describeCut,
  startLearnedDeadline,
  opClass,
  type LearnedDeadlineSpec
} from "../utils/learned-deadline.js";
import { resolveFsSearchScope } from "./fs-search-scope.js";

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
 * Content mode runs rg with `--null`: the file name ends in a NUL byte, so the
 * line number after it is unambiguous whatever the name holds (digits and hyphens included).
 * A single-file scope prints no name, hence the optional group.
 */
const RG_CONTENT_LINE = /^(?:([^\0]*)\0)?(\d+)([:-])/;

/** A match line (`path\0N:text`) as opposed to context (`path\0N-text`) or a `--` separator. */
export function isRgMatchLine(line: string): boolean {
  const parsed = RG_CONTENT_LINE.exec(line);
  return parsed !== null && parsed[3] === ":";
}

/**
 * Keep the first `max` matches of rg content output in total (`--max-count`
 * is per file). Context lines and `--` separators of kept matches stay.
 */
export function capTotalMatches(output: string, max: number): { text: string; capped: boolean } {
  const out: string[] = [];
  let matches = 0;
  let capped = false;
  for (const line of output.split("\n")) {
    if (isRgMatchLine(line)) {
      if (matches >= max) {
        capped = true;
        break;
      }
      matches += 1;
    }
    out.push(line);
  }
  // Drop trailing context / separators that belonged to the cut match group.
  while (capped && out.length > 0 && !isRgMatchLine(out[out.length - 1]!)) out.pop();
  return { text: out.join("\n"), capped };
}

/**
 * The model-visible spelling: `path:N:text` for a match, `path-N-text` for the
 * context line that opens a group, `N-text` for the rest of its context. A
 * context group never spans two files, so the path printed above or below a
 * line names its file; every match line keeps its own path for the consumers
 * that count and cite `path:N:` lines.
 */
function renderContentLines(text: string): string {
  let groupFile: string | undefined;
  return text
    .split("\n")
    .map((line) => {
      if (line === "--") groupFile = undefined;
      return line.replace(
        RG_CONTENT_LINE,
        (_all, file: string | undefined, no: string, sep: string) => {
          if (file === undefined) return `${no}${sep}`;
          const named = sep === ":" || file !== groupFile;
          groupFile = file;
          return named ? `${file}${sep}${no}${sep}` : `${no}${sep}`;
        }
      );
    })
    .join("\n");
}

function capContent(output: string, maxMatches: number): string {
  const capped = capTotalMatches(output, maxMatches);
  const text = renderContentLines(capped.text);
  return capped.capped
    ? `${text}\n(stopped at ${maxMatches} matches in total — narrow the query or path, or raise max_matches)`
    : text;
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
 * (`replay/redaction.ts` owns the names). A file named as the search scope
 * itself is not walked, so a search the user approved for it still works.
 */
const CREDENTIAL_CONTENT_GLOBS: readonly string[] = [
  `${CREDENTIAL_DOTENV_NAME}*`,
  ...CREDENTIAL_FILE_NAMES,
  ...CREDENTIAL_EXTENSIONS.map((extension) => `*${extension}`)
];

export type RgSearchMode = "content" | "files" | "count";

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

const RG_PRIOR_MS = 10_000; // @provenance prior
/**
 * Cap: what a hung or pathologically slow rg may cost one search call.
 * @provenance cap
 */
const RG_CEILING_MS = 60_000;
export const RG_DEADLINES = {
  search: { key: opClass("rg", "search"), priorMs: RG_PRIOR_MS, ceilingMs: RG_CEILING_MS },
  files: { key: opClass("rg", "files"), priorMs: RG_PRIOR_MS, ceilingMs: RG_CEILING_MS }
} satisfies Record<string, LearnedDeadlineSpec>;
const RG_MAX_BUFFER = 2 * 1024 * 1024; // @provenance cap
/**
 * Cap: characters of one matched or context line; longer lines end in rg's own
 * "[... omitted end of long line]" marker.
 * @provenance cap
 */
const RG_MAX_COLUMNS = 400;
/**
 * Cap: rg's diagnostic for one bad pattern is a few lines; this bounds a stderr flood.
 * @provenance cap
 */
const RG_STDERR_CAP = 800;
const RG_REGEX_ERROR = /regex parse error|regex syntax error|error parsing regex/i;
const REGEX_HINT =
  "Hint: escape a literal ( ) [ ] { } with a backslash to keep the regex and its | alternatives, or pass regex:false to match the whole query as plain text (| included).";
const NARROW_HINT = "narrow path, add include/exclude globs or use a more specific query";

export interface RgExecError {
  /** Exit code, a `ERR_*` / `ENOENT` string, or `null` when a signal ended the process. */
  code?: number | string | null;
  signal?: string | null;
  killed?: boolean;
  stdout?: string;
  stderr?: string;
}

/**
 * `files` / `count` lists have no per-file cap to lean on, so `max_matches`
 * (a total, as the tool documents) cuts them. The note is a bracketed line,
 * which the hit counters skip.
 */
function shapeRgOutput(stdout: string, mode: RgSearchMode, maxMatches: number): string {
  const text = stdout.trim();
  if (!text) return "(no matches)";
  if (mode === "content") return capContent(text, maxMatches);
  const lines = text.split("\n");
  if (lines.length <= maxMatches) return text;
  const shown = lines.slice(0, maxMatches).join("\n");
  return `${shown}\n[showing ${maxMatches} of ${lines.length} files — ${NARROW_HINT}, or raise max_matches]`;
}

/** Why rg stopped without a clean exit, in words the model can act on; `null` for exit code 1 (no matches). */
function rgFailureReason(err: RgExecError, cut: string): string | null {
  if (err.code === 1) return null;
  if (err.killed) return `timed out (${cut}) — ${NARROW_HINT}`;
  if (err.signal)
    return `rg was stopped by ${err.signal} before it finished — retry, or ${NARROW_HINT}`;
  if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
    return `output exceeded ${RG_MAX_BUFFER / (1024 * 1024)} MB — ${NARROW_HINT}`;
  }
  // A malformed pattern is the model's mistake to fix: rg's whole diagnostic (the cause sits on
  // the lines after the headline) beats a bare exit code.
  const stderr = err.stderr?.trim();
  if (stderr) {
    const lines = stderr
      .split("\n")
      .map((line) => line.trimEnd())
      .filter((line) => line.trim());
    const text = lines.join("\n").slice(0, RG_STDERR_CAP);
    return RG_REGEX_ERROR.test(stderr) ? `${text}\n${REGEX_HINT}` : text;
  }
  return typeof err.code === "number"
    ? `rg exited with code ${err.code}`
    : `rg failed (${err.code ?? "no exit status"})`;
}

/** Output an interrupted run still produced; a cut-off last line is dropped. */
function completeLines(stdout: string): string {
  const cut = stdout.endsWith("\n") ? stdout : stdout.slice(0, stdout.lastIndexOf("\n") + 1);
  return cut.trim();
}

export function describeRgFailure(
  err: RgExecError,
  mode: RgSearchMode,
  maxMatches: number,
  /** `describeCut` of the deadline that ended the run. */
  cut = `cut at ${RG_PRIOR_MS} ms`
): string {
  if (err.code === "ENOENT") return "(error: ripgrep (rg) not found — install it for fast search)";
  const reason = rgFailureReason(err, cut);
  const partial = completeLines(err.stdout ?? "");
  if (reason === null) return partial ? shapeRgOutput(partial, mode, maxMatches) : "(no matches)";
  if (!partial) return `(search error: ${reason})`;
  return `${shapeRgOutput(partial, mode, maxMatches)}\n[search incomplete: ${reason}]`;
}

export interface RgGlobResult {
  /** Up to `maxMatches` paths, relative to the searched root. */
  files: string[];
  /** Paths found before the cut (a lower bound when `incomplete`). */
  total: number;
  /** Why the listing is partial or failed (timeout, output limit, rg error); undefined when complete. */
  incomplete?: string;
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

  const all = stdout.trim() ? stdout.trim().split("\n") : [];
  return {
    files: all.slice(0, limit),
    total: all.length,
    ...(incomplete ? { incomplete } : {})
  };
}
