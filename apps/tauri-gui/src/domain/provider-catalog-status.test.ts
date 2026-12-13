import { describe, expect, it } from "vitest";
import {
  providerCatalogRow,
  readProviderCatalogStatus,
  unreachableDefaultRow
} from "./provider-catalog-status.js";

const okRow = {
  provider: "lmstudio",
  isDefault: true,
  state: "ok",
  modelCount: 3,
  catalogFetchedAt: 1_700_000_000_000,
  lastCheckedAt: 1_700_000_100_000,
  lastError: null,
  nextRetryAt: null
};

describe("readProviderCatalogStatus", () => {
  it("decodes a full row", () => {
    expect(readProviderCatalogStatus([okRow])).toEqual([okRow]);
  });

  it("treats an absent or non-array field as no rows", () => {
    expect(readProviderCatalogStatus(undefined)).toEqual([]);
    expect(readProviderCatalogStatus(null)).toEqual([]);
    expect(readProviderCatalogStatus({ provider: "lmstudio" })).toEqual([]);
    expect(readProviderCatalogStatus("ok")).toEqual([]);
  });

  it("drops rows without a provider id or with an unknown state", () => {
    const rows = readProviderCatalogStatus([
      null,
      "row",
      [],
      { ...okRow, provider: "" },
      { ...okRow, provider: 7 },
      { ...okRow, state: "degraded" },
      { ...okRow, provider: "openai", isDefault: false }
    ]);
    expect(rows.map((row) => row.provider)).toEqual(["openai"]);
  });

  it("defaults malformed scalar fields", () => {
    const [row] = readProviderCatalogStatus([
      {
        provider: "openai",
        state: "unreachable",
        isDefault: "yes",
        modelCount: "many",
        catalogFetchedAt: "yesterday",
        lastCheckedAt: Number.NaN,
        lastError: "",
        nextRetryAt: {}
      }
    ]);
    expect(row).toEqual({
      provider: "openai",
      isDefault: false,
      state: "unreachable",
      modelCount: 0,
      catalogFetchedAt: null,
      lastCheckedAt: null,
      lastError: null,
      nextRetryAt: null
    });
  });
});

describe("row selectors", () => {
  const rows = readProviderCatalogStatus([
    { ...okRow, state: "unreachable", lastError: "connect ECONNREFUSED 127.0.0.1:1234" },
    { ...okRow, provider: "openai", isDefault: false, state: "unreachable" }
  ]);

  it("picks the default provider's row only when it is unreachable", () => {
    expect(unreachableDefaultRow(rows)?.provider).toBe("lmstudio");
    expect(unreachableDefaultRow([{ ...rows[0]!, state: "stale" }, rows[1]!])).toBeNull();
    expect(unreachableDefaultRow([rows[1]!])).toBeNull();
    expect(unreachableDefaultRow([])).toBeNull();
  });

  it("finds a row by provider id", () => {
    expect(providerCatalogRow(rows, "openai")?.isDefault).toBe(false);
    expect(providerCatalogRow(rows, "custom:eden")).toBeUndefined();
  });
});
