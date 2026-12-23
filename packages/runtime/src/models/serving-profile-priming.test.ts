import { afterEach, describe, expect, it, vi } from "vitest";

import { resetHuggingFaceModelCache } from "./huggingface-model-identity.js";
import { resolveServingModelRuntimeProfile } from "./model-runtime-profile.js";
import { resetModelsDevCatalogCache } from "./models-dev-catalog.js";
import { resolvePrimedServingProfile } from "./serving-profile-priming.js";

// The offline fallback must not hide an outage in these tests.
vi.mock("./models-dev-snapshot.json", () => ({ default: undefined }));

const catalog = {
  zai: { models: { "glm-4.7": { id: "glm-4.7", limit: { context: 204_800 } } } }
};
const HOSTED = "https://api.example.test/v4";
const LOOPBACK = "http://127.0.0.1:1235/v1";

function stubCatalog() {
  const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify(catalog)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const modelList = {
  "zhipuai/glm-4.7": { id: "zhipuai/glm-4.7", limit: { context: 202_752 } },
  "lab/sample-9b": {
    id: "lab/sample-9b",
    modalities: { input: ["text", "image"] },
    limit: { context: 300_000 },
    weights: [{ url: "https://huggingface.co/lab/Sample-9B" }]
  }
};

function stubList(hubCard?: object) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.startsWith("https://models.dev/")) return new Response(JSON.stringify(modelList));
    const isCard = hubCard && url.startsWith("https://huggingface.co/api/");
    return isCard ? new Response(JSON.stringify(hubCard)) : new Response("", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetModelsDevCatalogCache();
  resetHuggingFaceModelCache();
});

describe("resolvePrimedServingProfile", () => {
  it("gives a known family row on a hosted endpoint the provider's window", async () => {
    const identity = { provider: "zai", endpointUrl: HOSTED };
    const row = resolveServingModelRuntimeProfile("glm-4.7", identity).maxContextTokens;
    expect(row).not.toBe(204_800);

    stubCatalog();
    expect((await resolvePrimedServingProfile("glm-4.7", identity)).maxContextTokens).toBe(204_800);
  });

  it("asks models.dev once per pick, not once per turn", async () => {
    const fetchMock = stubCatalog();
    const identity = { provider: "zai", endpointUrl: HOSTED };
    await resolvePrimedServingProfile("glm-4.7", identity);
    await resolvePrimedServingProfile("glm-4.7", identity);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("describes weights on the user's own server by the model's record, not its family row", async () => {
    const fetchMock = stubList();
    const identity = { provider: "llamacpp", endpointUrl: LOOPBACK };
    const row = resolveServingModelRuntimeProfile("glm-4.7-Q4_K_M.gguf", identity);
    expect(row.maxContextTokens).not.toBe(202_752);

    const profile = await resolvePrimedServingProfile("glm-4.7-Q4_K_M.gguf", identity);
    expect(profile.label).toBe(row.label);
    expect(profile.maxContextTokens).toBe(202_752);
    // The list is fetched whole; no request names the user's model.
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["https://models.dev/models.json"]);
  });

  it("describes an unlisted fine-tune by the model the Hub says it was made from", async () => {
    stubList({ id: "acme/Tuned-9B-GGUF", tags: ["base_model:quantized:lab/Sample-9B"] });
    const profile = await resolvePrimedServingProfile("acme/Tuned-9B-GGUF", {
      provider: "llamacpp",
      endpointUrl: LOOPBACK
    });
    expect(profile.maxContextTokens).toBe(300_000);
    expect(profile.supportsVision).toBe(true);
  });

  it("primes again once the catalog's retry cooldown passed after an outage", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const identity = { provider: "zai", endpointUrl: HOSTED };
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(async () => new Response(JSON.stringify(catalog)));
    vi.stubGlobal("fetch", fetchMock);
    const catalogCalls = () =>
      fetchMock.mock.calls.filter(([url]) => url === "https://models.dev/api.json").length;
    const row = resolveServingModelRuntimeProfile("glm-4.7", identity).maxContextTokens;

    expect((await resolvePrimedServingProfile("glm-4.7", identity)).maxContextTokens).toBe(row);
    await resolvePrimedServingProfile("glm-4.7", identity);
    expect(catalogCalls()).toBe(1);

    vi.setSystemTime(Date.now() + 60_000);
    expect((await resolvePrimedServingProfile("glm-4.7", identity)).maxContextTokens).toBe(204_800);
    expect(catalogCalls()).toBe(2);
  });
});
