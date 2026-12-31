import os from "node:os";

import { noteSuppressedError } from "../utils/unknown-error.js";

/** A path word of a command line, folded into segments. */
export interface CommandPath {
  /** Lower-cased segments with `.` dropped and `..` folded. */
  segments: string[];
  /** The same segments as the line spells them. */
  spelled: string[];
  /** Spelled absolute (`/…`, `~/…`, `$HOME/…`) or reached by a `cd` into one. */
  rooted: boolean;
}

/**
 * Brace alternatives expanded per word.
 * @provenance cap
 */
const BRACE_EXPANSION_MAX = 32;

const OPERATOR_CHARS = new Set([";", "|", "&", "(", ")", "<", ">", "\n"]);
const HOME_PREFIX = /^(?:~|\$home|\$\{home\})(?=\/|$)/u;

/** One word of a command line (quotes joined into it) or one operator. */
interface Token {
  text: string;
  /** `text` before it was lower-cased. */
  raw: string;
  op: boolean;
  /** Split off after an `=` (`A=b`, `--out=path`). */
  glued: boolean;
}

/**
 * Quote-aware words: a single- or double-quoted span stays one word, spaces and
 * operators inside it included. `=` and `:` still split a word, quoted or not, so
 * `--out="/x/agents"` and `PATH=a:b` expose their path parts. Lower-cased, `\` reads as `/`.
 */
function tokenize(command: string): Token[] {
  const out: Token[] = [];
  let word = "";
  let raw = "";
  let quote = "";
  let glued = false;
  const flush = (nextGlued: boolean): void => {
    if (word) out.push({ text: word, raw, op: false, glued });
    word = "";
    raw = "";
    glued = nextGlued;
  };
  for (const ch of command.replace(/\\/g, "/")) {
    if (ch === "`") continue;
    if (quote && ch === quote) quote = "";
    else if (!quote && (ch === '"' || ch === "'")) quote = ch;
    else if (ch === "=" || ch === ":") flush(ch === "=");
    else if (!quote && OPERATOR_CHARS.has(ch)) {
      flush(false);
      const text = ch === "\n" ? ";" : ch;
      out.push({ text, raw: text, op: true, glued: false });
    } else if (!quote && /\s/u.test(ch)) flush(false);
    else {
      word += ch.toLowerCase();
      raw += ch;
    }
  }
  flush(false);
  return out;
}

function segmentsOf(text: string): string[] {
  return text.split("/").filter((part) => part !== "" && part !== ".");
}

function fold(segments: string[]): string[] {
  const out: string[] = [];
  for (const segment of segments) {
    if (segment === "..") out.pop();
    else out.push(segment);
  }
  return out;
}

function expandBraces(word: string): string[] {
  const match = /\{([^{}]*,[^{}]*)\}/u.exec(word);
  if (!match) return [word];
  const head = word.slice(0, match.index);
  const tail = word.slice(match.index + match[0].length);
  const out: string[] = [];
  for (const alternative of (match[1] ?? "").split(",")) {
    for (const expanded of expandBraces(`${head}${alternative}${tail}`)) {
      if (out.length < BRACE_EXPANSION_MAX) out.push(expanded);
    }
  }
  return out;
}

/** The brace alternatives of a word, each with its spelling. */
function alternativesOf(token: Token): Array<[string, string]> {
  const raws = expandBraces(token.raw);
  return expandBraces(token.text).map((alt, index) => [alt, raws[index] ?? alt]);
}

/** Segments of an absolute filesystem path, drive letter dropped. */
export function absoluteSegments(absolute: string): string[] {
  return segmentsOf(
    absolute
      .replace(/\\/g, "/")
      .toLowerCase()
      .replace(/^[a-z]:/u, "")
  );
}

/** `raw` is the word as spelled; its segments are kept beside the lower-cased ones. */
function resolveWord(word: string, raw: string, cwd: CommandPath): CommandPath {
  const under = (base: Pick<CommandPath, "segments" | "spelled">, skip: number) => ({
    segments: fold([...base.segments, ...segmentsOf(word.slice(skip))]),
    spelled: fold([...base.spelled, ...segmentsOf(raw.slice(skip))])
  });
  if (word.startsWith("/")) return { ...under({ segments: [], spelled: [] }, 0), rooted: true };
  const home = HOME_PREFIX.exec(word);
  if (home) return { ...under(rootedPath(os.homedir()), home[0].length), rooted: true };
  return { ...under(cwd, 0), rooted: cwd.rooted };
}

function rootedPath(absolute: string): CommandPath {
  return {
    segments: absoluteSegments(absolute),
    spelled: segmentsOf(absolute.replace(/\\/g, "/")),
    rooted: true
  };
}

/** A word with the folded paths it can name (one per brace alternative). */
export interface CommandWord {
  text: string;
  paths: CommandPath[];
  glued: boolean;
}

