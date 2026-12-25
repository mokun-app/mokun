/**
 * Hosts a shell command reaches without writing a URL: `curl collector.example/up`,
 * `ssh -J jump.example deploy@host`, `scp file host:/tmp/`, `nc host 4444`,
 * `curl --connect-to a:443:b:443 …`. A scheme-less host is as much a destination
 * as `https://host`, so the egress policy checks both the same way.
 *
 * Structure decides, not a pattern over the whole line: the command word of each
 * segment (after the wrappers that hand it a command: `timeout`, `docker exec`,
 * `find -exec`, …) says where its host sits (an operand, the first operand, a
 * `host:path` spec, the value of a proxy / jump / forward option); other flag
 * values and redirect targets are skipped, and only a dotted name or an IP
 * literal counts — a file name, a container name or a remote command word does
 * not. Hosts built at run time (`$HOST`) and code in an interpreter are not seen.
 */

import { isProvablyReadOnlyShellCommand } from "../../tools/shell/shell-read-only.js";
import {
  expandShellCommandSegments,
  isPackageManagerInstallSegment,
  stripLeadingEnvAssignments,
  tokenizeSegment
} from "../../sandbox/shell/shell-command-segments.js";
import { parseShell } from "../../sandbox/shell/shell-parse.js";
import { hasInlineCodeFlag, shellWords } from "../../sandbox/shell/shell-words.js";
import { commandWord, FETCH_FLAGS } from "./shell-retrieval.js";

/** Where a command puts the host it connects to. */
type HostSlot = "every_operand" | "first_operand" | "remote_spec";

interface NetworkCommand {
  slot: HostSlot;
  /** Options that consume the next token as their value. */
  valueFlags: ReadonlySet<string>;
  /** Options whose value names a host: a proxy, a jump host, a forward, a connect override. */
  hostFlags: ReadonlySet<string>;
  /** `-o Name=value` carries a host for these option names (ssh config options). */
  sshOptions?: boolean;
}

const set = (...flags: string[]): ReadonlySet<string> => new Set(flags);
const union = (...sets: ReadonlySet<string>[]): ReadonlySet<string> =>
  new Set(sets.flatMap((entry) => [...entry]));

const CURL_HOST_FLAGS = set(
  "--connect-to",
  "--resolve",
  "-x",
  "--proxy",
  "--preproxy",
  "--socks4",
  "--socks4a",
  "--socks5",
  "--socks5-hostname"
);
const CURL_VALUE_FLAGS = union(
  FETCH_FLAGS.curl!.withValue,
  set(
    "-d",
    "--data",
    "--data-raw",
    "--data-binary",
    "--data-urlencode",
    "-H",
    "--header",
    "-X",
    "--request",
    "-u",
    "--user",
    "-A",
    "--user-agent",
    "-e",
    "--referer",
    "-b",
    "--cookie",
    "-c",
    "--cookie-jar",
    "-F",
    "--form",
    "-T",
    "--upload-file",
    "-K",
    "--config",
    "-E",
    "--cert",
    "--cacert"
  ),
  CURL_HOST_FLAGS
);
const WGET_VALUE_FLAGS = union(
  FETCH_FLAGS.wget!.withValue,
  set(
    "-i",
    "--input-file",
    "-o",
    "--output-file",
    "-a",
    "--append-output",
    "--header",
    "--user-agent",
    "-U",
    "--referer",
    "--post-data",
    "--post-file",
    "--user",
    "--password"
  )
);
const SSH_HOST_FLAGS = set("-J", "-L", "-R", "-W");
const SSH_VALUE_FLAGS = union(
  SSH_HOST_FLAGS,
  set(
    "-i",
    "-p",
    "-l",
    "-o",
    "-F",
    "-D",
    "-b",
    "-c",
    "-E",
    "-e",
    "-I",
    "-m",
    "-O",
    "-Q",
    "-S",
    "-w",
    "-P"
  )
);
const NC_VALUE_FLAGS = set("-p", "-s", "-w", "-x", "-X", "-i", "-I", "-T", "-q");
const NONE = set();

