import { describe, expect, it } from "vitest";

import {
  ServingAdvisoryReporter,
  evaluateServingSnapshot,
  type ServingSnapshot
} from "./serving-advisor.js";

function snapshot(overrides: Partial<ServingSnapshot> = {}): ServingSnapshot {
  return {
    modelId: "qwen3.6-35b-a3b",
    modelProfile: { label: "Qwen3.6-35B-A3B" },
    configuredPromptTokens: 104_000,
    ...overrides
  };
}

describe("evaluateServingSnapshot — KV cache", () => {
  it("flags a split KV cache and names the flag that fixes it", () => {
    const [advisory] = evaluateServingSnapshot(snapshot({ cacheHitRatio: 0.05, cacheSamples: 10 }));
    expect(advisory?.id).toBe("kv-cache-thrash");
    expect(advisory?.severity).toBe("warning");
    expect(advisory?.detail).toContain("--parallel 1");
    expect(advisory?.detail).toContain("--no-mmap");
  });

  it("stays quiet on healthy reuse", () => {
    expect(evaluateServingSnapshot(snapshot({ cacheHitRatio: 0.92, cacheSamples: 10 }))).toEqual(
      []
    );
  });

  it("waits for enough samples before judging", () => {
    expect(evaluateServingSnapshot(snapshot({ cacheHitRatio: 0.0, cacheSamples: 1 }))).toEqual([]);
  });

  it("ignores a missing ratio (remote provider, no timings)", () => {
    expect(evaluateServingSnapshot(snapshot({ cacheSamples: 20 }))).toEqual([]);
  });
});

describe("evaluateServingSnapshot — model identity", () => {
  it("warns without silently equating an unknown alias to the sole loaded model", () => {
    const [advisory] = evaluateServingSnapshot(
      snapshot({
        modelIdentity: {
          requestedModelId: "qwen-e2e",
          observedModelId: "qwen3.8-27b",
          source: "lmstudio",
          identity: {
            status: "active-candidate-conflict",
            confidence: "low",
            evidence: "sole loaded model"
          }
        }
      })
    );
    expect(advisory?.id).toBe("model-identity-conflict");
    expect(advisory?.detail).toContain("qwen3.8-27b");
    expect(advisory?.detail).toContain("explicit model reference");
  });
});

describe("evaluateServingSnapshot — context window", () => {
  it("warns when the budget exceeds what the server loaded", () => {
    const [advisory] = evaluateServingSnapshot(
      snapshot({
        configuredPromptTokens: 122_880,
        discovered: { contextTokens: 104_000, source: "lmstudio-loaded" }
      })
    );
    expect(advisory?.id).toBe("context-window-overshoot");
    expect(advisory?.detail).toContain("LM Studio");
  });

  it("points at --ctx-size for llama.cpp overshoot", () => {
    const [advisory] = evaluateServingSnapshot(
      snapshot({
        configuredPromptTokens: 122_880,
        discovered: { contextTokens: 65_536, source: "llama-cpp-props" }
      })
    );
    expect(advisory?.detail).toContain("--ctx-size");
  });

  it("mentions unused headroom as info, not a warning", () => {
    const [advisory] = evaluateServingSnapshot(
      snapshot({
        configuredPromptTokens: 32_768,
        discovered: { contextTokens: 262_144, source: "lmstudio-max" }
      })
    );
    expect(advisory?.id).toBe("context-window-underuse");
    expect(advisory?.severity).toBe("info");
  });

  it("says nothing when budget and window roughly agree", () => {
    expect(
      evaluateServingSnapshot(
        snapshot({
          configuredPromptTokens: 100_000,
          discovered: { contextTokens: 104_000, source: "llama-cpp-props" }
        })
      )
    ).toEqual([]);
  });
});

describe("evaluateServingSnapshot — speculative decoding", () => {
  const withSpec = {
    label: "Qwen3.6-35B-A3B",
    speculativeDecoding: { kind: "mtp" as const, hint: "load an -mtp variant …" }
  };

  it("surfaces an available decode-speed win", () => {
    const [advisory] = evaluateServingSnapshot(snapshot({ modelProfile: withSpec }));
    expect(advisory?.id).toBe("speculative-decoding-available");
    expect(advisory?.detail).toBe(withSpec.speculativeDecoding.hint);
  });

  it("stays quiet when the loaded model is already an MTP variant", () => {
    expect(
      evaluateServingSnapshot(snapshot({ modelId: "qwen3.6-35b-a3b-mtp", modelProfile: withSpec }))
    ).toEqual([]);
  });

  it("stays quiet for models without the capability", () => {
    expect(evaluateServingSnapshot(snapshot())).toEqual([]);
  });
});