/** One command between operators: its words and the targets of its `>` redirections. */
export interface SimpleCommand {
  words: CommandWord[];
  redirects: CommandWord[];
}

/**
 * The simple commands of a command line, each word folded together with the
 * directory a preceding `cd` moved into (a `( … )` subshell gives it back). A
 * word never combines with another word, so `ls src/agents && cat .claude/x`
 * names no agents folder. Quotes group, `\` reads as `/`, braces expand. A
 * relative word is rooted only when `startDirectory` says where the line starts.
 */
export function parseCommand(command: string, startDirectory?: string): SimpleCommand[] {
  const tokens = tokenize(command);
  const reset: CommandPath = startDirectory
    ? rootedPath(startDirectory)
    : { segments: [], spelled: [], rooted: false };
  const commands: SimpleCommand[] = [];
  const stack: CommandPath[] = [];
  let cwd = reset;
  let cur: SimpleCommand = { words: [], redirects: [] };
  let redirectNext = false;
  let dropNext = false;
  const end = (): void => {
    if (cur.words.length === 0 && cur.redirects.length === 0) return;
    const [verb, ...args] = cur.words;
    if (verb?.text === "cd" || verb?.text === "pushd") {
      const target = args.find((arg) => !arg.text.startsWith("-") || arg.text === "-");
      cwd = target && target.text !== "-" && target.paths[0] ? target.paths[0] : reset;
    }
    commands.push(cur);
    cur = { words: [], redirects: [] };
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.op) {
      if (token.text === ">") {
        while (tokens[i + 1]?.op && (tokens[i + 1]!.text === ">" || tokens[i + 1]!.text === "|"))
          i++;
        if (tokens[i + 1]?.op && tokens[i + 1]!.text === "&") {
          i++;
          dropNext = true;
        } else redirectNext = true;
      } else if (token.text !== "<") {
        end();
        if (token.text === "(") stack.push(cwd);
        if (token.text === ")") cwd = stack.pop() ?? cwd;
      }
      continue;
    }
    if (dropNext || (redirectNext && token.text === "/dev/null")) {
      dropNext = false;
      redirectNext = false;
      continue;
    }
    const word: CommandWord = {
      text: token.text,
      glued: token.glued,
      paths: alternativesOf(token).map(([alt, raw]) => resolveWord(alt, raw, cwd))
    };
    (redirectNext ? cur.redirects : cur.words).push(word);
    redirectNext = false;
  }
  end();
  return commands;
}

/** Every path word of a command line, folded as {@link parseCommand} does. */
export function commandPaths(command: string, startDirectory?: string): CommandPath[] {
  return parseCommand(command, startDirectory).flatMap((cmd) =>
    [...cmd.words, ...cmd.redirects].flatMap((word) => word.paths)
  );
}

/**
 * Whether one path segment names `target`. A glob segment matches only when it
 * keeps a literal fragment of the target (`ag*`, `.mok*`), so bare `*`, `?` and
 * character classes never do; a segment that does not compile never matches.
 */
export function segmentMatches(segment: string, target: string): boolean {
  if (!/[*?[]/u.test(segment)) return segment === target;
  let source = "";
  let run = "";
  let fragment = false;
  const endRun = (): void => {
    if (run && target.includes(run)) fragment = true;
    run = "";
  };
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i] ?? "";
    if (ch === "*" || ch === "?") {
      endRun();
      source += ch === "*" ? ".*" : ".";
    } else if (ch === "[") {
      const close = segment.indexOf("]", i + 2);
      if (close < 0) return false;
      endRun();
      const body = segment
        .slice(i + 1, close)
        .replace(/^!/u, "^")
        .replace(/\\/g, "\\\\");
      source += `[${body}]`;
      i = close;
    } else {
      run += ch;
      source += ch.replace(/[.+^${}()|\\]/g, "\\$&");
    }
  }
  endRun();
  if (!fragment) return false;
  try {
    return new RegExp(`^${source}$`, "u").test(target);
  } catch (error) {
    noteSuppressedError("command-path-segments.glob", error, "probe");
    return false;
  }
}

/** `first` immediately followed by `second` in `segments`. */
export function hasAdjacentSegments(segments: string[], first: string[], second: string): boolean {
  return segments.some(
    (segment, i) =>
      i + 1 < segments.length &&
      first.some((target) => segmentMatches(segment, target)) &&
      segmentMatches(segments[i + 1] ?? "", second)
  );
}

/** `segments` is the folder `root` or lies inside it. */
export function isInsideSegments(segments: string[], root: string[]): boolean {
  return (
    root.length > 0 &&
    segments.length >= root.length &&
    root.every((target, i) => segmentMatches(segments[i] ?? "", target))
  );
}
