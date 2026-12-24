import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getContinuationReplayOutcome,
  observeContinuationReplay,
  resolveProviderSupport,
  classifyDroppedWireField,
  getLearnedOmittedWireFields,
  getLearnedWireRenames,
  configureWireSupportEvidenceStore,
  recordArgumentOrderEvidence,
  recordFreeArgumentOrder,
  toolGrammarRung,
  recordLearnedOmittedWireField,
  recordLearnedWireRename,
  resetWireSupportEvidence
} from "./wire-support-evidence.js";
import { servingCapabilityIdentityKey } from "../models/request-context-identity.js";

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

describe("order-enforced tool grammar", () => {
  const LOCAL = { provider: "lmstudio", endpointUrl: "http://127.0.0.1:1234/v1" };
  const mute = () => vi.spyOn(console, "warn").mockImplementation(() => undefined);

  it("drops strict first and takes the text rung on the next evidence", () => {
    mute();
    expect(toolGrammarRung("model-a", LOCAL)).toBeUndefined();
    expect(recordArgumentOrderEvidence("model-a", LOCAL, true)).toBe("unforced");
    expect(recordArgumentOrderEvidence("model-a", LOCAL, true)).toBe("text");
    expect(recordArgumentOrderEvidence("model-a", LOCAL, true)).toBe("text");
  });

  it("goes straight to the text rung where Mokun sends no strict", () => {
    mute();
    expect(recordArgumentOrderEvidence("model-a", LOCAL, false)).toBe("text");
  });

  it("never climbs again once an unforced call wrote keys out of order", () => {
    mute();
    recordFreeArgumentOrder("model-a", LOCAL);
    expect(toolGrammarRung("model-a", LOCAL)).toBeUndefined();
    recordArgumentOrderEvidence("model-a", LOCAL, true);
    recordFreeArgumentOrder("model-a", LOCAL);
    expect(recordArgumentOrderEvidence("model-a", LOCAL, true)).toBe("free");
  });

  it("reads an unconfigured provider as the gateway's openai-compatible", () => {
    mute();
    const endpointUrl = LOCAL.endpointUrl;
    recordArgumentOrderEvidence("model-a", { provider: "openai-compatible", endpointUrl }, true);
    expect(toolGrammarRung("model-a", { endpointUrl })).toBe("unforced");
  });

  it("survives a restart for the same serving identity only", () => {
    mute();
    const dir = makeTempDirSync();
    configureWireSupportEvidenceStore(dir);
    recordArgumentOrderEvidence("model-a", LOCAL, true);

    resetWireSupportEvidence();
    expect(toolGrammarRung("model-a", LOCAL)).toBeUndefined();

    configureWireSupportEvidenceStore(dir);
    expect(toolGrammarRung("model-a", LOCAL)).toBe("unforced");
    expect(
      toolGrammarRung("model-b", { provider: "lmstudio", endpointUrl: "http://127.0.0.1:9/v1" })
    ).toBeUndefined();
  });

  it("reads a version-1 list of ordered identities as unforced and rewrites it", () => {
    mute();
    const dir = makeTempDirSync();
    const file = path.join(dir, "wire-support-evidence.json");
    const key = (modelId: string) => servingCapabilityIdentityKey(modelId, LOCAL);
    writeFileSync(file, JSON.stringify({ schemaVersion: 1, data: [key("model-a")] }));
    configureWireSupportEvidenceStore(dir);

    expect(toolGrammarRung("model-a", LOCAL)).toBe("unforced");
    expect(recordArgumentOrderEvidence("model-a", LOCAL, true)).toBe("text");
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      schemaVersion: 2,
      data: { [key("model-a")]: "text" }
    });
  });

  it("starts a model the endpoint has not seen from the stack's verdict", () => {
    mute();
    const dir = makeTempDirSync();
    configureWireSupportEvidenceStore(dir);
    recordArgumentOrderEvidence("model-a", LOCAL, true);
    recordFreeArgumentOrder("model-a", { ...LOCAL, instanceFingerprint: "i1" });
    recordFreeArgumentOrder("model-a", LOCAL);

    const fresh = { ...LOCAL, templateFingerprint: "t2", instanceFingerprint: "i2" };
    expect(toolGrammarRung("model-b", LOCAL)).toBe("free");
    expect(toolGrammarRung("model-a", fresh)).toBe("free");
    // Another endpoint, another provider and an endpoint-less identity share nothing.
    expect(
      toolGrammarRung("model-b", { provider: "lmstudio", endpointUrl: "http://127.0.0.1:9/v1" })
    ).toBeUndefined();
    expect(
      toolGrammarRung("model-b", { provider: "ollama", endpointUrl: LOCAL.endpointUrl })
    ).toBeUndefined();
    expect(toolGrammarRung("model-b", { provider: "lmstudio" })).toBeUndefined();

    resetWireSupportEvidence();
    configureWireSupportEvidenceStore(dir);
    expect(toolGrammarRung("model-c", LOCAL)).toBe("free");
  });

  it("lets the text rung teach a stranger only to drop strict", () => {
    mute();
    recordArgumentOrderEvidence("model-a", LOCAL, false);
    expect(toolGrammarRung("model-a", LOCAL)).toBe("text");
    expect(toolGrammarRung("model-b", LOCAL)).toBe("unforced");
    expect(recordArgumentOrderEvidence("model-b", LOCAL, true)).toBe("text");
  });

  it("derives the stack verdict from a store written before it existed", () => {
    mute();
    const dir = makeTempDirSync();
    const key = (modelId: string, instanceFingerprint: string) =>
      servingCapabilityIdentityKey(modelId, { ...LOCAL, instanceFingerprint });
    writeFileSync(
      path.join(dir, "wire-support-evidence.json"),
      JSON.stringify({
        schemaVersion: 2,
        data: { [key("model-a", "i1")]: "free", [key("model-b", "i2")]: "unforced" }
      })
    );
    configureWireSupportEvidenceStore(dir);
    expect(toolGrammarRung("model-c", LOCAL)).toBe("free");
  });

  it("stays process-local without a directory", () => {
    mute();
    recordArgumentOrderEvidence("model-a", LOCAL, true);
    expect(toolGrammarRung("model-a", LOCAL)).toBe("unforced");
    resetWireSupportEvidence();
    expect(toolGrammarRung("model-a", LOCAL)).toBeUndefined();
  });
});
