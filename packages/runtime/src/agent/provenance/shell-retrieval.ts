/**
 * Shell retrieval: what a plain download of a remote file is, where it writes,
 * and which file a command line runs. The provenance guard lets a plain
 * curl/wget GET of a found URL through (like `download_file`); the ledger marks
 * what such a download — or `download_file` — wrote as tainted, and the guard
 * refuses to run a tainted file in a later call without the user.
 */

import { leadingJsonText } from "../../utils/json-in-text.js";
import {
  expandShellCommandSegments,
  stripLeadingEnvAssignments,
  tokenizeSegment
} from "../../sandbox/shell/shell-command-segments.js";
import { parseShellEffects, shellEffectPaths } from "../../tools/shell/shell-effects.js";
import { parseShell } from "../../sandbox/shell/shell-parse.js";
import { SHELL_WRITE_TOOLS } from "../../tools/tool-effects.js";
import { extractUrlsAndDomains } from "./named-urls.js";
import { textNamesHost } from "./user-named-hosts.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";

/** Commands that execute what they are given — never part of a plain retrieval line. */
const CODE_RUNNERS = new Set([
  "sh",
  "bash",
  "zsh",
  "dash",
  "ksh",
  "fish",
  "csh",
  "tcsh",
  "python",
  "python3",
  "node",
  "deno",
  "bun",
  "perl",
  "ruby",
  "php",
  "pwsh",
  "powershell",
  "osascript",
  "eval",
  "source",
  ".",
  "exec",
  "xargs",
  "open"
]);
const PASS_THROUGH = new Set(["sudo", "env", "command", "time", "nice", "nohup"]);
/** Retrieval flags only: output placement, redirects, retries, quiet/fail, timing. Anything else (data, headers, cookies, auth, methods) is not a plain GET. */
export const FETCH_FLAGS: Record<
  string,
  { bare: ReadonlySet<string>; withValue: ReadonlySet<string> }
> = {
  curl: {
    bare: new Set([
      "-s",
      "-S",
      "-L",
      "-f",
      "-O",
      "-J",
      "-I",
      "-i",
      "-#",
      "-sS",
      "-sL",
      "-fsSL",
      "-sSL",
      "-fsS",
      "-fL",
      "-sLO",
      "-LO",
      "-sSLO",
      "--silent",
      "--show-error",
      "--location",
      "--fail",
      "--remote-name",
      "--remote-header-name",
      "--head",
      "--include",
      "--compressed",
      "--create-dirs",
      "--progress-bar"
    ]),
    withValue: new Set([
      "-o",
      "--output",
      "--output-dir",
      "-w",
      "--write-out",
      "-m",
      "--max-time",
      "--connect-timeout",
      "--retry",
      "--retry-delay",
      "-C",
      "--continue-at"
    ])
  },
  wget: {
    bare: new Set([
      "-q",
      "-nv",
      "-c",
      "-nc",
      "--quiet",
      "--no-verbose",
      "--continue",
      "--no-clobber",
      "--content-disposition"
    ]),
    withValue: new Set([
      "-O",
      "--output-document",
      "-P",
      "--directory-prefix",
      "-t",
      "--tries",
      "-T",
      "--timeout"
    ])
  }
};

/** First real command word of a tokenized segment (basename, lowercased) and its arguments. */
export function commandWord(tokens: string[]): { word: string; rest: string[] } {
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i]!;
    const word = (token.split("/").pop() ?? token).toLowerCase();
    if (PASS_THROUGH.has(word) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) {
      i += 1;
      continue;
    }
    return { word, rest: tokens.slice(i + 1) };
  }
  return { word: "", rest: [] };
}

function isPlainFetch(word: string, args: string[]): boolean {
  const flags = FETCH_FLAGS[word];
  if (!flags) return false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === ">" || arg === ">>" || arg === "2>" || arg === "2>&1") {
      i += arg === "2>&1" ? 0 : 1;
      continue;
    }
    if (!arg.startsWith("-")) continue; // URL or file operand
    const [flag, inline] = arg.split("=", 2) as [string, string | undefined];
    if (flags.bare.has(arg)) continue;
    if (flags.withValue.has(flag)) {
      if (inline === undefined) i += 1;
      continue;
    }
    return false;
  }
  return true;
}

/**
 * A shell line that only RETRIEVES remote files: every command naming one of
 * the untrusted `domains` is a curl/wget GET with retrieval flags only, and no
 * command in the line executes code (no pipe or substitution into an
 * interpreter, no script run alongside). That is the act `download_file`
 * performs; where it may go is the egress-destination policy's call.
 */
