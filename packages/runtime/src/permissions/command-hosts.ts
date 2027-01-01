/**
 * The hosts a command line spells out as whole http(s) URLs and the closed
 * sandbox refuses: what the question about that command can open with it. A
 * host built at run time (`https://$HOST/`), one inside a script or a flag's
 * text is not seen; there the sandbox's denial names it.
 */

import { isBlanketSafeCommandBase } from "../tools/shell/shell-read-only.js";
import {
  expandShellCommandSegments,
  isPackageManagerInstallSegment,
  segmentCommandWord
} from "../sandbox/shell/shell-command-segments.js";
import { shellWords } from "../sandbox/shell/shell-words.js";
import { normalizeProxyHost } from "../sandbox/registry-proxy-grants.js";
import { isReachableUpstreamHost, isRegistryHostAllowed } from "../sandbox/registry-proxy.js";
import { isLoopbackHostname } from "../utils/loopback-host.js";
import { hostOf } from "./redirect-admission.js";

/** Hosts one question opens at most; a line with more is left to the sandbox's denials. @provenance design */
const OFFERED_HOSTS_MAX = 3;

function opensThroughProxy(host: string): boolean {
  return (
    !isLoopbackHostname(host) && !isRegistryHostAllowed(host) && isReachableUpstreamHost(host, true)
  );
}

/** Package managers that run the project's own scripts, and the operations that do. */
const SCRIPT_RUNNERS = new Set(["npm", "pnpm", "yarn", "bun"]);
const RUNS_SCRIPT = new Set(["run", "run-script", "test", "t", "start", "exec", "x"]);
const FETCH_CLIENTS = new Set(["curl", "wget"]);

/** `npm run ci` runs a script by that name; it installs nothing by itself. */
function runsProjectScript(program: string, words: readonly string[]): boolean {
  const operation = words.find((word) => !word.startsWith("-"));
  return SCRIPT_RUNNERS.has(program) && operation !== undefined && RUNS_SCRIPT.has(operation);
}

/**
 * Whether the line says that it downloads packages or code from the registries:
 * an install, a clone, a fetched URL. Any other download shows when the
 * sandbox refuses it.
 */
export function downloadsPackages(command: string): boolean {
  return expandShellCommandSegments(command).some((segment) => {
    const program = segmentCommandWord(segment);
    const words = shellWords(segment).map((word) => word.text);
    const args = words.slice(words.findIndex((word) => word.endsWith(program)) + 1);
    if (isPackageManagerInstallSegment(segment)) {
      return !args.includes("--offline") && !runsProjectScript(program, args);
    }
    if (!FETCH_CLIENTS.has(program) && !(program === "git" && args.includes("clone"))) return false;
    return args.some(
      (word) => /^https?:\/\//i.test(word) && isRegistryHostAllowed(hostOf(word) ?? "")
    );
  });
}

/** The hosts `command` names that a grant could open and `allowed` does not hold yet. */
export function offerableHosts(command: string, allowed: readonly string[]): string[] {
  const hosts = new Set<string>();
  for (const segment of expandShellCommandSegments(command)) {
    if (isBlanketSafeCommandBase(segmentCommandWord(segment))) continue;
    for (const { text } of shellWords(segment)) {
      if (!/^https?:\/\//i.test(text)) continue;
      const host = normalizeProxyHost(hostOf(text) ?? "");
      if (host && !allowed.includes(host) && opensThroughProxy(host)) hosts.add(host);
    }
  }
  return hosts.size > OFFERED_HOSTS_MAX ? [] : [...hosts];
}
