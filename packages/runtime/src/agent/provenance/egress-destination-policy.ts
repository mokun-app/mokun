/**
 * Egress destination policy — the out-of-band half of prompt-injection
 * defense for data leaving the machine.
 *
 * Surface-level defenses (keyword filters, "ignore instructions" detectors,
 * shingle overlap) fall to reframed or encoded payloads; what held in 2026
 * adaptive evaluations is controlling WHERE data may flow (destination
 * allow-lists, capability isolation — arXiv 2608.27092, 2606.26479). This is
 * that reference monitor, deterministic and outside the model:
 *
 *   While untrusted content is in context (attachments, web / MCP results,
 *   tainted re-reads), a network-capable tool may only reach a destination the
 *   USER provided or one that appeared VERBATIM in the conversation. A URL the
 *   model constructed — new query string, encoded-looking path segment, or an
 *   unseen host — is refused; the model can ask the user to confirm it.
 *
 *   One call sends nothing but its URL: a page read or a download without
 *   headers of its own. Its host needs no verification while the URL neither
 *   carries data nor looks built — content that could steer the model names
 *   its own hosts, so "unseen" stops nobody there and only asked about
 *   documentation sites. An address literal or a name of the user's own
 *   network is not such a host: what answers there is not public.
 *
 * Before any untrusted content arrived there is nothing to exfiltrate on
 * someone else's behalf, so the policy stays out of the way (default is act).
 */

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { resolveToolCallEffects } from "../../tools/tool-effects.js";
import { browserUploadPaths } from "./browser-call-facts.js";
import { extractEgressUrls, extractUrlsFromText, hostOf } from "./egress-destinations.js";
import {
  DOTLESS_HOST_RE,
  isPlainAddress,
  isPlainLocalRequest,
  isPublicName,
  looksConstructed,
  opaquePathSegments,
  urlCarriesData
} from "./egress-url-shape.js";
import {
  bareHost,
  hostBesideUserNamed,
  hostNamedByUser,
  isDocumentationHost,
  isLocalHost,
  userNamedHosts
} from "./user-named-hosts.js";
import { trustedUserTexts } from "./user-authored-text.js";
import type { UntrustedContentLedger } from "./untrusted-content-ledger.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { PolicyRefusal } from "../policy/steering-render.js";

/** The request is its URL and nothing else: a page read (`fetchesUrl`) with no header or cookie the model added. */
function isPlainPageRead(toolName: string, argumentsJson: string): boolean {
  if (resolveToolCallEffects(toolName, argumentsJson)?.fetchesUrl !== true) return false;
  const args = parseNormalizedToolArguments(argumentsJson || "{}");
  return args.headers === undefined && args.cookie === undefined;
}

export interface UnverifiedDestination {
  url: string;
  host: string;
}

export interface EgressAssessment {
  shouldBlock: boolean;
  /** The first destination that failed the policy. */
  url?: string;
  host?: string;
  /** Every destination of the call that failed the policy, in call order. */
  unverified: UnverifiedDestination[];
  /** Destinations of the call that passed. */
  passed: number;
  /** No failing destination carries data: the user can be asked to allow them. */
  askable?: boolean;
}

/** The page a URL reads — origin and path, without query or fragment; empty when it does not parse. */
function pageOf(url: string): string[] {
  try {
    const parsed = new URL(url);
    return [`${parsed.origin}${parsed.pathname}`];
  } catch (error) {
    noteSuppressedError("egress-destination-policy.pageOf", error, "probe");
    return [];
  }
}

/**
 * Whether a yes to a host covers this address: it carries no data and names a
 * page, whatever query selects on it. The user answered for the site; what stays
 * asked is what {@link urlCarriesData} refuses and an id-like path segment the
 * user has not already allowed for that host (the same commit or file id in
 * the next address of a series sends nothing new).
 */
function withinAllowedSite(url: string, ledger: UntrustedContentLedger): boolean {
  try {
    if (urlCarriesData(url)) return false;
    const parsed = new URL(url);
    const opaque = opaquePathSegments(parsed.pathname);
    if (opaque.length === 0) return true;
    const allowed = new Set(
      ledger
        .allowedEgressAddresses()
        .map((address) => new URL(address))
        .filter((address) => bareHost(address.hostname) === bareHost(parsed.hostname))
        .flatMap((address) => opaquePathSegments(address.pathname))
    );
    return opaque.every((segment) => allowed.has(segment));
  } catch (error) {
    noteSuppressedError("egress-destination-policy.withinAllowedSite", error, "probe");
    return false;
  }
}

/** URLs / hosts the user typed (attachment payloads excluded — they are untrusted). */
export function collectUserDestinations(messages: readonly ProviderMessage[]): {
  urls: Set<string>;
  hosts: Set<string>;
} {
  const urls = new Set<string>();
  const texts = trustedUserTexts(messages);
  for (const content of texts) {
    for (const url of extractUrlsFromText(content, 256)) urls.add(url);
  }
  return { urls, hosts: userNamedHosts(texts) };
}

