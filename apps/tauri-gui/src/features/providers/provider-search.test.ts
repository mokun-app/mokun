import { describe, expect, it } from "vitest";
import { providerSearchHits } from "./provider-search.js";

const providers = [
  { id: "anthropic", name: "Anthropic" },
  { id: "openrouter", name: "OpenRouter" },
  { id: "custom:a1", name: "Team gateway" }
];

describe("providerSearchHits", () => {
  it("lists a connected provider by name and lands on it", () => {
    expect(providerSearchHits("anthro", providers)).toEqual([
      {
        id: "providers.provider:anthropic",
        category: "providers",
        title: "Anthropic",
        subtitle: "Providers",
        target: { kind: "provider", providerId: "anthropic" }
      }
    ]);
  });

  it("needs every word, ignores case and an empty query", () => {
    expect(providerSearchHits("team GATE", providers).map((hit) => hit.title)).toEqual([
      "Team gateway"
    ]);
    expect(providerSearchHits("team nothing", providers)).toEqual([]);
    expect(providerSearchHits("  ", providers)).toEqual([]);
  });
});
