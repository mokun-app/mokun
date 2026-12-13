import { describe, expect, it } from "vitest";
import {
  configuredProviderOf,
  parseServerUrl,
  planLocalServerUse,
  sameServerUrl,
  withServerSlot,
  withoutCustomSlot
} from "./custom-server.js";
import type { LocalServer } from "./local-servers.js";

const server = (overrides: Partial<LocalServer>): LocalServer => ({
  kind: "vllm",
  name: "vLLM",
  baseUrl: "http://127.0.0.1:8000/v1",
  always: false,
  status: "running",
  models: ["alpha-7b", "beta-13b"],
  ...overrides
});

describe("parseServerUrl", () => {
  it("accepts loopback, LAN and hosted http(s) addresses", () => {
    expect(parseServerUrl(" http://localhost:8080/v1 ")).toBe("http://localhost:8080/v1");
    expect(parseServerUrl("http://192.168.4.20:5000/v1")).toBe("http://192.168.4.20:5000/v1");
    expect(parseServerUrl("https://gateway.example.test/openai/v1")).toBe(
      "https://gateway.example.test/openai/v1"
    );
  });

  it("rejects anything else", () => {
    for (const bad of [
      "",
      "   ",
      "localhost:8080",
      "ftp://host.example.test/v1",
      "https://",
      "https://user:secret@host.example.test/v1",
      "not a url"
    ]) {
      expect(parseServerUrl(bad)).toBeNull();
    }
  });
});

describe("sameServerUrl", () => {
  it("ignores localhost spelling and trailing slashes", () => {
    expect(sameServerUrl("http://localhost:8000/v1/", "http://127.0.0.1:8000/v1")).toBe(true);
    expect(sameServerUrl("http://127.0.0.1:8000/v1", "http://127.0.0.1:8001/v1")).toBe(false);
  });
});

describe("slots", () => {
  it("adds a slot, then updates it in place and keeps its name when the new one is blank", () => {
    const added = withServerSlot(
      { theme: "dark" },
      { id: "s1", name: " Lab ", baseUrl: " http://a/v1 " }
    );
    expect(added.customProviders).toEqual([{ id: "s1", name: "Lab", baseUrl: "http://a/v1" }]);
    const moved = withServerSlot(added, { id: "s1", name: "", baseUrl: "http://b/v1" });
    expect(moved.customProviders).toEqual([{ id: "s1", name: "Lab", baseUrl: "http://b/v1" }]);
  });

  it("names an unnamed slot like Settings does", () => {
    const next = withServerSlot({}, { id: "s1", name: "", baseUrl: "http://a/v1" });
    expect(next.customProviders).toEqual([{ id: "s1", name: "Custom 2", baseUrl: "http://a/v1" }]);
  });

  it("takes a slot back with its enabled models and the live provider", () => {
    const record = {
      provider: "custom:s1",
      customProviderBaseUrl: "",
      customProviders: [
        { id: "s1", name: "Lab", baseUrl: "http://a/v1" },
        { id: "s2", name: "Other", baseUrl: "http://b/v1" }
      ],
      enabledModels: [
        { provider: "custom:s1", model: "m" },
        { provider: "openai", model: "g" }
      ]
    };
    const next = withoutCustomSlot(record, "custom:s1");
    expect(next.customProviders).toEqual([{ id: "s2", name: "Other", baseUrl: "http://b/v1" }]);
    expect(next.enabledModels).toEqual([{ provider: "openai", model: "g" }]);
    expect(next.provider).toBe("");
    expect(withoutCustomSlot(record, "openai")).toBe(record);
  });
});

describe("planLocalServerUse", () => {
  it("selects the provider that already points at the server", () => {
    const record = { theme: "dark" };
    const plan = planLocalServerUse(server({ configuredProviderId: "custom:s9" }), record, "new");
    expect(plan).toEqual({ providerId: "custom:s9", record });
  });

  it("moves the catalog URL of LM Studio and Ollama", () => {
    const lm = server({ kind: "lmstudio", baseUrl: "http://localhost:1234/v1" });
    expect(planLocalServerUse(lm, { a: 1 }, "new")).toEqual({
      providerId: "lmstudio",
      record: { a: 1, lmStudioBaseUrl: "http://localhost:1234/v1" }
    });
    const ollama = server({ kind: "ollama", baseUrl: "http://localhost:11434/v1" });
    expect(planLocalServerUse(ollama, {}, "new").record).toEqual({
      ollamaBaseUrl: "http://localhost:11434/v1"
    });
  });

  it("moves llama.cpp's base URL in the per-provider map", () => {
    const llama = server({
      kind: "llamacpp",
      name: "llama.cpp",
      baseUrl: "http://127.0.0.1:8080/v1"
    });
    expect(planLocalServerUse(llama, { providerBaseUrls: { zai: "x" } }, "new")).toEqual({
      providerId: "llamacpp",
      record: { providerBaseUrls: { zai: "x", llamacpp: "http://127.0.0.1:8080/v1" } }
    });
  });

  it("appends a custom slot for any other server", () => {
    const plan = planLocalServerUse(server({}), { customProviders: [] }, "n1");
    expect(plan.providerId).toBe("custom:n1");
    expect(plan.record.customProviders).toEqual([
      { id: "n1", name: "vLLM", baseUrl: "http://127.0.0.1:8000/v1" }
    ]);
  });

  it("reuses a slot that already holds the URL instead of adding another", () => {
    const record = {
      customProviders: [{ id: "old", name: "Mine", baseUrl: "http://localhost:8000/v1/" }]
    };
    const plan = planLocalServerUse(server({}), record, "n1");
    expect(plan).toEqual({ providerId: "custom:old", record });
  });
});

describe("configuredProviderOf", () => {
  it("names the provider a server row stands for, or none", () => {
    expect(configuredProviderOf(server({ kind: "ollama" }))).toBe("ollama");
    expect(configuredProviderOf(server({ configuredProviderId: "custom:s9" }))).toBe("custom:s9");
    expect(configuredProviderOf(server({}))).toBeNull();
  });
});
