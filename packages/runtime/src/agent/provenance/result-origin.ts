/**
 * Where a tool result's text came from, decided from structured facts of the
 * call — the command a shell ran, the git operation, the path a read was
 * pointed at — never from what the text says. Output that carries someone
 * else's words (a fetched page, a commit message, a review comment, a
 * dependency's README) is untrusted by origin; a local build's output and the
 * user's own files are not. A call these facts cannot attribute stays neutral.
 */

import { leadingJsonText } from "../../utils/json-in-text.js";
import path from "node:path";

import {
  shellContentReadTargets,
  shellPathOperands
} from "../../tools/shell/shell-file-read-policy.js";
import { looksLikeWorkspaceFileSearchSegment } from "../../tools/shell/shell-file-search-policy.js";
import {
  expandShellCommandSegments,
  segmentCommandWord,
  stripLeadingEnvAssignments,
  tokenizeSegment
} from "../../sandbox/shell/shell-command-segments.js";
import { segmentRedirectsToFile } from "../../tools/shell/shell-redirect-targets.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { resolveEffectiveSessionToolName } from "../../tools/session-actions.js";
import { PACKAGE_MANAGER_DIRS } from "../../workspace/third-party-names.js";
import { SHELL_WRITE_TOOLS } from "../../tools/tool-effects.js";
import { TRANSCRIPT_READ_TOOLS } from "../../tools/tool-effects-read-only.js";
import {
  extractContentReadPaths,
  FILE_LISTING_READ_TOOLS
} from "../../tools/tool-effects-read-targets.js";
import { resolveGitCall, type GitCall } from "../../tools/tool-selectors.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  browserShowsExternalPage,
  browserTakesScreenshot,
  isExternalPageUrl
} from "./browser-call-facts.js";
import { trimTrailing } from "../../utils/char-trim.js";
import { asksOwnServersOnly, type OwnServers } from "./own-server-requests.js";

/** The user's unsandboxed terminal carries whatever they ran or pasted there: never trusted text, and its content must not reach a network sink unasked. */
const USER_TERMINAL_READ_TOOL = "read_terminal";
/** Their result is a task view that records the task's `command`. */
const SHELL_TASK_VIEW_TOOLS = new Set(["shell_wait", "shell_read", "shell_task"]);

/**
 * Names a package manager fills but a team also uses for checked-in files
 * (`backend/vendor/notes.md`, Rails `vendor/assets`). At the workspace's top
 * level the name alone counts. Deeper, it counts only when the segment directly
 * below is something only a manager writes there: Go `go mod vendor`
 * (`modules.txt`, or a host-name directory such as `github.com` that holds
 * more path), Composer (`composer/`, `autoload.php`), Bundler (`bundle/`).
 * `cargo vendor` puts crate names there, which the path alone cannot tell from
 * a hand-vendored library; neither is caught below the top level.
 */
const AMBIGUOUS_DEPENDENCY_DIRS: Readonly<
  Record<string, { markers: ReadonlySet<string>; hostDirectory: boolean }>
> = {
  vendor: {
    markers: new Set(["modules.txt", "composer", "autoload.php", "bundle"]),
    hostDirectory: true
  },
  third_party: { markers: new Set(), hostDirectory: false }
};

/** True when the `below[index]` segment is an ambiguous name that a manager's marker confirms as a dependency tree. */
function isAmbiguousDependencyDir(below: readonly string[], index: number): boolean {
  const rule = AMBIGUOUS_DEPENDENCY_DIRS[below[index]!];
  if (rule === undefined || !Object.hasOwn(AMBIGUOUS_DEPENDENCY_DIRS, below[index]!)) return false;
  if (index === 0) return true;
  const next = below[index + 1];
  if (next === undefined) return false;
  return (
    rule.markers.has(next) || (rule.hostDirectory && next.includes(".") && index + 2 < below.length)
  );
}

