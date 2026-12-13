import { describe, expect, it } from "vitest";
import type { ProviderCatalogStatusRow } from "../domain/provider-catalog-status.js";
import { createLocalCatalogRefreshGate } from "./local-catalog-refresh.js";

const row = (
  provider: string,
  state: ProviderCatalogStatusRow["state"]
): ProviderCatalogStatusRow => ({
  provider,
  isDefault: false,
  state,
  modelCount: 0,
  catalogFetchedAt: null,
  lastCheckedAt: null,
  lastError: null,
  nextRetryAt: null
});

describe("local catalog refresh gate", () => {
  const rows = [
    row("lmstudio", "unreachable"),
    row("ollama", "ok"),
    row("openai", "unreachable"),
    row("custom:home", "unchecked")
  ];
  const isLocal = (id: string): boolean => id === "lmstudio" || id === "ollama";

  it("asks only local or custom providers that do not read as ok", () => {
    expect(createLocalCatalogRefreshGate().due(rows, isLocal, 0)).toEqual([
      "lmstudio",
      "custom:home"
    ]);
  });

  it("asks each provider at most once per interval, so a repeated open is no loop", () => {
    const gate = createLocalCatalogRefreshGate(30_000);
    expect(gate.due(rows, isLocal, 0)).toHaveLength(2);
    expect(gate.due(rows, isLocal, 29_999)).toEqual([]);
    expect(gate.due(rows, isLocal, 30_000)).toHaveLength(2);
  });
});
