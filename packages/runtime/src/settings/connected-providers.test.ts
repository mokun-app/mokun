import { describe, expect, it } from "vitest";

import { type AppSettings } from "./app-settings.js";
import { defaultSettings } from "./default-settings.js";
import {
  buildConnectedProviders,
  configuredProviders,
  isSelfHostedProvider,
  pauseOf,
  providerCredential,
  reconcileProviderOrder,
  type CredentialEvidence
} from "./connected-providers.js";

function settings(overrides: Partial<AppSettings> = {}): AppSettings {
  return { ...defaultSettings, ...overrides };
}

function endpoints(byProvider: Record<string, string> = {}): (provider: string) => string {
  return (provider) => byProvider[provider] ?? "";
}

function evidence(
  parts: {
    keys?: Record<string, string>;
    rejected?: string[];
    plan?: ReturnType<CredentialEvidence["plan"]>;
    keysPending?: boolean;
  } = {}
): CredentialEvidence {
  return {
    keyOf: (provider) => parts.keys?.[provider] ?? "",
    rejected: (provider) => parts.rejected?.includes(provider) ?? false,
    plan: () => parts.plan ?? "missing",
    keysPending: parts.keysPending ?? false
  };
}

describe("providerCredential", () => {
  it("needs a key from a hosted provider and counts a 401/403 listing as rejected", () => {
    expect(providerCredential("openai", evidence())).toBe("missing");
    expect(providerCredential("openai", evidence({ keys: { openai: "sk-test" } }))).toBe("ok");
    expect(
      providerCredential("openai", evidence({ keys: { openai: "sk-test" }, rejected: ["openai"] }))
    ).toBe("rejected");
  });

  it("does not call a key missing while the host has not handed its keys over", () => {
    expect(providerCredential("openai", evidence({ keysPending: true }))).toBe("ok");
  });

  it("lets a local server and a custom endpoint run keyless; only a key they turn away counts", () => {
    expect(providerCredential("ollama", evidence())).toBe("notRequired");
    expect(providerCredential("custom:studio", evidence())).toBe("notRequired");
    expect(providerCredential("ollama", evidence({ rejected: ["ollama"] }))).toBe("notRequired");
    expect(
      providerCredential(
        "custom:studio",
        evidence({ keys: { "custom:studio": "k" }, rejected: ["custom:studio"] })
      )
    ).toBe("rejected");
  });

  it("reads the plan sign-in, and an unread one does not pause anything", () => {
    expect(providerCredential("chatgpt", evidence({ plan: "ok" }))).toBe("ok");
    expect(providerCredential("chatgpt", evidence({ plan: "expired" }))).toBe("expired");
    expect(providerCredential("chatgpt", evidence({ plan: "missing" }))).toBe("missing");
    expect(providerCredential("chatgpt", evidence({ plan: "unknown" }))).toBe("ok");
  });

  it("maps each credential to the pause its models carry", () => {
    expect(pauseOf("missing")).toBe("needsKey");
    expect(pauseOf("rejected")).toBe("keyRejected");
    expect(pauseOf("expired")).toBe("signInExpired");
    expect(pauseOf("ok")).toBeUndefined();
    expect(pauseOf("notRequired")).toBeUndefined();
  });
});

describe("reconcileProviderOrder", () => {
  const base = settings({
    customProviders: [{ id: "studio", name: "Studio box", baseUrl: "http://10.0.0.5:8080/v1" }]
  });

  it("keeps the order and appends newly set-up providers", () => {
    expect(
      reconcileProviderOrder(base, {
        previous: ["openai", "ollama"],
        requested: undefined,
        configured: ["ollama", "openai", "custom:studio"]
      })
    ).toEqual(["openai", "ollama", "custom:studio"]);
  });

  it("drops a provider that is no longer set up unless the client still lists it", () => {
    const args = { previous: ["openai", "ollama"], configured: ["ollama"] };
    expect(reconcileProviderOrder(base, { ...args, requested: undefined })).toEqual(["ollama"]);
    expect(reconcileProviderOrder(base, { ...args, requested: ["openai", "ollama"] })).toEqual([
      "openai",
      "ollama"
    ]);
  });

  it("appends a provider the client just added, before it has a key or a model", () => {
    expect(
      reconcileProviderOrder(base, {
        previous: ["ollama"],
        requested: ["ollama", "groq"],
        configured: ["ollama"]
      })
    ).toEqual(["ollama", "groq"]);
  });

  it("ignores ids that name no provider and custom slots that do not exist", () => {
    expect(
      reconcileProviderOrder(base, {
        previous: ["custom:gone", "nonsense"],
        requested: ["custom:gone", "nonsense", "  "],
        configured: ["custom:studio"]
      })
    ).toEqual(["custom:studio"]);
  });
});

