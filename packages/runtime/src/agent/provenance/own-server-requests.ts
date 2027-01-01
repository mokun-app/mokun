/**
 * Whether a command line asks nothing but the project's own server: one that a
 * running shell task of this chat listens on, one an earlier line of the chat
 * left running, or one the line starts itself.
 * What such a server answers is the project's output, not somebody else's text.
 *
 * Only what the line spells out counts. A request whose address, options or
 * redirects could lead anywhere else is not one of these, and neither is a
 * server behind a network client (`ssh -L`, a container): that one hands on
 * what another machine sent.
 */

import {
  isProtectedOrigin,
  localOriginKey,
  type DevServer
} from "../../tools/browser-pane/browser-pane-dev-origins.js";
import { packageScriptOf } from "../../sandbox/shell/package-scripts.js";
import { parseShell, type ShellUnit, type ShellWord } from "../../sandbox/shell/shell-parse.js";
import { shellWords } from "../../sandbox/shell/shell-words.js";
import { lineRunsNetworkClient } from "./shell-network-clients.js";
import { FETCH_FLAGS, runnerTargets } from "./shell-retrieval.js";
import { NETWORK_COMMANDS } from "./shell-sink-hosts.js";

/** The running servers of the chat, looked up only when a line asks one. */
export type OwnServers = () => ReadonlyArray<Pick<DevServer, "origin" | "command">>;

