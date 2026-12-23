import { describe, it, expect } from "vitest";
import {
  DEEPSEEK_R1_SAMPLING,
  DEEPSEEK_V4_SAMPLING,
  DEVSTRAL_SAMPLING,
  KIMI_K3_SAMPLING,
  MAGISTRAL_SAMPLING,
  QWEN3_SAMPLING,
  QWEN4_SAMPLING,
  resolveSamplingParams
} from "./sampling-policy.js";
import { resolveModelRuntimeProfile } from "./model-runtime-profile.js";

describe("resolveSamplingParams", () => {
  it("returns undefined when the profile ships no sampling table", () => {
    expect(
      resolveSamplingParams({ table: undefined, thinkingEnabled: true, turnKind: "precise" })
    ).toBeUndefined();
  });

  it("selects the precise-coding row for thinking tool turns", () => {
    const params = resolveSamplingParams({
      table: QWEN3_SAMPLING,
      thinkingEnabled: true,
      turnKind: "precise"
    });
    expect(params).toEqual({ temperature: 0.6, top_p: 0.95, top_k: 20, min_p: 0 });
  });

  it("retries a repetition cut with the vendor's anti-repetition presence penalty", () => {
    expect(
      resolveSamplingParams({
        table: QWEN3_SAMPLING,
        thinkingEnabled: true,
        turnKind: "repetition_recovery"
      })
    ).toEqual({ temperature: 0.6, top_p: 0.95, top_k: 20, min_p: 0, presence_penalty: 1.5 });
    // Families without a documented knob keep the turn's own precision row.
    expect(
      resolveSamplingParams({
        table: DEEPSEEK_V4_SAMPLING,
        thinkingEnabled: true,
        turnKind: "repetition_recovery"
      })
    ).toEqual(DEEPSEEK_V4_SAMPLING.thinkingPrecise);
  });

  it("selects the general thinking row for chat turns", () => {
    const params = resolveSamplingParams({
      table: QWEN3_SAMPLING,
      thinkingEnabled: true,
      turnKind: "general"
    });
    expect(params?.temperature).toBe(1.0);
    expect(params?.top_p).toBe(0.95);
  });

  it("selects the non-thinking row with presence_penalty when thinking is off", () => {
    const params = resolveSamplingParams({
      table: QWEN3_SAMPLING,
      thinkingEnabled: false,
      turnKind: "precise"
    });
    expect(params).toEqual({
      temperature: 0.7,
      top_p: 0.8,
      top_k: 20,
      presence_penalty: 1.5
    });
  });

  it("uses distinct factual and creative chat rows", () => {
    expect(
      resolveSamplingParams({
        table: QWEN3_SAMPLING,
        thinkingEnabled: true,
        turnKind: "factual"
      })?.temperature
    ).toBe(0.6);
    expect(
      resolveSamplingParams({
        table: QWEN3_SAMPLING,
        thinkingEnabled: true,
        turnKind: "creative"
      })?.temperature
    ).toBe(1);
  });

  it("falls back to the thinking row when thinkingPrecise is absent", () => {
    const params = resolveSamplingParams({
      table: { thinking: { temperature: 0.9 } },
      thinkingEnabled: true,
      turnKind: "precise"
    });
    expect(params?.temperature).toBe(0.9);
  });
});

