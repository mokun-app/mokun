import { describe, expect, it } from "vitest";

import { parseModelsDevCatalog } from "./models-dev-record.js";

describe("models.dev catalog identity and normalization", () => {
  it("normalizes an api.json provider model and only accepts exact ids", () => {
    const catalog = {
      openai: {
        id: "openai",
        models: {
          "gpt-5": {
            id: "gpt-5",
            name: "GPT 5",
            family: "gpt",
            tool_call: true,
            attachment: true,
            reasoning: true,
            structured_output: true,
            temperature: false,
            modalities: { input: ["text", "image"], output: ["text"] },
            limit: { context: 400_000, input: 272_000, output: 32_000 }
          }
        }
      }
    };
    expect(parseModelsDevCatalog(catalog, "openai/gpt-5")).toMatchObject({
      canonicalId: "gpt-5",
      providerId: "openai",
      modelId: "gpt-5",
      family: "gpt",
      capabilities: {
        tool_call: true,
        attachment: true,
        reasoning: true,
        structured_output: true,
        temperature: false
      },
      modalities: { input: ["text", "image"], output: ["text"] },
      limits: { context: 400_000, input: 272_000, output: 32_000 },
      source: "models.dev"
    });
    expect(parseModelsDevCatalog(catalog, "GPT 5")).toBeUndefined();
    expect(parseModelsDevCatalog(catalog, "gpt-5")).toBeDefined();
  });

  it("inherits catalog.json base metadata and applies provider overrides", () => {
    const catalog = {
      providers: {
        relay: {
          models: {
            "claude-opus": {
              id: "claude-opus",
              base_model: "anthropic/claude-opus",
              tool_call: false,
              limit: { context: 100_000, output: 8_000 }
            }
          }
        }
      },
      models: {
        "anthropic/claude-opus": {
          id: "anthropic/claude-opus",
          name: "Claude Opus",
          family: "claude-opus",
          tool_call: true,
          reasoning: true,
          attachment: true,
          modalities: { input: ["text", "image"], output: ["text"] },
          limit: { context: 200_000, input: 180_000, output: 32_000 }
        }
      }
    };
    expect(parseModelsDevCatalog(catalog, "relay/claude-opus")).toMatchObject({
      canonicalId: "anthropic/claude-opus",
      modelId: "claude-opus",
      providerId: "relay",
      name: "Claude Opus",
      capabilities: { tool_call: false, reasoning: true, attachment: true },
      limits: { context: 100_000, input: 180_000, output: 8_000 }
    });
  });

  it("rejects an ambiguous unqualified model id", () => {
    const catalog = {
      alpha: { models: { "shared-id": { id: "shared-id", family: "a" } } },
      beta: { models: { "shared-id": { id: "shared-id", family: "b" } } }
    };
    expect(parseModelsDevCatalog(catalog, "shared-id")).toBeUndefined();
    expect(parseModelsDevCatalog(catalog, "alpha/shared-id")?.family).toBe("a");
  });

  it("prefers the provider-qualified entry over relay keys with the same lab id", () => {
    const catalog = {
      openai: { models: { "gpt-5.4": { id: "gpt-5.4", family: "canonical" } } },
      relay: { models: { "openai/gpt-5.4": { id: "openai/gpt-5.4", family: "relay" } } }
    };

    expect(parseModelsDevCatalog(catalog, "openai/gpt-5.4")?.family).toBe("canonical");
    expect(parseModelsDevCatalog(catalog, "relay/openai/gpt-5.4")?.family).toBe("relay");
  });
});
