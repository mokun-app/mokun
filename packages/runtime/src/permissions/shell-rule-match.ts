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

import {
  expandShellCommandSegments,
  shellCommandHasUnbalancedQuotes,
  tokenizeSegment
} from "../sandbox/shell/shell-command-segments.js";
import { segmentRedirectsToFile } from "../tools/shell/shell-redirect-targets.js";
import { aliasedSubcommand, withoutGlobalOptions } from "../sandbox/shell/shell-global-options.js";
import {
  commandWordContext,
  isShellStringArgument,
  MAX_INLINE_CODE_DEPTH,
  runsFollowingOperands,
  skipAssignmentsAndWrappers
} from "../sandbox/shell/shell-string-carriers.js";
import { shellWords } from "../sandbox/shell/shell-words.js";
import { coverableShellSegments } from "../tools/shell/shell-allowlist-policy.js";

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
function wildcardParts(value: string): string[] {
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

function collapse(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

function commandBasename(token: string): string {
  const unescaped = token.replace(/^\\+/, "");
  return unescaped.includes("/") ? (unescaped.split("/").pop() ?? unescaped) : unescaped;
}

/**
 * The command a segment runs, normalized: assignments and pass-through
 * wrappers dropped, the binary as its basename, quotes removed.
 */
export function normalizeShellSegment(segment: string): string {
  const tokens = tokenizeSegment(segment.trim());
  const i = skipAssignmentsAndWrappers(tokens, 0);
  const rest = tokens.slice(i);
  if (rest.length === 0) return "";
  rest[0] = commandBasename(rest[0]!);
  return collapse(rest.join(" "));
}

function matchesValue(candidate: string, value: string, rule: ShellRulePattern): boolean {
  if (!candidate) return false;
  if (rule.wildcard) return globMatches(candidate, wildcardParts(value));
  if (candidate === value) return true;
  return rule.prefix && candidate.startsWith(`${value} `);
}

/** Folding happens where the filesystem resolves `RM` to `rm`. */
export function shellRulesFoldCase(platform: NodeJS.Platform = process.platform): boolean {
  return platform === "darwin" || platform === "win32";
}

/** Shell grammar words that come before a command without being one. */
const SHELL_GRAMMAR_PREFIXES = new Set([
  "!",
  "{",
  "}",
  "if",
  "then",
  "else",
  "elif",
  "fi",
  "do",
  "done",
  "while",
  "until",
  "coproc"
]);

/** Interpreters that run shell code: given no script file, they read it from a stream. */
const SHELL_INTERPRETERS = new Set(["bash", "sh", "zsh", "dash", "ksh", "mksh"]);
const SOURCE_COMMANDS = new Set(["source", "."]);
const FIND_EXEC_ACTIONS = new Set(["-exec", "-execdir", "-ok", "-okdir"]);

/** `a)` / `*)` in a `case` arm — a pattern, not a command. */
function isCasePattern(word: string): boolean {
  return word.endsWith(")") && !word.includes("$(") && !word.includes("`");
}

/** Every word index where the shell would start running a command. */
function commandPositions(words: readonly string[]): number[] {
  const starts: number[] = [];
  let i = 0;
  while (i < words.length) {
    i = skipAssignmentsAndWrappers(words, i);
    if (i >= words.length) break;
    starts.push(i);
    const head = words[i]!;
    if (head === "case") {
      const inAt = words.indexOf("in", i + 1);
      if (inAt === -1) break;
      i = inAt + 1;
    } else if (head === "function") {
      i += 2;
    } else if (
      SHELL_GRAMMAR_PREFIXES.has(head) ||
      /^[^=()]+\(\)\{?$/.test(head) ||
      isCasePattern(head)
    ) {
      i += 1;
    } else {
      break;
    }
  }
  return starts;
}

/**
 * What the code argument of an interpreter is: the `-c` string, a script file
 * (`"file"`, judged like any program), or a stream (`"stream"`: stdin, `-`,
 * `/dev/stdin`, `<(…)`) whose content no rule can see.
 */
function interpreterProgram(
  args: readonly string[],
  isSource: boolean
): { kind: "inline"; code: string } | { kind: "file" } | { kind: "stream" } {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (!isSource && /^-[A-Za-z]*c[A-Za-z]*$/.test(arg)) {
      const code = args[i + 1];
      return code === undefined ? { kind: "stream" } : { kind: "inline", code };
    }
    if (!isSource && (arg === "-o" || arg === "+o" || arg === "-O" || arg === "+O")) {
      i += 1;
      continue;
    }
    if (!isSource && /^[-+][A-Za-z]+$/.test(arg)) {
      if (arg.includes("s")) return { kind: "stream" };
      continue;
    }
    if (arg === "-" || arg === "/dev/stdin" || arg.startsWith("/dev/fd/") || /^[<>]\(/.test(arg)) {
      return { kind: "stream" };
    }
    if (arg.startsWith("--")) continue;
    if (/^[<>]/.test(arg)) continue;
    return { kind: "file" };
  }
  return { kind: "stream" };
}

/** The command after `find … -exec` up to its `;` / `+` terminator. */
function findExecCommands(args: readonly string[]): string[] {
  const found: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    if (!FIND_EXEC_ACTIONS.has(args[i]!)) continue;
    const rest: string[] = [];
    let j = i + 1;
    while (j < args.length && args[j] !== ";" && args[j] !== "+") rest.push(args[j++]!);
    if (rest.length > 0) found.push(rest.join(" "));
    i = j;
  }
  return found;
}

interface ShellCommandAnalysis {
  /** Every spelling of every command the line runs, as deny / ask compare it. */
  candidates: Set<string>;
  /** The whole line when it is no single segment's spelling: a wildcard never spans commands. */
  lineOnly: string | undefined;
  opaque: boolean;
  /**
   * The dequoted words of every segment, plus those of each string argument a
   * program hands to a shell (`ssh host 'cmd'`, `su -c 'cmd'`): where in them a
   * command starts is not known, so they are read at every offset.
   */
  wordLists: string[][];
}

let lastAnalysis: { command: string; analysis: ShellCommandAnalysis } | undefined;

/** One analysis per shell call: every rule of an evaluation reads the same command. */
function analyzeShellCommand(command: string): ShellCommandAnalysis {
  if (lastAnalysis?.command !== command) {
    lastAnalysis = { command, analysis: analyzeUncached(command) };
  }
  return lastAnalysis.analysis;
}

function analyzeUncached(command: string): ShellCommandAnalysis {
  const whole = collapse(command);
  const candidates = new Set<string>([whole]);
  const segmentSpellings = new Set<string>();
  const wordLists: string[][] = [];
  let opaque = false;
  const walk = (cmd: string, depth: number): void => {
    if (depth > MAX_INLINE_CODE_DEPTH) {
      opaque = true;
      return;
    }
    if (shellCommandHasUnbalancedQuotes(cmd)) opaque = true;
    for (const segment of expandShellCommandSegments(cmd)) {
      candidates.add(collapse(segment));
      candidates.add(normalizeShellSegment(segment));
      segmentSpellings.add(collapse(segment));
      segmentSpellings.add(normalizeShellSegment(segment));
      const words = shellWords(segment);
      const texts = words.map((word) => word.text);
      wordLists.push(texts);
      addShellStringWords(texts, wordLists, depth);
      for (const start of commandPositions(texts)) {
        const head = words[start]!;
        const name = commandBasename(head.text);
        const args = texts.slice(start + 1);
        const spelling = collapse([name, ...args].join(" "));
        const stripped = withoutGlobalOptions([name, ...args]);
        const subcommand = collapse(stripped.join(" "));
        const aliased = aliasedSubcommand(stripped);
        const respelled = aliased ? [collapse(aliased.join(" "))] : [];
        for (const text of [spelling, subcommand, ...respelled]) {
          candidates.add(text);
          segmentSpellings.add(text);
        }
        if (head.expands && !isCasePattern(head.text)) opaque = true;
        const lower = name.toLowerCase();
        if (lower === "eval") {
          if (words.slice(start + 1).some((word) => word.expands)) opaque = true;
          walk(args.join(" "), depth + 1);
        } else if (SHELL_INTERPRETERS.has(lower) || SOURCE_COMMANDS.has(lower)) {
          const program = interpreterProgram(args, SOURCE_COMMANDS.has(lower));
          if (program.kind === "stream") opaque = true;
          if (program.kind === "inline") walk(program.code, depth + 1);
        } else if (lower === "find") {
          for (const inner of findExecCommands(args)) walk(inner, depth + 1);
        }
      }
    }
  };
  walk(command, 0);
  candidates.delete("");
  return {
    candidates,
    lineOnly: segmentSpellings.has(whole) ? undefined : whole,
    opaque,
    wordLists
  };
}

/** Words of each string argument a shell-running program executes, each command of them as its own word list. */
function addShellStringWords(texts: readonly string[], into: string[][], depth: number): void {
  if (depth > MAX_INLINE_CODE_DEPTH) return;
  texts.forEach((text, i) => {
    if (!isShellStringArgument(texts, i)) return;
    for (const segment of expandShellCommandSegments(text)) {
      const inner = shellWords(segment).map((word) => word.text);
      into.push(inner);
      addShellStringWords(inner, into, depth + 1);
    }
  });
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

const isOptionWord = (word: string): boolean =>
  (word.length > 1 && word.startsWith("-")) || (word.length > 1 && word.startsWith("+"));

/**
 * `words[start]` is the rule's head and the rest of `rule` follows it
 * contiguously, leaving out only options and one value per option
 * (`terraform --unknown value apply`). `git stash push` is not `git push`.
 */
function holdsRuleWords(
  words: readonly string[],
  start: number,
  rule: readonly string[],
  fold: (s: string) => string
): boolean {
  let at = start + 1;
  let valueMayFollow = false;
  for (let r = 1; r < rule.length; r += 1) {
    for (;;) {
      if (at >= words.length) return false;
      const word = fold(words[at]!);
      at += 1;
      if (word === rule[r]) {
        valueMayFollow = false;
        break;
      }
      if (isOptionWord(word)) valueMayFollow = word !== "--" && !word.includes("=");
      else if (valueMayFollow) valueMayFollow = false;
      else return false;
    }
  }
  return true;
}

/** `docker container rm c` as `docker rm c`, over the few words the rule can need. */
function aliasedWords(
  words: readonly string[],
  start: number,
  reach: number
): string[] | undefined {
  let at = start + 1;
  while (at < words.length && isOptionWord(words[at]!)) at += 1;
  const aliased = aliasedSubcommand([words[start]!, ...words.slice(at, at + 2 + reach)]);
  return aliased ? [...aliased] : undefined;
}

/**
 * Whether the rule head at `words[k]` can be a command to run: false where the
 * words before it show an informational lookup (`man curl`, `command -v curl`)
 * or a dispatcher's own verb (`git rm x`, `brew install curl`).
 */
function commandOffsetGate(words: readonly string[]): (k: number) => boolean {
  let first = 0;
  while (first < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[first]!)) first += 1;
  const skipped = skipAssignmentsAndWrappers(words, 0);
  const lookup = skipped >= words.length;
  const program = lookup ? first : skipped;
  const context = commandWordContext(commandBasename(words[program] ?? ""), lookup);
  if (context.kind === "program") return () => true;
  let runs = -1;
  if (context.kind === "dispatcher") {
    runs = words.findIndex(
      (word, i) => i > program && runsFollowingOperands(context.program, word)
    );
  }
  return (k) => k <= program || (runs !== -1 && k >= runs);
}

/**
 * True when no command position of `command` matches the DENY / ASK rule, but
 * the rule's own words appear in a segment's words behind something that is not
 * a known wrapper or option (`watch -x rm`, `ssh host 'rm -rf x'`,
 * `terraform -newopt 1 apply`). Such a line cannot be shown to run the rule's
 * command, nor to leave it alone: the caller asks instead of denying or
 * passing it. Rules are compared word by word, so a quoted `"rm x"` is not `rm`,
 * and words that only name the command (`man curl`, `git rm`) do not count.
 */
export function shellRuleMatchesOnlyBySuffix(
  command: string,
  rule: ShellRulePattern,
  platform: NodeJS.Platform = process.platform
): boolean {
  if (shellCommandMatchesRestrictiveRule(command, rule, platform)) return false;
  const fold = shellRulesFoldCase(platform) ? (s: string) => s.toLowerCase() : (s: string) => s;
  const ruleWords = [collapse(rule.value), normalizeShellSegment(rule.value)]
    .filter(Boolean)
    .map((value) => fold(value).split(" "));
  const wildcardValue = fold(collapse(rule.value));
  const heads = new Set(ruleWords.map((value) => value[0]!));
  const wildcardHead = rule.wildcard ? wildcardParts(wildcardValue)[0]!.split(" ") : [];
  const isHead = (word: string): boolean => {
    if (!rule.wildcard) return heads.has(word);
    const [literal = "", ...more] = wildcardHead;
    return more.length > 0 ? word === literal : word.startsWith(literal);
  };
  const longest = Math.max(...ruleWords.map((value) => value.length));
  for (const words of analyzeShellCommand(command).wordLists) {
    let gate: ((k: number) => boolean) | undefined;
    for (let start = 0; start < words.length; start += 1) {
      const head = fold(commandBasename(words[start]!));
      if (!isHead(head)) continue;
      gate ??= commandOffsetGate(words);
      if (!gate(start)) continue;
      if (rule.wildcard) {
        const joined = collapse([head, ...words.slice(start + 1)].map(fold).join(" "));
        if (matchesValue(joined, wildcardValue, rule)) return true;
      } else if (rule.prefix) {
        const aliased =
          head === "docker" || head === "podman" ? aliasedWords(words, start, longest) : undefined;
        for (const value of ruleWords) {
          if (value[0] !== head) continue;
          if (holdsRuleWords(words, start, value, fold)) return true;
          if (aliased && holdsRuleWords(aliased, 0, value, fold)) return true;
        }
      } else if (ruleWords.some((value) => isExactSpelling(words, start, value, fold))) {
        return true;
      }
    }
  }
  return false;
}

/** The words from `start` are exactly the rule, or the rule with the program's leading options between. */
function isExactSpelling(
  words: readonly string[],
  start: number,
  value: readonly string[],
  fold: (s: string) => string
): boolean {
  let at = start + 1;
  while (at < words.length && isOptionWord(words[at]!)) at += 1;
  const matches = (from: number) =>
    words.length - from === value.length - 1 &&
    value.slice(1).every((word, i) => fold(words[from + i]!) === word);
  return matches(start + 1) || matches(at);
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