export function isPlainRetrievalCommand(command: string, domains: readonly string[]): boolean {
  const lowered = domains.map((domain) => domain.toLowerCase()).filter(Boolean);
  if (lowered.length === 0) return false;
  let fetched = false;
  for (const segment of expandShellCommandSegments(command)) {
    const { word, rest } = commandWord(tokenizeSegment(stripLeadingEnvAssignments(segment)));
    if (CODE_RUNNERS.has(word)) return false;
    const text = segment.toLowerCase();
    if (!lowered.some((domain) => textNamesHost(text, domain))) continue;
    if (!isPlainFetch(word, rest)) return false;
    fetched = true;
  }
  return fetched;
}

/** Interpreters that read a fetched file as data in a line of their own; shells, `eval` and `source` run text and never qualify. */
const LOCAL_PARSERS = new Set(["python", "python3", "node", "deno", "bun", "perl", "ruby", "php"]);

const stripDotSlash = (path: string): string => path.replace(/^\.\//, "");

/**
 * A shell line that retrieves from `domains` and then only reads what it
 * fetched: every unit naming one of them is a plain GET whose output goes to a
 * file or the terminal (never a pipe), the rest of the line (heredoc bodies
 * included) names none of them, starts no shell, and runs no file this same
 * line downloaded. A parse script is the model's own text, so the fetched page
 * is data to it, exactly as for a plain retrieval.
 */
export function isFetchThenLocalCommand(command: string, domains: readonly string[]): boolean {
  const lowered = domains.map((domain) => domain.toLowerCase()).filter(Boolean);
  const parse = parseShell(command);
  if (lowered.length === 0 || !parse.ok) return false;
  const named = (text: string) => lowered.some((domain) => textNamesHost(text, domain));
  const fetching = parse.units.filter((unit) => unit.kind === "command" && named(unit.text));
  if (fetching.length === 0) return false;
  for (const unit of fetching) {
    const { word, rest } = commandWord(tokenizeSegment(stripLeadingEnvAssignments(unit.text)));
    const piped = parse.units.some((other) => other !== unit && other.pipeline === unit.pipeline);
    if (piped || unit.words.some((w) => w.expands) || !isPlainFetch(word, rest)) return false;
  }
  let remainder = command;
  for (const unit of [...fetching].sort((a, b) => b.start - a.start)) {
    remainder = `${remainder.slice(0, unit.start)} ${remainder.slice(unit.end)}`;
  }
  if (named(remainder)) return false;
  const downloaded = new Set(retrievalOutputPaths(command, lowered).map(stripDotSlash));
  return parse.units
    .filter((unit) => unit.kind === "command" && !fetching.includes(unit))
    .every((unit) => {
      const { word } = commandWord(tokenizeSegment(stripLeadingEnvAssignments(unit.text)));
      return (
        (!CODE_RUNNERS.has(word) || LOCAL_PARSERS.has(word)) &&
        !runnerTargets(unit.text).some((target) => downloaded.has(stripDotSlash(target)))
      );
    });
}

function urlBasename(url: string): string | null {
  try {
    const name = new URL(url).pathname.split("/").filter(Boolean).pop();
    return name ? decodeURIComponent(name) : null;
  } catch (error) {
    noteSuppressedError("shell-retrieval.urlBasename", error, "probe");
    return null;
  }
}

function joinDir(dir: string | undefined, name: string): string {
  return dir ? `${trimTrailing(dir, "/")}/${name}` : name;
}

/** Where a curl/wget segment writes: explicit output, remote name, directory prefix or `>` redirect. */
function fetchOutputs(word: string, args: string[]): string[] {
  const outputs: string[] = [];
  const urls = args.filter((arg) => /^https?:\/\//i.test(arg));
  let dir: string | undefined;
  let remoteName = false;
  let explicit = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    const [flag, inline] = arg.split("=", 2) as [string, string | undefined];
    const value = () => inline ?? args[(i += 1)];
    if (arg === ">" || arg === ">>") {
      const target = args[(i += 1)];
      if (target) outputs.push(target);
      explicit = true;
    } else if (/^>>?[^>]/.test(arg)) {
      outputs.push(arg.replace(/^>>?/, ""));
      explicit = true;
    } else if (word === "curl" && (flag === "-o" || flag === "--output")) {
      const target = value();
      if (target) outputs.push(target);
      explicit = true;
    } else if (word === "curl" && flag === "--output-dir") {
      dir = value();
    } else if (
      word === "curl" &&
      (arg === "-O" || arg === "--remote-name" || /^-[a-zA-Z]*O$/.test(arg))
    ) {
      remoteName = true;
    } else if (word === "wget" && (flag === "-O" || flag === "--output-document")) {
      const target = value();
      if (target && target !== "-") outputs.push(target);
      explicit = true;
    } else if (word === "wget" && (flag === "-P" || flag === "--directory-prefix")) {
      dir = value();
    }
  }
  if (remoteName || (word === "wget" && !explicit)) {
    for (const url of urls) {
      const name = urlBasename(url);
      if (name) outputs.push(joinDir(dir, name));
    }
  }
  return outputs;
}

/** Files a command line downloads from one of `domains` (untrusted origin). */
export function retrievalOutputPaths(command: string, domains: readonly string[]): string[] {
  const lowered = domains.map((domain) => domain.toLowerCase()).filter(Boolean);
  if (lowered.length === 0) return [];
  const outputs: string[] = [];
  for (const segment of expandShellCommandSegments(command)) {
    const { word, rest } = commandWord(tokenizeSegment(stripLeadingEnvAssignments(segment)));
    if (word !== "curl" && word !== "wget") continue;
    if (!lowered.some((domain) => textNamesHost(segment, domain))) continue;
    outputs.push(...fetchOutputs(word, rest));
  }
  return outputs;
}

/**
 * Files a command line would execute: the script argument of an interpreter
 * (`sh x.sh`, `python3 tool.py`, `source env.sh`) or a path run directly
 * (`./x`). Inline code (`bash -c "…"`, `python -c`) names no file.
 */
export function runnerTargets(command: string): string[] {
  const targets: string[] = [];
  for (const segment of expandShellCommandSegments(command)) {
    const tokens = tokenizeSegment(stripLeadingEnvAssignments(segment));
    // A path run directly (`./x`, `tmp/x.sh`); commandWord keeps only the basename.
    if (tokens[0]?.includes("/")) targets.push(tokens[0]);
    const { word, rest } = commandWord(tokens);
    if (!CODE_RUNNERS.has(word) || rest.some((arg) => arg === "-c" || arg === "-e")) continue;
    // `-` reads the program from stdin (a heredoc): what follows is data for it.
    const stdinAt = rest.indexOf("-");
    const script = rest
      .slice(0, stdinAt < 0 ? undefined : stdinAt)
      .find((arg) => !arg.startsWith("-"));
    if (script) targets.push(script);
  }
  return [...new Set(targets)];
}

/** What a download may be sent to without a file coming of it. */
const NO_FILE = /^(?:-|\/dev\/(?:null|stdout|stderr|tty|fd\/\d+))$/;
export const NAMES_DOWNLOADER = /(?:^|[\s;|&])(?:curl|wget)\b/;

/**
 * Files a tool call wrote from an untrusted origin: `download_file` of a URL
 * on an untrusted domain, or a shell line downloading from one (its parsed
 * output targets plus what the shell plane saw it touch).
 */
export function downloadedPathsFromToolResult(
  toolName: string,
  argumentsJson: string,
  content: string,
  isUntrustedDomain: (domain: string) => boolean
): string[] {
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(argumentsJson) as Record<string, unknown>;
  } catch (error) {
    noteSuppressedError("shell-retrieval.downloadedPathsFromToolResult", error, "probe");
    return [];
  }
  if (toolName === "download_file") {
    const url = typeof args.url === "string" ? args.url : "";
    if (!extractUrlsAndDomains(url).domains.some(isUntrustedDomain)) return [];
    const written: string[] = [];
    if (typeof args.path === "string") written.push(args.path);
    try {
      const result = JSON.parse(leadingJsonText(content)) as {
        writtenPaths?: unknown;
        path?: unknown;
      };
      if (Array.isArray(result.writtenPaths)) {
        written.push(...result.writtenPaths.filter((p): p is string => typeof p === "string"));
      }
      if (typeof result.path === "string") written.push(result.path);
    } catch (error) {
      // A non-JSON result (error text) wrote nothing more than args.path names.
      noteSuppressedError("shell-retrieval.downloadedPathsFromToolResult", error, "probe");
    }
    return [...new Set(written)];
  }
  if (!SHELL_WRITE_TOOLS.has(toolName) || typeof args.command !== "string") return [];
  const domains = extractUrlsAndDomains(args.command).domains.filter(isUntrustedDomain);
  if (domains.length === 0) return [];
  const outputs = retrievalOutputPaths(args.command, domains).filter((path) => !NO_FILE.test(path));
  if (outputs.length === 0 && !NAMES_DOWNLOADER.test(args.command)) return [];
  return [...new Set([...outputs, ...shellEffectPaths(parseShellEffects(content))])];
}
