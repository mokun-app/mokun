import { describe, expect, it } from "vitest";

import { type AppSettings } from "../settings/app-settings.js";
import { defaultSettings } from "../settings/default-settings.js";
import { mergeGlobalProviderSettings } from "../settings/global-provider-settings.js";
import { providerConnectionChanged } from "../settings/settings-equivalence.js";
import {
  keyedProviderCredentialKey,
  providerCredentialKey,
  redactSettingsForPersistence
} from "../settings/settings-redaction.js";
import { resolveCacheAffinity } from "./host-cache-policy.js";
import { createGateway, getProviderConnectionInfo } from "./provider-factory.js";
import { PROVIDER_REGISTRY, isKeyedCredentialProvider } from "../models/provider-registry.js";
import { resolveRemoteWirePolicy } from "./remote-wire-policy.js";

const keyedIds = Object.values(PROVIDER_REGISTRY)
  .filter((meta) => meta.keyedCredentials && !meta.isLocal)
  .map((meta) => meta.id);

function settings(overrides: Partial<AppSettings>): AppSettings {
  return { ...defaultSettings, ...overrides };
}

describe("catalog providers (keyed credentials)", () => {
  it("are hosted rows with an https endpoint, and every base URL choice is https", () => {
    expect(keyedIds.length).toBeGreaterThanOrEqual(10);
    for (const id of keyedIds) {
      const meta = PROVIDER_REGISTRY[id];
      expect(meta.isLocal).toBe(false);
      expect(meta.defaultBaseUrl).toMatch(/^https:\/\//);
      for (const choice of meta.baseUrlChoices ?? []) expect(choice.baseUrl).toMatch(/^https:\/\//);
      expect(isKeyedCredentialProvider(id)).toBe(true);
      expect(providerCredentialKey(id)).toBe(`providerApiKey:${id}`);
    }
    expect(isKeyedCredentialProvider("openai")).toBe(false);
    expect(providerCredentialKey("openai")).toBe("openAiApiKey");
  });

  it("builds the gateway from the row, the key map and an optional base URL override", () => {
    const zai = settings({ provider: "zai", providerApiKeys: { zai: "zk-secret" } });
    expect(createGateway(zai).getEndpointUrl?.()).toBe("https://api.z.ai/api/paas/v4");
    expect(createGateway(zai).getProviderIdentity?.()).toBe("zai");
    expect(getProviderConnectionInfo(zai)).toEqual({
      baseUrl: "https://api.z.ai/api/paas/v4",
      apiKey: "••••"
    });
    const china = settings({
      provider: "moonshot",
      providerApiKeys: { moonshot: "sk" },
      providerBaseUrls: { moonshot: "https://api.moonshot.cn/v1" }
    });
    expect(createGateway(china).getEndpointUrl?.()).toBe("https://api.moonshot.cn/v1");
    const go = settings({ provider: "opencodego", providerApiKeys: { opencodego: "oc_sk_x" } });
    expect(createGateway(go).getEndpointUrl?.()).toBe("https://opencode.ai/inference/go/openai/v1");
    expect(createGateway(go).getProviderIdentity?.()).toBe("opencodego");
  });

  it("never writes a key to disk but keeps the ids, and keeps in-memory keys over blank disk ones", () => {
    const live = settings({ providerApiKeys: { cerebras: "csk-1", zai: "" } });
    expect(redactSettingsForPersistence(live).providerApiKeys).toEqual({ cerebras: "", zai: "" });
    const merged = mergeGlobalProviderSettings(
      live,
      { providerApiKeys: { cerebras: "", nebius: "" } },
      { preserveNonEmptySecrets: true }
    );
    expect(merged.providerApiKeys).toEqual({ cerebras: "csk-1", nebius: "" });
    expect(keyedProviderCredentialKey(" cerebras ")).toBe("providerApiKey:cerebras");
  });

  it("rebuilds the gateway when a catalog key or base URL changes", () => {
    const before = settings({ providerApiKeys: { zai: "a" } });
    expect(providerConnectionChanged(before, settings({ providerApiKeys: { zai: "b" } }))).toBe(
      true
    );
    expect(
      providerConnectionChanged(before, { ...before, providerBaseUrls: { zai: "https://x" } })
    ).toBe(true);
    expect(providerConnectionChanged(before, { ...before })).toBe(false);
  });

  it("routes each lab to its wire dialect and cache carrier", () => {
    for (const id of ["moonshot", "zai", "minimax"] as const) {
      const policy = resolveRemoteWirePolicy({
        provider: id,
        baseUrl: PROVIDER_REGISTRY[id].defaultBaseUrl
      });
      expect(policy?.acceptedTopLevelFields).toContain("thinking");
    }
    const dashscope = resolveRemoteWirePolicy({
      provider: "dashscope",
      baseUrl: PROVIDER_REGISTRY.dashscope.defaultBaseUrl
    });
    expect(dashscope?.forwardEnableThinking).toBe(true);
    for (const id of ["cerebras", "deepinfra", "moonshot"] as const) {
      expect(resolveCacheAffinity(id, PROVIDER_REGISTRY[id].defaultBaseUrl)).toEqual({
        body: "prompt_cache_key"
      });
    }
    expect(resolveCacheAffinity("zai", PROVIDER_REGISTRY.zai.defaultBaseUrl)).toBeUndefined();
  });
});