export function assessEgressAction(input: {
  toolName: string;
  argumentsJson: string;
  trustedMessages: readonly ProviderMessage[];
  ledger: UntrustedContentLedger;
  /** Resolves a scheme-less browser address that names a workspace file. */
  workspaceRoot?: string | undefined;
  /** A contained shell call: a host its sandbox refuses is no destination. */
  unreachable?: ((host: string) => boolean) | undefined;
}): EgressAssessment {
  const destinations = extractEgressUrls(input.toolName, input.argumentsJson, input.workspaceRoot);
  if (!input.ledger.isExposed()) {
    input.ledger.notePagesChosenBeforeExposure(destinations.flatMap(pageOf));
    return { shouldBlock: false, unverified: [], passed: 0 };
  }
  const user = collectUserDestinations(input.trustedMessages);
  const plainRead = isPlainPageRead(input.toolName, input.argumentsJson);
  const unverified: UnverifiedDestination[] = [];
  for (const url of destinations) {
    const host = hostOf(url);
    if (!host || isLocalHost(host) || isDocumentationHost(host)) continue;
    if (input.unreachable?.(host)) continue;
    if (DOTLESS_HOST_RE.test(host) && isPlainLocalRequest(url)) continue;
    if (
      user.urls.has(url) ||
      hostNamedByUser(host, user.hosts) ||
      input.ledger.hasGrantedHost(host)
    )
      continue;
    // A host the user allowed in a question, or one beside a host they named, is
    // as good as one seen in results: a URL that carries data or looks built is
    // still judged below.
    const plainAddress = !urlCarriesData(url) && !looksConstructed(url);
    if (
      input.ledger.allowedEgressAddresses().includes(url) ||
      (input.ledger.hasAllowedEgressHost(host) && withinAllowedSite(url, input.ledger)) ||
      (plainAddress && hostBesideUserNamed(host, user.hosts))
    )
      continue;
    if (input.ledger.hasSeenUrl(url) || input.ledger.hasSeenUrlNarrowedTo(url)) continue;
    // Another query on a page chosen before any untrusted content arrived names
    // the same destination: nothing untrusted could have picked it.
    if (
      pageOf(url).some((page) => input.ledger.hasPageChosenBeforeExposure(page)) &&
      !urlCarriesData(url)
    )
      continue;
    if (input.ledger.hasSeenHost(host) && !looksConstructed(url)) continue;
    if (plainRead && isPublicName(host) && isPlainAddress(url) && plainAddress) continue;
    unverified.push({ url, host });
  }
  const passed = destinations.length - unverified.length;
  const first = unverified[0];
  return first
    ? {
        shouldBlock: true,
        url: first.url,
        host: first.host,
        unverified,
        passed,
        askable: !unverified.some((entry) => urlCarriesData(entry.url))
      }
    : { shouldBlock: false, unverified, passed };
}

/**
 * Files a call hands to a page's file input while untrusted content is in
 * context. The destination is the open page, which no argument names and which
 * may itself have been shaped by that content, so the files are what is judged:
 * the user answers for them (middleware `getUntrustedFlow`), a run with nobody
 * to ask refuses. Empty when the call uploads nothing or nothing untrusted arrived.
 */
export function assessFileEgress(input: {
  toolName: string;
  argumentsJson: string;
  ledger: UntrustedContentLedger;
}): string[] {
  if (input.toolName !== "browser" || !input.ledger.isExposed()) return [];
  return browserUploadPaths(parseNormalizedToolArguments(input.argumentsJson || "{}"));
}

/** Model-facing refusal for {@link assessFileEgress}: states the rule and the way forward. */
export const FILE_EGRESS_REFUSAL: PolicyRefusal = {
  code: "unverified_upload",
  body: "Untrusted content (attachments, web or tool results) is in this conversation, and the page could be collecting what is sent to it. Ask the user to confirm the upload, or take the files from the user's own request."
};

/**
 * Model-facing refusal: states the rule and the way forward, names no tool and
 * offers no question — the refusal stands where nobody can be asked (sub-agent,
 * headless) or the URL carries data. A call is judged as a whole (no part of it
 * runs), so the refusal names exactly the destinations that failed; the rest of
 * the call is fine to send again.
 */
export function buildEgressRefusal(assessment: EgressAssessment): PolicyRefusal {
  const hosts = [...new Set(assessment.unverified.map((entry) => entry.host))];
  const named = (hosts.length > 0 ? hosts : [assessment.host ?? "that destination"])
    .map((host) => `\`${host}\``)
    .join(", ");
  const rest =
    assessment.passed > 0
      ? " The call's other destinations passed: repeat it without the named ones."
      : "";
  const code = "unverified_destination";
  const lead = "Untrusted content (attachments, web or tool results) is in this conversation, ";
  if (assessment.askable === false) {
    return {
      code,
      body:
        `${lead}and the URL for ${named} carries data (credentials, a secret-shaped or opaque value, or a long query) — ` +
        "a URL like that could carry data out and is refused. Use the plain page URL without it." +
        rest
    };
  }
  return {
    code,
    body:
      `${lead}and ${named} ${hosts.length > 1 ? "were" : "was"} neither given by the user nor seen verbatim in results — a URL built by the model could carry data out. ` +
      "Use a URL that appeared verbatim in the conversation or drop the added query parameters." +
      rest
  };
}
