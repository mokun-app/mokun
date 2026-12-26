/**
 * Structural (AST) search via ast-grep.
 *
 * The complement to `ripgrep.ts`, not a replacement: ripgrep matches TEXT, this
 * matches SHAPE. The queries a model actually has when navigating unfamiliar
 * code — "every call to this function that ignores its result", "every catch
 * block that swallows the error", "every component rendered without a key" —
 * are structural, and expressing them as a regex either fails on formatting
 * (a wrapped argument list, a comment between tokens) or matches strings and
 * comments that only look like code.
 *
 * Patterns are written in the target language with `$NAME` for one node and
 * `$$$NAME` for a run of them, so the model writes the code it is looking for
 * rather than an escaped approximation of it.
 */

import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { emptyAstGrepConfig } from "../platform/host-spawn-cwd.js";
import { settleExecFailure } from "../platform/learned-exec.js";
import { resolveTool, toolExecEnv } from "../utils/bundled-tools.js";
import { opClass, startLearnedDeadline } from "../utils/learned-deadline.js";
import { DEFAULT_SCAN_IGNORED_DIRS } from "../workspace/workspace-scan-utils.js";
import { resolveFsSearchScope } from "./fs-search-scope.js";

const execAsync = promisify(execFile);

const AST_GREP = resolveTool("ast-grep");

/**
 * Largest `ast-grep` output buffered before the run is cut off.
 * @provenance cap
 */
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;

interface ExecFailure {
  code?: number | string;
  killed?: boolean;
  signal?: string | null;
  stdout?: string;
  stderr?: string;
}

/**
 * A search cut short (timeout kill, output over the buffer) leaves partial JSON
 * on stdout; it must be reported as cut short, not parsed or called unparseable.
 */
export function interruptedSearchError(err: ExecFailure, timeoutMs: number): string | null {
  const narrow = "Narrow the query: pass `path` or `include` globs, or a more specific pattern.";
  if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
    return `ast-grep output exceeded ${MAX_OUTPUT_BYTES / (1024 * 1024)} MB and was cut off. ${narrow}`;
  }
  if (err.killed || err.signal) {
    return `ast-grep did not finish within ${Math.round(timeoutMs / 1000)}s and was stopped. ${narrow}`;
  }
  return null;
}

const DEFAULT_EXCLUDE = [...DEFAULT_SCAN_IGNORED_DIRS].map((dir) => `!**/${dir}/**`);

/** ast-grep language ids, keyed by the extensions Mokun indexes. */
const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: "ts",
  mts: "ts",
  cts: "ts",
  tsx: "tsx",
  js: "js",
  mjs: "js",
  cjs: "js",
  jsx: "jsx",
  py: "python",
  go: "go",
  rs: "rust",
  java: "java",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  hpp: "cpp",
  cs: "csharp",
  rb: "ruby",
  php: "php",
  swift: "swift",
  kt: "kotlin",
  scala: "scala",
  ex: "elixir",
  exs: "elixir",
  lua: "lua",
  html: "html",
  css: "css",
  json: "json",
  yaml: "yaml",
  yml: "yaml"
};

export interface AstGrepMatch {
  path: string;
  /** 1-based, matching every other navigation result in the codebase. */
  line: number;
  column: number;
  text: string;
  /** Captured metavariables, e.g. `{ NAME: "handleClick" }`. */
  captures: Record<string, string>;
}

export interface AstGrepSearchOptions {
  /** ast-grep language id. Inferred from `include` globs or the path when absent. */
  lang?: string | undefined;
  maxMatches?: number;
  include?: string[] | undefined;
  exclude?: string[] | undefined;
}

export type AstGrepSearchResult =
  { ok: true; matches: AstGrepMatch[]; truncated: boolean } | { ok: false; error: string };

/** Infer the language from an explicit hint, the include globs, or the scope path. */
export function inferAstGrepLanguage(options: {
  lang?: string | undefined;
  include?: string[] | undefined;
  scopePath?: string | undefined;
}): string | null {
  const explicit = options.lang?.trim().toLowerCase();
  if (explicit) return LANGUAGE_BY_EXTENSION[explicit] ?? explicit;

  for (const glob of options.include ?? []) {
    const ext = path.extname(glob).slice(1).toLowerCase();
    const mapped = LANGUAGE_BY_EXTENSION[ext];
    if (mapped) return mapped;
  }

  const ext = path
    .extname(options.scopePath ?? "")
    .slice(1)
    .toLowerCase();
  return LANGUAGE_BY_EXTENSION[ext] ?? null;
}

interface RawMatch {
  text?: string;
  file?: string;
  range?: { start?: { line?: number; column?: number } };
  metaVariables?: {
    single?: Record<string, { text?: string }>;
    multi?: Record<string, Array<{ text?: string }>>;
  };
}

function toMatch(raw: RawMatch): AstGrepMatch | null {
  if (!raw.file || !raw.range?.start) return null;
  const captures: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw.metaVariables?.single ?? {})) {
    if (value?.text) captures[name] = value.text;
  }
  for (const [name, values] of Object.entries(raw.metaVariables?.multi ?? {})) {
    const joined = values
      .map((v) => v?.text ?? "")
      .filter(Boolean)
      .join(", ");
    if (joined) captures[name] = joined;
  }
  return {
    path: raw.file,
    // ast-grep reports 0-based positions; every other tool here is 1-based.
    line: (raw.range.start.line ?? 0) + 1,
    column: (raw.range.start.column ?? 0) + 1,
    text: (raw.text ?? "").trim(),
    captures
  };
}

