/**
 * How a `browser` host or folder rule meets the pages a call lands on, and which engine (the pane's
 * Chromium or the user's own Chrome) an allow rule was granted for. Split out of `permission-rules.ts`.
 */

import { domainToASCII } from "node:url";
import { classifyHostname } from "../utils/host-address-class.js";
import { isFileUrlInsideDir } from "../tools/browser-pane/browser-pane-local-files.js";
import { isLocalDevHost } from "../tools/browser-pane/browser-pane-url.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type {
  ParsedPermissionRule,
  PermissionCallFacts,
  PermissionRuleDecision
} from "./permission-rules.js";

/**
 * One spelling per DNS name, for rule and URL alike: lowercase, a single
 * trailing root dot dropped (`example.com.` is `example.com`), Unicode
 * labels as punycode (WHATWG URL already does this for the URL side).
 */
export function canonicalHost(host: string): string {
  const lowered = host.trim().toLowerCase().replace(/\.$/, "");
  return domainToASCII(lowered) || lowered;
}

/** The host and effective port a URL addresses. */
function endpointOf(url: string): { host: string; port: string } | undefined {
  try {
    const parsed = new URL(url);
    const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    return { host: canonicalHost(parsed.hostname), port };
  } catch (error) {
    noteSuppressedError("browser-rule-match.endpointOf", error, "probe");
    return undefined;
  }
}

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/iu;

/** A host that is this machine: a rule for it names the service by port, since every local service shares the name. */
export function isLoopbackHost(host: string): boolean {
  return host === "0.0.0.0" || classifyHostname(host) === "loopback";
}

/**
 * A host rule covers a call when it covers every page the call lands on. An
 * allow rule reaches page content (typing, keys, scripts) only as
 * `browser(control:host)` — or on a local dev host, the user's own machine;
 * deny / ask rules match every action on their host.
 */
export function domainRuleMatches(
  decision: PermissionRuleDecision,
  pattern: { host: string; port?: string; control?: true; engine?: "chrome" },
  facts: PermissionCallFacts
): boolean {
  const urls = facts.urls ?? (facts.url !== undefined ? [facts.url] : []);
  if (urls.length === 0) return false;
  // A deny / ask rule fires on ANY page of the call, an unreadable address
  // included; an allow rule needs every page covered.
  const restrictive = decision !== "allow";
  const covers = (url: string): boolean => {
    const endpoint =
      endpointOf(url) ?? (HAS_SCHEME.test(url) ? undefined : endpointOf(`https://${url}`));
    if (endpoint === undefined) return restrictive;
    const { host, port } = endpoint;
    if (!(host === pattern.host || host.endsWith(`.${pattern.host}`))) return false;
    if (pattern.port !== undefined && pattern.port !== port) return false;
    // Every local service answers to the same name: only an allow rule that names the port is theirs.
    if (decision === "allow" && isLoopbackHost(host) && pattern.port === undefined) return false;
    if (decision !== "allow" || !facts.textEntry || pattern.control) return true;
    // A local dev host is the user's own machine for the pane; in their Chrome it is one more site.
    return facts.engine !== "chrome" && isLocalDevHost(host);
  };
  return restrictive ? urls.some(covers) : urls.every(covers);
}

/**
 * A folder rule covers a call when every page it lands on is a local file
 * inside the folder (it also covers acting on them: the files are the user's
 * own). A deny / ask rule fires on any page of the call inside it.
 */
export function fileRuleMatches(
  decision: PermissionRuleDecision,
  dir: string,
  facts: PermissionCallFacts
): boolean {
  const urls = facts.urls ?? (facts.url !== undefined ? [facts.url] : []);
  if (urls.length === 0) return false;
  const covers = (url: string): boolean => isFileUrlInsideDir(url, dir);
  return decision === "allow" ? urls.every(covers) : urls.some(covers);
}

/** An allow rule covers only the engine it was granted for: a pane rule never the user's Chrome (blanket and folder rules included), a Chrome rule never the pane. */
export function browserEngineMismatch(
  rule: ParsedPermissionRule,
  facts: PermissionCallFacts
): boolean {
  if (facts.toolName !== "browser") return false;
  const ruleEngine = rule.pattern?.kind === "domain" ? rule.pattern.engine : undefined;
  return ruleEngine !== facts.engine;
}