/** Programs whose stdout is what a remote host sent. */
const REMOTE_TEXT_CLIENTS = new Set(["curl", "wget", "http", "https", "xh", "ssh", "gh", "glab"]);
/** Package-manager verbs that print registry metadata (a package's own README / description). */
const REGISTRY_READ_VERBS: Readonly<Record<string, ReadonlySet<string>>> = {
  npm: new Set(["view", "info", "search"]),
  pnpm: new Set(["view", "info", "search"]),
  yarn: new Set(["info"]),
  cargo: new Set(["search"]),
  pip: new Set(["index"])
};
/** git subcommands that print what remote refs or other authors wrote. */
const GIT_FETCH_SUBCOMMANDS = new Set(["clone", "fetch", "pull", "ls-remote"]);
const GIT_HISTORY_SUBCOMMANDS = new Set([
  "log",
  "show",
  "blame",
  "annotate",
  "shortlog",
  "whatchanged",
  "range-diff",
  "format-patch",
  "notes",
  "cat-file"
]);
/** Global options that take the next token as their value. */
const GIT_GLOBAL_VALUE_FLAGS = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--exec-path"
]);
/** A range, an ancestor, a reflog entry, a commit id or a fetched head — a diff against history, not against the index. */
const REVISION_OPERAND_RE = /\.\.|[~^]|@\{|^[0-9a-f]{7,40}$|^(?:FETCH|MERGE|ORIG)_HEAD$/;

type CallArguments = Record<string, unknown>;

/**
 * A browser-verify run against a non-local page, or a pane `browser` answer that
 * shows content of one, returns that page's text and pixels.
 */
export function browsesExternalPage(toolName: string, args: CallArguments, content = ""): boolean {
  if (toolName === "browser") return browserShowsExternalPage(args, content);
  if (toolName !== "workspace_browser_verify") return false;
  return [args.url, args.compare_to].some(isExternalPageUrl);
}

/** True when pixels of a non-local page entered the call's answer. */
export function capturesExternalPixels(
  toolName: string,
  args: CallArguments,
  content = ""
): boolean {
  if (toolName !== "browser") return browsesExternalPage(toolName, args);
  return browserTakesScreenshot(args) && browserShowsExternalPage(args, content);
}

function pathSegments(filePath: string): string[] {
  return filePath.split("/").filter((segment) => segment !== "" && segment !== ".");
}

/**
 * True when `filePath` lies inside a tree a package manager filled. Only the
 * segments below the workspace root count, so a project that lives under a
 * folder called `vendor` is not a dependency. A path outside the root (or an
 * absolute one when no root is known) keeps the plain name test on every segment.
 */
export function isDependencyTreePath(filePath: string, workspaceRoot?: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  const root =
    workspaceRoot === undefined ? undefined : trimTrailing(workspaceRoot.replace(/\\/g, "/"), "/");
  const segments = pathSegments(normalized);
  const hasParentStep = segments.includes("..");
  let below: string[] | undefined;
  if (!normalized.startsWith("/") && !/^[A-Za-z]:\//.test(normalized)) {
    below = hasParentStep ? undefined : segments;
  } else if (root && normalized.startsWith(`${root}/`)) {
    below = pathSegments(normalized.slice(root.length + 1));
  }
  if (below === undefined) {
    return segments.some(
      (segment) =>
        PACKAGE_MANAGER_DIRS.has(segment) || Object.hasOwn(AMBIGUOUS_DEPENDENCY_DIRS, segment)
    );
  }
  return below.some(
    (segment, index) => PACKAGE_MANAGER_DIRS.has(segment) || isAmbiguousDependencyDir(below, index)
  );
}

/** The command line behind a shell result: the call's own, or the one a task view records. */
export function shellCommandOfCall(
  toolName: string,
  args: CallArguments,
  content: string
): string | undefined {
  if (SHELL_WRITE_TOOLS.has(toolName)) {
    return typeof args.command === "string" ? args.command : undefined;
  }
  if (!SHELL_TASK_VIEW_TOOLS.has(toolName)) return undefined;
  try {
    const view = JSON.parse(leadingJsonText(content)) as { command?: unknown };
    return typeof view.command === "string" ? view.command : undefined;
  } catch (error) {
    noteSuppressedError("result-origin.shellCommandOfCall", error, "probe");
    return undefined;
  }
}

/** Files a call read: the arguments its tool declares as content sources, or the operands of a shell pager / search / print. */
export function readSourcePaths(
  toolName: string,
  args: CallArguments,
  command: string | undefined
): string[] {
  const declared = extractContentReadPaths(toolName, args);
  if (declared.length > 0 || command === undefined) return declared;
  return expandShellCommandSegments(command).flatMap(shellContentReadTargets);
}

/** True when the call's output lists the files it matched (a search tool, or a shell search), so those files are what it read. */
export function callListsMatchedFiles(
  toolName: string,
  argumentsJson: string,
  content: string
): boolean {
  if (FILE_LISTING_READ_TOOLS.has(toolName)) return true;
  const command = shellCommandOfCall(
    toolName,
    parseNormalizedToolArguments(argumentsJson || "{}"),
    content
  );
  return (
    command !== undefined &&
    expandShellCommandSegments(command).some(looksLikeWorkspaceFileSearchSegment)
  );
}

interface GitSegment {
  subcommand: string;
  args: string[];
  /** The `-C <dir>` options in order: the folder the subcommand runs in, relative to the shell's. */
  directories: string[];
}

/** `git [global options] <subcommand> …` — undefined when the segment is not a git call. */
export function gitSegment(segment: string): GitSegment | undefined {
  if (segmentCommandWord(segment) !== "git") return undefined;
  const tokens = tokenizeSegment(stripLeadingEnvAssignments(segment));
  let i = tokens.findIndex((token) => path.basename(token) === "git") + 1;
  const directories: string[] = [];
  for (; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (GIT_GLOBAL_VALUE_FLAGS.has(token)) {
      if (token === "-C" && tokens[i + 1] !== undefined) directories.push(tokens[i + 1]!);
      i += 1;
    } else if (!token.startsWith("-")) {
      return { subcommand: token, args: tokens.slice(i + 1), directories };
    }
  }
  return undefined;
}

function diffNamesHistory(args: readonly string[]): boolean {
  const end = args.indexOf("--");
  const operands = (end < 0 ? [...args] : args.slice(0, end)).filter((arg) => !arg.startsWith("-"));
  return args.includes("--merge-base") || operands.some((arg) => REVISION_OPERAND_RE.test(arg));
}

function gitSegmentCarriesForeignText({ subcommand, args }: GitSegment): boolean {
  if (GIT_FETCH_SUBCOMMANDS.has(subcommand) || GIT_HISTORY_SUBCOMMANDS.has(subcommand)) return true;
  return (subcommand === "diff" || subcommand === "difftool") && diffNamesHistory(args);
}

/** A client that prints the response (not one that saves it to a file) or a registry metadata read. */
function clientPrintsRemoteText(word: string, args: readonly string[]): boolean {
  if (word === "wget") {
    return args.some(
      (arg, i) =>
        /^-[A-Za-z]*O-$/.test(arg) ||
        arg === "--output-document=-" ||
        ((arg === "-O" || arg === "--output-document") && args[i + 1] === "-")
    );
  }
  if (word === "gh" || word === "glab" || word === "ssh") return true;
  return !args.some((arg) =>
    /^(?:-[A-Za-z]*[oO]|--output|--remote-name|--download)(?:=.*)?$/.test(arg)
  );
}

function segmentCarriesForeignText(segment: string): boolean {
  const git = gitSegment(segment);
  if (git) return gitSegmentCarriesForeignText(git);
  const word = segmentCommandWord(segment);
  const tokens = tokenizeSegment(stripLeadingEnvAssignments(segment));
  const args = tokens.slice(
    tokens.findIndex((token) => path.basename(token).toLowerCase() === word) + 1
  );
  if (REMOTE_TEXT_CLIENTS.has(word)) {
    return !segmentRedirectsToFile(segment) && clientPrintsRemoteText(word, args);
  }
  const verbs = REGISTRY_READ_VERBS[word];
  const verb = args.find((arg) => !arg.startsWith("-"));
  return verbs !== undefined && verb !== undefined && verbs.has(verb);
}

function gitCallCarriesForeignText(call: GitCall): boolean {
  return (
    call.domain === "log" ||
    (call.domain === "pr_review" &&
      (call.operation === "fetch_comments" || call.operation === "ci_logs"))
  );
}

/**
 * True when the result of this call is text somebody else wrote: a shell line
 * that prints a response or fetched refs (not from the project's own server), git history and review
 * threads, a non-local page, a read inside a dependency tree, another
 * conversation's transcript. Web, MCP and
 * research tools are untrusted by their name's owner (`classifyToolResultProvenanceClass`).
 */
export function resultCarriesForeignText(
  toolName: string,
  argumentsJson: string,
  content: string,
  workspaceRoot?: string,
  ownServers: OwnServers = () => []
): boolean {
  if (
    TRANSCRIPT_READ_TOOLS.has(resolveEffectiveSessionToolName(toolName, argumentsJson)) ||
    toolName === USER_TERMINAL_READ_TOOL
  ) {
    return true;
  }
  const args = parseNormalizedToolArguments(argumentsJson || "{}");
  if (browsesExternalPage(toolName, args, content)) return true;
  const git = resolveGitCall(toolName, args);
  if (git) return gitCallCarriesForeignText(git);
  const command = shellCommandOfCall(toolName, args, content);
  if (command !== undefined) {
    const foreign = expandShellCommandSegments(command).filter(segmentCarriesForeignText);
    if (foreign.length > 0 && !asksOwnServersOnly(command, foreign, ownServers)) return true;
  }
  return readSourcePaths(toolName, args, command).some((read) =>
    isDependencyTreePath(read, workspaceRoot)
  );
}

/** The files that came from outside, as a chat knows them (`TaintedSources`). */
export interface OutsideFiles {
  /** Whether a call that read `paths` and returned `content` showed one of them. */
  shownBy(paths: readonly string[], content: string, workspaceRoot?: string): boolean;
}

/**
 * True when all the foreign text a call returned is the repository's own
 * history. A line that also shows a fetched ref's transfer, a dependency or a
 * file that came from outside (`outside`) is not; the project's own files are.
 */
export function foreignTextIsGitHistory(
  toolName: string,
  argumentsJson: string,
  content: string,
  workspaceRoot?: string,
  outside?: OutsideFiles
): boolean {
  const args = parseNormalizedToolArguments(argumentsJson || "{}");
  const call = resolveGitCall(toolName, args);
  if (call) return call.domain === "log";
  const command = shellCommandOfCall(toolName, args, content);
  if (command === undefined) return false;
  const reads = readSourcePaths(toolName, args, command);
  if (reads.some((read) => isDependencyTreePath(read, workspaceRoot))) return false;
  if (outside?.shownBy(reads, content, workspaceRoot)) return false;
  const foreign = expandShellCommandSegments(command).filter(segmentCarriesForeignText);
  return (
    foreign.length > 0 &&
    foreign.every((segment) => {
      const git = gitSegment(segment);
      return git !== undefined && !GIT_FETCH_SUBCOMMANDS.has(git.subcommand);
    })
  );
}

/**
 * Files a call read — the ledger's re-entry check runs on these. A shell
 * command also counts every path operand of every segment unless
 * `operandsMayEcho` is false (the output is too short to echo a file):
 * whichever program is handed a tainted or foreign file can print or
 * transform it.
 */
export function readPathsOfCall(
  toolName: string,
  argumentsJson: string,
  content: string,
  operandsMayEcho = true
): string[] {
  const args = parseNormalizedToolArguments(argumentsJson || "{}");
  const command = shellCommandOfCall(toolName, args, content);
  const sources = readSourcePaths(toolName, args, command);
  // A program that prints nothing (cp, mv, mkdir, git add) cannot have echoed
  // the file it was handed, so its operands are not reads.
  if (command === undefined || !operandsMayEcho) return sources;
  const operands = expandShellCommandSegments(command).flatMap(shellPathOperands);
  return [...new Set([...sources, ...operands])];
}
