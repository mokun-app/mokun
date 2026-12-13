import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ModelDiscoveryService } from "../models/model-discovery-service.js";
import { fetchContextWindow } from "../models/context-window-discovery.js";
import { parseAnthropicModelServingCatalog } from "../models/serving-model-discovery.js";
import {
  getServingModelDescriptor,
  recordServingModelDescriptor,
  resetServingModelDescriptors
} from "../models/serving-model-registry.js";
import { AnthropicGateway } from "./anthropic-gateway.js";

let server: Server | null = null;

afterEach(async () => {
  resetServingModelDescriptors();
  vi.restoreAllMocks();
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server!.close((err) => (err ? reject(err) : resolve()));
  });
  server = null;
});

const OPUS_ROW = {
  type: "model",
  id: "claude-opus-5-5",
  display_name: "Claude Opus 5.5",
  max_input_tokens: 1_000_000,
  max_tokens: 128_000,
  capabilities: {
    image_input: { supported: true },
    thinking: { supported: true, types: { adaptive: { supported: true } } }
  }
};

const HAIKU_ROW = {
  type: "model",
  id: "claude-haiku-4-5",
  display_name: "Claude Haiku 4.5",
  max_input_tokens: 200_000,
  max_tokens: 64_000,
  capabilities: { image_input: { supported: true }, thinking: { supported: true } }
};

async function serve(
  respond: (url: string) => { status: number; body: unknown }
): Promise<{ baseUrl: string; seen: Array<{ url: string; headers: IncomingHttpHeaders }> }> {
  const seen: Array<{ url: string; headers: IncomingHttpHeaders }> = [];
  server = createServer((req, res) => {
    seen.push({ url: req.url ?? "", headers: req.headers });
    const { status, body } = respond(req.url ?? "");
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  const port = await new Promise<number>((resolve, reject) => {
    server!.once("error", reject);
    server!.listen(0, "127.0.0.1", () => {
      const address = server!.address();
      if (!address || typeof address === "string") {
        reject(new Error("Expected TCP address"));
        return;
      }
      resolve(address.port);
    });
  });
  return { baseUrl: `http://127.0.0.1:${port}`, seen };
}

function gateway(baseUrl: string): AnthropicGateway {
  return new AnthropicGateway({
    baseUrl,
    apiKey: "sk-ant-test",
    requestTimeoutMs: 10_000,
    maxRetries: 0
  });
}

describe("AnthropicGateway model listing", () => {
  it("pages through /v1/models and records each model's serving descriptor", async () => {
    const { baseUrl, seen } = await serve((url) =>
      url.includes("after_id=")
        ? { status: 200, body: { data: [HAIKU_ROW], has_more: false, last_id: HAIKU_ROW.id } }
        : { status: 200, body: { data: [OPUS_ROW], has_more: true, last_id: OPUS_ROW.id } }
    );

    const models = await gateway(baseUrl).listModels();

    expect(models.map((model) => model.id)).toEqual(["claude-opus-5-5", "claude-haiku-4-5"]);
    expect(seen.map((request) => request.url)).toEqual([
      "/v1/models?limit=1000",
      "/v1/models?limit=1000&after_id=claude-opus-5-5"
    ]);
    expect(seen[0]!.headers["x-api-key"]).toBe("sk-ant-test");
    expect(models[0]!.serving?.contextTokens.value).toBe(1_000_000);
    expect(models[0]!.serving?.capabilities.vision.value).toBe(true);
    expect(models[0]!.serving?.capabilities.reasoning.value).toBe(true);
    // Tool support is not a listing field; the descriptor makes no claim.
    expect(models[0]!.serving?.capabilities.toolUse.status).toBe("not-reported");
    const recorded = getServingModelDescriptor(baseUrl, "claude-haiku-4-5");
    expect(recorded?.source).toBe("anthropic-models");
    expect(recorded?.contextTokens.value).toBe(200_000);
  });

  it("offers the static current-model list only when the listing is unreachable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { baseUrl } = await serve(() => ({
      status: 404,
      body: { type: "error", error: { type: "not_found_error", message: "no listing" } }
    }));

    const models = await gateway(baseUrl).listModels();

    expect(models.map((model) => model.id)).toEqual(
      expect.arrayContaining(["claude-opus-5-5", "claude-haiku-5-5", "claude-haiku-4-5"])
    );
    expect(models.every((model) => model.serving === undefined)).toBe(true);
    expect(getServingModelDescriptor(baseUrl, "claude-opus-5-5")).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("exposes the failure and no live catalog when the listing is rejected", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { baseUrl } = await serve(() => ({
      status: 401,
      body: {
        type: "error",
        error: { type: "authentication_error", message: "x-api-key header is required" }
      }
    }));
    const target = gateway(baseUrl);

    expect((await target.listModels()).length).toBeGreaterThan(0);

    expect(target.knownModelCatalog()).toBeUndefined();
    expect(target.modelListFailure()).toContain("x-api-key header is required");
    expect(target.modelListFailureStatus()).toBe(401);
  });

  it("stamps the live catalog on a complete listing and clears an earlier failure", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let status = 401;
    const { baseUrl } = await serve(() =>
      status === 200
        ? { status, body: { data: [OPUS_ROW], has_more: false, last_id: OPUS_ROW.id } }
        : {
            status,
            body: { type: "error", error: { type: "authentication_error", message: "no" } }
          }
    );
    const target = gateway(baseUrl);
    await target.listModels();
    status = 200;
    const before = Date.now();

    await target.listModels();

    expect(target.modelListFailure()).toBeUndefined();
    expect(target.modelListFailureStatus()).toBeUndefined();
    expect(target.knownModelCatalog()?.ids).toEqual(["claude-opus-5-5"]);
    expect(target.knownModelCatalog()!.fetchedAt).toBeGreaterThanOrEqual(before);
  });

  it("context discovery falls back to the authenticated listing for the hosted URL", async () => {
    const hosted = "https://api.anthropic.com";
    // The unauthenticated window probe gets a 401 from Anthropic.
    const unauthenticated = async () => ({ ok: false, json: async () => ({}) });
    expect(
      await fetchContextWindow(hosted, "claude-opus-5-5", { fetchImpl: unauthenticated })
    ).toBeUndefined();

    recordServingModelDescriptor(
      hosted,
      parseAnthropicModelServingCatalog({ data: [OPUS_ROW] }, "claude-opus-5-5")!
    );

    expect(
      await fetchContextWindow(hosted, "claude-opus-5-5", { fetchImpl: unauthenticated })
    ).toEqual({ contextTokens: 1_000_000, source: "provider-model" });
  });
});