function astGrepArgs(
  pattern: string,
  lang: string,
  options: AstGrepSearchOptions,
  scope: { cwd: string; targets: string[] }
): string[] {
  // `--config` follows `run`: before the subcommand, ast-grep reads `run` as a path to search.
  const args = [
    "run",
    "--config",
    emptyAstGrepConfig(),
    "--pattern",
    pattern,
    "--lang",
    lang,
    "--json=compact"
  ];
  for (const glob of options.include ?? []) {
    const trimmed = glob.trim();
    if (trimmed) args.push("--globs", trimmed);
  }
  for (const glob of [...DEFAULT_EXCLUDE, ...(options.exclude ?? [])]) {
    const trimmed = glob.trim();
    if (!trimmed) continue;
    args.push("--globs", trimmed.startsWith("!") ? trimmed : `!${trimmed}`);
  }
  for (const target of scope.targets) {
    args.push(target === "." ? scope.cwd : path.join(scope.cwd, target));
  }
  return args;
}

/** The output a failed run still carries, else why the model got no matches. */
function readAstGrepFailure(
  err: ExecFailure,
  timeoutMs: number
): { stdout: string } | { error: string } {
  const cut = interruptedSearchError(err, timeoutMs);
  if (cut) return { error: cut };
  if (err.code === "ENOENT") {
    return {
      error:
        "ast-grep is not installed. Use workspace_search for a text search instead, or install ast-grep (brew install ast-grep)."
    };
  }
  if (err.code === "ENOTDIR") {
    return {
      error:
        "ast-grep got a file where a directory was required (ENOTDIR). Pass a directory as `path`, or a single existing file — do not invent pattern variants for this error."
    };
  }
  if (err.stdout?.trim()) {
    return { stdout: err.stdout };
  } else {
    // A pattern that does not parse is the model's mistake to fix; hand back
    // ast-grep's own diagnostic rather than an exit code it cannot act on.
    const stderr = err.stderr?.trim();
    const firstLine = stderr
      ?.split("\n")
      .find((line) => line.trim())
      ?.trim();
    return {
      error: firstLine
        ? `ast-grep: ${firstLine.slice(0, 300)}`
        : `ast-grep failed (${err.code ?? "unknown"})`
    };
  }
}

function parseAstGrepOutput(stdout: string, cwd: string, maxMatches: number): AstGrepSearchResult {
  if (!stdout.trim()) return { ok: true, matches: [], truncated: false };

  let parsed: RawMatch[];
  try {
    parsed = JSON.parse(stdout) as RawMatch[];
  } catch {
    return { ok: false, error: "ast-grep returned output this tool could not parse" };
  }

  const matches = parsed
    .map(toMatch)
    .filter((match): match is AstGrepMatch => match !== null)
    .map((match) => ({
      ...match,
      // Relative to the directory cwd (never the file path — that broke ENOTDIR).
      path: path.isAbsolute(match.path) ? path.relative(cwd, match.path) : match.path
    }));

  return {
    ok: true,
    matches: matches.slice(0, maxMatches),
    truncated: matches.length > maxMatches
  };
}

export async function astGrepSearch(
  root: string,
  pattern: string,
  options: AstGrepSearchOptions = {}
): Promise<AstGrepSearchResult> {
  const trimmedPattern = pattern.trim();
  if (!trimmedPattern) return { ok: false, error: "pattern is required" };

  const scope = await resolveFsSearchScope(root);
  if (!scope.ok) {
    return {
      ok: false,
      error: `search path unusable (${scope.error}). Pass a workspace directory or an existing file — not a missing path.`
    };
  }

  const lang = inferAstGrepLanguage({
    lang: options.lang,
    include: options.include,
    // Prefer the concrete file when scoping to one path — directory roots need
    // include globs or an explicit lang.
    scopePath: scope.targets[0] === "." ? root : path.join(scope.cwd, scope.targets[0]!)
  });
  if (!lang) {
    return {
      ok: false,
      error:
        "Could not infer the language for this pattern. Pass `lang` (e.g. ts, tsx, python, go, rust) — a structural pattern has to be parsed by a specific grammar."
    };
  }

  const maxMatches = options.maxMatches ?? 60;
  const args = astGrepArgs(trimmedPattern, lang, options, scope);

  let stdout: string;
  const run = startLearnedDeadline({
    key: opClass("ast-grep", "search"),
    priorMs: 20_000,
    // Cap: what a hung or pathologically slow ast-grep may cost one search call.
    ceilingMs: 120_000
  });
  const timeoutMs = run.deadline.ms;
  try {
    ({ stdout } = await execAsync(AST_GREP, args, {
      cwd: scope.cwd,
      timeout: timeoutMs,
      maxBuffer: MAX_OUTPUT_BYTES,
      env: toolExecEnv()
    }));
    run.settle("ok");
  } catch (error: unknown) {
    settleExecFailure(run, error);
    const outcome = readAstGrepFailure(error as ExecFailure, timeoutMs);
    if ("error" in outcome) return { ok: false, error: outcome.error };
    stdout = outcome.stdout;
  }

  return parseAstGrepOutput(stdout, scope.cwd, maxMatches);
}

/** Render matches the way `workspace_search` renders text hits. */
export function formatAstGrepMatches(matches: readonly AstGrepMatch[]): string {
  return matches
    .map((match) => {
      const captures = Object.entries(match.captures)
        .map(([name, value]) => `$${name}=${value}`)
        .join(" ");
      const head = `${match.path}:${match.line}:${match.column}`;
      const body = match.text.split("\n")[0] ?? "";
      return captures ? `${head}: ${body}\n    ${captures}` : `${head}: ${body}`;
    })
    .join("\n");
}
