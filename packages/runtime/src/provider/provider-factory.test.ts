import { describe, expect, it } from "vitest";

import {
  configuredModelEndpointUrls,
  createGateway,
  getProviderConnectionInfo,
  providerApiKeyOf
} from "./provider-factory.js";
import { PROVIDER_REGISTRY } from "../models/provider-registry.js";
import { ProviderNotSelectedError } from "../models/unselected-provider-gateway.js";
import { PLACEHOLDER_PROVIDER_API_KEY } from "../settings/default-settings.js";
import { providerCredential } from "../settings/connected-providers.js";
import { AnthropicGateway } from "./anthropic-gateway.js";
import { GeminiGateway } from "./gemini-gateway.js";
import { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";
import { type AppSettings } from "../settings/app-settings.js";
import { defaultSettings } from "../settings/default-settings.js";

function settings(partial: Partial<AppSettings>): AppSettings {
  return { ...defaultSettings, ...partial };
}

describe("createGateway", () => {
  it("uses a more tolerant circuit breaker for local LM Studio providers", () => {
    const gateway = createGateway(
      settings({
        provider: "lmstudio",
        lmStudioBaseUrl: "http://localhost:1234/v1"
      })
    );

    expect(gateway).toBeInstanceOf(OpenAICompatibleGateway);
    expect((gateway as any).config.provider).toBe("lmstudio");
    expect((gateway as any).config.circuitBreakerThreshold).toBe(20);
    expect((gateway as any).config.circuitBreakerWindowMs).toBe(10_000);
  });

  it("keeps the tighter circuit breaker for hosted OpenAI-compatible providers", () => {
    const gateway = createGateway(
      settings({
        provider: "openai",
        openAiApiKey: "test"
      })
    );

    expect(gateway).toBeInstanceOf(OpenAICompatibleGateway);
    expect((gateway as any).config.circuitBreakerThreshold).toBe(5);
    expect((gateway as any).config.circuitBreakerWindowMs).toBe(30_000);
  });

  it("builds an Azure OpenAI v1 gateway with api-key auth and deployment seeds", () => {
    const gateway = createGateway(
      settings({
        provider: "azure",
        azureApiKey: "azure-key",
        azureEndpoint: "https://my-res.openai.azure.com",
        azureDeployments: "my-coder, planner"
      })
    );

    expect(gateway).toBeInstanceOf(OpenAICompatibleGateway);
    expect((gateway as any).config.provider).toBe("azure");
    expect((gateway as any).config.baseUrl).toBe("https://my-res.openai.azure.com/openai/v1");
    expect((gateway as any).config.authStyle).toBe("azure-api-key");
    expect((gateway as any).config.apiKey).toBe("azure-key");
    expect((gateway as any).config.configuredModelIds).toEqual(["my-coder", "planner"]);
  });

  it("builds a custom:<id> gateway from the named slot URL and key", () => {
    const gateway = createGateway(
      settings({
        provider: "custom:eden",
        customProviderBaseUrl: "https://legacy.example/v1",
        customProviderApiKey: "legacy-key",
        customProviders: [
          {
            id: "eden",
            name: "Eden",
            baseUrl: "https://api.edenai.co/v2/llm",
            apiKey: "eden-key"
          }
        ]
      })
    );

    expect(gateway).toBeInstanceOf(OpenAICompatibleGateway);
    expect((gateway as any).config.provider).toBe("custom");
    expect((gateway as any).config.baseUrl).toBe("https://api.edenai.co/v2/llm");
    expect((gateway as any).config.apiKey).toBe("eden-key");
  });

  it("keeps the legacy custom provider on the default slot", () => {
    const gateway = createGateway(
      settings({
        provider: "custom",
        customProviderBaseUrl: "https://api.example.com/v1",
        customProviderApiKey: "legacy-key"
      })
    );

    expect((gateway as any).config.provider).toBe("custom");
    expect((gateway as any).config.baseUrl).toBe("https://api.example.com/v1");
    expect((gateway as any).config.apiKey).toBe("legacy-key");
  });
});

describe("createGateway global provider key", () => {
  const localProxyToken = "sk-test-local-proxy";

  it("sends a hosted vendor its own key, not the global one", () => {
    const gateway = createGateway(
      settings({
        provider: "anthropic",
        anthropicApiKey: "sk-ant-test-own",
        providerApiKey: localProxyToken
      })
    );

    expect(gateway).toBeInstanceOf(AnthropicGateway);
    expect((gateway as any).config.apiKey).toBe("sk-ant-test-own");
  });

  it.each([
    ["anthropic", AnthropicGateway],
    ["gemini", GeminiGateway],
    ["openai", OpenAICompatibleGateway],
    ["openrouter", OpenAICompatibleGateway],
    ["azure", OpenAICompatibleGateway],
    ["groq", OpenAICompatibleGateway]
  ] as const)("never leaks the global key to hosted vendor %s", (provider, gatewayClass) => {
    const gateway = createGateway(
      settings({
        provider,
        providerApiKey: localProxyToken,
        azureEndpoint: "https://my-res.openai.azure.com"
      })
    );

    expect(gateway).toBeInstanceOf(gatewayClass);
    expect((gateway as any).config.apiKey).not.toContain(localProxyToken);
  });

  it("sends an empty key to a native hosted vendor without its own key", () => {
    const gateway = createGateway(
      settings({ provider: "anthropic", providerApiKey: localProxyToken })
    );

    expect((gateway as any).config.apiKey).toBe("");
  });

  it("keeps the global key for the custom provider", () => {
    const gateway = createGateway(
      settings({
        provider: "custom",
        customProviderBaseUrl: "http://127.0.0.1:8080/v1",
        providerApiKey: localProxyToken
      })
    );

    expect((gateway as any).config.apiKey).toBe(localProxyToken);
  });

  it("keeps loopback providers off the global key", () => {
    const gateway = createGateway(
      settings({ provider: "lmstudio", providerApiKey: localProxyToken })
    );

    expect((gateway as any).config.apiKey).toBe("");
  });
});

describe("custom servers", () => {
  const twoServers = (partial: Partial<AppSettings> = {}) =>
    settings({
      customProviderBaseUrl: "http://first.example.test/v1",
      customProviderApiKey: "sk-test-first",
      providerApiKey: "sk-test-global",
      customProviders: [
        {
          id: "default",
          name: "First",
          baseUrl: "http://first.example.test/v1",
          apiKey: "sk-test-first"
        },
        { id: "second", name: "Second", baseUrl: "http://second.example.test/v1" },
        { id: "blank", name: "Blank", baseUrl: "", apiKey: "sk-test-blank" }
      ],
      ...partial
    });
  const gatewayOf = (value: AppSettings, provider: string) =>
    createGateway({ ...value, provider }) as OpenAICompatibleGateway;

  it("sends a second server without a key no key at all", () => {
    const gateway = gatewayOf(twoServers(), "custom:second");

    expect(gateway.getEndpointUrl()).toBe("http://second.example.test/v1");
    expect(gateway.getProbeHeaders()).not.toHaveProperty("authorization");
    expect(providerApiKeyOf(twoServers(), "custom:second")).toBe("");
  });

  it("never sends a server's own key to the first server's address", () => {
    expect(gatewayOf(twoServers(), "custom:blank").getEndpointUrl()).toBe("");
  });

  it("tells a chat on a removed server to choose a provider", async () => {
    const gateway = gatewayOf(twoServers(), "custom:gone");

    expect(gateway.getEndpointUrl()).toBe("");
    await expect(
      gateway.createChatCompletion({ model: "test-model", messages: [] })
    ).rejects.toBeInstanceOf(ProviderNotSelectedError);
  });

  it("completes an empty first slot from the single-server fields and names its key", () => {
    const single = settings({
      providerUrl: "http://first.example.test/v1",
      providerApiKey: "sk-test-global",
      customProviders: [{ id: "default", name: "Custom", baseUrl: "" }]
    });
    const gateway = gatewayOf(single, "custom");

    expect(gateway.getEndpointUrl()).toBe("http://first.example.test/v1");
    expect(gateway.getProbeHeaders()).toHaveProperty("authorization", "Bearer sk-test-global");
    expect(providerApiKeyOf(single, "custom")).toBe("sk-test-global");
  });

  const keylessFirst = (partial: Partial<AppSettings> = {}) =>
    settings({
      provider: "custom",
      customProviders: [{ id: "default", name: "First", baseUrl: "http://first.example.test/v1" }],
      ...partial
    });
  const credentialAfterRejection = (value: AppSettings) =>
    providerCredential("custom", {
      keyOf: (provider) => providerApiKeyOf(value, provider),
      rejected: () => true,
      plan: () => "unknown",
      keysPending: false
    });
  const sendsApiKey = (value: AppSettings) =>
    (createGateway(value) as unknown as { sendsApiKey(): boolean }).sendsApiKey();

  it("sends the built-in placeholder without counting it as the server's key", () => {
    const value = keylessFirst();

    expect(gatewayOf(value, "custom").getProbeHeaders()).toHaveProperty(
      "authorization",
      `Bearer ${PLACEHOLDER_PROVIDER_API_KEY}`
    );
    expect(sendsApiKey(value)).toBe(false);
    expect(credentialAfterRejection(value)).toBe("notRequired");
  });

  it("marks a first server's own key as rejected", () => {
    const value = keylessFirst({ customProviderApiKey: "sk-test-first" });

    expect(sendsApiKey(value)).toBe(true);
    expect(credentialAfterRejection(value)).toBe("rejected");
  });

  const providers = [
    ...Object.entries(PROVIDER_REGISTRY)
      // Signed-in and own-engine providers hold no settings key.
      .filter(([, meta]) => !meta.signIn && !meta.ownEngine)
      .map(([id]) => id),
    "custom:second",
    "custom:blank"
  ];

  it.each(providers)("gives %s no key that providerApiKeyOf does not name", (provider) => {
    const azureEndpoint = "https://my-res.openai.azure.com";
    for (const value of [twoServers({ azureEndpoint }), keylessFirst({ azureEndpoint })]) {
      // A custom id without a slot gets a gateway that holds no config at all.
      const gateway = createGateway({ ...value, provider }) as unknown as {
        config?: { apiKey: string };
      };
      const sent = gateway.config?.apiKey ?? "";

      expect(sent === PLACEHOLDER_PROVIDER_API_KEY ? "" : sent).toBe(
        providerApiKeyOf(value, provider)
      );
    }
  });
});

describe("getProviderConnectionInfo", () => {
  it("redacts the key for display and returns it raw only on request", () => {
    const custom = settings({
      provider: "custom",
      customProviderBaseUrl: "http://127.0.0.1:8080/v1",
      customProviderApiKey: "sk-local-secret-key"
    });
    expect(getProviderConnectionInfo(custom).apiKey).toBe("••••");
    // Slot save/restore authenticates like the gateway — a redacted bearer is a 401.
    expect(getProviderConnectionInfo(custom, { redact: false }).apiKey).toBe("sk-local-secret-key");
  });
});

describe("scheme-less base URLs", () => {
  it("reaches a catalog provider typed without a scheme the same way as a custom slot", () => {
    const typed = settings({
      provider: "llamacpp",
      providerBaseUrls: { llamacpp: "127.0.0.1:1234/v1" }
    });
    const gateway = createGateway(typed);
    expect(gateway).toBeInstanceOf(OpenAICompatibleGateway);
    expect((gateway as any).config.baseUrl).toBe("http://127.0.0.1:1234/v1");
    expect(getProviderConnectionInfo(typed).baseUrl).toBe("http://127.0.0.1:1234/v1");
  });

  it("repairs every settings field that names an endpoint", () => {
    const typed = settings({
      ollamaBaseUrl: "localhost:11434/v1",
      lmStudioBaseUrl: "127.0.0.1:1235/v1",
      anthropicBaseUrl: "proxy.example.com/anthropic",
      customProviders: [{ id: "box", name: "Box", baseUrl: "10.0.0.7:8080/v1" }]
    });
    const urlOf = (provider: string) => getProviderConnectionInfo({ ...typed, provider }).baseUrl;
    expect(urlOf("ollama")).toBe("http://localhost:11434/v1");
    expect(urlOf("lmstudio")).toBe("http://127.0.0.1:1235/v1");
    expect(urlOf("anthropic")).toBe("https://proxy.example.com/anthropic");
    expect(urlOf("custom:box")).toBe("http://10.0.0.7:8080/v1");
  });
});

describe("configuredModelEndpointUrls", () => {
  it("lists the local providers and every custom slot, not only the active provider", () => {
    const urls = configuredModelEndpointUrls(
      settings({
        provider: "openai",
        lmStudioBaseUrl: "http://localhost:1235/v1",
        ollamaBaseUrl: "http://127.0.0.1:11500/v1",
        customProviders: [
          { id: "splash", name: "Splash", baseUrl: "http://localhost:8081/v1" },
          { id: "cloud", name: "Cloud", baseUrl: "https://llm.example.com/v1" }
        ]
      })
    );
    expect(urls).toEqual(
      expect.arrayContaining([
        "http://localhost:1235/v1",
        "http://127.0.0.1:11500/v1",
        "http://localhost:8081/v1",
        "https://llm.example.com/v1"
      ])
    );
    expect(new Set(urls).size).toBe(urls.length);
  });
});

describe("a provider without a key", () => {
  it("sends no auth header to a hosted provider and shows no key prefix", () => {
    const openai = createGateway(settings({ provider: "openai", openAiApiKey: "" }));
    expect((openai as any).config.apiKey).toBe("");
    const custom = createGateway(
      settings({
        provider: "custom",
        customProviderBaseUrl: "https://llm.example.test/v1",
        customProviderApiKey: "",
        providerApiKey: ""
      })
    );
    expect((custom as any).config.apiKey).toBe("");
    expect(
      getProviderConnectionInfo(settings({ provider: "openai", openAiApiKey: "sk-abcdefghijkl" }))
        .apiKey
    ).toBe("••••");
    expect(
      getProviderConnectionInfo(settings({ provider: "openai", openAiApiKey: "sk-ab" })).apiKey
    ).toBe("••••");
  });

  it("leaves the Anthropic and Gemini key headers out", () => {
    const anthropic = createGateway(settings({ provider: "anthropic", anthropicApiKey: "" }));
    expect((anthropic as any).headers()).not.toHaveProperty("x-api-key");
    const gemini = createGateway(settings({ provider: "gemini", geminiApiKey: "" }));
    expect((gemini as any).headers()).not.toHaveProperty("x-goog-api-key");
  });
});
