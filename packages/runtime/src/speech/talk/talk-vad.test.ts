import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";
import type { SherpaModule } from "../sherpa-native.js";
import { createVad } from "./talk-vad.js";

function stageVad(): NodeJS.ProcessEnv {
  const root = makeTempDirSync("mokun-vad-");
  mkdirSync(path.join(root, "vad"));
  writeFileSync(path.join(root, "vad", "silero_vad.onnx"), "x");
  return { MOKUN_SPEECH_MODELS: root };
}

function fakeSherpa() {
  const configs: Array<{ config: unknown; seconds: number }> = [];
  const segments = [Float32Array.from([0.1, 0.2]), Float32Array.from([0.3])];
  let detected = false;
  class Vad {
    constructor(config: unknown, seconds: number) {
      configs.push({ config, seconds });
    }
    acceptWaveform(samples: Float32Array) {
      detected = samples.length > 0;
    }
    isEmpty = () => segments.length === 0;
    isDetected = () => detected;
    front = () => ({ start: 0, samples: segments[0] as Float32Array });
    pop = () => void segments.shift();
    flush = vi.fn();
  }
  return { sherpa: { Vad } as unknown as SherpaModule, configs };
}

describe("createVad", () => {
  it("is unavailable without the model, and says so", async () => {
    const outcome = await createVad({
      env: { MOKUN_SPEECH_MODELS: makeTempDirSync("mokun-vad-") }
    });
    expect(outcome).toMatchObject({ status: "unavailable" });
  });

  it("configures Silero at 16 kHz and hands out each finished segment once", async () => {
    const { sherpa, configs } = fakeSherpa();
    const outcome = await createVad({ env: stageVad(), loadNative: async () => sherpa });
    if (outcome.status !== "ready") throw new Error("expected a detector");
    expect(configs[0]?.config).toMatchObject({
      sampleRate: 16_000,
      sileroVad: { threshold: 0.5, minSilenceDuration: 0.6 }
    });
    outcome.vad.accept(new Float32Array(512));
    expect(outcome.vad.speaking()).toBe(true);
    expect(outcome.vad.takeSegments().map((segment) => segment.length)).toEqual([2, 1]);
    expect(outcome.vad.takeSegments()).toEqual([]);
  });

  it("hands a segment out with the audio just before its detected start", async () => {
    const onsetLag = 4_800;
    const heard: Array<{ start: number; samples: Float32Array }> = [];
    class Vad {
      fed = 0;
      acceptWaveform(samples: Float32Array) {
        this.fed += samples.length;
        // Silero confirms speech a while after it began: the segment starts late.
        if (this.fed >= 16_000 && heard.length === 0) {
          heard.push({ start: onsetLag + 8_000, samples: new Float32Array(1_000).fill(0.5) });
        }
      }
      isEmpty = () => heard.length === 0;
      isDetected = () => false;
      front = () => heard[0]!;
      pop = () => void heard.shift();
      flush = vi.fn();
    }
    const sherpa = { Vad } as unknown as SherpaModule;
    const outcome = await createVad({ env: stageVad(), loadNative: async () => sherpa });
    if (outcome.status !== "ready") throw new Error("expected a detector");
    const raw = new Float32Array(16_000);
    raw.fill(0.25, 8_000);
    outcome.vad.accept(raw);
    const [segment] = outcome.vad.takeSegments();
    // 0.3 s of the onset (raw 0.25 values) ride in front of the detected samples (0.5).
    expect(segment!.length).toBe(4_800 + 1_000);
    expect(segment![0]).toBe(0.25);
    expect(segment![4_799]).toBe(0.25);
    expect(segment![4_800]).toBe(0.5);
  });

  it("reports a native module that fails to load", async () => {
    const outcome = await createVad({
      env: stageVad(),
      loadNative: async () => {
        throw new Error("dlopen failed");
      }
    });
    expect(outcome).toEqual({ status: "unavailable", detail: "dlopen failed" });
  });
});
