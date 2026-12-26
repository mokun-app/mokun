import { describe, expect, it } from "vitest";

import { type AppSettings } from "./app-settings.js";
import { defaultSettings } from "./default-settings.js";
import { configuredProviders } from "./connected-providers.js";
import { removeProviderFromSettings } from "./remove-provider.js";

const settings = (overrides: Partial<AppSettings> = {}): AppSettings => ({
  ...defaultSettings,
  provider: "ollama",
  defaultModel: "llama3.2",
  providerOrder: ["openai", "ollama", "custom:studio", "zai"],
  enabledModels: [
    { provider: "openai", model: "gpt-test" },
    { provider: "ollama", model: "llama3.2" },
    { provider: "custom:studio", model: "qwen-27b" },
    { provider: "zai", model: "glm-test" }
  ],
  customProviders: [
    { id: "studio", name: "Studio box", baseUrl: "http://10.0.0.5:8080/v1", apiKey: "studio-key" }
  ],
  openAiApiKey: "sk-test",
  providerApiKeys: { zai: "zai-key", groq: "gsk_test" },
  ...overrides
});

describe("removeProviderFromSettings", () => {
  it("drops the provider's models, its place in the list and its held key", () => {
    const next = removeProviderFromSettings(settings(), "openai");
    expect(next.enabledModels?.map((entry) => entry.provider)).toEqual([
      "ollama",
      "custom:studio",
      "zai"
    ]);
    expect(next.providerOrder).toEqual(["ollama", "custom:studio", "zai"]);
    expect(next.openAiApiKey).toBe("");
    expect(next.provider).toBe("ollama");
  });

  it("removes a keyed catalog provider's entry from the key map and leaves the others", () => {
    const next = removeProviderFromSettings(settings(), "zai");
    expect(next.providerApiKeys).toEqual({ groq: "gsk_test" });
  });

  it("resets a local server's typed address, so the next save does not list it again", () => {
    const typed = settings({
      ollamaBaseUrl: "http://192.168.1.20:11434/v1",
      providerBaseUrls: { llamacpp: "http://127.0.0.1:8081/v1" }
    });
    const evidence = { keyOf: () => "", plan: () => "missing" as const };
    expect(configuredProviders(typed, evidence)).toEqual(
      expect.arrayContaining(["ollama", "llamacpp"])
    );

    const withoutOllama = removeProviderFromSettings(typed, "ollama");
    expect(withoutOllama.ollamaBaseUrl).toBe("");
    expect(configuredProviders(withoutOllama, evidence)).not.toContain("ollama");

    const withoutLlama = removeProviderFromSettings(withoutOllama, "llamacpp");
    expect(withoutLlama.providerBaseUrls).toEqual({});
    expect(configuredProviders(withoutLlama, evidence)).not.toContain("llamacpp");
  });

  it("removes a custom slot together with its models", () => {
    const next = removeProviderFromSettings(settings(), "custom:studio");
    expect(next.customProviders).toEqual([]);
    expect(next.enabledModels?.some((entry) => entry.provider === "custom:studio")).toBe(false);
    expect(next.providerOrder).not.toContain("custom:studio");
  });

  it("clears the legacy custom card's mirror fields", () => {
    const next = removeProviderFromSettings(
      settings({
        provider: "custom",
        customProviderBaseUrl: "https://api.example.test/v1",
        customProviderApiKey: "legacy-key",
        customProviders: [
          { id: "default", name: "Custom", baseUrl: "https://api.example.test/v1" }
        ],
        providerOrder: ["custom", "ollama"],
        enabledModels: [
          { provider: "custom", model: "m" },
          { provider: "ollama", model: "llama3.2" }
        ]
      }),
      "custom"
    );
    expect(next).toMatchObject({
      customProviders: [],
      customProviderBaseUrl: "",
      customProviderApiKey: "",
      provider: "",
      defaultModel: ""
    });
  });

  it("empties the live pick when the live provider goes, so the invariant picks the successor", () => {
    const next = removeProviderFromSettings(settings(), "ollama");
    expect(next).toMatchObject({ provider: "", defaultModel: "" });
  });
});
