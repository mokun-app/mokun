import { describe, expect, it } from "vitest";

import {
  requestContextIdentityKey,
  resolveEndpointDialect,
  servingCapabilityIdentityKey
} from "./request-context-identity.js";
import { PromptStabilityMonitor } from "../agent/orchestrator/prompt-stability.js";

describe("request context identity", () => {
  const base = {
    provider: "local-serving-stack",
    endpointDialect: "http://127.0.0.1:1234/v1",
    modelId: "qwen",
    messageDialect: "openai-chat",
    toolDialect: "native",
    reasoningDialect: "thinking:on",
    systemControlPolicy: "leading_only",
    toolSchemaVersion: 3
  } as const;

  it("is stable for equivalent identities and changes at model boundaries", () => {
    expect(requestContextIdentityKey({ ...base })).toBe(requestContextIdentityKey({ ...base }));
    expect(requestContextIdentityKey({ ...base, modelId: "gemma" })).not.toBe(
      requestContextIdentityKey({ ...base })
    );
    expect(requestContextIdentityKey({ ...base, toolSchemaVersion: 4 })).not.toBe(
      requestContextIdentityKey({ ...base })
    );
  });

  it("keeps endpoint identity free of credentials and query strings", () => {
    expect(resolveEndpointDialect("https://user:secret@example.test:443/v1?api_key=hidden")).toBe(
      "https://example.test/v1"
    );
    expect(resolveEndpointDialect(undefined)).toBe("unknown");
  });

  it("keys learned serving capabilities by provider, endpoint, and model alias", () => {
    const localA = servingCapabilityIdentityKey("same-alias", {
      provider: "local",
      endpointUrl: "http://127.0.0.1:1234/v1?key=secret"
    });
    expect(
      servingCapabilityIdentityKey("same-alias", {
        provider: "local",
        endpointUrl: "http://127.0.0.1:1234/v1"
      })
    ).toBe(localA);
    expect(
      servingCapabilityIdentityKey("same-alias", {
        provider: "local",
        endpointUrl: "http://127.0.0.1:1235/v1"
      })
    ).not.toBe(localA);
    expect(
      servingCapabilityIdentityKey("same-alias", {
        provider: "other",
        endpointUrl: "http://127.0.0.1:1234/v1"
      })
    ).not.toBe(localA);
  });

  it("covers a Qwen to Gemma to Qwen boundary without reusing an identity key", () => {
    const identities = [
      { ...base, modelId: "Qwen3.6-27B-8bit" },
      { ...base, modelId: "Gemma-4-31B-it", systemControlPolicy: "leading_or_interleaved" },
      { ...base, modelId: "Qwen3.6-27B-8bit" }
    ];
    const keys = identities.map(requestContextIdentityKey);
    expect(new Set(keys).size).toBe(2);
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys[0]).toBe(keys[2]);
  });

  it("clears prefix baselines when the request context identity changes", () => {
    const monitor = new PromptStabilityMonitor();
    monitor.observe("constitution", "qwen-prefix");
    monitor.observe("constitution", "qwen-prefix");
    monitor.resetForContextIdentity();
    expect(monitor.observe("constitution", "qwen-prefix")).toBeNull();
  });
});
