import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { listingFacts } from "./model-listing-facts.js";
import { ReasoningCapabilityCache } from "./reasoning-capability-cache.js";

describe("ReasoningCapabilityCache", () => {
  it("keeps the same model id isolated across endpoints", async () => {
    const cache = new ReasoningCapabilityCache();
    const responder = (options: string[]) => async () => ({
      ok: true,
      json: async () => ({
        models: [{ key: "alias", capabilities: { reasoning: { allowed_options: options } } }]
      })
    });

    await cache.refresh("http://localhost:1111/v1", {
      fetchImpl: responder(["off", "on"])
    });
    await cache.refresh("http://localhost:2222/v1", {
      fetchImpl: responder(["on"])
    });

    expect(cache.get("alias", "http://localhost:1111/v1")?.canDisable).toBe(true);
    expect(cache.get("alias", "http://localhost:2222/v1")?.canDisable).toBe(false);
  });

  it("negative-caches empty refresh attempts", async () => {
    let calls = 0;
    const cache = new ReasoningCapabilityCache(60_000, 60_000);
    const fetchImpl = async () => {
      calls += 1;
      return {
        ok: true,
        json: async () => ({ models: [] })
      };
    };

    // One refresh = /v1/models (declared levels) + the two LM Studio native
    // routes + the served template (`/props`).
    await cache.refresh("http://localhost:1234/v1", { fetchImpl });
    await cache.refresh("http://localhost:1234/v1", { fetchImpl });
    expect(calls).toBe(4);

    await cache.refresh("http://localhost:1234/v1", { fetchImpl, force: true });
    expect(calls).toBe(8);
  });
});

describe("ReasoningCapabilityCache after the first probe", () => {
  const BASE = "http://127.0.0.1:1235/v1";
  const splash27b = {
    id: "local/Swift-Qwen3.8-27B-Q4_K_L",
    reasoning_efforts: ["none", "low", "medium", "xhigh"],
    default_reasoning_effort: "xhigh",
    reasoning_effort_aliases: { minimal: "low", high: "xhigh", max: "xhigh" }
  };
  const splash35b = {
    id: "local/Qwen3.6-35B-A3B-Q8_0",
    reasoning_efforts: ["none", "high"],
    default_reasoning_effort: "high"
  };

  /** A server whose `/models` body is whatever `serving` holds when it is asked. */
  function server(serving: { data: unknown[] } | Error) {
    const state = { serving, urls: [] as string[] };
    const fetchImpl = async (url: string) => {
      state.urls.push(url);
      if (state.serving instanceof Error) throw state.serving;
      const body = state.serving;
      return { ok: true, json: async () => ({ data: [...body.data] }) };
    };
    return { state, fetchImpl };
  }
  const modelsFetches = (urls: string[]) => urls.filter((url) => url === `${BASE}/models`);

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("late server: a miss probes again and fills once the server answers", async () => {
    const cache = new ReasoningCapabilityCache(60_000, 30_000);
    const remote = server(new Error("connection refused"));
    await cache.refresh(BASE, { fetchImpl: remote.fetchImpl });
    expect(cache.get(splash27b.id, BASE)).toBeUndefined();

    remote.state.serving = { data: [splash27b] };
    const found = await cache.ensure(BASE, splash27b.id, { fetchImpl: remote.fetchImpl });
    expect(found?.allowedOptions).toEqual(["none", "low", "medium", "xhigh"]);
    expect(cache.get(splash27b.id, BASE)?.defaultOption).toBe("xhigh");
  });

  it("model swap: a held listing without the model is no answer, the server is asked", async () => {
    const held = [splash35b].map((row) => listingFacts(row)!);
    const cache = new ReasoningCapabilityCache(60_000, 30_000, () => held);
    const remote = server({ data: [splash35b, splash27b] });
    await cache.refresh(BASE, { fetchImpl: remote.fetchImpl });
    expect(remote.state.urls).toEqual([]);
    expect(cache.isFresh(BASE)).toBe(true);
    expect(cache.get(splash27b.id, BASE)).toBeUndefined();

    const found = await cache.ensure(BASE, splash27b.id, { fetchImpl: remote.fetchImpl });
    expect(modelsFetches(remote.state.urls)).toHaveLength(1);
    expect(found?.aliases).toEqual({ minimal: "low", high: "xhigh", max: "xhigh" });
    expect(cache.get(splash35b.id, BASE)?.allowedOptions).toEqual(["none", "high"]);
  });

  it("no fetch storm: an undeclared model is probed once per failure window", async () => {
    const cache = new ReasoningCapabilityCache(60_000, 30_000);
    const remote = server({ data: [splash35b, { id: "local/plain" }] });
    await cache.refresh(BASE, { fetchImpl: remote.fetchImpl });
    const before = modelsFetches(remote.state.urls).length;

    for (let i = 0; i < 5; i += 1) {
      await cache.ensure(BASE, "local/plain", { fetchImpl: remote.fetchImpl });
    }
    expect(modelsFetches(remote.state.urls).length - before).toBe(1);

    vi.advanceTimersByTime(31_000);
    await cache.ensure(BASE, "local/plain", { fetchImpl: remote.fetchImpl });
    expect(modelsFetches(remote.state.urls).length - before).toBe(2);
  });

  it("shares one fetch between concurrent lookups of the same model", async () => {
    const cache = new ReasoningCapabilityCache();
    const remote = server({ data: [splash27b] });
    const both = await Promise.all([
      cache.ensure(BASE, splash27b.id, { fetchImpl: remote.fetchImpl }),
      cache.ensure(BASE, splash27b.id, { fetchImpl: remote.fetchImpl })
    ]);
    expect(both.map((cap) => cap?.source)).toEqual(["declared", "declared"]);
    expect(modelsFetches(remote.state.urls)).toHaveLength(1);
  });

  it("tells listeners only when a probe stored something new", async () => {
    const cache = new ReasoningCapabilityCache(60_000, 0);
    const remote = server({ data: [splash35b] });
    let notified = 0;
    cache.onChange(() => (notified += 1));

    await cache.refresh(BASE, { fetchImpl: remote.fetchImpl });
    await cache.refresh(BASE, { fetchImpl: remote.fetchImpl, force: true });
    expect(notified).toBe(1);

    remote.state.serving = { data: [splash35b, splash27b] };
    await cache.ensure(BASE, splash27b.id, { fetchImpl: remote.fetchImpl });
    expect(notified).toBe(2);
  });
});
