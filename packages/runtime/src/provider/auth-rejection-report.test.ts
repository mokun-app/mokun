import { afterEach, describe, expect, it } from "vitest";

import { onProviderAuthRejected, reportingAuthRejections } from "./auth-rejection-report.js";
import { makeProviderHttpError } from "./openai-error-mapping.js";
import type { ProviderGateway } from "../models/provider-types.js";

const REQUEST = { model: "demo-model", messages: [{ role: "user", content: "Hello" }] };

function fakeGateway(failure: unknown): ProviderGateway {
  return {
    endpoint: "https://api.example.test/v1",
    getEndpointUrl(this: { endpoint: string }) {
      return this.endpoint;
    },
    listModels: async () => [],
    createChatCompletion: async () => {
      throw failure;
    },
    async *streamChatCompletion() {
      yield { choices: [{ index: 0, delta: { content: "Hi" } }] };
      throw failure;
    },
    ping: async () => true,
    updateConfig: () => undefined
  } as unknown as ProviderGateway;
}

describe("reportingAuthRejections", () => {
  const unsubscribes: Array<() => void> = [];
  afterEach(() => {
    for (const off of unsubscribes.splice(0)) off();
  });

  function heard(): string[] {
    const providers: string[] = [];
    unsubscribes.push(onProviderAuthRejected((provider) => providers.push(provider)));
    return providers;
  }

  it("reports a 401 from a completion and rethrows the same error", async () => {
    const providers = heard();
    const failure = makeProviderHttpError(401, '{"error":{"message":"invalid key"}}');
    const gateway = reportingAuthRejections(fakeGateway(failure), "openrouter", true);

    await expect(gateway.createChatCompletion(REQUEST as never)).rejects.toBe(failure);
    expect(providers).toEqual(["openrouter"]);
  });

  it("reports a 403 that ends a stream after its first chunk", async () => {
    const providers = heard();
    const gateway = reportingAuthRejections(
      fakeGateway(makeProviderHttpError(403, "forbidden")),
      "custom:team",
      true
    );
    const chunks: unknown[] = [];
    await expect(async () => {
      for await (const chunk of gateway.streamChatCompletion(REQUEST as never)) chunks.push(chunk);
    }).rejects.toThrow("403");
    expect(chunks).toHaveLength(1);
    expect(providers).toEqual(["custom:team"]);
  });

  it("stays quiet for other statuses and for errors without one", async () => {
    const providers = heard();
    for (const failure of [makeProviderHttpError(500, "busy"), new Error("socket hang up")]) {
      const gateway = reportingAuthRejections(fakeGateway(failure), "anthropic", true);
      await expect(gateway.createChatCompletion(REQUEST as never)).rejects.toBe(failure);
    }
    expect(providers).toEqual([]);
  });

  it("never reports a 401 to a request that carried no key", async () => {
    const providers = heard();
    const failure = makeProviderHttpError(401, "missing key");
    const gateway = reportingAuthRejections(fakeGateway(failure), "anthropic", false);

    await expect(gateway.createChatCompletion(REQUEST as never)).rejects.toBe(failure);
    expect(providers).toEqual([]);
    expect(gateway.sendsApiKey?.()).toBe(false);
  });

  it("leaves every other member the gateway's own, bound to it", () => {
    const gateway = reportingAuthRejections(fakeGateway(new Error("unused")), "openai", true);
    expect(gateway.getEndpointUrl?.()).toBe("https://api.example.test/v1");
  });
});
