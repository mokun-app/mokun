import { classifyResolvedHostname, type ResolveHost } from "../mcp/mcp-url-guard.js";

/**
 * Outbound GET for addresses a user or a remote page chose (a design source's
 * website, a docs source's base URL): every address — the first and each
 * redirect hop — passes a caller-supplied guard before it is fetched, and the
 * body is cut off while it is read, never after it is downloaded. The address
 * class of a host has one owner, `classifyResolvedHostname`.
 */

/** Why an address was not admitted: not an https address we take, or a host in non-public space. */
export type AdmissionVerdict = "invalid" | "refused";

/**
 * https on the default port without credentials, to a host that RESOLVES to
 * public space only: loopback, private, link-local and cloud-metadata
 * addresses are refused whatever the name says. Best effort — the connect
 * resolves again.
 */
export function createPublicHttpsAdmission(
  resolveHost?: ResolveHost
): (url: URL) => Promise<AdmissionVerdict | null> {
  return async (url) => {
    if (url.protocol !== "https:" || url.username || url.password || url.port) return "invalid";
    const hostClass = await classifyResolvedHostname(url.hostname, resolveHost);
    return hostClass === "public" ? null : "refused";
  };
}

export interface CappedResponse {
  /** Address after redirects. */
  url: URL;
  status: number;
  contentType: string;
  headers: Headers;
  body: Buffer;
}

/** The server answered a status that is neither a redirect nor a success. */
export class CappedHttpError extends Error {
  constructor(
    readonly status: number,
    host: string
  ) {
    super(`HTTP ${status} for ${host}`);
    this.name = "CappedHttpError";
  }
}

/** @provenance cap — redirect hops followed before giving up. */
const MAX_HOPS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/** Reads the body up to `maxBytes`; returns null (and cancels the stream) once it would exceed it. */
export async function readCapped(response: Response, maxBytes: number): Promise<Buffer | null> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = response.body?.getReader();
  while (reader) {
    const { done, value } = (await reader.read()) as
      | { done: true; value?: undefined }
      | { done: false; value: Uint8Array };
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export interface GuardedFetchOptions<Refusal> {
  /** `null` admits the address; anything else is the refusal `refusalError` wraps. */
  guard: { admit(url: URL): Promise<Refusal | null> };
  /** The error thrown for a refused address. */
  refusalError: (refusal: Refusal) => Error;
  maxBytes: number;
  timeoutMs: number;
  userAgent: string;
  accept?: string;
  /** Extra request headers (a conditional `if-none-match`). */
  headers?: Record<string, string>;
  /** Statuses returned as they are, with an empty body (a `304`), instead of an error. */
  passStatuses?: readonly number[];
}

/**
 * GET `url` without cookies, following up to five redirects by hand so every
 * hop passes the guard. Resolves `null` when the body passes `maxBytes`;
 * throws `refusalError` for a refused hop, a `CappedHttpError` for an HTTP
 * error status and an `Error` for anything else (timeout, no route).
 */
export async function fetchCappedGuarded<Refusal>(
  url: URL,
  options: GuardedFetchOptions<Refusal>
): Promise<CappedResponse | null> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  let current = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const refusal = await options.guard.admit(current);
    if (refusal) throw options.refusalError(refusal);
    const response = await fetch(current, {
      redirect: "manual",
      signal,
      headers: {
        ...options.headers,
        "user-agent": options.userAgent,
        accept: options.accept ?? "*/*"
      }
    });
    const location = response.headers.get("location");
    if (REDIRECTS.has(response.status) && location) {
      await response.body?.cancel();
      current = new URL(location, current);
      continue;
    }
    const contentType = (response.headers.get("content-type") ?? "")
      .split(";")[0]!
      .trim()
      .toLowerCase();
    if (options.passStatuses?.includes(response.status)) {
      await response.body?.cancel();
      return {
        url: current,
        status: response.status,
        contentType,
        headers: response.headers,
        body: Buffer.alloc(0)
      };
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new CappedHttpError(response.status, current.host);
    }
    const body = await readCapped(response, options.maxBytes);
    if (!body) return null;
    return { url: current, status: response.status, contentType, headers: response.headers, body };
  }
  throw new Error("too many redirects");
}
