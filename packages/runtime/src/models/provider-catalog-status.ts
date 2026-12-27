/**
 * What `ModelDiscoveryService` decides about one provider's model catalog from
 * facts alone: how long it stays fresh, when an automatic retry may run, and
 * the status row clients render. Pure; the service owns the state and the I/O.
 */

import { isLocalServingProviderUrl, isSelfHostedProviderUrl } from "./provider-url-utils.js";

/** `notSetUp`: a custom server slot without a base URL; nothing is asked. */
export type ProviderCatalogState = "ok" | "stale" | "unreachable" | "unchecked" | "notSetUp";

/** One provider's row in the state snapshot (`providerCatalogStatus`). */
export interface ProviderCatalogStatusRow {
  /** Provider wire id, the same ids `listProviders` uses. */
  provider: string;
  /** True for the settings (default) provider; exactly one row has it. */
  isDefault: boolean;
  state: ProviderCatalogState;
  /** Models in the cached catalog (0 when none). */
  modelCount: number;
  /** Epoch ms of the last successful live listing; null if never. */
  catalogFetchedAt: number | null;
  /** Epoch ms of the last attempt, success or failure; null if never. */
  lastCheckedAt: number | null;
  /**
   * Short message of the last failed attempt; null after a success. Transport
   * text here; the snapshot words it (`provider/provider-catalog-failure.ts`).
   */
  lastError: string | null;
  /** HTTP status of that failure, when it had one. */
  errorStatus?: number;
  /** Epoch ms before which no automatic retry runs; null when none is pending. */
  nextRetryAt: number | null;
}

/** What the state and the revalidation decision are derived from. */
export interface CatalogFacts {
  modelCount: number;
  fetchedAt: number | null;
  lastCheckedAt: number | null;
  lastError: string | null;
  nextRetryAt: number | null;
  errorStatus?: number | undefined;
  /** The provider has no base URL to ask. */
  unaddressed?: boolean;
}

export const NO_CATALOG_FACTS: CatalogFacts = {
  modelCount: 0,
  fetchedAt: null,
  lastCheckedAt: null,
  lastError: null,
  nextRetryAt: null
};

/**
 * A local server's models change while the app runs (load, unload, pull).
 * @provenance design
 */
const LOCAL_CATALOG_TTL_MS = 5 * 60_000;
/**
 * A hosted catalog moves on release cadence, and its listing can be megabytes.
 * @provenance design
 */
const HOSTED_CATALOG_TTL_MS = 6 * 60 * 60_000;
/**
 * Wait after the first failed catalog refresh; it doubles with each further failure.
 * @provenance design
 */
const BACKOFF_BASE_MS = 30_000;
/**
 * Longest wait between catalog refresh retries.
 * @provenance cap
 */
const BACKOFF_CAP_MS = 30 * 60_000;

/** The endpoint answered and turned the credential away: structural on the HTTP status, never on the message. */
export function isAuthRejection(status: number | undefined): boolean {
  return status === 401 || status === 403;
}

export function catalogTtlMs(provider: string, baseUrl: string): number {
  return isLocalServingProviderUrl(baseUrl, provider)
    ? LOCAL_CATALOG_TTL_MS
    : HOSTED_CATALOG_TTL_MS;
}

/** Wait after the `failures`-th consecutive failure before an automatic retry. */
export function backoffDelayMs(failures: number): number {
  const doublings = Math.max(0, failures - 1);
  return Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.min(doublings, 16));
}

export function catalogState(
  facts: CatalogFacts,
  ttlMs: number,
  now: number
): ProviderCatalogState {
  if (facts.unaddressed) return "notSetUp";
  if (facts.lastError !== null) return "unreachable";
  if (facts.fetchedAt === null) return "unchecked";
  return now - facts.fetchedAt < ttlMs ? "ok" : "stale";
}

export function inBackoff(facts: CatalogFacts, now: number): boolean {
  return facts.nextRetryAt !== null && facts.nextRetryAt > now;
}

/** Missing, past its TTL, or the last attempt failed — and not waiting out a backoff. */
export function catalogNeedsRevalidation(facts: CatalogFacts, ttlMs: number, now: number): boolean {
  return !inBackoff(facts, now) && catalogState(facts, ttlMs, now) !== "ok";
}

export function catalogStatusRow(
  provider: string,
  isDefault: boolean,
  facts: CatalogFacts,
  ttlMs: number,
  now: number
): ProviderCatalogStatusRow {
  return {
    provider,
    isDefault,
    state: catalogState(facts, ttlMs, now),
    modelCount: facts.modelCount,
    catalogFetchedAt: facts.fetchedAt,
    lastCheckedAt: facts.lastCheckedAt,
    lastError: facts.unaddressed ? null : facts.lastError,
    ...(facts.errorStatus !== undefined ? { errorStatus: facts.errorStatus } : {}),
    nextRetryAt: inBackoff(facts, now) ? facts.nextRetryAt : null
  };
}

/** `explicit` is a user or settings action and ignores backoff; `automatic` honors it. */
export type CatalogTrigger = "automatic" | "explicit";

/**
 * Least time between two re-lists of one self-hosted provider that a client
 * view's opening asks for; reopening the Providers page or the model picker
 * faster than this reuses the last answer.
 * @provenance design
 */
const OPEN_RELIST_INTERVAL_MS = 30_000;

/** Which refresh the opening of a client view asks for; null asks for none. */
export function openViewTrigger(view: {
  entry: { lastError: string | null; fetchedAt: number | null } | undefined;
  /** When an opening last asked this provider again. */
  askedAt: number | undefined;
  now: number;
  automatic: boolean;
  endpoint: () => string;
  due: () => boolean;
}): CatalogTrigger | null {
  const { entry, askedAt, now, automatic } = view;
  const down = entry === undefined || entry.lastError !== null || entry.fetchedAt === null;
  if (
    down &&
    isSelfHostedProviderUrl(view.endpoint()) &&
    (askedAt === undefined || now - askedAt >= OPEN_RELIST_INTERVAL_MS)
  ) {
    return "explicit";
  }
  return automatic && view.due() ? "automatic" : null;
}
