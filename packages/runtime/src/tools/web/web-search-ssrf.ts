/**
 * SSRF guards for outbound web fetches: URL scheme/host validation, private
 * and cloud-metadata IP blocking, and a
 * redirect-following fetch wrapper that re-validates every hop.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { addressRangeOf } from "../../utils/host-address-class.js";
import { McpUrlGuardError, publicOnlyDispatcher } from "../../utils/url-guard.js";
import { isCredentialEntryName } from "../../utils/redaction.js";
import {
  describeNetworkError,
  noteSuppressedError,
  unknownErrorMessage
} from "../../utils/unknown-error.js";
import type { HopAdmission } from "../../utils/tool-call-context.js";

const NUMERIC_ENCODING_REASON =
  "Numeric IP encodings are not allowed. Use a hostname or dotted IPv4.";

/** The refusal for text that is not a URL, with the URL echoed and the missing piece named. */
export function invalidUrlReason(rawUrl: string): string {
  const shown = rawUrl.length > 120 ? `${rawUrl.slice(0, 117)}...` : rawUrl;
  return `Invalid URL "${shown}": give an absolute URL that starts with a scheme such as https://`;
}

/**
 * Validates that a URL is safe to fetch:
 * - Must use http: or https: scheme
 * - Must not resolve to a private/loopback/link-local IP range
 * - Must not be a file:// or other non-HTTP scheme
 */
export function validateFetchUrl(rawUrl: string): { ok: true } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: invalidUrlReason(rawUrl) };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: `Scheme '${parsed.protocol}' is not allowed. Use http or https.` };
  }

  // URL.hostname wraps IPv6 addresses in brackets ("[::1]") — strip them so
  // the loopback/link-local checks below see the bare address.
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");

  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    return {
      ok: false,
      reason:
        "Requests to localhost are not allowed: this fetch reaches public sites only. A local page is opened with the browser tool, not fetched."
    };
  }

  // Numeric IP encodings (http://2130706433/, http://0x7f000001/) are only
  // ever used to dodge filters — block them outright.
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(hostname) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    return { ok: false, reason: NUMERIC_ENCODING_REASON };
  }

  const ipReason = blockedIpReason(hostname);
  if (ipReason) return { ok: false, reason: ipReason };

  // Block cloud metadata endpoints by name too.
  if (hostname === "metadata.google.internal") {
    return { ok: false, reason: "Requests to cloud metadata endpoints are not allowed." };
  }

  return { ok: true };
}

/**
 * Why a bare IP address (v4 or v6) must not be fetched, or null when it is
 * fine. Also applied to DNS-resolved addresses in safeFetch to close the
 * "public hostname resolving to a private IP" (DNS rebinding) hole. The ranges
 * belong to `utils/url-guard.ts`; what is left here fails closed on text that
 * looks like an address but is not one `net.isIP` accepts.
 */
export function blockedIpReason(address: string): string | null {
  const ip = address.toLowerCase().replace(/^\[|\]$/g, "");
  const range = addressRangeOf(ip);
  if (range) return range.reason;
  if (isIP(ip.split("%")[0] ?? "") !== 0) return null;
  if (ip.includes(":")) return "Unparseable IPv6 addresses are not allowed.";
  if (/^[\d.]+$/.test(ip)) return NUMERIC_ENCODING_REASON;
  return null;
}

/** Maximum redirect hops safeFetch will follow before giving up. */
export const MAX_REDIRECT_HOPS = 5; // @provenance cap

/** A refusal of the guard itself (address, redirect, hop admission): a retry meets the same answer. */
export class FetchRefusal extends Error {}

/** True for a refusal by the guard or by the dial guard (undici wraps the latter as the `cause`). */
export function isFetchRefusal(error: unknown): boolean {
  return (
    error instanceof FetchRefusal ||
    error instanceof McpUrlGuardError ||
    (error instanceof Error && error.cause instanceof McpUrlGuardError)
  );
}

export interface SafeFetchResult {
  response: Response;
  requestedUrl: string;
  finalUrl: string;
}

/** Every address a name resolves to — one blocked answer is enough to refuse; a name that does not resolve is refused. */
async function resolveAddresses(hostname: string): Promise<string[]> {
  try {
    return (await lookup(hostname, { all: true })).map((entry) => entry.address);
  } catch (error) {
    noteSuppressedError("web-search-ssrf.lookup", error, "probe");
    throw new Error(`'${hostname}' could not be resolved: ${describeNetworkError(error)}`, {
      cause: error
    });
  }
}

/** Throws when a name resolves to (or is) a blocked address; literal addresses were judged by the caller. */
async function assertResolvesPublic(hostname: string): Promise<void> {
  if (/^[\d.]+$/.test(hostname) || hostname.includes(":")) return;
  for (const address of await resolveAddresses(hostname)) {
    const reason = blockedIpReason(address);
    if (reason) throw new FetchRefusal(`'${hostname}' resolves to a blocked address: ${reason}`);
  }
}

