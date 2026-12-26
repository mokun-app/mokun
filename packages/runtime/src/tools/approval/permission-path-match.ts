/**
 * Path matching of permission rules: rule globs compiled to regular expressions,
 * rule paths made absolute, and the real (symlink-resolved) places of a call path.
 */

import os from "node:os";
import path from "node:path";

import picomatch from "picomatch";

import { canonicalizeSandboxPath } from "../../sandbox/cache-paths.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";

/** Characters that are literal in a path but syntax in a glob. */
const GLOB_SYNTAX = /[\\*?[\]{}()|!+@]/g;

/**
 * A literal backslash is a one-character class, not `\\\\`: picomatch never
 * returns for a pattern that ends in an escaped backslash pair.
 */
const LITERAL_BACKSLASH = "[\\\\]";

/** A path fragment (workspace root, home) as a glob that matches exactly that text. */
function literalGlob(text: string): string {
  return text.replace(GLOB_SYNTAX, (ch) => (ch === "\\" ? LITERAL_BACKSLASH : `\\${ch}`));
}

/**
 * Rule text as a glob: `*`, `**`, `?`, `[a-z]` and `{a,b}` are syntax, every
 * other character a rule can hold (`(x)`, `a|b`, a backslash) is literal.
 */
function ruleGlob(text: string): string {
  return text.replace(/[\\()|]/g, (ch) => (ch === "\\" ? LITERAL_BACKSLASH : `\\${ch}`));
}

/** Whether the `**` run at `index` is a whole path segment (picomatch's globstar). */
function isGlobstar(glob: string, index: number, run: string): boolean {
  const before = glob[index - 1];
  const after = glob[index + run.length];
  return (
    (before === undefined || "/{,".includes(before)) &&
    (after === undefined || "/},".includes(after))
  );
}