/** Command words that connect to a remote host, by where it sits in their arguments. */
const NETWORK_COMMANDS: Readonly<Record<string, NetworkCommand>> = {
  curl: {
    slot: "every_operand",
    valueFlags: CURL_VALUE_FLAGS,
    hostFlags: CURL_HOST_FLAGS
  },
  wget: { slot: "every_operand", valueFlags: WGET_VALUE_FLAGS, hostFlags: NONE },
  ssh: {
    slot: "first_operand",
    valueFlags: SSH_VALUE_FLAGS,
    hostFlags: SSH_HOST_FLAGS,
    sshOptions: true
  },
  sftp: {
    slot: "first_operand",
    valueFlags: SSH_VALUE_FLAGS,
    hostFlags: SSH_HOST_FLAGS,
    sshOptions: true
  },
  ftp: { slot: "first_operand", valueFlags: NONE, hostFlags: NONE },
  telnet: { slot: "first_operand", valueFlags: NONE, hostFlags: NONE },
  nc: { slot: "first_operand", valueFlags: NC_VALUE_FLAGS, hostFlags: set("-x") },
  ncat: { slot: "first_operand", valueFlags: NC_VALUE_FLAGS, hostFlags: set("-x") },
  netcat: { slot: "first_operand", valueFlags: NC_VALUE_FLAGS, hostFlags: set("-x") },
  scp: { slot: "remote_spec", valueFlags: SSH_VALUE_FLAGS, hostFlags: set("-J"), sshOptions: true },
  rsync: { slot: "remote_spec", valueFlags: set("-e", "--rsh", "--rsync-path"), hostFlags: NONE },
  git: { slot: "remote_spec", valueFlags: NONE, hostFlags: NONE }
};

/** Programs that run the command they are given: how many operands precede it, and which options take a value. */
const WRAPPERS: Readonly<Record<string, { operands: number; valueFlags: ReadonlySet<string> }>> = {
  timeout: { operands: 1, valueFlags: set("-s", "--signal", "-k", "--kill-after") },
  xargs: { operands: 0, valueFlags: set("-I", "-n", "-P", "-L", "-s", "-d", "-E", "-a") },
  exec: { operands: 0, valueFlags: NONE },
  setsid: { operands: 0, valueFlags: NONE },
  watch: { operands: 0, valueFlags: set("-n", "--interval") },
  stdbuf: { operands: 0, valueFlags: set("-i", "-o", "-e") }
};
/** Container CLIs: `<cli> exec|run [options] <container|image> <command…>`. */
const CONTAINER_CLIS = new Set(["docker", "podman", "nerdctl"]);
const CONTAINER_VALUE_FLAGS = set(
  "-e",
  "--env",
  "-u",
  "--user",
  "-w",
  "--workdir",
  "--name",
  "-v",
  "--volume",
  "-p",
  "--publish",
  "--network",
  "--net",
  "--entrypoint",
  "--env-file",
  "-l",
  "--label",
  "--mount"
);
const FIND_EXEC = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
const FIND_TERMINATORS = new Set([";", "\\;", "+"]);
/**
 * Wrappers followed down to the command they run, as deep as `expandShellCommandSegments` follows nested shells.
 * @provenance derived
 */
const MAX_NESTING = 4;

/** A dotted name with an alphabetic last label, or an IPv4 literal: a file name has neither a user nor a port. */
const HOST = String.raw`(?:(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*|\d{1,3}(?:\.\d{1,3}){3})`;
const OPERAND_RE = new RegExp(String.raw`^(?:[^\s@/]+@)?(${HOST})(:\d+)?([/?#]\S*)?$`, "i");
const REMOTE_SPEC_RE = new RegExp(String.raw`^(?:[^\s@/:]+@)?(${HOST}):`, "i");
const HOST_ONLY_RE = new RegExp(`^${HOST}$`, "i");
const HOST_SEPARATOR_RE = /[\s,:=@/;]+/;
const SSH_HOST_OPTION_RE = /^(?:proxyjump|proxycommand|hostname|localforward|remoteforward)\s*=/i;
const REDIRECT_OPERATOR_RE = /^\d*(?:>>?|<<?<?)&?\d*$/;
const REDIRECT_ATTACHED_RE = /^\d*[<>]/;

const hostUrl = (host: string, port = "", rest = ""): string =>
  `http://${host.toLowerCase()}${port}${rest}`;

/** Every host-shaped piece of a flag value (`a:443:b:443`, `user@jump:22,other`, `nc evil 22`). */
function hostsIn(value: string): string[] {
  return value
    .split(HOST_SEPARATOR_RE)
    .filter((piece) => HOST_ONLY_RE.test(piece))
    .map((host) => hostUrl(host));
}

function operandDestination(token: string, slot: HostSlot): string | undefined {
  if (slot === "remote_spec") {
    const spec = REMOTE_SPEC_RE.exec(token);
    return spec ? hostUrl(spec[1]!, "", "/") : undefined;
  }
  const operand = OPERAND_RE.exec(token);
  return operand ? hostUrl(operand[1]!, operand[2], operand[3]) : undefined;
}