/**
 * Admission of a page a rendering engine (donsetch, Crawl4AI) is about to load
 * on its own connection, which neither the dial guard nor the hop loop of
 * `safeFetch` covers: the URL passes the lexical check, every address its host
 * resolves to must be public, and the running call's rule judges it like a
 * redirect hop. Returns the refusal, or undefined to run the engine. The
 * engine resolves the name again and follows redirects and subresources itself,
 * so this bounds the page it is asked for, not what that page then pulls in.
 */
export async function admitEngineUrl(
  rawUrl: string,
  admitHop: HopAdmission
): Promise<string | undefined> {
  const validation = validateFetchUrl(rawUrl);
  if (!validation.ok) return validation.reason;
  try {
    const hostname = new URL(rawUrl).hostname.replace(/^\[|\]$/g, "");
    const literal = blockedIpReason(hostname);
    if (literal) return literal;
    await assertResolvesPublic(hostname);
  } catch (error) {
    return unknownErrorMessage(error);
  }
  return admitHop(rawUrl);
}

function withoutCredentialHeaders(
  init: Omit<RequestInit, "redirect">
): Omit<RequestInit, "redirect"> {
  if (!init.headers) return init;
  const headers = new Headers(init.headers);
  for (const name of [...headers.keys()]) {
    if (isCredentialEntryName(name)) headers.delete(name);
  }
  return { ...init, headers };
}

/** Fetch options carrying undici's `dispatcher`, which the `RequestInit` typings of the Tauri build lack. */
function asFetchInit(options: object): RequestInit {
  return options;
}

/**
 * fetch() that validates every URL in the redirect chain with validateFetchUrl.
 *
 * Node's fetch follows redirects automatically, so a public URL that 302s to
 * http://169.254.169.254 or a private IP would bypass the initial validation.
 * This wrapper uses redirect: "manual" and re-validates each Location header
 * before following it. Throws on a blocked URL or when the chain exceeds
 * MAX_REDIRECT_HOPS.
 *
 * The first URL is judged by the caller's permission plane; `admitHop` judges
 * every redirect target the same way, so a rule on the first host never widens
 * to wherever it redirects. The connection itself dials only public addresses
 * (`publicOnlyDispatcher`), judged at connect time.
 */
export async function safeFetch(
  rawUrl: string,
  init: Omit<RequestInit, "redirect">,
  admitHop: HopAdmission,
  maxRedirects: number = MAX_REDIRECT_HOPS
): Promise<SafeFetchResult> {
  const requestedUrl = rawUrl;
  let currentUrl = rawUrl;
  let hopInit = init;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validation = validateFetchUrl(currentUrl);
    if (!validation.ok) {
      throw new FetchRefusal(
        hop === 0 ? validation.reason : `Redirect to '${currentUrl}' blocked: ${validation.reason}`
      );
    }

    // A public hostname can resolve to a private IP: name the offending address
    // up front (the dialer re-checks the address it actually connects to).
    const hostname = new URL(currentUrl).hostname.replace(/^\[|\]$/g, "");
    const literalReason = blockedIpReason(hostname);
    if (literalReason) {
      throw new FetchRefusal(
        hop === 0 ? literalReason : `Redirect to '${currentUrl}' blocked: ${literalReason}`
      );
    }
    await assertResolvesPublic(hostname);

    const response = await fetch(
      currentUrl,
      asFetchInit({ ...hopInit, redirect: "manual", dispatcher: publicOnlyDispatcher() })
    );

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (location) {
        await response.body?.cancel().catch((error: unknown) => {
          noteSuppressedError("web-search-ssrf.safeFetch", error, "probe");
        });
        let nextUrl: string;
        try {
          nextUrl = new URL(location, currentUrl).toString();
        } catch {
          throw new FetchRefusal(`Redirect to invalid URL '${location}' blocked.`);
        }
        const refusal = admitHop(nextUrl);
        if (refusal) {
          throw new FetchRefusal(
            `Redirect to '${nextUrl}' blocked: ${refusal} Fetch that URL directly so it is judged on its own.`
          );
        }
        // Credentials belong to the origin they were issued for: a hop to
        // another origin (or a downgrade to http) carries none of them on.
        if (new URL(nextUrl).origin !== new URL(currentUrl).origin) {
          hopInit = withoutCredentialHeaders(hopInit);
        }
        currentUrl = nextUrl;
        continue;
      }
    }

    return { response, requestedUrl, finalUrl: currentUrl };
  }
  throw new FetchRefusal(`Too many redirects (more than ${maxRedirects}).`);
}
