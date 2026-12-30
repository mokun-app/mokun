/**
 * The hosts a command line spells out as whole http(s) URLs and the closed
 * sandbox refuses: what the question about that command can open with it. A
 * host built at run time (`https://$HOST/`), one inside a script or a flag's
 * text is not seen; there the sandbox's denial names it.
 */

import { isBlanketSafeCommandBase } from "../tools/shell/shell-read-only.js";
import {
  expandShellCommandSegments,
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