describe("model profile sampling tables", () => {
  it("Qwen3.6-35B-A3B ships the Qwen3 sampling table", () => {
    const profile = resolveModelRuntimeProfile("qwen3.6-35b-a3b");
    expect(profile.sampling).toBe(QWEN3_SAMPLING);
  });

  it("Qwen3.8-27B and Max reuse the Qwen3 card numbers", () => {
    expect(resolveModelRuntimeProfile("Qwen/Qwen3.8-27B").sampling).toBe(QWEN3_SAMPLING);
    expect(resolveModelRuntimeProfile("Qwen/Qwen3.8-2.4T-A95B").sampling).toBe(QWEN3_SAMPLING);
    expect(resolveModelRuntimeProfile("unsloth/Qwen3.8-27B-GGUF").sampling).toBe(QWEN3_SAMPLING);
  });

  it("Qwen4 keeps the card's thinking row on tool turns", () => {
    const table = resolveModelRuntimeProfile("unsloth/Qwen4-35B-A3B-GGUF").sampling;
    expect(table).toBe(QWEN4_SAMPLING);
    expect(
      resolveSamplingParams({ table, thinkingEnabled: true, turnKind: "precise" })?.temperature
    ).toBe(1.0);
  });

  it("unknown models ship no sampling table (serving stack stays in control)", () => {
    const profile = resolveModelRuntimeProfile("some-random-model-13b");
    expect(profile.sampling).toBeUndefined();
  });

  it("gpt-oss ships its model-card sampling row", () => {
    const profile = resolveModelRuntimeProfile("gpt-oss-20b");
    expect(profile.sampling?.thinking).toEqual({ temperature: 1.0, top_p: 1.0 });
  });

  it("Gemma 4 ships the one standardized row its card specifies", () => {
    // The card states a single config "across all use cases", so precision and
    // general turns must resolve to the SAME values — no invented split.
    const table = resolveModelRuntimeProfile("google/gemma-4-26b-a4b-it").sampling;
    expect(table?.thinking).toEqual({ temperature: 1.0, top_p: 0.95, top_k: 64 });
    for (const turnKind of ["precise", "general", "factual", "creative"] as const) {
      expect(resolveSamplingParams({ table, thinkingEnabled: true, turnKind })).toEqual({
        temperature: 1.0,
        top_p: 0.95,
        top_k: 64
      });
    }
  });

  it("Devstral and Magistral publish distinct card values", () => {
    expect(resolveModelRuntimeProfile("devstral-2-24b").sampling).toBe(DEVSTRAL_SAMPLING);
    expect(resolveModelRuntimeProfile("magistral-medium").sampling).toBe(MAGISTRAL_SAMPLING);
    expect(DEVSTRAL_SAMPLING.thinking).toEqual({ temperature: 0.15, min_p: 0.01 });
    expect(MAGISTRAL_SAMPLING.thinking).toEqual({ temperature: 0.7, top_p: 0.95 });
  });

  it("generic Mistral 2026 still ships no table when the card is silent", () => {
    expect(resolveModelRuntimeProfile("ministral-3-14b").sampling).toBeUndefined();
    expect(resolveModelRuntimeProfile("leanstral").sampling).toBeUndefined();
  });

  it("DeepSeek V4 uses agentic top_p 0.95 on precise turns", () => {
    const table = resolveModelRuntimeProfile("deepseek-ai/DeepSeek-V4-Pro-0813").sampling;
    expect(table).toBe(DEEPSEEK_V4_SAMPLING);
    expect(resolveSamplingParams({ table, thinkingEnabled: true, turnKind: "precise" })).toEqual({
      temperature: 1.0,
      top_p: 0.95
    });
    expect(resolveSamplingParams({ table, thinkingEnabled: true, turnKind: "general" })).toEqual({
      temperature: 1.0,
      top_p: 1.0
    });
  });

  it("DeepSeek-R1 keeps the card's 0.6 / 0.95 pair", () => {
    expect(resolveModelRuntimeProfile("DeepSeek-R1-Distill-Qwen-32B").sampling).toBe(
      DEEPSEEK_R1_SAMPLING
    );
  });

  it("maps Aug-2026 HF-trending families to their card tables", () => {
    expect(resolveModelRuntimeProfile("MiniMaxAI/MiniMax-M3").sampling?.thinking).toEqual({
      temperature: 1.0,
      top_p: 0.95
    });
    expect(resolveModelRuntimeProfile("MiniMaxAI/MiniMax-M2").sampling?.thinking).toEqual({
      temperature: 1.0,
      top_p: 0.95,
      top_k: 40
    });
    expect(resolveModelRuntimeProfile("moonshotai/Kimi-K3").sampling).toBe(KIMI_K3_SAMPLING);
    expect(resolveModelRuntimeProfile("zai-org/GLM-5.2").sampling?.thinking).toEqual({
      temperature: 1.0,
      top_p: 0.95
    });
    expect(resolveModelRuntimeProfile("meta-models/Muse-Glimmer-30B").sampling?.thinking).toEqual({
      temperature: 1.0,
      top_p: 0.95,
      top_k: 64
    });
    expect(resolveModelRuntimeProfile("inclusionAI/Ling-3.0-tiny").sampling?.thinking).toEqual({
      temperature: 1.0,
      top_p: 0.95,
      top_k: 20
    });
    expect(
      resolveModelRuntimeProfile("nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-NVFP4").sampling
        ?.thinking
    ).toEqual({ temperature: 1.0, top_p: 0.95 });
    expect(
      resolveModelRuntimeProfile("meta-llama/Llama-4-Scout-17B-16E-Instruct").sampling
    ).toEqual({
      thinking: { temperature: 0.6, top_p: 0.9, min_p: 0.01 },
      nonThinking: { temperature: 0.6, top_p: 0.9, min_p: 0.01 }
    });
  });

  it("sends Inkling 2 its published row and leaves earlier Inkling to the server", () => {
    for (const id of ["local/Inkling-2-Mini-Unbound-Q4_K_M", "thinkingmachines/Inkling-2-Mini"]) {
      expect(resolveModelRuntimeProfile(id).sampling?.thinking).toEqual({
        temperature: 1.0,
        top_p: 1.0,
        top_k: 0,
        min_p: 0
      });
    }
    expect(resolveModelRuntimeProfile("thinkingmachines/Inkling-Small").sampling).toBeUndefined();
  });
});
