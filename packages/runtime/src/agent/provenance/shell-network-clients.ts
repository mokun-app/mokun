/**
 * Whether a command line talks to the network by itself or installs packages:
 * a network program, a container CLI, a registry client, code run from input.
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
import { commandWord } from "./shell-retrieval.js";
import {
  CONTAINER_CLIS,
  DEV_SOCKET_RE,
  MAX_NESTING,
  NETWORK_COMMANDS,
  nestedCommands
} from "./shell-sink-hosts.js";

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

const runsScript = (word: string, verb: string): boolean =>
  SCRIPT_RUNNERS.has(word) && SCRIPT_VERBS.has(verb);

/** A single command that runs a script of the project's own `package.json` (`npm start`, `pnpm run dev`). */
export function runsPackageScript(segment: string): boolean {
  const { word, rest } = commandWord(tokenizeSegment(stripLeadingEnvAssignments(segment)));
  return runsScript(word, rest[0] ?? "");
}

/** A client whose verb, the word right after it, stays on this machine; an option before the verb is not read. */
function staysOnThisMachine(word: string, verb: string): boolean {
  return runsScript(word, verb) || (word === "git" && GIT_LOCAL_VERBS.has(verb));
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
