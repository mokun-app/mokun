import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchDeclaredReasoningLevels,
  fetchLmStudioReasoningCapabilities,
  parseDeclaredReasoningLevels,
  parseReasoningCapability,
  ReasoningCapabilityCache
} from "./lmstudio-reasoning-capabilities.js";
import { listingFacts } from "./model-listing-facts.js";

describe("parseReasoningCapability", () => {
  it("maps a binary on/off model to canDisable with a 'none' wire value", () => {
    const cap = parseReasoningCapability({
      reasoning: { allowed_options: ["off", "on"], default: "on" }
    });
    expect(cap).toEqual({
      source: "lmstudio",
      canDisable: true,
      alwaysOn: false,
      supportsEffortLevels: false,
      disableEffort: "none",
      allowedOptions: ["off", "on"]
    });
  });

  it("flags graded effort levels", () => {
    const cap = parseReasoningCapability({
      reasoning: { allowed_options: ["off", "low", "medium", "high"], default: "medium" }
    });
    expect(cap?.supportsEffortLevels).toBe(true);
    expect(cap?.canDisable).toBe(true);
  });

  it("treats reasoning present with no off as always-on", () => {
    const cap = parseReasoningCapability({ reasoning: { allowed_options: ["on"], default: "on" } });
    expect(cap?.alwaysOn).toBe(true);
    expect(cap?.canDisable).toBe(false);
    expect(cap?.disableEffort).toBeUndefined();
  });

  it("returns undefined when no reasoning capability is advertised", () => {
    expect(parseReasoningCapability({ vision: true })).toBeUndefined();
    expect(parseReasoningCapability(undefined)).toBeUndefined();
  });
});

describe("fetchLmStudioReasoningCapabilities", () => {
  it("derives the native endpoint from the /v1 base url and parses models", async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls.push(url);
      return {
        ok: true,
        json: async () => ({
          models: [
            {
              key: "qwen/qwen3.6-35b-a3b",
              capabilities: { reasoning: { allowed_options: ["off", "on"], default: "on" } }
            },
            { key: "some-instruct", capabilities: { vision: true } }
          ]
        })
      };
    };

    const map = await fetchLmStudioReasoningCapabilities("http://localhost:1234/v1", {
      fetchImpl
    });

    expect(calls[0]).toBe("http://localhost:1234/api/v1/models");
    expect(map.get("qwen/qwen3.6-35b-a3b")?.canDisable).toBe(true);
    expect(map.has("some-instruct")).toBe(false);
  });

  it("returns an empty map when the provider is not reachable", async () => {
    const fetchImpl = async () => {
      throw new Error("connection refused");
    };
    const map = await fetchLmStudioReasoningCapabilities("http://localhost:9999/v1", {
      fetchImpl
    });
    expect(map.size).toBe(0);
  });
});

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

describe("server-declared reasoning levels (/v1/models)", () => {
  const splash27b = {
    id: "local/Qwen3.8-27B-Q4_K_M",
    reasoning_efforts: ["none", "low", "medium", "xhigh"],
    default_reasoning_effort: "xhigh",
    reasoning_effort_aliases: { minimal: "low", high: "xhigh", max: "xhigh" }
  };
  const splash35b = {
    id: "local/Qwen3.6-35B-A3B-Q8_0",
    reasoning_efforts: ["none", "high"],
    default_reasoning_effort: "high",
    reasoning_effort_aliases: { minimal: "high", low: "high", medium: "high", xhigh: "high" }
  };

  it("takes the declared levels, default and aliases as they are", () => {
    expect(parseDeclaredReasoningLevels(splash27b)).toEqual({
      source: "declared",
      canDisable: true,
      alwaysOn: false,
      supportsEffortLevels: true,
      allowedOptions: ["none", "low", "medium", "xhigh"],
      disableEffort: "none",
      defaultOption: "xhigh",
      aliases: { minimal: "low", high: "xhigh", max: "xhigh" }
    });
    const onOff = parseDeclaredReasoningLevels(splash35b);
    expect(onOff?.allowedOptions).toEqual(["none", "high"]);
    expect(onOff?.supportsEffortLevels).toBe(false);
    expect(parseDeclaredReasoningLevels({ id: "x" })).toBeUndefined();
  });

  it("probes /v1/models with the gateway's auth and wins over LM Studio's listing", async () => {
    const seen: Array<{ url: string; headers?: Record<string, string> }> = [];
    const fetchImpl = async (url: string, init?: { headers?: Record<string, string> }) => {
      seen.push({ url, ...(init?.headers ? { headers: init.headers } : {}) });
      return { ok: true, json: async () => ({ data: [splash27b, splash35b] }) };
    };
    const levels = await fetchDeclaredReasoningLevels("http://127.0.0.1:1235/v1/", {
      fetchImpl,
      headers: { authorization: "Bearer k" }
    });
    expect(seen).toEqual([
      { url: "http://127.0.0.1:1235/v1/models", headers: { authorization: "Bearer k" } }
    ]);
    expect(levels.get("local/Qwen3.6-35B-A3B-Q8_0")?.allowedOptions).toEqual(["none", "high"]);

    const cache = new ReasoningCapabilityCache();
    await cache.refresh("http://127.0.0.1:1235/v1", {
      fetchImpl,
      headers: { authorization: "Bearer k" }
    });
    expect(cache.get("local/Qwen3.8-27B-Q4_K_M", "http://127.0.0.1:1235/v1")?.source).toBe(
      "declared"
    );
  });
});

describe("declared reasoning levels from a held listing", () => {
  const BASE = "https://api.example.test/v1";
  const body = {
    data: [
      {
        id: "splash-a",
        reasoning_efforts: ["none", "low", "high"],
        default_reasoning_effort: "low",
        reasoning_effort_aliases: { medium: "high" },
        description: "bulk"
      },
      { id: "plain-b" }
    ]
  };
  const rows = body.data.map((row) => listingFacts(row)!);

  function countingFetch() {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return { ok: true, json: async () => body };
    };
    return { urls, fetchImpl };
  }

  it("yields what the live /models body yields, without fetching", async () => {
    const live = countingFetch();
    const expected = await fetchDeclaredReasoningLevels(BASE, { fetchImpl: live.fetchImpl });
    expect([...expected.keys()]).toEqual(["splash-a"]);
    expect(live.urls).toEqual([`${BASE}/models`]);

    const held = countingFetch();
    const answer = await fetchDeclaredReasoningLevels(BASE, {
      fetchImpl: held.fetchImpl,
      listing: (url) => (url === BASE ? rows : undefined)
    });
    expect(answer).toEqual(expected);
    expect(held.urls).toEqual([]);
  });

  it("fetches when no listing is held for the URL", async () => {
    const live = countingFetch();
    const answer = await fetchDeclaredReasoningLevels(BASE, {
      fetchImpl: live.fetchImpl,
      listing: () => undefined
    });
    expect(answer.has("splash-a")).toBe(true);
    expect(live.urls).toEqual([`${BASE}/models`]);
  });

  it("ReasoningCapabilityCache reads the listing, and a forced refresh fetches", async () => {
    const cache = new ReasoningCapabilityCache(undefined, undefined, () => rows);
    const first = countingFetch();
    await cache.refresh(BASE, { fetchImpl: first.fetchImpl });
    expect(cache.get("splash-a", BASE)?.allowedOptions).toEqual(["none", "low", "high"]);
    expect(first.urls).toEqual([]);

    const forced = countingFetch();
    await cache.refresh(BASE, { fetchImpl: forced.fetchImpl, force: true });
    expect(forced.urls).toEqual([`${BASE}/models`]);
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