/** `--name=value` / `-Xvalue` / `-X value` of an option token, or the bare flag when it has no value. */
function splitOption(token: string): { flag: string; inline: string | undefined } {
  if (token.startsWith("--")) {
    const eq = token.indexOf("=");
    return eq > 0
      ? { flag: token.slice(0, eq), inline: token.slice(eq + 1) }
      : { flag: token, inline: undefined };
  }
  return token.length > 2
    ? { flag: token.slice(0, 2), inline: token.slice(2) }
    : { flag: token, inline: undefined };
}

function scanArguments(command: NetworkCommand, args: string[]): string[] {
  const found: string[] = [];
  let operandTaken = false;
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (REDIRECT_OPERATOR_RE.test(token)) {
      i += 1;
      continue;
    }
    if (REDIRECT_ATTACHED_RE.test(token)) continue;
    if (token.startsWith("-")) {
      const { flag, inline } = splitOption(token);
      const takesValue = command.valueFlags.has(flag);
      const value = inline ?? (takesValue ? args[(i += 1)] : undefined);
      if (value === undefined) continue;
      if (command.hostFlags.has(flag)) found.push(...hostsIn(value));
      else if (command.sshOptions && flag === "-o" && SSH_HOST_OPTION_RE.test(value.trim())) {
        found.push(...hostsIn(value));
      }
      continue;
    }
    if (operandTaken) continue;
    const destination = operandDestination(token, command.slot);
    if (destination) found.push(destination);
    if (command.slot === "first_operand") operandTaken = true;
  }
  return found;
}

/** The command a wrapper hands its tail to: `timeout 5 curl …` → `curl …`. */
function skipOptionsAndOperands(
  args: string[],
  operands: number,
  valueFlags: ReadonlySet<string>
): string[] {
  let left = operands;
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (token.startsWith("-")) {
      if (valueFlags.has(token)) i += 1;
      continue;
    }
    if (left > 0) {
      left -= 1;
      continue;
    }
    return args.slice(i);
  }
  return [];
}

/** Command lines nested in this one by a wrapper, empty when `word` runs nothing else. */
function nestedCommands(word: string, args: string[]): string[][] {
  const wrapper = WRAPPERS[word];
  if (wrapper) return [skipOptionsAndOperands(args, wrapper.operands, wrapper.valueFlags)];
  if (CONTAINER_CLIS.has(word)) {
    const at = args.findIndex((arg) => arg === "exec" || arg === "run");
    return at < 0 ? [] : [skipOptionsAndOperands(args.slice(at + 1), 1, CONTAINER_VALUE_FLAGS)];
  }
  if (word === "kubectl") {
    const dashes = args.indexOf("--");
    return dashes < 0 ? [] : [args.slice(dashes + 1)];
  }
  if (word === "find") {
    const lines: string[][] = [];
    for (let i = 0; i < args.length; i += 1) {
      if (!FIND_EXEC.has(args[i]!)) continue;
      const end = args.findIndex((arg, at) => at > i && FIND_TERMINATORS.has(arg));
      lines.push(args.slice(i + 1, end < 0 ? args.length : end));
    }
    return lines;
  }
  return [];
}

function lineDestinations(tokens: string[], depth: number): string[] {
  const { word, rest } = commandWord(tokens);
  const network = NETWORK_COMMANDS[word];
  if (network) return scanArguments(network, rest);
  if (depth >= MAX_NESTING) return [];
  return nestedCommands(word, rest).flatMap((line) => lineDestinations(line, depth + 1));
}

