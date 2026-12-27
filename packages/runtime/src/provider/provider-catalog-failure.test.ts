import { describe, expect, it } from "vitest";

import { wordCatalogRow } from "./provider-catalog-failure.js";
import { catalogStatusRow, NO_CATALOG_FACTS } from "../models/provider-catalog-status.js";

function failedRow(lastError: string, errorStatus?: number) {
  const facts = { ...NO_CATALOG_FACTS, lastError, errorStatus };
  return wordCatalogRow(catalogStatusRow("custom:orchard", true, facts, 1_000, 0));
}

describe("a failed catalog row on the wire", () => {
  it("states a kind and a catalog sentence, not the transport text", () => {
    const row = failedRow("fetch failed");
    expect(row).toMatchObject({ state: "unreachable", errorKind: "provider_unreachable" });
    expect(row.lastError).not.toContain("fetch failed");
    expect(row.errorPhrase).toBeDefined();
  });

  it("names a refused key by the failure's status", () => {
    const row = failedRow("x-api-key header is required", 401);
    expect(row.errorKind).toBe("auth_missing");
    expect(row).not.toHaveProperty("errorStatus");
  });

  it("carries no kind without a failure", () => {
    const row = wordCatalogRow(
      catalogStatusRow("custom:orchard", true, NO_CATALOG_FACTS, 1_000, 0)
    );
    expect(row).toMatchObject({ lastError: null, errorKind: null });
  });
});
