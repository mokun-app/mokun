import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { parseGeminiModelServingCatalog } from "./serving-model-discovery.js";
import {
  loadCatalogFile,
  parseCatalogFile,
  persistedModel,
  saveCatalogFile,
  type PersistedCatalog
} from "./provider-catalog-disk-cache.js";

const catalog: PersistedCatalog = {
  baseUrl: "https://api.example.test/v1",
  models: [{ id: "model-a", object: "model", created: 1, ownedBy: "example" }],
  fetchedAt: 10,
  etag: 'W/"abc"',
  lastCheckedAt: 20,
  lastError: "503 unavailable"
};

describe("provider catalog disk cache", () => {
  it("round-trips catalogs through an atomic write", () => {
    const file = path.join(makeTempDirSync("mokun-catalog-cache-"), "nested", "catalog.json");
    saveCatalogFile(file, new Map([["custom:eden", catalog]]));

    expect(loadCatalogFile(file)).toEqual(new Map([["custom:eden", catalog]]));
    expect(JSON.parse(readFileSync(file, "utf8")).schemaVersion).toBe(1);
  });

  it("drops malformed entries and rows but keeps the valid ones", () => {
    const parsed = parseCatalogFile({
      schemaVersion: 1,
      providers: {
        good: { baseUrl: "https://a.test/v1", models: [{ id: "m" }, { id: 5 }, null, { id: "" }] },
        noModels: { baseUrl: "https://b.test/v1" },
        noUrl: { models: [] },
        junk: 7
      }
    });

    expect([...parsed.keys()]).toEqual(["good"]);
    expect(parsed.get("good")).toMatchObject({
      models: [{ id: "m" }],
      fetchedAt: null,
      lastCheckedAt: null,
      lastError: null
    });
  });

  it("reads a missing, empty or corrupt file as an empty cache", () => {
    const dir = makeTempDirSync("mokun-catalog-cache-");
    expect(loadCatalogFile(path.join(dir, "absent.json")).size).toBe(0);
    const corrupt = path.join(dir, "corrupt.json");
    writeFileSync(corrupt, "{ nope");
    expect(loadCatalogFile(corrupt).size).toBe(0);
  });

  it("cuts a listing row to the declared model fields", () => {
    expect(
      persistedModel({ id: "m", description: "long", owned_by: "x" } as unknown as never)
    ).toEqual({ id: "m" });
  });

  describe("serving descriptor", () => {
    const serving = parseGeminiModelServingCatalog(
      {
        models: [
          {
            name: "models/gem-a",
            displayName: "Gem A",
            inputTokenLimit: 1_048_576,
            thinking: true
          }
        ]
      },
      "gem-a"
    )!;

    it("round-trips on its row", () => {
      const file = path.join(makeTempDirSync("mokun-catalog-cache-"), "catalog.json");
      saveCatalogFile(
        file,
        new Map([["gemini", { ...catalog, models: [persistedModel({ id: "gem-a", serving })] }]])
      );

      expect(loadCatalogFile(file).get("gemini")?.models).toEqual([{ id: "gem-a", serving }]);
    });

    it("drops an unreadable descriptor but keeps its row", () => {
      const broken = [
        "text",
        { ...serving, source: "unknown-vendor" },
        { ...serving, contextTokens: { ...serving.contextTokens, value: "big" } },
        { ...serving, fingerprint: { ...serving.fingerprint, version: 2 } },
        { ...serving, capabilities: { vision: serving.capabilities.vision } },
        { ...serving, requestedModelId: " " }
      ];
      const parsed = parseCatalogFile({
        schemaVersion: 1,
        providers: {
          gemini: {
            baseUrl: "https://a.test/v1",
            models: broken.map((value) => ({ id: "gem-a", serving: value }))
          }
        }
      });

      expect(parsed.get("gemini")?.models).toEqual(broken.map(() => ({ id: "gem-a" })));
    });
  });
});
