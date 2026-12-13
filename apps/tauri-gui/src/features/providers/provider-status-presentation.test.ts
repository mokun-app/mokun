import { describe, expect, it } from "vitest";
import type { ProviderCatalogStatusRow } from "../../domain/provider-catalog-status.js";
import {
  providerStatusLabel,
  unreachableDetail,
  unreachableTitle
} from "./provider-status-presentation.js";

const HOUR = 3_600_000;
const NOW = 1_700_000_000_000;

function row(patch: Partial<ProviderCatalogStatusRow>): ProviderCatalogStatusRow {
  return {
    provider: "lmstudio",
    isDefault: true,
    state: "ok",
    modelCount: 2,
    catalogFetchedAt: NOW - 2 * HOUR,
    lastCheckedAt: NOW,
    lastError: null,
    nextRetryAt: null,
    ...patch
  };
}

describe("providerStatusLabel", () => {
  it("names each state", () => {
    expect(providerStatusLabel(row({ state: "ok" }), NOW, "en")).toBe("Reachable");
    expect(
      providerStatusLabel(row({ state: "unchecked", catalogFetchedAt: null }), NOW, "en")
    ).toBe("Not checked");
  });

  it("says how old a stale list is", () => {
    expect(providerStatusLabel(row({ state: "stale" }), NOW, "en")).toBe(
      "Out of date · updated 2 hr. ago"
    );
  });

  it("adds the age of the shown list when unreachable with a cached catalog", () => {
    expect(providerStatusLabel(row({ state: "unreachable" }), NOW, "en")).toBe(
      "Unreachable · list from 2 hr. ago"
    );
    expect(
      providerStatusLabel(row({ state: "unreachable", catalogFetchedAt: null }), NOW, "en")
    ).toBe("Unreachable");
  });
});

describe("unreachable copy", () => {
  it("leads with the provider and appends the runtime's error", () => {
    expect(unreachableTitle("LM Studio")).toBe("Default provider LM Studio is unreachable");
    expect(unreachableDetail(row({ lastError: "connection refused" }), "LM Studio")).toBe(
      "Default provider LM Studio is unreachable: connection refused"
    );
    expect(unreachableDetail(row({ lastError: null }), "LM Studio")).toBe(
      "Default provider LM Studio is unreachable"
    );
  });
});
