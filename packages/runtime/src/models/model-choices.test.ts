import { describe, expect, it } from "vitest";
import { buildModelChoices } from "./model-choices.js";

const label = (provider: string) =>
  provider === "custom:a" ? "Studio box" : provider.toUpperCase();

describe("buildModelChoices", () => {
  it("groups by first-appearing provider and keeps the checked order inside it", () => {
    const choices = buildModelChoices({
      enabled: [
        { provider: "b", model: "b1" },
        { provider: "custom:a", model: "a1" },
        { provider: "b", model: "b2" }
      ],
      seed: { provider: "z", model: "z1" },
      unavailable: [],
      providerLabel: label
    });
    expect(choices).toEqual([
      { provider: "b", providerLabel: "B", model: "b1" },
      { provider: "b", providerLabel: "B", model: "b2" },
      { provider: "custom:a", providerLabel: "Studio box", model: "a1" }
    ]);
  });

  it("marks every model of a provider whose credential does not work, and keeps it listed", () => {
    const choices = buildModelChoices({
      enabled: [
        { provider: "b", model: "b1" },
        { provider: "custom:a", model: "a1" }
      ],
      seed: null,
      unavailable: [],
      providerLabel: label,
      paused: (provider) => (provider === "b" ? "needsKey" : undefined)
    });
    expect(choices).toEqual([
      { provider: "b", providerLabel: "B", model: "b1", paused: "needsKey" },
      { provider: "custom:a", providerLabel: "Studio box", model: "a1" }
    ]);
  });

  it("falls back to the live provider's model when nothing is checked", () => {
    expect(
      buildModelChoices({
        enabled: [],
        seed: { provider: "ollama", model: "m" },
        unavailable: [],
        providerLabel: label
      })
    ).toEqual([{ provider: "ollama", providerLabel: "OLLAMA", model: "m" }]);
    expect(
      buildModelChoices({ enabled: [], seed: null, unavailable: [], providerLabel: label })
    ).toEqual([]);
  });

  it("hides models a live listing proves gone and drops emptied providers", () => {
    expect(
      buildModelChoices({
        enabled: [
          { provider: "a", model: "x" },
          { provider: "b", model: "y" }
        ],
        seed: null,
        unavailable: [{ provider: "a", model: "x" }],
        providerLabel: label
      })
    ).toEqual([{ provider: "b", providerLabel: "B", model: "y" }]);
  });

  it("shows a renamed model under its label while it stays the same provider + id", () => {
    expect(
      buildModelChoices({
        enabled: [
          { provider: "llamacpp", model: "models/Qwen3.6-35B-A3B-Q4_K_M.gguf", label: "Qwen big" },
          { provider: "lmstudio", model: "tiny" }
        ],
        seed: null,
        unavailable: [],
        providerLabel: label,
        facts: () => ({ displayName: "Catalog name", hosting: "local" })
      })
    ).toEqual([
      {
        provider: "llamacpp",
        providerLabel: "LLAMACPP",
        model: "models/Qwen3.6-35B-A3B-Q4_K_M.gguf",
        displayName: "Qwen big",
        hosting: "local"
      },
      {
        provider: "lmstudio",
        providerLabel: "LMSTUDIO",
        model: "tiny",
        displayName: "Catalog name",
        hosting: "local"
      }
    ]);
  });
});
