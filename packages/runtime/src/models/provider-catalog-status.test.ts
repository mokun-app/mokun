import { describe, expect, it } from "vitest";

import {
  NO_CATALOG_FACTS,
  backoffDelayMs,
  catalogNeedsRevalidation,
  catalogState,
  catalogStatusRow,
  catalogTtlMs,
  isAuthRejection,
  type CatalogFacts
} from "./provider-catalog-status.js";

const NOW = 1_700_000_000_000;
const TTL = 5 * 60_000;

function facts(overrides: Partial<CatalogFacts>): CatalogFacts {
  return { ...NO_CATALOG_FACTS, ...overrides };
}

describe("provider catalog status", () => {
  it("reads an auth rejection from the HTTP status alone", () => {
    expect(isAuthRejection(401)).toBe(true);
    expect(isAuthRejection(403)).toBe(true);
    expect(isAuthRejection(429)).toBe(false);
    expect(isAuthRejection(500)).toBe(false);
    expect(isAuthRejection(undefined)).toBe(false);
  });

  it("sizes the TTL by serving class", () => {
    expect(catalogTtlMs("lmstudio", "http://localhost:1234/v1")).toBe(5 * 60_000);
    expect(catalogTtlMs("lmstudio", "http://192.168.1.20:1234/v1")).toBe(5 * 60_000);
    expect(catalogTtlMs("custom:eden", "https://api.example.test/v3")).toBe(6 * 60 * 60_000);
    expect(catalogTtlMs("openai", "")).toBe(6 * 60 * 60_000);
  });

  it("doubles the backoff from 30 s and caps it at 30 min", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 40].map((n) => backoffDelayMs(n) / 1000)).toEqual([
      30, 60, 120, 240, 480, 960, 1800, 1800, 1800
    ]);
    expect(backoffDelayMs(0)).toBe(30_000);
  });

  it("derives the state from the last attempt and the catalog age", () => {
    const fresh = facts({ fetchedAt: NOW - 1_000, lastCheckedAt: NOW - 1_000, modelCount: 3 });
    expect(catalogState(NO_CATALOG_FACTS, TTL, NOW)).toBe("unchecked");
    expect(catalogState(fresh, TTL, NOW)).toBe("ok");
    expect(catalogState({ ...fresh, fetchedAt: NOW - TTL }, TTL, NOW)).toBe("stale");
    expect(catalogState({ ...fresh, lastError: "refused" }, TTL, NOW)).toBe("unreachable");
  });

  it("revalidates a missing, expired or failed catalog unless a backoff is pending", () => {
    const fresh = facts({ fetchedAt: NOW - 1_000, modelCount: 1 });
    expect(catalogNeedsRevalidation(NO_CATALOG_FACTS, TTL, NOW)).toBe(true);
    expect(catalogNeedsRevalidation(fresh, TTL, NOW)).toBe(false);
    expect(catalogNeedsRevalidation({ ...fresh, fetchedAt: NOW - TTL }, TTL, NOW)).toBe(true);
    expect(catalogNeedsRevalidation({ ...fresh, lastError: "502" }, TTL, NOW)).toBe(true);
    expect(
      catalogNeedsRevalidation({ ...fresh, lastError: "502", nextRetryAt: NOW + 1 }, TTL, NOW)
    ).toBe(false);
  });

  it("reports a pending retry only until it is due", () => {
    const failed = facts({ lastError: "502", lastCheckedAt: NOW, nextRetryAt: NOW + 30_000 });
    expect(catalogStatusRow("p", false, failed, TTL, NOW).nextRetryAt).toBe(NOW + 30_000);
    expect(catalogStatusRow("p", false, failed, TTL, NOW + 30_000).nextRetryAt).toBeNull();
  });
});