describe("AnthropicGateway behind ModelDiscoveryService", () => {
  function discovery(target: AnthropicGateway): ModelDiscoveryService {
    return new ModelDiscoveryService({
      resolveGateway: () => target,
      defaultProvider: () => "anthropic",
      now: () => Date.now()
    });
  }

  it("records a rejected listing as a failure, keeps the picker list, and retries", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let status = 401;
    const { baseUrl } = await serve(() =>
      status === 200
        ? { status, body: { data: [OPUS_ROW, HAIKU_ROW], has_more: false, last_id: HAIKU_ROW.id } }
        : {
            status,
            body: {
              type: "error",
              error: { type: "authentication_error", message: "x-api-key header is required" }
            }
          }
    );
    const service = discovery(gateway(baseUrl));

    const rejected = await service.refresh("anthropic", "explicit");

    expect(rejected.catalog?.source).not.toBe("live");
    expect(rejected.catalog?.models.map((model) => model.id)).toContain("claude-haiku-5-5");
    expect(rejected.error).toContain("x-api-key header is required");
    expect(service.statusRows()[0]).toMatchObject({
      lastError: expect.stringContaining("x-api-key")
    });
    expect(getServingModelDescriptor(baseUrl, "claude-opus-5-5")).toBeUndefined();

    status = 200;
    const accepted = await service.refresh("anthropic", "explicit");

    expect(accepted.catalog?.source).toBe("live");
    expect(accepted.error).toBeNull();
    expect(accepted.catalog?.models.map((model) => model.id)).toEqual([
      "claude-opus-5-5",
      "claude-haiku-4-5"
    ]);
    expect(getServingModelDescriptor(baseUrl, "claude-opus-5-5")?.contextTokens.value).toBe(
      1_000_000
    );
  });
});

describe("AnthropicGateway ping", () => {
  const rejection = (type: string) => ({
    type: "error",
    error: { type, message: "request refused" }
  });

  it.each([401, 403])("is false when the listing is refused with %i", async (status) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { baseUrl } = await serve(() => ({ status, body: rejection("authentication_error") }));

    expect(await gateway(baseUrl).ping()).toBe(false);
  });

  it("is true for a proxy without /v1/models", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { baseUrl } = await serve(() => ({ status: 404, body: rejection("not_found_error") }));

    expect(await gateway(baseUrl).ping()).toBe(true);
  });

  it("is true when the listing succeeds", async () => {
    const { baseUrl } = await serve(() => ({
      status: 200,
      body: { data: [OPUS_ROW], has_more: false, last_id: OPUS_ROW.id }
    }));

    expect(await gateway(baseUrl).ping()).toBe(true);
  });

  it("is false when the endpoint cannot be reached", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { baseUrl } = await serve(() => ({ status: 200, body: {} }));
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = null;

    expect(await gateway(baseUrl).ping()).toBe(false);
  });

  it("recovers once the key is accepted", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let status = 401;
    const { baseUrl } = await serve(() =>
      status === 200
        ? { status, body: { data: [OPUS_ROW], has_more: false, last_id: OPUS_ROW.id } }
        : { status, body: rejection("authentication_error") }
    );
    const target = gateway(baseUrl);
    expect(await target.ping()).toBe(false);

    status = 200;

    expect(await target.ping()).toBe(true);
  });
});