describe("evaluateServingSnapshot — ordering", () => {
  it("puts warnings before info", () => {
    const advisories = evaluateServingSnapshot(
      snapshot({
        modelProfile: {
          label: "Qwen3.6-35B-A3B",
          speculativeDecoding: { kind: "mtp", hint: "…" }
        },
        cacheHitRatio: 0.02,
        cacheSamples: 8
      })
    );
    expect(advisories.map((advisory) => advisory.id)).toEqual([
      "kv-cache-thrash",
      "speculative-decoding-available"
    ]);
  });
});

describe("ServingAdvisoryReporter", () => {
  it("reports each advisory once", () => {
    const reporter = new ServingAdvisoryReporter();
    const bad = snapshot({ cacheHitRatio: 0.02, cacheSamples: 8 });

    expect(reporter.next(bad).map((a) => a.id)).toEqual(["kv-cache-thrash"]);
    expect(reporter.next(bad)).toEqual([]);
  });

  it("re-arms after the condition clears", () => {
    const reporter = new ServingAdvisoryReporter();
    const bad = snapshot({ cacheHitRatio: 0.02, cacheSamples: 8 });
    const good = snapshot({ cacheHitRatio: 0.9, cacheSamples: 8 });

    expect(reporter.next(bad)).toHaveLength(1);
    expect(reporter.next(good)).toEqual([]);
    expect(reporter.next(bad).map((a) => a.id)).toEqual(["kv-cache-thrash"]);
  });
});

describe("evaluateServingSnapshot — the whole request envelope", () => {
  // The real 2026-07-25 configuration: Qwen3.6-35B-A3B profile (262k
  // architecture) served by LM Studio with 122,880 loaded, prompt budget
  // 110,592, tool-loop completion 65,536.
  const served = { contextTokens: 122_880, source: "lmstudio-loaded" as const };

  it("flags prompt budget + max_tokens overshooting the served window", () => {
    const advisories = evaluateServingSnapshot(
      snapshot({
        configuredPromptTokens: 110_592,
        completionMaxTokens: 65_536,
        discovered: served
      })
    );
    const overcommit = advisories.find((a) => a.id === "context-envelope-overcommit");
    expect(overcommit?.severity).toBe("warning");
    expect(overcommit?.title).toContain("53248");
  });

  it("stays quiet when the whole envelope fits", () => {
    const advisories = evaluateServingSnapshot(
      snapshot({
        configuredPromptTokens: 50_000,
        completionMaxTokens: 16_384,
        discovered: served
      })
    );
    expect(advisories.some((a) => a.id === "context-envelope-overcommit")).toBe(false);
  });

  it("does not fire without a completion figure — half an envelope proves nothing", () => {
    const advisories = evaluateServingSnapshot(
      snapshot({ configuredPromptTokens: 110_592, discovered: served })
    );
    expect(advisories.some((a) => a.id === "context-envelope-overcommit")).toBe(false);
  });

  it("has nothing to compare when no prompt size was fixed by hand", () => {
    for (const contextTokens of [32_768, 131_072]) {
      const advisories = evaluateServingSnapshot(
        snapshot({
          configuredPromptTokens: undefined,
          completionMaxTokens: 65_536,
          discovered: { ...served, contextTokens }
        })
      );
      expect(advisories).toEqual([]);
    }
  });

  it("reports the envelope before the prompt-only overshoot", () => {
    const advisories = evaluateServingSnapshot(
      snapshot({
        configuredPromptTokens: 130_000,
        completionMaxTokens: 65_536,
        discovered: served
      })
    );
    expect(advisories[0]?.id).toBe("context-envelope-overcommit");
  });
});

describe("evaluateServingSnapshot — provider support", () => {
  it("warns when learned wire evidence says the endpoint runs degraded", () => {
    const advisories = evaluateServingSnapshot(
      snapshot({
        providerSupport: { level: "degraded", reasons: ['endpoint refuses "tool_choice"'] }
      })
    );
    const advisory = advisories.find((entry) => entry.id === "provider-support-degraded");
    expect(advisory?.severity).toBe("warning");
    expect(advisory?.detail).toContain('"tool_choice"');
  });

  it("stays quiet for certified and probed support", () => {
    for (const level of ["certified", "probed"] as const) {
      const advisories = evaluateServingSnapshot(
        snapshot({ providerSupport: { level, reasons: [] } })
      );
      expect(advisories.some((entry) => entry.id === "provider-support-degraded")).toBe(false);
    }
  });
});
