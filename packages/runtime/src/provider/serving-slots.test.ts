import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  capToServingSlots,
  clearServingSlotsCache,
  parseLlamaCppTotalSlots,
  resolveModelServingSlots,
  servingLane,
  sharesSerialLane,
  servingLocality
} from "./serving-slots.js";

beforeEach(clearServingSlotsCache);

function props(body: unknown, ok = true): typeof fetch {
  return vi.fn(
    async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 })
  ) as unknown as typeof fetch;
}

describe("parseLlamaCppTotalSlots", () => {
  it("reads total_slots and refuses anything else", () => {
    expect(parseLlamaCppTotalSlots({ total_slots: 4 })).toBe(4);
    expect(parseLlamaCppTotalSlots({ total_slots: 0 })).toBeNull();
    expect(parseLlamaCppTotalSlots({ total_slots: "2" })).toBeNull();
    expect(parseLlamaCppTotalSlots({ default_generation_settings: {} })).toBeNull();
    expect(parseLlamaCppTotalSlots(null)).toBeNull();
  });
});

describe("servingLocality", () => {
  it("follows the serving class, not the model", () => {
    expect(servingLocality({ provider: "custom", baseUrl: "http://127.0.0.1:8080/v1" })).toBe(
      "local"
    );
    expect(servingLocality({ provider: "lmstudio", baseUrl: "http://192.168.1.20:1234/v1" })).toBe(
      "local"
    );
    expect(servingLocality({ provider: "anthropic", baseUrl: "https://api.anthropic.com" })).toBe(
      "remote"
    );
    expect(servingLocality({ provider: "custom", baseUrl: "https://llm.example.org/v1" })).toBe(
      "remote"
    );
    expect(servingLocality({ provider: "custom", baseUrl: "" })).toBe("unknown");
  });
});

describe("resolveModelServingSlots", () => {
  it("knows its own engine's one slot whether or not it runs", async () => {
    const fetchImpl = props({}, false);
    const own = { provider: "mokun", baseUrl: "http://127.0.0.1:41999/v1" };
    expect(await resolveModelServingSlots(own, fetchImpl)).toEqual({ locality: "local", slots: 1 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("asks a local server's /props for its slots", async () => {
    const fetchImpl = props({ total_slots: 1 });
    const result = await resolveModelServingSlots(
      { provider: "custom", baseUrl: "http://127.0.0.1:8080/v1", apiKey: "k" },
      fetchImpl
    );
    expect(result).toEqual({ locality: "local", slots: 1 });
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:8080/props");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer k");
  });

  it("reports unknown slots when the server does not answer", async () => {
    const failing = vi.fn(async () => {
      throw new Error("connection refused");
    }) as unknown as typeof fetch;
    const base = { provider: "custom", baseUrl: "http://127.0.0.1:8080/v1" };
    expect(await resolveModelServingSlots(base, failing)).toEqual({
      locality: "local",
      slots: null
    });
    expect(await resolveModelServingSlots(base, props({}, false))).toEqual({
      locality: "local",
      slots: null
    });
  });

  it("never probes a remote or unknown endpoint", async () => {
    const fetchImpl = props({ total_slots: 8 });
    expect(
      await resolveModelServingSlots(
        { provider: "openai", baseUrl: "https://api.openai.com/v1" },
        fetchImpl
      )
    ).toEqual({ locality: "remote", slots: null });
    expect(await resolveModelServingSlots({ provider: "custom", baseUrl: "" }, fetchImpl)).toEqual({
      locality: "unknown",
      slots: null
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("servingLane", () => {
  it("gates a local server with one slot or an unknown count, never a remote or multi-slot one", () => {
    const lane = (gated: boolean) => ({ warn: gated, gated });
    expect(servingLane({ locality: "local", slots: 1 })).toEqual(lane(true));
    expect(servingLane({ locality: "local", slots: null })).toEqual(lane(true));
    expect(servingLane({ locality: "local", slots: 4 })).toEqual(lane(false));
    expect(servingLane({ locality: "remote", slots: null })).toEqual(lane(false));
    expect(servingLane({ locality: "unknown", slots: null })).toEqual(lane(false));
  });
});

describe("sharesSerialLane", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const gateway = (url: string): Parameters<typeof sharesSerialLane>[0] => ({
    getEndpointUrl: () => url,
    getProviderIdentity: () => "custom",
    getProbeHeaders: () => ({})
  });

  it("is true only for the same one-slot local endpoint", async () => {
    clearServingSlotsCache();
    vi.stubGlobal("fetch", props({ total_slots: 1 }));
    const chat = gateway("http://127.0.0.1:18080/v1");
    expect(await sharesSerialLane(chat, gateway("http://127.0.0.1:18080/v1"))).toBe(true);
    expect(await sharesSerialLane(chat, gateway("http://127.0.0.1:18081/v1"))).toBe(false);
  });

  it("is false when the server reports several slots or says nothing", async () => {
    clearServingSlotsCache();
    vi.stubGlobal("fetch", props({ total_slots: 4 }));
    const chat = gateway("http://127.0.0.1:18090/v1");
    expect(await sharesSerialLane(chat, chat)).toBe(false);
    clearServingSlotsCache();
    vi.stubGlobal("fetch", props({}));
    expect(await sharesSerialLane(chat, chat)).toBe(false);
  });
});

describe("resolveModelServingSlots cache", () => {
  const input = { provider: "custom", baseUrl: "http://127.0.0.1:18080/v1" };

  it("asks the server once per window and asks again after it", async () => {
    clearServingSlotsCache();
    const fetchImpl = props({ total_slots: 3 });
    expect((await resolveModelServingSlots(input, fetchImpl, 0)).slots).toBe(3);
    expect((await resolveModelServingSlots(input, fetchImpl, 1_000)).slots).toBe(3);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await resolveModelServingSlots(input, fetchImpl, 3_600_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not keep an answer that says nothing", async () => {
    clearServingSlotsCache();
    const fetchImpl = props({}, false);
    expect((await resolveModelServingSlots(input, fetchImpl, 0)).slots).toBeNull();
    await resolveModelServingSlots(input, fetchImpl, 1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("capToServingSlots", () => {
  it("sends one request at a time on a single-slot local server", () => {
    expect(capToServingSlots(4, { locality: "local", slots: 1 })).toBe(1);
  });

  it("treats a local server that does not say as single", () => {
    expect(capToServingSlots(4, { locality: "local", slots: null })).toBe(1);
  });

  it("lowers the requested count to the slots a local server decodes", () => {
    expect(capToServingSlots(8, { locality: "local", slots: 4 })).toBe(4);
    expect(capToServingSlots(2, { locality: "local", slots: 4 })).toBe(2);
  });

  it("keeps the requested count for hosted or unknown endpoints", () => {
    expect(capToServingSlots(3, { locality: "remote", slots: null })).toBe(3);
    expect(capToServingSlots(3, { locality: "unknown", slots: null })).toBe(3);
  });
});