/** `**` runs that are whole segments, stacked back to back, say what one says. */
const REPEATED_GLOBSTAR = /(?<![^/{,])(?:\*\*\/){2,}/g;
const TRAILING_GLOBSTAR_PAIR = /(?<![^/{,])\*\*\/\*\*(?![^/},])/g;

/**
 * Directory-spanning wildcards in a glob: every `**` run that is a whole
 * segment or is rewritten to span (`a**`). The matcher's backtracking is
 * polynomial in this count, with the path depth as base.
 */
function spanningWildcards(glob: string): number {
  let count = 0;
  glob.replace(/\\.|\*{2,}/g, (run) => {
    if (!run.startsWith("\\")) count += 1;
    return run;
  });
  return count;
}

interface CompiledGlob {
  re: RegExp;
  spanning: number;
}

/** Compiled globs kept before the cache restarts (rules per workspace are in the tens).
 * @provenance cap
 */
const COMPILED_GLOBS_MAX = 512;
const compiledGlobs = new Map<string, CompiledGlob>();

/**
 * Glob → RegExp over `/`-separated absolute paths: picomatch with dotfiles
 * matched by `*`, `?` and `**` and no extglobs. Two spellings picomatch reads
 * narrower than a permission rule must: a `**` inside a segment (`src/**.ts`)
 * spans directories, and a leading `/**\/` also matches the root's direct
 * children. A deny rule never gets narrower than that. Repeated globstars
 * collapse (`**\/**` is `**`) and each glob compiles once.
 */
function compileGlob(glob: string): CompiledGlob {
  const cached = compiledGlobs.get(glob);
  if (cached) return cached;
  const collapsed = glob.replace(REPEATED_GLOBSTAR, "**/").replace(TRAILING_GLOBSTAR_PAIR, "**");
  const spanning = collapsed
    .replace(/\\.|\*{2,}/g, (run, index: number) =>
      run.startsWith("\\") || isGlobstar(collapsed, index, run) ? run : "{*,*/**/*}"
    )
    .replace(/^\/\*\*\//, "/{**/,}");
  const compiled = {
    re: picomatch.makeRe(spanning, { dot: true, noext: true, windows: false }),
    spanning: spanningWildcards(collapsed)
  };
  if (compiledGlobs.size >= COMPILED_GLOBS_MAX) compiledGlobs.clear();
  compiledGlobs.set(glob, compiled);
  return compiled;
}

export function globToRegExp(glob: string): RegExp {
  return compileGlob(glob).re;
}

/**
 * Backtracking steps (path depth ^ spanning wildcards) one match may cost: about 20 ms
 * on the measured worst case (3 stacked `a**` runs over 200 directories).
 * @provenance measured
 */
const GLOB_WORK_BUDGET = 8_000_000;

/**
 * Whether `target` matches `glob`. A match whose cost exceeds the work budget
 * is not run: `onOverBudget` answers instead, true for deny / ask rules (never
 * narrower) and false for allow, with a note in the runtime log.
 */
export function pathGlobMatches(glob: string, target: string, onOverBudget: boolean): boolean {
  const { re, spanning } = compileGlob(glob);
  const depth = target.split("/").length;
  if (spanning > 1 && depth ** spanning > GLOB_WORK_BUDGET) {
    noteSuppressedError(
      "permission-path-match.glob-budget",
      new Error(
        `rule glob with ${spanning} directory-spanning wildcards over a ${depth}-segment path is too costly to match; answering ${onOverBudget ? "as matched" : "as not matched"}`
      ),
      "best-effort"
    );
    return onOverBudget;
  }
  return re.test(target);
}

/**
 * `~user/...` names another account's home, which a rule cannot resolve: such a
 * glob is not a valid rule path (`~`, `~/x` and a name that merely contains `~` are).
 */
export function isUnresolvableHomeForm(glob: string): boolean {
  return /^~[^/\\]/.test(glob);
}

/** Windows spells separators `\` and drives in either case; rules and call paths meet as `C:/dir`. */
function windowsRuleText(glob: string): string {
  return glob
    .replace(/\\/g, "/")
    .replace(
      /^((?:\/\/)?)([a-z]):(?=\/|$)/,
      (_all, lead: string, drive: string) => `${lead}${drive.toUpperCase()}:`
    );
}

/** Resolve a rule glob to an absolute pattern (`//abs`, `~/home`, `/root-relative`, relative). */
export function absoluteGlob(
  rawGlob: string,
  workspaceRoot: string,
  platform: NodeJS.Platform = process.platform
): string {
  const glob = platform === "win32" ? windowsRuleText(rawGlob) : rawGlob;
  // `//C:/dir` names a Windows drive path, whose call-path spelling is `C:/dir`.
  if (/^\/\/[A-Za-z]:(?:\/|$)/u.test(glob)) return ruleGlob(glob.slice(2));
  if (glob.startsWith("//")) return ruleGlob(glob.slice(1));
  if (glob === "~") return literalGlob(os.homedir().replace(/\\/g, "/"));
  if (glob.startsWith("~/")) return `${literalGlob(os.homedir())}/${ruleGlob(glob.slice(2))}`;
  // A drive path written without the `//` prefix (`C:/Users/me/**`) is already absolute.
  if (platform === "win32" && /^[A-Za-z]:(?:\/|$)/.test(glob)) return ruleGlob(glob);
  const relative = glob.replace(/^\.\//, "").replace(/^\//, "");
  const root = literalGlob(workspaceRoot.replace(/\\/g, "/"));
  return `${root}/${ruleGlob(relative)}`;
}

/** Absolute, `.`/`..`-resolved, `/`-separated spelling of a call path. */
/**
 * The real location of an allowed call path: symlinks resolved, a target that
 * does not exist yet below the real form of its nearest existing parent. The
 * rule's own roots (workspace, home) are compared by their real form too, so a
 * workspace under a symlinked folder still matches its own `Edit(src/**)`.
 */
export function realCallPathCandidates(abs: string, workspaceRoot: string): string[] {
  // Never memoised: an answer reused for even a second lets a link swapped in meanwhile pass an allow rule.
  const real = canonicalizeSandboxPath(abs);
  if (real === abs) return [];
  const spellings = [real];
  for (const root of [workspaceRoot.replace(/\\/g, "/"), os.homedir().replace(/\\/g, "/")]) {
    const realRoot = canonicalizeSandboxPath(root);
    if (realRoot !== root && (real === realRoot || real.startsWith(`${realRoot}/`))) {
      spellings.push(`${root}${real.slice(realRoot.length)}`);
    }
  }
  return spellings;
}

/**
 * The same file under the other spelling of the workspace / home root (link form
 * vs real form), whether or not the file exists. A deny / ask glob is built from
 * the root as spelled, so a call that names the root's real form must still meet it.
 */
export function rootRespellings(abs: string, workspaceRoot: string): string[] {
  const spellings: string[] = [];
  for (const root of [workspaceRoot.replace(/\\/g, "/"), os.homedir().replace(/\\/g, "/")]) {
    const realRoot = canonicalizeSandboxPath(root);
    if (realRoot === root) continue;
    for (const [from, to] of [
      [root, realRoot],
      [realRoot, root]
    ] as const) {
      if (abs === from || abs.startsWith(`${from}/`))
        spellings.push(`${to}${abs.slice(from.length)}`);
    }
  }
  return spellings;
}

/** A directory glob also names what is inside it (`secrets`, `secrets/` → `secrets/**`). */
export function withDescendants(glob: string): string[] {
  const dir = trimTrailing(glob, "/");
  return dir === "" ? [glob] : [glob, `${dir}/**`];
}

/**
 * The deepest directory a glob names before its first wildcard segment
 * (`/ws/.github/workflows/**` → `/ws/.github/workflows`), unescaped to the
 * path text. A fully literal glob is its own directory.
 */
export function literalGlobDirectory(glob: string): string {
  const kept: string[] = [];
  for (const segment of glob.split("/")) {
    if (/(?<!\\)[*?[\]{}]/u.test(segment)) break;
    kept.push(segment.replace(/\\(.)/gu, "$1"));
  }
  return kept.join("/") || "/";
}

/** Whether `ancestor` is `descendant` or a directory above it (both absolute, `/`-separated). */
export function isAncestorOrSame(ancestor: string, descendant: string): boolean {
  const base = trimTrailing(ancestor, "/");
  return descendant === base || descendant.startsWith(`${base}/`);
}

export function absoluteCallPath(
  raw: string,
  workspaceRoot: string,
  platform: NodeJS.Platform = process.platform
): string {
  const expanded =
    raw === "~"
      ? os.homedir()
      : raw.startsWith("~/") || (platform === "win32" && raw.startsWith("~\\"))
        ? path.join(os.homedir(), raw.slice(2))
        : raw;
  const resolved = path.resolve(workspaceRoot, expanded).replace(/\\/g, "/");
  return platform === "win32" ? windowsRuleText(resolved) : resolved;
}
