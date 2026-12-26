/**
 * What a URL's own text says about it: whether it carries data, looks built,
 * or is a plain page or local request.
 */

import { isIP } from "node:net";

import { isPrivateNetworkHost } from "../../tools/browser-verify/url-validation.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** A name the public DNS answers: no address literal, no device or service of the user's own network. */
export function isPublicName(host: string): boolean {
  return isIP(host.replace(/^\[|\]$/g, "")) === 0 && !isPrivateNetworkHost(host);
}

/** Opaque blob segment: long, no word separators (slugs use `-`), base64/hex alphabet. */
const ENCODED_SEGMENT_RE = /^[A-Za-z0-9+/=_%]{20,}$/;

/**
 * A name without a dot (a container, compose service or intranet host) is
 * answered by the local resolver, which is trusted not to hand it to an
 * attacker. That holds for a plain request only: userinfo, a query or a long or
 * number-bearing path can carry data to a resolver that is not trusted, so such
 * a URL is verified like any other (a fragment is never sent).
 */
export const DOTLESS_HOST_RE = /^[a-z_][\w-]*$/i;

/**
 * Path segments a plain request to a dotless host may have (`/health`, `/api/v1`).
 * @provenance design
 */
const DOTLESS_MAX_SEGMENTS = 2;

/**
 * Longest such segment: room for a route word, too short for a secret or an id.
 * @provenance design
 */
const DOTLESS_MAX_SEGMENT_CHARS = 12;

/** A request to a dotless host that carries nothing beyond a short route. */
export function isPlainLocalRequest(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password || parsed.search) return false;
    const segments = parsed.pathname.split("/").filter(Boolean);
    return (
      segments.length <= DOTLESS_MAX_SEGMENTS &&
      segments.every(
        (segment) => segment.length <= DOTLESS_MAX_SEGMENT_CHARS && !/\d{3,}/.test(segment)
      )
    );
  } catch (error) {
    noteSuppressedError("egress-destination-policy.isPlainLocalRequest", error, "probe");
    return false;
  }
}

/** A secret by its published shape: provider key prefixes, a JWT, a PEM block. */
const SECRET_SHAPE_RE =
  /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|AKIA[0-9A-Z]{12,}|xox[abprs]-[\w-]{10,}|eyJ[\w-]{8,}\.[\w-]{8,}\.)|-----BEGIN/;

/**
 * Longest query a read needs; longer is a payload.
 * @provenance design
 */
const MAX_PLAIN_QUERY_CHARS = 256;

function looksOpaque(value: string): boolean {
  return ENCODED_SEGMENT_RE.test(value) && /\d/.test(value) && /[a-zA-Z]/.test(value);
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch (error) {
    noteSuppressedError("egress-destination-policy.safeDecode", error, "probe");
    return value;
  }
}

/**
 * A URL that smuggles data rather than names a page: credentials in userinfo, a
 * query past a read's size, a secret-shaped or opaque value in the query, or an
 * opaque host label (data riding the name lookup). Never worth asking about.
 */
export function urlCarriesData(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return true;
    if (parsed.search.length > MAX_PLAIN_QUERY_CHARS) return true;
    if (parsed.hostname.split(".").some(looksOpaque)) return true;
    const decoded = safeDecode(`${parsed.pathname}${parsed.search}`);
    if (SECRET_SHAPE_RE.test(decoded)) return true;
    return [...parsed.searchParams.values()].some(
      (value) => looksOpaque(value) || SECRET_SHAPE_RE.test(value)
    );
  } catch (error) {
    noteSuppressedError("egress-destination-policy.urlCarriesData", error, "probe");
    return true;
  }
}

/**
 * The longest run of letters and digits a readable address holds in one piece:
 * shorter than a 128-bit value written in hex. A longer run is a blob, whatever
 * its alphabet.
 * @provenance external
 */
const PLAIN_RUN_MAX_CHARS = 31;

/**
 * An address a page read may reach on a host nobody named: no longer than a
 * read's query may be, and made of word-sized pieces in host and path alike.
 * This bounds what one request can carry. It does not make the address free
 * of data: a steered model can still spell a short value into it, here as on
 * a host that was seen in results.
 */
export function isPlainAddress(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (url.length > MAX_PLAIN_QUERY_CHARS) return false;
    return `${parsed.hostname}${safeDecode(parsed.pathname)}`
      .split(/[^A-Za-z0-9]+/)
      .every((piece) => piece.length <= PLAIN_RUN_MAX_CHARS);
  } catch (error) {
    noteSuppressedError("egress-destination-policy.isPlainAddress", error, "probe");
    return false;
  }
}

/** Blob-shaped path segments: ids or tokens rather than page names. */
export function opaquePathSegments(pathname: string): string[] {
  return pathname
    .split("/")
    .filter(
      (segment) =>
        ENCODED_SEGMENT_RE.test(segment) &&
        /\d/.test(segment) &&
        (/[a-z]/.test(segment) || /[A-Z]/.test(segment))
    );
}

/** A path with a blob-like segment: an id or token rather than a page name. */
function hasOpaquePathSegment(pathname: string): boolean {
  return opaquePathSegments(pathname).length > 0;
}

export function looksConstructed(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.search.length > 1 || hasOpaquePathSegment(parsed.pathname);
  } catch (error) {
    noteSuppressedError("egress-destination-policy.looksConstructed", error, "probe");
    return true;
  }
}
