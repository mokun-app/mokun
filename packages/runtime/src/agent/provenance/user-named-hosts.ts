/**
 * Hosts the user named in their own words, and the comparison that decides
 * whether a destination is one of them. Structural only: URL hosts and bare
 * dotted names, compared on the exact host without `www.`. A subdomain does not
 * inherit trust: `forms.example.com` can take data that `example.com` never would,
 * and a host outside the user's words reaches the permission dialog instead.
 * A host under the same registrable domain only counts as seen (`hostBesideUserNamed`).
 */

import { registrableDomainOf } from "../../utils/public-suffix.js";
import { extractUrlsAndDomains } from "./tool-result-provenance.js";

const BARE_HOST_RE = /(?<![\w@.-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}(?![\w-])/gi;

export function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/** Every host a set of user texts names: in a URL or as a bare dotted name. */
export function userNamedHosts(texts: readonly string[]): Set<string> {
  const hosts = new Set<string>();
  for (const text of texts) {
    for (const host of extractUrlsAndDomains(text).domains) hosts.add(bareHost(host));
    for (const match of text.matchAll(BARE_HOST_RE)) hosts.add(bareHost(match[0]));
  }
  return hosts;
}

/** `text` without the URLs of hosts the user named: those are the user's words. */
export function withoutUserNamedUrls(text: string, named: ReadonlySet<string>): string {
  if (named.size === 0) return text;
  let out = text;
  for (const url of extractUrlsAndDomains(text).urls) {
    if (hostNamedByUser(hostOfUrl(url), named)) out = out.split(url).join(" ");
  }
  return out;
}

function hostOfUrl(url: string): string {
  return URL.canParse(url) ? new URL(url).hostname : "";
}

const LABEL_CHAR_RE = /[\p{L}\p{N}_-]/u;

/**
 * True when `text` names `domain` or one of its subdomains: the match starts at a
 * label boundary and does not run on into another label, so `evil-example.com`
 * and `example.com.evil.org` do not name `example.com`. A sentence-final dot does not run on.
 */
export function textNamesHost(text: string, domain: string): boolean {
  const haystack = text.toLowerCase();
  const needle = domain.toLowerCase();
  if (!needle) return false;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    const before = haystack.charAt(at - 1);
    const end = at + needle.length;
    const after = haystack.charAt(end);
    const runsOn =
      after === "." ? LABEL_CHAR_RE.test(haystack.charAt(end + 1)) : LABEL_CHAR_RE.test(after);
    if (!(at > 0 && LABEL_CHAR_RE.test(before)) && !runsOn) return true;
  }
  return false;
}

/** True when `host` is a host the user named, with or without `www.`. */
export function hostNamedByUser(host: string, named: ReadonlySet<string>): boolean {
  return named.has(bareHost(host));
}

/**
 * True when `host` shares its registrant's domain with a host the user named
 * (`www.example.org` beside `events.example.org`). The same registrant runs it,
 * so it is as good as a host seen in results: a plain address passes, one that
 * carries data or looks built is still asked. Never true across a public
 * suffix (`a.github.io` beside `b.github.io`).
 */
export function hostBesideUserNamed(host: string, named: ReadonlySet<string>): boolean {
  const domain = registrableDomainOf(bareHost(host));
  if (!domain) return false;
  for (const entry of named) if (registrableDomainOf(entry) === domain) return true;
  return false;
}

/** Loopback and the reserved `.localhost` / `.test` names: nothing outside this machine answers them. */
const LOCAL_HOST_RE =
  /^(?:localhost|127(?:\.\d{1,3}){3}|\[?::1\]?|0\.0\.0\.0|[\w-]+\.localhost|[\w-]+\.test)$/i;

/** The one rule for "this host only reaches this machine": the egress policy and the shell host question both ask it. */
export function isLocalHost(host: string): boolean {
  return LOCAL_HOST_RE.test(host);
}

/** RFC 2606 documentation names IANA itself serves: no attacker receives a request sent there. */
const DOCUMENTATION_HOST_RE = /(?:^|\.)example\.(?:com|org|net)$/i;

export function isDocumentationHost(host: string): boolean {
  return DOCUMENTATION_HOST_RE.test(host);
}
