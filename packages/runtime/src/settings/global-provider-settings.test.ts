import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { defaultSettings } from "./default-settings.js";
import {
  declaredModelOverride,
  modelIdentityRefTarget,
  resetModelIdentityRefs
} from "../models/model-identity.js";
import {
  hasGlobalProviderSettings,
  loadGlobalProviderSettings,
  mergeGlobalProviderSettings,
  migrateSeededProvider,
  migrateUntouchedWebSearch,
  pickGlobalProviderSettings,
  resolveSettingsWithGlobalProvider,
  saveGlobalProviderSettings,
  stripGlobalProviderSettings
} from "./global-provider-settings.js";
import {
  declareEnabledModelOverrides,
  enabledModelsForPicker,
  migrateProviderCatalog,
  resolveCustomSlot
} from "./provider-catalog-settings.js";
import { customProviderWireId, parseCustomSlotId } from "../models/custom-provider-id.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("global provider settings", () => {
  it("picks only provider-plane fields", () => {
    const picked = pickGlobalProviderSettings({
      ...defaultSettings,
      provider: "openai",
      defaultModel: "gpt-4.1",
      openAiApiKey: "sk-test",
      themeId: "dark"
    });
    expect(picked.provider).toBe("openai");
    expect(picked.defaultModel).toBe("gpt-4.1");
    expect(picked.openAiApiKey).toBe("sk-test");
    expect(picked.requestTimeoutMs).toBe(defaultSettings.requestTimeoutMs);
    expect(picked.themeId).toBe("dark");
    expect(picked).not.toHaveProperty("agentMode");
    expect(picked).not.toHaveProperty("autoMemoryEnabled");
  });

  it("strips provider fields from project-local settings", () => {
    const stripped = stripGlobalProviderSettings({
      ...defaultSettings,
      provider: "anthropic",
      defaultModel: "claude",
      autoMemoryEnabled: false
    });
    expect(stripped.autoMemoryEnabled).toBe(false);
    expect(stripped).not.toHaveProperty("provider");
    expect(stripped).not.toHaveProperty("defaultModel");
  });

  it("persists globally and reloads across workspaces", async () => {
    const configDir = await makeTempDir("mokun-global-provider-");

    saveGlobalProviderSettings(configDir, {
      ...defaultSettings,
      provider: "openrouter",
      defaultModel: "openrouter/auto",
      openRouterApiKey: "secret-key",
      openRouterBaseUrl: "https://openrouter.ai/api/v1"
    });

    expect(hasGlobalProviderSettings(configDir)).toBe(true);

    const reloaded = loadGlobalProviderSettings(configDir);
    expect(reloaded.provider).toBe("openrouter");
    expect(reloaded.defaultModel).toBe("openrouter/auto");
    expect(reloaded.openRouterBaseUrl).toBe("https://openrouter.ai/api/v1");
    expect(reloaded.openRouterApiKey).toBe("");

    const raw = JSON.parse(
      await readFile(path.join(configDir, "provider-settings.json"), "utf8")
    ) as Record<string, unknown>;
    expect(raw.schemaVersion).toBe(3);
    expect(raw.openRouterApiKey).toBe("");
  });

  it("seeds from project settings once, then global wins", async () => {
    const configDir = await makeTempDir("mokun-global-provider-seed-");

    const projectA = {
      ...defaultSettings,
      provider: "ollama" as const,
      defaultModel: "llama3",
      ollamaBaseUrl: "http://127.0.0.1:11434"
    };
    const first = resolveSettingsWithGlobalProvider(configDir, projectA);
    expect(first.provider).toBe("ollama");
    expect(first.defaultModel).toBe("llama3");

    const projectB = {
      ...defaultSettings,
      provider: "lmstudio" as const,
      defaultModel: "other",
      autoMemoryEnabled: false
    };
    const second = resolveSettingsWithGlobalProvider(configDir, projectB);
    expect(second.provider).toBe("ollama");
    expect(second.defaultModel).toBe("llama3");
    expect(second.autoMemoryEnabled).toBe(false);
  });

  describe("built-in multi-search as the default", () => {
    it("starts a fresh install on built-in multi-search", async () => {
      const configDir = await makeTempDir("mokun-global-websearch-fresh-");
      expect(
        resolveSettingsWithGlobalProvider(configDir, { ...defaultSettings }).donsetchSearch
      ).toBe(true);
    });

    it("moves the old default choice of an older file once, and keeps a later choice", async () => {
      const configDir = await makeTempDir("mokun-global-websearch-old-");
      const file = path.join(configDir, "provider-settings.json");
      await writeFile(
        file,
        JSON.stringify({
          schemaVersion: 2,
          provider: "openrouter",
          donsetchSearch: false,
          exaEnabled: false,
          searchBackend: "duckduckgo"
        })
      );
      const resolved = resolveSettingsWithGlobalProvider(configDir, { ...defaultSettings });
      expect(resolved.donsetchSearch).toBe(true);
      expect(resolved.provider).toBe("openrouter");
      expect(JSON.parse(await readFile(file, "utf8")).schemaVersion).toBe(3);

      // Turning it off afterwards is a choice the next load keeps.
      saveGlobalProviderSettings(configDir, { ...resolved, donsetchSearch: false });
      expect(
        resolveSettingsWithGlobalProvider(configDir, { ...defaultSettings }).donsetchSearch
      ).toBe(false);
    });

    it("keeps any other search choice an older file made", () => {
      const chosen = [
        { donsetchSearch: false, exaEnabled: true, searchBackend: "duckduckgo" as const },
        { donsetchSearch: false, exaEnabled: false, searchBackend: "brave" as const },
        { donsetchSearch: false, searchBackend: "duckduckgo" as const, braveApiKey: "brave-test" },
        {
          donsetchSearch: false,
          searchBackend: "duckduckgo" as const,
          searxngBaseUrl: "http://searx.test"
        }
      ];
      for (const settings of chosen) expect(migrateUntouchedWebSearch(settings)).toBe(settings);
      expect(migrateUntouchedWebSearch({ donsetchSearch: false })).toEqual({
        donsetchSearch: true
      });
    });
  });

  describe("a provider nobody chose", () => {
    it("starts a fresh install with no provider", async () => {
      const configDir = await makeTempDir("mokun-global-provider-fresh-");
      const resolved = resolveSettingsWithGlobalProvider(configDir, { ...defaultSettings });
      expect(resolved.provider).toBe("");
      expect(loadGlobalProviderSettings(configDir).provider).toBe("");
    });

    it("reads the lmstudio an older build seeded as not chosen, once", async () => {
      const configDir = await makeTempDir("mokun-global-provider-seeded-");
      const file = path.join(configDir, "provider-settings.json");
      await writeFile(file, JSON.stringify({ schemaVersion: 1, provider: "lmstudio" }));

      expect(resolveSettingsWithGlobalProvider(configDir, { ...defaultSettings }).provider).toBe(
        ""
      );
      expect(JSON.parse(await readFile(file, "utf8")).schemaVersion).toBe(3);

      // A later, deliberate choice of the same provider is kept.
      saveGlobalProviderSettings(configDir, { ...defaultSettings, provider: "lmstudio" });
      expect(resolveSettingsWithGlobalProvider(configDir, { ...defaultSettings }).provider).toBe(
        "lmstudio"
      );
    });

    it("keeps lmstudio for a file that shows it was used", () => {
      const used = [
        { provider: "lmstudio", defaultModel: "qwen" },
        { provider: "lmstudio", enabledModels: [{ provider: "lmstudio", model: "qwen" }] },
        { provider: "lmstudio", lmStudioBaseUrl: "http://192.168.1.20:1234/v1" }
      ];
      for (const settings of used) expect(migrateSeededProvider(settings)).toBe(settings);
      const cloud = { provider: "openrouter" };
      expect(migrateSeededProvider(cloud)).toBe(cloud);
      expect(migrateSeededProvider({ provider: "lmstudio" })).toEqual({ provider: "" });
    });

    it("does not drop the legacy provider of a file that was used", async () => {
      const configDir = await makeTempDir("mokun-global-provider-used-");
      await writeFile(
        path.join(configDir, "provider-settings.json"),
        JSON.stringify({ schemaVersion: 1, provider: "lmstudio", defaultModel: "qwen" })
      );
      const resolved = resolveSettingsWithGlobalProvider(configDir, { ...defaultSettings });
      expect(resolved.provider).toBe("lmstudio");
      expect(resolved.defaultModel).toBe("qwen");
    });

    it("seeds no catalog entry for a default model while no provider is chosen", () => {
      const migrated = migrateProviderCatalog({ ...defaultSettings, defaultModel: "qwen" });
      expect(migrated.enabledModels).toEqual([]);
    });
  });

  it("seeds app-wide keys the global file does not know yet from the open project", async () => {
    const configDir = await makeTempDir("mokun-global-new-keys-");
    const legacyPath = path.join(configDir, "provider-settings.json");
    await writeFile(
      legacyPath,
      JSON.stringify({ schemaVersion: 1, provider: "ollama", defaultModel: "llama3" })
    );

    const first = resolveSettingsWithGlobalProvider(configDir, {
      ...defaultSettings,
      themeId: "dark",
      searchBackend: "brave"
    });
    expect(first.provider).toBe("ollama");
    expect(first.themeId).toBe("dark");

    // A second project inherits the seeded app-wide value instead of its own.
    const second = resolveSettingsWithGlobalProvider(configDir, {
      ...defaultSettings,
      themeId: "light"
    });
    expect(second.themeId).toBe("dark");
    expect(second.searchBackend).toBe("brave");
  });

  it("keeps Search by meaning app-wide: the RAM budget is the machine's, not a project's", async () => {
    const configDir = await makeTempDir("mokun-global-semantic-");
    await writeFile(
      path.join(configDir, "provider-settings.json"),
      JSON.stringify({ schemaVersion: 1, provider: "ollama" })
    );

    // The first project opened after the move carries its old per-project value over.
    resolveSettingsWithGlobalProvider(configDir, {
      ...defaultSettings,
      semanticMemoryEnabled: false
    });
    const other = resolveSettingsWithGlobalProvider(configDir, {
      ...defaultSettings,
      semanticMemoryEnabled: true
    });
    expect(other.semanticMemoryEnabled).toBe(false);
    expect("semanticMemoryEnabled" in stripGlobalProviderSettings(other)).toBe(false);
  });

  it("looks places up online by default and keeps the switch app-wide", async () => {
    expect(defaultSettings.mapLookupOnline).toBe(true);
    const configDir = await makeTempDir("mokun-global-map-lookup-");
    saveGlobalProviderSettings(configDir, { ...defaultSettings, mapLookupOnline: false });
    const other = resolveSettingsWithGlobalProvider(configDir, defaultSettings);
    expect(other.mapLookupOnline).toBe(false);
    expect("mapLookupOnline" in stripGlobalProviderSettings(other)).toBe(false);
  });

  it("keeps personalization app-wide, validated on read, and defaults for a file that lacks it", async () => {
    const configDir = await makeTempDir("mokun-global-personalization-");
    const chosen = {
      ...defaultSettings,
      answerTone: "warm" as const,
      aboutUser: "I teach physics"
    };
    saveGlobalProviderSettings(configDir, chosen);
    const other = resolveSettingsWithGlobalProvider(configDir, defaultSettings);
    expect(other.answerTone).toBe("warm");
    expect(other.aboutUser).toBe("I teach physics");
    expect("aboutUser" in stripGlobalProviderSettings(other)).toBe(false);

    // A hand-edited file cannot put an unknown value into the settings the clients read.
    await writeFile(
      path.join(configDir, "provider-settings.json"),
      JSON.stringify({ schemaVersion: 2, answerLength: "huge", aboutUser: "  kept  " })
    );
    const edited = resolveSettingsWithGlobalProvider(configDir, defaultSettings);
    expect(edited.answerLength).toBe("balanced");
    expect(edited.aboutUser).toBe("kept");

    const fresh = await makeTempDir("mokun-global-personalization-fresh-");
    const settings = resolveSettingsWithGlobalProvider(fresh, defaultSettings);
    expect(settings.answerLength).toBe("balanced");
    expect(settings.answerStructure).toBe(true);
  });

  it("merge overlays global onto base without dropping local fields", () => {
    const merged = mergeGlobalProviderSettings(
      { ...defaultSettings, autoMemoryEnabled: false, provider: "lmstudio" },
      { provider: "gemini", defaultModel: "gemini-2.5-pro", geminiApiKey: "" }
    );
    expect(merged.provider).toBe("gemini");
    expect(merged.defaultModel).toBe("gemini-2.5-pro");
    expect(merged.autoMemoryEnabled).toBe(false);
  });

  it("preserves in-memory API keys when disk slice is redacted", () => {
    const merged = mergeGlobalProviderSettings(
      { ...defaultSettings, provider: "openai", openAiApiKey: "sk-live" },
      { provider: "openai", openAiApiKey: "", defaultModel: "gpt-4.1" },
      { preserveNonEmptySecrets: true }
    );
    expect(merged.openAiApiKey).toBe("sk-live");
    expect(merged.defaultModel).toBe("gpt-4.1");
  });

  it("maps custom slot wire ids and parses them back", () => {
    expect(customProviderWireId("default")).toBe("custom");
    expect(customProviderWireId("eden")).toBe("custom:eden");
    expect(customProviderWireId("custom:eden")).toBe("custom:eden");
    expect(parseCustomSlotId("custom")).toBe("default");
    expect(parseCustomSlotId("custom:eden")).toBe("eden");
    expect(parseCustomSlotId("openai")).toBeUndefined();
  });

  it("resolves extra custom slots independently of the legacy URL", () => {
    const slot = resolveCustomSlot(
      {
        customProviderBaseUrl: "https://legacy.example/v1",
        customProviderApiKey: "legacy-key",
        customProviders: [
          { id: "eden", name: "Eden", baseUrl: "https://api.edenai.co/v2/llm", apiKey: "eden-key" }
        ]
      },
      "custom:eden"
    );
    expect(slot).toEqual({
      id: "eden",
      name: "Eden",
      baseUrl: "https://api.edenai.co/v2/llm",
      apiKey: "eden-key"
    });
  });

  it("migrates legacy custom URL/key into the default slot", () => {
    const next = migrateProviderCatalog({
      ...defaultSettings,
      provider: "custom",
      customProviderBaseUrl: "https://api.example.com/v1",
      customProviderApiKey: "legacy-key",
      customProviders: []
    });
    expect(next.customProviders).toEqual([
      {
        id: "default",
        name: "Custom",
        baseUrl: "https://api.example.com/v1",
        apiKey: "legacy-key"
      }
    ]);
    expect(next.customProviderBaseUrl).toBe("https://api.example.com/v1");
  });

  it("derives the provider list order once from the checked models, then the custom slots", () => {
    const next = migrateProviderCatalog({
      ...defaultSettings,
      provider: "ollama",
      defaultModel: "llama3.2",
      enabledModels: [
        { provider: "openrouter", model: "vendor/model-a" },
        { provider: "ollama", model: "llama3.2" },
        { provider: "openrouter", model: "vendor/model-b" }
      ],
      customProviders: [{ id: "studio", name: "Studio box", baseUrl: "http://10.0.0.5/v1" }],
      providerOrder: []
    });
    expect(next.providerOrder).toEqual(["openrouter", "ollama", "custom:studio"]);
    expect(migrateProviderCatalog({ ...next, providerOrder: ["ollama"] }).providerOrder).toEqual([
      "ollama"
    ]);
  });

  it("does not invent a default custom slot for extra endpoints only", () => {
    const next = migrateProviderCatalog({
      ...defaultSettings,
      provider: "custom:eden",
      defaultModel: "gpt-4.1",
      customProviders: [
        { id: "eden", name: "Eden", baseUrl: "https://api.edenai.co/v2/llm", apiKey: "eden-key" }
      ]
    });
    expect(next.customProviders?.map((slot) => slot.id)).toEqual(["eden"]);
    expect(next.enabledModels).toEqual([{ provider: "custom:eden", model: "gpt-4.1" }]);
  });

  it("seeds enabledModels from the live provider and defaultModel", () => {
    const next = migrateProviderCatalog({
      ...defaultSettings,
      provider: "openai",
      defaultModel: "gpt-4.1",
      enabledModels: []
    });
    expect(next.enabledModels).toEqual([{ provider: "openai", model: "gpt-4.1" }]);
  });

  it("does not duplicate catalog entries already present", () => {
    const catalog = enabledModelsForPicker({
      enabledModels: [
        { provider: "lmstudio", model: "local" },
        { provider: "lmstudio", model: "local" },
        { provider: "openai", model: "gpt-4.1" }
      ]
    });
    expect(catalog).toEqual([
      { provider: "lmstudio", model: "local" },
      { provider: "openai", model: "gpt-4.1" }
    ]);
  });

  it("preserves in-memory custom slot keys when disk slots are redacted", () => {
    const merged = mergeGlobalProviderSettings(
      {
        ...defaultSettings,
        customProviders: [
          { id: "eden", name: "Eden", baseUrl: "https://api.edenai.co/v2/llm", apiKey: "sk-live" }
        ]
      },
      {
        customProviders: [{ id: "eden", name: "Eden", baseUrl: "https://api.edenai.co/v2/llm" }]
      },
      { preserveNonEmptySecrets: true }
    );
    expect(merged.customProviders?.find((slot) => slot.id === "eden")?.apiKey).toBe("sk-live");
  });

  it("persists catalog and slots globally with slot keys redacted", async () => {
    const configDir = await makeTempDir("mokun-global-provider-catalog-");
    saveGlobalProviderSettings(configDir, {
      ...defaultSettings,
      provider: "custom:eden",
      defaultModel: "gpt-4.1",
      enabledModels: [{ provider: "custom:eden", model: "gpt-4.1" }],
      customProviders: [
        { id: "eden", name: "Eden", baseUrl: "https://api.edenai.co/v2/llm", apiKey: "secret-slot" }
      ]
    });
    const raw = JSON.parse(
      await readFile(path.join(configDir, "provider-settings.json"), "utf8")
    ) as {
      enabledModels?: unknown;
      customProviders?: Array<{ apiKey?: string; id: string }>;
    };
    expect(raw.enabledModels).toEqual([{ provider: "custom:eden", model: "gpt-4.1" }]);
    expect(raw.customProviders?.[0]?.id).toBe("eden");
    expect(raw.customProviders?.[0]?.apiKey).toBeUndefined();
  });
});

