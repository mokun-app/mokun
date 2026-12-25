/**
 * Shell commands that only look at state held elsewhere: an HTTP GET, a
 * container or cluster status query, a plain wait.
 *
 * A probe talks to the network or a daemon, so it is NOT read-only for the
 * permission, provenance and checkpoint planes — `isProvablyReadOnlyShellCommand`
 * stays their owner and a probe asks, is traced and is scanned like any other
 * command. The one thing this verdict decides is repetition: a probe run again
 * is a poll, judged by whether its result changed (`toolCallObservesLiveState`).
 *
 * Allow-list, fail closed: an option or verb this module does not name is not
 * a probe, because the cost of a wrong verdict is a state-changing request
 * that runs twice.
 */

import {
  commandContainsNestedShellExecution,
  splitShellCommandSegments
} from "../../sandbox/shell/shell-command-segments.js";
import { parseShellInvocation, redirectsToFile, segmentIsInspectOnly } from "./shell-read-only.js";

type ValueCheck = (value: string) => boolean;

const anyValue: ValueCheck = () => true;
const isNumber: ValueCheck = (value) => /^\d+(?:\.\d+)?$/.test(value);
/** `@file` makes curl read the value from a file. */
const notFromFile: ValueCheck = (value) => !value.startsWith("@");
/** A header that asks the server to treat the GET as another method is not a read. */
const plainHeader: ValueCheck = (value) => notFromFile(value) && !/^x-http-method/i.test(value);

/** curl options without a value that neither send a body nor write a file. */
const CURL_SHORT_FLAGS = "sSfLiIkvgN46";
const CURL_LONG_FLAGS = new Set([
  "silent",
  "show-error",
  "fail",
  "fail-with-body",
  "location",
  "include",
  "head",
  "insecure",
  "verbose",
  "compressed",
  "globoff",
  "no-buffer",
  "no-progress-meter",
  "ipv4",
  "ipv6",
  "http1.1",
  "http2"
]);
/** curl options with a value, and the values that keep the call a plain read. */
const CURL_VALUE_OPTIONS: Readonly<Record<string, ValueCheck>> = {
  m: isNumber,
  "max-time": isNumber,
  "connect-timeout": isNumber,
  retry: isNumber,
  "retry-delay": isNumber,
  "retry-max-time": isNumber,
  A: anyValue,
  "user-agent": anyValue,
  H: plainHeader,
  header: plainHeader,
  o: (value) => value === "/dev/null",
  output: (value) => value === "/dev/null",
  // `%output{file}` redirects the write-out text into a file.
  w: (value) => notFromFile(value) && !value.includes("%output"),
  "write-out": (value) => notFromFile(value) && !value.includes("%output"),
  // curl sends the method as written; servers match it case-sensitively.
  X: (value) => /^(?:GET|HEAD)$/.test(value),
  request: (value) => /^(?:GET|HEAD)$/.test(value)
};

/** Every option is a named read option and at least one operand (the URL) remains. */
function curlOnlyReads(args: readonly string[]): boolean {
  let urls = 0;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (!arg.startsWith("-")) {
      // A web address or a bare host: `gopher:`, `dict:`, `smtp:` and the like write raw bytes.
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(arg) && !/^https?:\/\//i.test(arg)) return false;
      urls += 1;
      continue;
    }
    if (arg.startsWith("--")) {
      const name = arg.slice(2);
      if (CURL_LONG_FLAGS.has(name)) continue;
      const check = CURL_VALUE_OPTIONS[name];
      const value = args[(i += 1)];
      if (!check || name.length < 2 || value === undefined || !check(value)) return false;
      continue;
    }
    const letters = arg.slice(1);
    if (letters === "") return false;
    for (let at = 0; at < letters.length; at += 1) {
      const letter = letters[at]!;
      if (CURL_SHORT_FLAGS.includes(letter)) continue;
      // A value option ends the cluster; its value is the rest of the word or the next one.
      const check = CURL_VALUE_OPTIONS[letter];
      const value = letters.slice(at + 1) || args[(i += 1)];
      if (!check || value === undefined || !check(value)) return false;
      break;
    }
  }
  return urls > 0;
}

