import { afterEach, describe, expect, it, vi } from "vitest";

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

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetModelsDevCatalogCache();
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

  it("keeps a known family row on a self-hosted server without any lookup", async () => {
    const fetchMock = stubCatalog();
    const identity = { provider: "zai", endpointUrl: LOOPBACK };
    const row = resolveServingModelRuntimeProfile("glm-4.7", identity);
    const profile = await resolvePrimedServingProfile("glm-4.7", identity);
    expect(profile.maxContextTokens).toBe(row.maxContextTokens);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("primes again once the catalog's retry cooldown passed after an outage", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const identity = { provider: "zai", endpointUrl: HOSTED };
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(async () => new Response(JSON.stringify(catalog)));
    vi.stubGlobal("fetch", fetchMock);
    const row = resolveServingModelRuntimeProfile("glm-4.7", identity).maxContextTokens;

    expect((await resolvePrimedServingProfile("glm-4.7", identity)).maxContextTokens).toBe(row);
    await resolvePrimedServingProfile("glm-4.7", identity);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 60_000);
    expect((await resolvePrimedServingProfile("glm-4.7", identity)).maxContextTokens).toBe(204_800);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