describe("per-model overrides on checked models", () => {
  afterEach(() => resetModelIdentityRefs());

  it("keeps valid overrides, drops nonsense, and hands them to the identity owner", () => {
    const settings = {
      enabledModels: [
        { provider: "custom:proxy", model: "coder", contextTokens: 200_000, ref: "gpt-5.4" },
        { provider: "openai", model: "gpt-5.4", outputTokens: "32000" as unknown as number },
        { provider: "lmstudio", model: "tiny", contextTokens: 12, ref: "tiny" }
      ]
    };
    expect(enabledModelsForPicker(settings)).toEqual([
      { provider: "custom:proxy", model: "coder", contextTokens: 200_000, ref: "gpt-5.4" },
      { provider: "openai", model: "gpt-5.4", outputTokens: 32_000 },
      { provider: "lmstudio", model: "tiny" }
    ]);

    declareEnabledModelOverrides(settings);
    expect(declaredModelOverride("coder", "custom:proxy")).toEqual({
      contextTokens: 200_000,
      ref: "gpt-5.4"
    });
    expect(modelIdentityRefTarget("coder")).toBe("gpt-5.4");
    expect(declaredModelOverride("gpt-5.4", "openai")?.outputTokens).toBe(32_000);

    declareEnabledModelOverrides({ enabledModels: [] });
    expect(declaredModelOverride("coder", "custom:proxy")).toBeUndefined();
  });

  it("keeps a trimmed label, drops an empty or id-equal one, and dedupes on provider + id", () => {
    expect(
      enabledModelsForPicker({
        enabledModels: [
          { provider: "llamacpp", model: "Qwen3.6-35B-A3B-Q4_K_M.gguf", label: "  Qwen big " },
          { provider: "llamacpp", model: "Qwen3.6-35B-A3B-Q4_K_M.gguf", label: "Other" },
          { provider: "ollama", model: "tiny", label: "   " },
          { provider: "lmstudio", model: "small", label: "small" }
        ]
      })
    ).toEqual([
      { provider: "llamacpp", model: "Qwen3.6-35B-A3B-Q4_K_M.gguf", label: "Qwen big" },
      { provider: "ollama", model: "tiny" },
      { provider: "lmstudio", model: "small" }
    ]);
  });
});
