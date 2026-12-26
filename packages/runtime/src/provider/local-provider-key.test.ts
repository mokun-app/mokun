import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { createGateway, getProviderConnectionInfo } from "./provider-factory.js";
import { providerFieldLayout } from "../models/provider-credential-fields.js";
import {
  PROVIDER_REGISTRY,
  isKeyedCredentialProvider,
  isLocalProvider
} from "../models/provider-registry.js";
import { providerCredentialKey } from "../settings/settings-redaction.js";
import { type AppSettings } from "../settings/app-settings.js";
import { defaultSettings } from "../settings/default-settings.js";

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = null;
});

/** A server that records the Authorization header of every `/v1/models` call. */
async function modelsServer(): Promise<{ url: string; seen: Array<string | undefined> }> {
  const seen: Array<string | undefined> = [];
  server = createServer((req, res) => {
    seen.push(req.headers.authorization);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ data: [{ id: "m1", object: "model" }] }));
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected TCP address");
  return { url: `http://127.0.0.1:${address.port}/v1`, seen };
}

function settings(partial: Partial<AppSettings>): AppSettings {
  return { ...defaultSettings, ...partial };
}

describe("llama.cpp in the provider catalog", () => {
  it("is a local catalog provider on llama-server's default address", () => {
    expect(PROVIDER_REGISTRY.llamacpp).toMatchObject({
      name: "llama.cpp",
      isLocal: true,
      requiresApiKey: false,
      defaultBaseUrl: "http://127.0.0.1:8080/v1",
      keyedCredentials: true
    });
    expect(isLocalProvider("llamacpp")).toBe(true);
    expect(isLocalProvider("openai")).toBe(false);
    expect(isLocalProvider("custom:x")).toBe(false);
  });

  it("builds a local gateway from providerBaseUrls and keeps the tolerant breaker", () => {
    const gateway = createGateway(
      settings({ provider: "llamacpp", providerBaseUrls: { llamacpp: "http://127.0.0.1:8099/v1" } })
    );
    const config = (gateway as unknown as { config: Record<string, unknown> }).config;
    expect(config).toMatchObject({
      provider: "llamacpp",
      baseUrl: "http://127.0.0.1:8099/v1",
      circuitBreakerThreshold: 20
    });
    expect(getProviderConnectionInfo(settings({ provider: "llamacpp" })).baseUrl).toBe(
      "http://127.0.0.1:8080/v1"
    );
  });
});

describe("the optional key of a local provider", () => {
  it.each(["lmstudio", "ollama", "llamacpp"] as const)(
    "declares an optional secret field in providerApiKeys for %s",
    (id) => {
      const key = providerFieldLayout(PROVIDER_REGISTRY[id]).fields.find(
        (field) => field.kind === "apiKey"
      );
      expect(key).toMatchObject({
        setting: `map:providerApiKeys:${id}`,
        optional: true,
        secret: true
      });
      expect(isKeyedCredentialProvider(id)).toBe(true);
      expect(providerCredentialKey(id)).toBe(`providerApiKey:${id}`);
    }
  );

  it.each(["lmstudio", "ollama", "llamacpp"] as const)(
    "sends %s's key as Authorization: Bearer on the model listing, and nothing when empty",
    async (id) => {
      const { url, seen } = await modelsServer();
      const urls = { lmstudio: "lmStudioBaseUrl", ollama: "ollamaBaseUrl" } as const;
      const base: Partial<AppSettings> =
        id === "llamacpp" ? { providerBaseUrls: { llamacpp: url } } : { [urls[id]]: url };

      const keyed = createGateway(
        settings({ ...base, provider: id, providerApiKeys: { [id]: " llama-key-synthetic " } })
      );
      expect((await keyed.listModels(true)).map((model) => model.id)).toEqual(["m1"]);
      expect(keyed.getProbeHeaders?.()).toEqual({ authorization: "Bearer llama-key-synthetic" });

      const keyless = createGateway(
        settings({ ...base, provider: id, providerApiKeys: { [id]: "" } })
      );
      await keyless.listModels(true);
      expect(keyless.getProbeHeaders?.()).toEqual({});

      expect(seen).toEqual(["Bearer llama-key-synthetic", undefined]);
    }
  );

  it("hands the unredacted key to host-side requests and redacts it for display", () => {
    const configured = settings({
      provider: "lmstudio",
      providerApiKeys: { lmstudio: "lm-secret-1234" }
    });
    expect(getProviderConnectionInfo(configured, { redact: false }).apiKey).toBe("lm-secret-1234");
    expect(getProviderConnectionInfo(configured).apiKey).toBe("••••");
    expect(getProviderConnectionInfo(settings({ provider: "ollama" })).apiKey).toBe("");
  });
});
