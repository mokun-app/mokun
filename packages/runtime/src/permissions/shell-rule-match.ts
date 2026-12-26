/**
 * Shell command matching for Claude-syntax permission rules (`Bash(npm test:*)`).
 *
 * A rule is matched against what the shell actually RUNS, not against the
 * text's head — the same segment owner every shell airlock uses
 * (`sandbox/shell/shell-command-segments.ts`):
 *
 *  - ALLOW is all-or-nothing: every top-level segment (`&&`, `||`, `;`, `|`,
 *    newline, `&`) must be covered by an allow rule, and the command may not
 *    hide a command from that check — no `$(…)`, backticks, `<(…)` / `>(…)`,
 *    leading subshell — nor write a file through a redirection, nor leave a
 *    quote open (its segment boundaries are unknowable). Comparison is
 *    on the literal segment, so `FOO=1 npm test` or `/tmp/npm test` is not
 *    `npm test`.
 *  - DENY / ASK fire when ANY command the line would run matches — including
 *    the inner commands of substitutions, `bash -c` / `eval` strings, `xargs`
 *    and `find -exec` — and each segment is also compared in a normalized
 *    form: leading `VAR=…` assignments and pass-through wrappers (`command`,
 *    `env`, `sudo`, `exec`, `nohup`, `time`, …) dropped, the binary reduced to
 *    its basename, words dequoted as the shell does (`r\m`, `"r"m`, `$'\x72m'`
 *    are `rm`), and every command position tried — after `!`, `{`, `then`,
 *    `do`, a `case` pattern or a function header. On case-insensitive
 *    platforms the comparison folds case.
 *  - A line whose commands cannot be known from its text is OPAQUE
 *    (`shellCommandIsOpaque`): an open quote, a command name the shell builds
 *    at run time (`$cmd`, `` `x` ``, globs, brace expansion), or a shell that
 *    reads its program from a stream (`curl … | sh`, `source <(…)`). No rule can
 *    be matched against it, so a deny / ask rule turns it into an ask instead of
 *    being silently passed (`permission-rules.ts`).
 */

import { segmentRedirectsToFile } from "../tools/shell/shell-redirect-targets.js";
import { coverableShellSegments } from "../tools/shell/shell-allowlist-policy.js";
import { collapse, analyzeShellCommand, normalizeShellSegment } from "./shell-rule-analysis.js";

export interface ShellRulePattern {
  value: string;
  prefix: boolean;
  /** `value` holds `*` wildcards (each matches any text of ONE command); `\*` is a literal star. */
  wildcard?: boolean;
}

/** Indexes of the `*` in `text` that are wildcards (not `\*`). */
function wildcardIndexes(text: string): number[] {
  const found: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\\" && text[i + 1] === "*") i += 1;
    else if (text[i] === "*") found.push(i);
  }
  return found;
}

function unescapeStars(text: string): string {
  return text.replace(/\\\*/g, "*");
}

/**
 * The matcher of a rule argument (`Bash(...)`), or undefined when it cannot be
 * read as one. `cmd:*` and a trailing ` *` are prefix rules (word boundary:
 * `git push *` covers `git push` and its arguments, not `git pushx`); any other
 * `*` is a wildcard over one command's text. An allow rule must start with a
 * literal word, so `*` and `* x` are not allow rules.
 */
export function parseShellRuleArgument(
  argument: string,
  restrictive: boolean
): ShellRulePattern | undefined {
  const text = collapse(argument);
  if (!text) return undefined;
  if (text.endsWith(":*")) {
    const head = text.slice(0, -2).trim();
    return head && !head.includes("*") ? { value: head, prefix: true } : undefined;
  }
  const stars = wildcardIndexes(text);
  if (stars.length === 0) return { value: unescapeStars(text), prefix: false };
  if (!restrictive && stars[0] === 0) return undefined;
  if (stars.length === 1 && text.endsWith(" *")) {
    const head = text.slice(0, -2).trim();
    if (head) return { value: unescapeStars(head), prefix: true };
  }
  return { value: text, prefix: false, wildcard: true };
}

/** The literal runs of a wildcard value, split at its unescaped stars. */
export function wildcardParts(value: string): string[] {
  const parts: string[] = [];
  let from = 0;
  for (const index of wildcardIndexes(value)) {
    parts.push(unescapeStars(value.slice(from, index)));
    from = index + 1;
  }
  parts.push(unescapeStars(value.slice(from)));
  return parts;
}

/** `text` matches a `*` glob given as its literal runs (linear scan, no backtracking). */
function globMatches(text: string, parts: readonly string[]): boolean {
  const first = parts[0]!;
  if (parts.length === 1) return text === first;
  const last = parts[parts.length - 1]!;
  const end = text.length - last.length;
  if (!text.startsWith(first) || end < first.length || !text.endsWith(last)) return false;
  let at = first.length;
  for (const part of parts.slice(1, -1)) {
    const found = text.indexOf(part, at);
    if (found === -1 || found + part.length > end) return false;
    at = found + part.length;
  }
  return true;
}

export function matchesValue(candidate: string, value: string, rule: ShellRulePattern): boolean {
  if (!candidate) return false;
  if (rule.wildcard) return globMatches(candidate, wildcardParts(value));
  if (candidate === value) return true;
  return rule.prefix && candidate.startsWith(`${value} `);
}

/** Folding happens where the filesystem resolves `RM` to `rm`. */
export function shellRulesFoldCase(platform: NodeJS.Platform = process.platform): boolean {
  return platform === "darwin" || platform === "win32";
}

/**
 * True when no rule can be matched against what `command` runs: an open quote,
 * a command name built at run time, or shell code read from a stream.
 */
export function shellCommandIsOpaque(command: string): boolean {
  return analyzeShellCommand(command).opaque;
}

/**
 * DENY / ASK semantics: the rule matches when ANY command the line would run
 * — literal, normalized or dequoted, at any command position — matches it.
 */
export function shellCommandMatchesRestrictiveRule(
  command: string,
  rule: ShellRulePattern,
  platform: NodeJS.Platform = process.platform
): boolean {
  const fold = shellRulesFoldCase(platform) ? (s: string) => s.toLowerCase() : (s: string) => s;
  const values = new Set(
    [collapse(rule.value), normalizeShellSegment(rule.value)].filter(Boolean).map(fold)
  );
  const analysis = analyzeShellCommand(command);
  const lineOnly = rule.wildcard && analysis.lineOnly !== undefined ? fold(analysis.lineOnly) : "";
  const candidates = new Set([...analysis.candidates].map(fold));
  if (lineOnly) candidates.delete(lineOnly);
  for (const candidate of candidates) {
    for (const value of values) {
      if (matchesValue(candidate, value, rule)) return true;
    }
  }
  return false;
}

/** Output redirection to a file lives with the redirect scanner
 * (`tools/shell/shell-redirect-targets.ts`) — the one reader both planes share. */

/**
 * The top-level segments an ALLOW rule set must cover, or undefined when the
 * line hides a command or writes a file and no allow rule may cover it.
 */
export function shellAllowSegments(command: string): string[] | undefined {
  const raw = coverableShellSegments(command);
  if (raw === undefined) return undefined;
  const segments = raw.map(collapse).filter(Boolean);
  // The collapsed spelling is what gets matched, so it is checked too.
  if (segments.length === 0 || segments.some(segmentRedirectsToFile)) return undefined;
  return segments;
}

/** ALLOW semantics for one segment: literal, case-sensitive. */
export function shellSegmentMatchesAllowRule(segment: string, rule: ShellRulePattern): boolean {
  return matchesValue(collapse(segment), collapse(rule.value), rule);
}