const CONTAINER_CLIENTS = new Set(["docker", "podman", "nerdctl"]);
/** Verbs that list or show; none of them takes an option that writes a file. */
const CONTAINER_STATUS_VERBS = new Set([
  "ps",
  "images",
  "inspect",
  "logs",
  "port",
  "top",
  "stats",
  "version",
  "info",
  "history",
  "diff"
]);
const CONTAINER_GROUP_VERBS: Readonly<Record<string, ReadonlySet<string>>> = {
  container: new Set(["ls", "list", "ps", "inspect", "logs", "port", "top", "stats", "diff"]),
  image: new Set(["ls", "list", "inspect", "history"]),
  network: new Set(["ls", "list", "inspect"]),
  volume: new Set(["ls", "list", "inspect"]),
  context: new Set(["ls", "list", "inspect", "show"]),
  system: new Set(["df", "info"]),
  compose: new Set(["ps", "logs", "top", "images", "ls", "port", "version"])
};
/** Options between `compose` and its verb that pick the project; each takes a value. */
const COMPOSE_PROJECT_OPTIONS = new Set([
  "-f",
  "--file",
  "-p",
  "--project-name",
  "--project-directory",
  "--profile",
  "--env-file"
]);

function composeOnlyShows(args: readonly string[]): boolean {
  let i = 0;
  while (COMPOSE_PROJECT_OPTIONS.has(args[i] ?? "")) i += 2;
  return CONTAINER_GROUP_VERBS.compose!.has(args[i] ?? "");
}

function containerClientOnlyShows(args: readonly string[]): boolean {
  const [first, second] = args;
  if (first === undefined) return false;
  if (first === "compose") return composeOnlyShows(args.slice(1));
  return (
    CONTAINER_STATUS_VERBS.has(first) || CONTAINER_GROUP_VERBS[first]?.has(second ?? "") === true
  );
}

const KUBECTL_STATUS_VERBS = new Set(["get", "describe", "logs", "top", "version"]);
/** kubectl options that filter or format; one that names a server, a credential or a file is not listed. */
const KUBECTL_FLAGS = new Set([
  "-A",
  "--all-namespaces",
  "--no-headers",
  "--show-labels",
  "-w",
  "--watch",
  "-f",
  "--follow"
]);
const KUBECTL_VALUE_OPTIONS = new Set([
  "-n",
  "--namespace",
  "-o",
  "--output",
  "-l",
  "--selector",
  "-c",
  "--container",
  "--tail",
  "--since",
  "--field-selector",
  "--sort-by"
]);

function kubectlOnlyShows(args: readonly string[]): boolean {
  if (!KUBECTL_STATUS_VERBS.has(args[0] ?? "")) return false;
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i]!;
    if (!arg.startsWith("-") || KUBECTL_FLAGS.has(arg)) continue;
    const eq = arg.indexOf("=");
    if (!KUBECTL_VALUE_OPTIONS.has(eq > 0 ? arg.slice(0, eq) : arg)) return false;
    if (eq < 0) i += 1;
  }
  return true;
}

/** One segment only probes: named program, named read verb or options, nothing the shell rewrites. */
function segmentIsProbe(segment: string): boolean {
  if (redirectsToFile(segment)) return false;
  const call = parseShellInvocation(segment);
  if (!call || call.argsExpand) return false;
  if (call.name === "curl") return curlOnlyReads(call.args);
  if (call.name === "sleep") return call.args.every((arg) => /^\d+(?:\.\d+)?[smhd]?$/.test(arg));
  if (call.name === "docker-compose") return composeOnlyShows(call.args);
  if (CONTAINER_CLIENTS.has(call.name)) return containerClientOnlyShows(call.args);
  if (call.name === "kubectl") return kubectlOnlyShows(call.args);
  return false;
}

/**
 * True when every segment of the command is inspect-only or a probe: running
 * it again changes nothing, so a repeat is a poll and not a loop.
 */
export function isObserveOnlyShellCommand(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed || trimmed.includes("<<") || commandContainsNestedShellExecution(trimmed)) {
    return false;
  }
  return splitShellCommandSegments(trimmed).every(
    (segment) => segmentIsInspectOnly(segment) || segmentIsProbe(segment)
  );
}
