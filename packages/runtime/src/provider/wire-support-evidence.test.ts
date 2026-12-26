import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getContinuationReplayOutcome,
  observeContinuationReplay,
  resolveProviderSupport,
  classifyDroppedWireField,
  getLearnedOmittedWireFields,
  getLearnedWireRenames,
  recordLearnedOmittedWireField,
  recordLearnedWireRename,
  resetWireSupportEvidence
} from "./wire-support-evidence.js";

const IDENTITY = { provider: "openrouter", endpointUrl: "https://openrouter.ai/api/v1" };

afterEach(() => {
  resetWireSupportEvidence();
  vi.restoreAllMocks();
});

describe("wire field rename capability", () => {
  const RENAME = { from: "max_tokens", to: "max_completion_tokens" };

  it("latches per serving identity, once, without degrading support", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    expect(recordLearnedWireRename("model-a", RENAME, IDENTITY)).toBe(true);
    expect(recordLearnedWireRename("model-a", RENAME, IDENTITY)).toBe(false);
    expect(info).toHaveBeenCalledTimes(1);
    expect(getLearnedWireRenames("model-a", IDENTITY)).toEqual({
      max_tokens: "max_completion_tokens"
    });
    expect(getLearnedWireRenames("model-b", IDENTITY)).toEqual({});
    expect(
      resolveProviderSupport({ provider: "openrouter", modelId: "model-a", identity: IDENTITY })
        .level
    ).toBe("certified");
  });

  it("is cleared with the rest of the evidence", () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    recordLearnedWireRename("model-a", RENAME, IDENTITY);
    resetWireSupportEvidence();
    expect(getLearnedWireRenames("model-a", IDENTITY)).toEqual({});
  });
});

describe("wire field omission capability", () => {
  it("separates sampling loss from behavior loss", () => {
    expect(classifyDroppedWireField("temperature")).toBe("sampling");
    expect(classifyDroppedWireField("top_p")).toBe("sampling");
    expect(classifyDroppedWireField("tool_choice")).toBe("semantic");
    expect(classifyDroppedWireField("reasoning_effort")).toBe("semantic");
    expect(classifyDroppedWireField("thinking")).toBe("semantic");
  });

  it("latches per serving identity and reports a semantic drop once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(recordLearnedOmittedWireField("model-a", "tool_choice", IDENTITY)).toBe("semantic");
    expect(recordLearnedOmittedWireField("model-a", "tool_choice", IDENTITY)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("behavior degraded");
    expect([...getLearnedOmittedWireFields("model-a", IDENTITY)]).toEqual(["tool_choice"]);
    // Another model on the same endpoint keeps the field.
    expect(getLearnedOmittedWireFields("model-b", IDENTITY).size).toBe(0);
  });

  it("logs a sampling drop at info level", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    recordLearnedOmittedWireField("model-a", "temperature", IDENTITY);
    expect(info).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("passive continuation probe", () => {
  async function drain(stream: AsyncIterable<number>) {
    const out: number[] = [];
    for await (const value of stream) out.push(value);
    return out;
  }
  async function* ok() {
    yield 1;
  }
  async function* rejects(message: string) {
    yield 1;
    const error = new Error(message) as Error & { status?: number };
    error.status = 400;
    throw error;
  }

  it("records nothing when the request replayed no state", async () => {
    await drain(observeContinuationReplay(false, "m", IDENTITY, ok()));
    expect(getContinuationReplayOutcome("m", IDENTITY)).toBeUndefined();
  });

  it("records an accepted replay as live evidence", async () => {
    await drain(observeContinuationReplay(true, "m", IDENTITY, ok()));
    expect(getContinuationReplayOutcome("m", IDENTITY)).toBe("accepted");
    expect(
      resolveProviderSupport({ provider: "openrouter", modelId: "m", identity: IDENTITY })
    ).toEqual({
      level: "probed",
      reasons: ["reasoning state round trip accepted live"]
    });
  });

  it("records no acceptance for a stream the caller's abort ended quietly", async () => {
    const controller = new AbortController();
    async function* cutByAbort() {
      yield 1;
      controller.abort();
    }
    await drain(observeContinuationReplay(true, "m", IDENTITY, cutByAbort(), controller.signal));
    expect(getContinuationReplayOutcome("m", IDENTITY)).toBeUndefined();
  });

  it("records a state-naming rejection, but not an unrelated 400", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(
      drain(observeContinuationReplay(true, "m", IDENTITY, rejects("max_tokens too large")))
    ).rejects.toThrow();
    expect(getContinuationReplayOutcome("m", IDENTITY)).toBeUndefined();
    await expect(
      drain(
        observeContinuationReplay(
          true,
          "m",
          IDENTITY,
          rejects("Function call is missing a thought_signature")
        )
      )
    ).rejects.toThrow();
    expect(getContinuationReplayOutcome("m", IDENTITY)).toBe("rejected");
    // Sticky: a later success does not erase the rejection.
    await drain(observeContinuationReplay(true, "m", IDENTITY, ok()));
    expect(resolveProviderSupport({ modelId: "m", identity: IDENTITY }).level).toBe("degraded");
  });
});

describe("provider support level", () => {
  it("ranks evidence: degraded > probed > certified > documented > unknown", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(resolveProviderSupport({ provider: "anthropic", modelId: "c" }).level).toBe("certified");
    expect(resolveProviderSupport({ provider: "mistral", modelId: "x" }).level).toBe("documented");
    expect(resolveProviderSupport({ provider: "custom", modelId: "x" }).level).toBe("unknown");
    const local = { provider: "lmstudio", endpointUrl: "http://127.0.0.1:1234/v1" };
    expect(
      resolveProviderSupport({ provider: "lmstudio", modelId: "Qwen3.8-27B", identity: local })
        .level
    ).toBe("certified");
    // Unknown local weights stay "documented" — no matrix row backs them.
    expect(
      resolveProviderSupport({ provider: "lmstudio", modelId: "my-merge-7b", identity: local })
        .level
    ).toBe("documented");
    recordLearnedOmittedWireField("c", "tool_choice", IDENTITY);
    const degraded = resolveProviderSupport({
      provider: "anthropic",
      modelId: "c",
      identity: IDENTITY
    });
    expect(degraded.level).toBe("degraded");
    expect(degraded.reasons[0]).toContain('"tool_choice"');
    // A sampling omission is not a degradation.
    recordLearnedOmittedWireField("d", "temperature", IDENTITY);
    expect(
      resolveProviderSupport({ provider: "anthropic", modelId: "d", identity: IDENTITY }).level
    ).toBe("certified");
  });
});