const CURL = NETWORK_COMMANDS.curl!;
/** Options that let curl leave the address it was given: it follows a redirect, or reads more options from a file. */
const LEADS_ELSEWHERE = new Set(["-L", "--location", "-K", "--config"]);
/** Options without a value that only shape the request or what is printed. */
const PLAIN_FLAGS = new Set([
  ...FETCH_FLAGS.curl!.bare,
  "-v",
  "-N",
  "-g",
  "-G",
  "-k",
  "--verbose",
  "--no-buffer",
  "--get",
  "--insecure",
  "--fail-with-body"
]);
const PROXY_VARIABLE_RE = /\b(?:https?|all)_proxy\b/i;
/** The server of an address spelled out up to its path: nothing after it can change who answers. */
const SERVER_RE = /^(?:https?:\/\/)?[a-z0-9.-]+(?::\d+)?(?=[/?#]|$)/i;
const LEADING_VARIABLE_RE = /^\$(?:\{(\w+)\}|(\w+))/;

/** Whether an option is safe, and whether its value is the next word; undefined for one that may lead elsewhere. */
function readOption(option: string): "plain" | "takes-next" | undefined {
  const equals = option.startsWith("--") ? option.indexOf("=") : -1;
  const flags = option.startsWith("--")
    ? [equals < 0 ? option : option.slice(0, equals)]
    : [...option.slice(1)].map((letter) => `-${letter}`);
  for (const [at, flag] of flags.entries()) {
    if (LEADS_ELSEWHERE.has(flag) || CURL.hostFlags.has(flag)) return undefined;
    if (PLAIN_FLAGS.has(flag)) continue;
    if (!CURL.valueFlags.has(flag)) return undefined;
    // A short option takes the rest of its cluster as the value.
    return equals < 0 && at === flags.length - 1 ? "takes-next" : "plain";
  }
  return "plain";
}

/** The value of a variable the line sets once, to plain text, and names nowhere else but to read it. */
function settledValue(name: string, line: string, words: readonly ShellWord[]): string | undefined {
  const mentions = line.match(new RegExp(`(?<![\\w$]|\\$\\{)${name}(?!\\w)`, "g")) ?? [];
  const set = words.find((word) => word.role === "assign" && word.text.startsWith(`${name}=`));
  if (mentions.length !== 1 || !set || set.expands) return undefined;
  const value = set.text.slice(name.length + 1);
  return /[\s$`*{[]/.test(value) ? undefined : value;
}

/**
 * Whether the shell may make several words of this one: without quotes around it an expansion is
 * split, and so may add an address or an option.
 */
function maySplit(word: ShellWord, segment: string): boolean {
  let source = segment.slice(word.start, word.end);
  // A lone `?` is the start of a query, not a pattern anyone has files for.
  if (!word.expands || !/[$`*{[]/.test(source)) return false;
  for (let before = ""; before !== source;) {
    before = source;
    source = source.replace(/\$\([^()]*\)/g, "");
  }
  return !/^"[^"]*"$/.test(source);
}

/** The local server an operand of curl names, whatever its path; undefined when it may be another. */
function serverOf(
  word: ShellWord,
  segment: string,
  line: string,
  words: readonly ShellWord[]
): string | undefined {
  const variable = LEADING_VARIABLE_RE.exec(word.text);
  const name = variable?.[1] ?? variable?.[2];
  const value = name ? settledValue(name, line, words) : "";
  if (value === undefined) return undefined;
  const rest = word.text.slice(variable?.[0].length ?? 0);
  if (maySplit(word, segment) && (!variable || /[$`*{[]/.test(rest))) return undefined;
  const server = SERVER_RE.exec(value + rest)?.[0];
  if (!server) return undefined;
  const origin = localOriginKey(server.includes("://") ? server : `http://${server}`);
  return origin && !isProtectedOrigin(origin) ? origin : undefined;
}

/**
 * The local servers one curl call asks; undefined when it may ask another one, or is no curl call.
 * An assignment runs nothing itself: a call in its value is a segment of its own.
 */
function serversAsked(
  segment: string,
  line: string,
  words: readonly ShellWord[]
): string[] | undefined {
  const own = shellWords(segment);
  if (own.every((word) => word.role === "assign")) return [];
  const start = own.findIndex((word) => word.role === "name" && /(?:^|\/)curl$/.test(word.text));
  if (start < 0) return undefined;
  const args = own.slice(start + 1).filter((word) => word.role === "arg");
  const servers: string[] = [];
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at]!;
    if (word.text.startsWith("-")) {
      const option = readOption(word.text);
      if (!option || maySplit(word, segment)) return undefined;
      if (option !== "takes-next") continue;
      const value = args[(at += 1)];
      if (!value || maySplit(value, segment)) return undefined;
      continue;
    }
    const server = serverOf(word, segment, line, words);
    if (!server) return undefined;
    servers.push(server);
  }
  return servers.length > 0 ? servers : undefined;
}

/** The programs of the project the line leaves running while it goes on. */
function programsLeftRunning(line: string): ShellUnit[] {
  const { units } = parseShell(line);
  return units.filter(
    (unit, at) =>
      unit.kind === "command" &&
      (units[at + 1]?.connector ?? line.slice(unit.end).trim()) === "&" &&
      (packageScriptOf(unit.text) !== undefined || runnerTargets(unit.text).length > 0) &&
      !lineRunsNetworkClient(unit.text)
  );
}

/** A port spelled out at the end of a word: `8000`, `127.0.0.1:8100`, `--port=5173`, `PORT=3000`. */
const NAMED_PORT_RE = /(?:^|[:=])(\d{4,5})$/;

/** The local servers a line leaves running under a port it names, for the lines that ask them later. */
export function serversLeftRunning(line: string): ReturnType<OwnServers> {
  return programsLeftRunning(line).flatMap((unit) =>
    unit.words.flatMap((word) => {
      const port = word.expands ? undefined : NAMED_PORT_RE.exec(word.text)?.[1];
      const origin = port && localOriginKey(`http://127.0.0.1:${port}`);
      return origin && !isProtectedOrigin(origin) ? [{ origin, command: unit.text }] : [];
    })
  );
}

/**
 * True when each of `requests`, the segments of `line` that print a response,
 * asks a server of the project. A server the line starts itself is gone when
 * its result is read, so one is taken for each program it starts, on loopback.
 */
export function asksOwnServersOnly(
  line: string,
  requests: readonly string[],
  running: OwnServers
): boolean {
  const parse = parseShell(line);
  if (!parse.ok || PROXY_VARIABLE_RE.test(line)) return false;
  const asked = new Set<string>();
  for (const request of requests) {
    const servers = serversAsked(request, line, parse.words);
    if (!servers) return false;
    for (const server of servers) asked.add(server);
  }
  if (asked.size === 0) return false;
  const loopback = [...asked].every((origin) => origin.includes("//loopback:"));
  if (loopback && asked.size <= programsLeftRunning(line).length) return true;
  const own = [...running(), ...serversLeftRunning(line)].filter(
    (server) => !lineRunsNetworkClient(server.command)
  );
  return [...asked].every((origin) => own.some((server) => server.origin === origin));
}
