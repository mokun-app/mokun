import { afterEach, describe, expect, it } from "vitest";

import {
  declaredModelOverride,
  declaredOverrideKey,
  modelIdentityRefTarget,
  modelIdentityTargets,
  modelWireFamilyId,
  resetModelIdentityRefs,
  setDeclaredModelOverrides,
  setDeclaredModelRefs,
  setModelIdentityRefs
} from "./model-identity.js";
import { primeModelsDevModel, resetModelsDevCatalogCache } from "./models-dev-catalog.js";
import {
  recordObservedServedModel,
  resetServingModelDescriptors
} from "./serving-model-registry.js";

const AZURE = "https://res.openai.azure.com/openai/v1";

afterEach(() => {
  resetModelsDevCatalogCache();
  resetModelIdentityRefs();
  resetServingModelDescriptors();
});

describe("model identity", () => {
  it("prefers the selection file's ref over a provider's declaration", () => {
    setDeclaredModelRefs("azure", { "my-coder": "gpt-5.4" });
    expect(modelIdentityRefTarget("my-coder")).toBe("gpt-5.4");
    setModelIdentityRefs({ "my-coder": "gpt-5.6" });
    expect(modelIdentityRefTarget("my-coder")).toBe("gpt-5.6");
    setDeclaredModelRefs("azure", {});
    setModelIdentityRefs(undefined);
    expect(modelIdentityRefTarget("my-coder")).toBeUndefined();
  });

  it("lists the declared ref, then the reported model with and without its date", () => {
    recordObservedServedModel(AZURE, "my-coder", "gpt-5.4-2026-03-05");
    expect(modelIdentityTargets("my-coder", AZURE)).toEqual(["gpt-5.4-2026-03-05", "gpt-5.4"]);
    setDeclaredModelRefs("azure", { "my-coder": "gpt-5.6" });
    expect(modelIdentityTargets("my-coder", AZURE)).toEqual([
      "gpt-5.6",
      "gpt-5.4-2026-03-05",
      "gpt-5.4"
    ]);
    expect(modelIdentityTargets("my-coder")).toEqual(["gpt-5.6"]);
  });

  it("offers the requested id without its snapshot date as the last target", () => {
    expect(modelIdentityTargets("gpt-5-2025-08-07")).toEqual(["gpt-5"]);
    expect(modelIdentityTargets("gpt-5")).toEqual([]);
    recordObservedServedModel(AZURE, "my-coder-2025-01-02", "gpt-5.4-2026-03-05");
    expect(modelIdentityTargets("my-coder-2025-01-02", AZURE)).toEqual([
      "gpt-5.4-2026-03-05",
      "gpt-5.4",
      "my-coder"
    ]);
  });

  it("finds a dated requested id's catalog row", async () => {
    const catalog = {
      openai: { models: { "gpt-5": { id: "gpt-5", limit: { context: 400_000 } } } }
    };
    const found = await primeModelsDevModel("gpt-5-2025-08-07", "openai", {
      url: "http://localhost/catalog.json",
      fetchImpl: async () => new Response(JSON.stringify(catalog), { status: 200 })
    });
    expect(found?.limits.context).toBe(400_000);
  });

  it("gives family wire rules the model an alias stands for, else the served id", () => {
    expect(modelWireFamilyId("my-coder", AZURE)).toBe("my-coder");
    recordObservedServedModel(AZURE, "my-coder", "gpt-5.4-2026-03-05");
    expect(modelWireFamilyId("my-coder", AZURE)).toBe("gpt-5.4");
    setDeclaredModelRefs("azure", { "my-coder": "gpt-5.6" });
    expect(modelWireFamilyId("my-coder", AZURE)).toBe("gpt-5.6");
    // A real id's report names the same model: nothing changes.
    recordObservedServedModel(AZURE, "gpt-5.4", "gpt-5.4-2026-03-05");
    expect(modelWireFamilyId("gpt-5.4", AZURE)).toBe("gpt-5.4");
  });

  it("merges declared overrides with user settings first and provider-bound entries winning", () => {
    setDeclaredModelRefs("azure", { "my-coder": "gpt-5.4" });
    setDeclaredModelOverrides("settings", {
      "my-coder": { contextTokens: 64_000 },
      [declaredOverrideKey("azure", "my-coder")]: { contextTokens: 128_000, outputTokens: 8_000 }
    });
    expect(declaredModelOverride("my-coder")).toEqual({ ref: "gpt-5.4", contextTokens: 64_000 });
    expect(declaredModelOverride("my-coder", "azure")).toEqual({
      ref: "gpt-5.4",
      contextTokens: 128_000,
      outputTokens: 8_000
    });
    setDeclaredModelOverrides("settings", { "my-coder": { ref: "gpt-5.6", contextTokens: 10 } });
    expect(declaredModelOverride("my-coder")).toEqual({ ref: "gpt-5.6" });
  });
});