describe("an untouched legacy custom slot", () => {
  const fresh = settings({
    provider: "opencodego",
    customProviders: [{ id: "default", name: "Custom", baseUrl: "" }],
    providerOrder: ["custom", "opencodego"],
    enabledModels: [{ provider: "opencodego", model: "model-a" }]
  });
  const ev = evidence({ keys: { opencodego: "key-test" } });

  it("is not listed as connected, however often the client echoes the order", () => {
    expect(buildConnectedProviders(fresh, ev, endpoints()).map((row) => row.provider)).toEqual([
      "opencodego"
    ]);
    const saved = reconcileProviderOrder(fresh, {
      previous: ["custom", "opencodego"],
      requested: ["custom", "opencodego"],
      configured: configuredProviders(fresh, ev)
    });
    expect(saved).toEqual(["opencodego"]);
  });

  it("stays listed when the save adds it, and when the user typed an address", () => {
    expect(
      reconcileProviderOrder(fresh, {
        previous: ["opencodego"],
        requested: ["opencodego", "custom"],
        configured: ["opencodego"]
      })
    ).toEqual(["opencodego", "custom"]);
    const typed = {
      ...fresh,
      customProviders: [{ id: "default", name: "Custom", baseUrl: "http://10.0.0.5/v1" }]
    };
    expect(buildConnectedProviders(typed, ev, endpoints()).map((row) => row.provider)).toEqual([
      "custom",
      "opencodego"
    ]);
  });

  it("does not touch an extra custom server added before its address is typed", () => {
    const added = {
      ...fresh,
      customProviders: [...fresh.customProviders!, { id: "box", name: "Box", baseUrl: "" }],
      providerOrder: ["custom", "opencodego", "custom:box"]
    };
    expect(buildConnectedProviders(added, ev, endpoints()).map((row) => row.provider)).toEqual([
      "opencodego",
      "custom:box"
    ]);
  });
});

describe("configuredProviders", () => {
  it("lists providers of the checked models first, then custom slots, keyed providers and the plan", () => {
    const result = configuredProviders(
      settings({
        provider: "ollama",
        defaultModel: "llama3.2",
        enabledModels: [
          { provider: "openrouter", model: "vendor/model-a" },
          { provider: "openrouter", model: "vendor/model-b" }
        ],
        customProviders: [{ id: "studio", name: "Studio box", baseUrl: "http://10.0.0.5/v1" }]
      }),
      evidence({ keys: { groq: "gsk_test" }, plan: "ok" })
    );
    expect(result).toEqual(["openrouter", "custom:studio", "groq", "chatgpt"]);
  });

  it("does not list an untouched legacy custom card or a provider without a key", () => {
    expect(configuredProviders(settings(), evidence({ plan: "unknown" }))).toEqual([]);
  });
});

describe("buildConnectedProviders", () => {
  const configured = settings({
    provider: "custom:studio",
    defaultModel: "qwen-27b",
    providerOrder: ["openai", "custom:studio", "ollama"],
    enabledModels: [
      { provider: "custom:studio", model: "qwen-27b" },
      { provider: "custom:studio", model: "qwen-9b" },
      { provider: "openai", model: "gpt-test" },
      { provider: "ollama", model: "llama3.2" }
    ],
    customProviders: [{ id: "studio", name: "Studio box", baseUrl: "http://10.0.0.5:8080/v1" }]
  });

  it("returns rows in the persisted order with kind, count, credential and the live flag", () => {
    const rows = buildConnectedProviders(
      configured,
      evidence({ keys: { openai: "sk-test" } }),
      endpoints({ openai: "https://api.openai.com/v1", "custom:studio": "http://10.0.0.5:8080/v1" })
    );
    expect(rows).toEqual([
      {
        provider: "openai",
        label: "OpenAI",
        kind: "apiKey",
        enabledModelCount: 1,
        credential: "ok",
        isLive: false,
        selfHosted: false
      },
      {
        provider: "custom:studio",
        label: "Studio box",
        kind: "custom",
        enabledModelCount: 2,
        credential: "notRequired",
        isLive: true,
        selfHosted: true
      },
      {
        provider: "ollama",
        label: "Ollama",
        kind: "local",
        enabledModelCount: 1,
        credential: "notRequired",
        isLive: false,
        selfHosted: true
      }
    ]);
  });

  it("shows a rejected key on its row and appends a set-up provider missing from the order", () => {
    const rows = buildConnectedProviders(
      { ...configured, providerOrder: ["custom:studio"] },
      evidence({ keys: { openai: "sk-bad" }, rejected: ["openai"] }),
      endpoints()
    );
    expect(rows.map((row) => [row.provider, row.credential])).toEqual([
      ["custom:studio", "notRequired"],
      ["openai", "rejected"],
      ["ollama", "notRequired"]
    ]);
  });

  it("has no live row when no provider is chosen", () => {
    const rows = buildConnectedProviders(
      { ...configured, provider: "", defaultModel: "" },
      evidence({ keys: { openai: "sk-test" } }),
      endpoints()
    );
    expect(rows.some((row) => row.isLive)).toBe(false);
  });
});

describe("isSelfHostedProvider", () => {
  it("counts a local server as self-hosted before it has an endpoint", () => {
    expect(isSelfHostedProvider("lmstudio", "")).toBe(true);
  });

  it("decides any other provider by its endpoint", () => {
    expect(isSelfHostedProvider("custom:box", "http://192.168.1.20:8080/v1")).toBe(true);
    expect(isSelfHostedProvider("custom:box", "http://100.80.1.2:8080/v1")).toBe(true);
    expect(isSelfHostedProvider("custom:box", "https://inference.example.com/v1")).toBe(false);
    expect(isSelfHostedProvider("openai", "https://api.openai.com/v1")).toBe(false);
    expect(isSelfHostedProvider("openai", "")).toBe(false);
  });
});