/** bash opens a socket for a redirect to `/dev/tcp/<host>/<port>` (or `udp`), whatever command runs. */
const DEV_SOCKET_RE = /\/dev\/(?:tcp|udp)\/([^/\s"'<>|;&]+)\//g;

function segmentDestinations(segment: string): string[] {
  const sockets = [...segment.matchAll(DEV_SOCKET_RE)]
    .map((match) => match[1]!)
    .filter((host) => HOST_ONLY_RE.test(host))
    .map((host) => hostUrl(host));
  // The scan below exists only for commands that could connect: a segment that
  // provably only inspects files has no sink word, so it is skipped.
  if (isProvablyReadOnlyShellCommand(segment)) return sockets;
  return [...sockets, ...lineDestinations(tokenizeSegment(stripLeadingEnvAssignments(segment)), 0)];
}

/**
 * Programs that publish to a package registry or a code host, or run code they
 * fetch from one: what the OS sandbox's registry network leaves reachable.
 */
const REGISTRY_CLIENTS = new Set(
  "npm npx pnpm pnpx yarn bun bunx pip pip3 pipx uv uvx poetry cargo go gem bundle gh hub gradle gradlew mvn twine deno brew pod hg svn".split(
    " "
  )
);
/** Words that run text as commands, or name one: what they run is not on the line. */
const INDIRECT_RUNNERS = new Set(["eval", "source", ".", "alias", "open", "osascript"]);
const INTERPRETER_RE =
  /^(?:python|py|node|perl|ruby|php|bash|sh|zsh|dash|ksh|fish|pwsh|powershell)[\d.]*$/;
/** The JavaScript package managers' verbs that run a script of the project's own `package.json`. */
const SCRIPT_RUNNERS = new Set(["npm", "pnpm", "yarn", "bun"]);
const SCRIPT_VERBS = new Set(["run", "run-script", "test", "start"]);
/** `git` verbs that work on the local repository and never contact a remote. */
const GIT_LOCAL_VERBS = new Set(
  "add commit status diff log show branch checkout switch restore stash tag merge rebase reset rm mv init worktree cherry-pick revert blame grep describe rev-parse apply".split(
    " "
  )
);

const baseName = (token: string): string => (token.split("/").pop() ?? token).toLowerCase();

const isClientName = (word: string): boolean =>
  Object.hasOwn(NETWORK_COMMANDS, word) || CONTAINER_CLIS.has(word) || REGISTRY_CLIENTS.has(word);

/** A client whose verb, the word right after it, stays on this machine; an option before the verb is not read. */
function staysOnThisMachine(word: string, verb: string): boolean {
  return (
    (SCRIPT_RUNNERS.has(word) && SCRIPT_VERBS.has(verb)) ||
    (word === "git" && GIT_LOCAL_VERBS.has(verb))
  );
}

/** An interpreter given no script file runs what its input carries: a pipe, a here-document, a redirect. */
function readsCodeFromInput(word: string, args: readonly string[]): boolean {
  if (!INTERPRETER_RE.test(word)) return false;
  const script = args.find((arg) => !arg.startsWith("-"));
  return script === undefined || script === "-" || /^[<|]/.test(script);
}

function lineRunsClient(segment: string, tokens: string[], depth: number): boolean {
  const { word, rest } = commandWord(tokens);
  if (
    INDIRECT_RUNNERS.has(word) ||
    hasInlineCodeFlag(word, segment) ||
    readsCodeFromInput(word, rest) ||
    (isClientName(word) && !staysOnThisMachine(word, rest[0] ?? ""))
  ) {
    return true;
  }
  // A wrapper this table does not know (`env -i`, `sudo -n`, `arch`) hands its
  // tail to a program: any later word that names a client counts as one.
  if (rest.some((arg) => isClientName(baseName(arg)))) return true;
  if (depth >= MAX_NESTING) return true;
  return nestedCommands(word, rest).some((line) => lineRunsClient(line.join(" "), line, depth + 1));
}

/** The program of the segment is spelled by an expansion (`$TOOL`, `=curl`): the text does not say what runs. */
function programIsExpanded(segment: string): boolean {
  return shellWords(segment).find((word) => word.role === "name")?.expands === true;
}

/**
 * True when a command of the line can talk to the network by itself: a network
 * program, a container CLI, a registry client, code an interpreter takes from
 * its command line or its input, a package install, a socket redirect, a
 * program named by an expansion, or text the parser cannot read. A line of local
 * programs and project scripts (`python3 tool.py`, `make test`, `npm run
 * build`, `git commit`) is false. Unsure counts as true.
 */
export function lineRunsNetworkClient(command: string): boolean {
  if (!parseShell(command).ok || command.search(DEV_SOCKET_RE) >= 0) return true;
  return expandShellCommandSegments(command).some(
    (segment) =>
      !isProvablyReadOnlyShellCommand(segment) &&
      (programIsExpanded(segment) ||
        isPackageManagerInstallSegment(segment) ||
        lineRunsClient(segment, tokenizeSegment(stripLeadingEnvAssignments(segment)), 0))
  );
}

/** A command of the line installs packages; a line the parser cannot read counts, since the text does not say what it installs. */
export function lineInstallsPackages(command: string): boolean {
  return (
    !parseShell(command).ok ||
    expandShellCommandSegments(command).some(isPackageManagerInstallSegment)
  );
}

/** `http://host[:port][/path]` for every host a command in `command` connects to without a URL. */
export function schemelessSinkUrls(command: string): string[] {
  return [...new Set(expandShellCommandSegments(command).flatMap(segmentDestinations))];
}
