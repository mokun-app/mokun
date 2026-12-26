/**
 * Shared unknown → message normalization for catch clauses.
 * No Node or DOM imports: the browser-only whiteboard editor uses it too.
 */

export function unknownErrorMessage(error: unknown, fallback = "Unknown error"): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  if (error == null) return fallback;
  try {
    const text = (error as { toString: () => string }).toString();
    return text.trim() && text !== "[object Object]" ? text : fallback;
  } catch {
    return fallback;
  }
}

/** `error` itself when it is an Error, else an Error carrying its text. */
export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** Best-effort Node `error.code` without `any`. */
export function unknownErrorCode(error: unknown): string | undefined {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

/** Every `cause` link of an error, outermost first (bounded: a cycle cannot loop). */
export function errorCauseChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  for (let link = error; link instanceof Error && chain.length < 5; link = link.cause) {
    chain.push(link);
  }
  return chain;
}

/** The first string `code` on an error or any of its causes (undici hides the socket error there). */
export function networkErrorCode(error: unknown): string | undefined {
  for (const link of errorCauseChain(error)) {
    const code = unknownErrorCode(link);
    if (code) return code;
  }
  return undefined;
}

const NETWORK_CAUSES: Array<[RegExp, string]> = [
  [/^(ENOTFOUND|EAI_AGAIN|EAI_NODATA)$/, "host not found, check the domain name"],
  [/^ECONNREFUSED$/, "connection refused, nothing listens at that address"],
  [/^(ECONNRESET|UND_ERR_SOCKET|EPIPE)$/, "connection reset by the server"],
  [
    /^(ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT)$/,
    "timed out"
  ],
  [/^(EHOSTUNREACH|ENETUNREACH)$/, "host unreachable"],
  [
    /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|DEPTH_ZERO|ERR_SSL/,
    "TLS certificate problem, the site's certificate is not trusted or has expired"
  ]
];

/**
 * A fetch rejection in plain words. undici reports every connect-phase failure
 * as `TypeError: fetch failed` and keeps the real reason (DNS, refused, timeout,
 * certificate) on `.cause`; `unknownErrorMessage` alone would say only the first.
 */
export function describeNetworkError(error: unknown): string {
  const base = unknownErrorMessage(error);
  const code = networkErrorCode(error);
  const named = code ? NETWORK_CAUSES.find(([pattern]) => pattern.test(code))?.[1] : undefined;
  if (named && code) {
    if (base.includes(`[${code}]`)) return base;
    return /^(fetch failed|terminated)$/i.test(base) ? `${named} [${code}]` : `${base} (${named})`;
  }
  const inner = errorCauseChain(error)
    .slice(1)
    .map((link) => unknownErrorMessage(link, ""))
    .find((message) => message && message !== base);
  if (inner) return `${base}: ${inner}${code ? ` [${code}]` : ""}`;
  return code && !base.includes(code) ? `${base} [${code}]` : base;
}

/** The path (or a parent of it) is absent: Node `ENOENT`, or `ENOTDIR` for a path below a file. */
export function isMissingPathError(error: unknown): boolean {
  const code = unknownErrorCode(error);
  return code === "ENOENT" || code === "ENOTDIR";
}

/** Best-effort stderr from Node exec errors without `any`. */
export function unknownErrorStderr(error: unknown): string {
  if (error && typeof error === "object" && "stderr" in error) {
    const stderr = (error as { stderr?: unknown }).stderr;
    if (typeof stderr === "string") return stderr;
    if (stderr instanceof Uint8Array) return new TextDecoder().decode(stderr);
  }
  return "";
}

/**
 * - `best-effort`: something did not happen (a save, a cleanup, a notify sink)
 *   and the caller carries on — always reported.
 * - `probe`: the throw IS the answer ("not JSON", "file absent", "try the next
 *   candidate") — reported only with `MOKUN_DEBUG_SUPPRESSED=1`.
 */
export type SuppressedErrorKind = "best-effort" | "probe";

const reportedSuppressions = new Set<string>();

function debugSuppressedEnabled(): boolean {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  return env?.MOKUN_DEBUG_SUPPRESSED === "1";
}

/**
 * The one way to continue past an error on purpose. `site` names the place so
 * the stderr line (runtime.log) leads back to it; each site reports once per
 * error kind (code or class) per process, so a hot loop cannot flood the log.
 * Never throws (it runs inside last-resort shutdown paths too). An empty catch
 * block is refused by `error-observability.inventory.test.ts`.
 */
export function noteSuppressedError(
  site: string,
  error: unknown,
  kind: SuppressedErrorKind = "best-effort"
): void {
  try {
    if (kind === "probe" && !debugSuppressedEnabled()) return;
    const errorKind =
      unknownErrorCode(error) ?? (error instanceof Error ? error.name : typeof error);
    const key = `${site}\u0000${errorKind}`;
    if (reportedSuppressions.has(key)) return;
    reportedSuppressions.add(key);
    console.warn(`[suppressed] ${site} (${kind}): ${unknownErrorMessage(error)}`);
  } catch {
    return;
  }
}
