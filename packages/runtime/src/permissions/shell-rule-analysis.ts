/**
 * What a command line runs, as the deny / ask rules compare it: every spelling
 * of every command, the word lists behind shell strings, and whether the line is
 * opaque.
 */
import {
  tokenizeSegment,
  shellCommandHasUnbalancedQuotes,
  expandShellCommandSegments
} from "../sandbox/shell/shell-command-segments.js";
import {
  skipAssignmentsAndWrappers,
  MAX_INLINE_CODE_DEPTH,
  isShellStringArgument
} from "../sandbox/shell/shell-string-carriers.js";
import { shellWords } from "../sandbox/shell/shell-words.js";
import { withoutGlobalOptions, aliasedSubcommand } from "../sandbox/shell/shell-global-options.js";

export function collapse(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

export function commandBasename(token: string): string {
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
export function analyzeShellCommand(command: string): ShellCommandAnalysis {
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
