import { rmSync, writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_CHARS_PER_TOKEN,
  configureTokenCalibrationStore,
  flushTokenCalibration,
  getCharsPerToken,
  getTokenEstimateCalibration,
  getTokenEstimateUndercount,
  recordTokenEstimateObservation,
  resetTokenEstimateCalibration
} from "./token-calibration.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("token calibration", () => {
  beforeEach(() => {
    resetTokenEstimateCalibration();
  });

  it("returns 1.0 for an uncalibrated model", () => {
    expect(getTokenEstimateCalibration("some-model")).toBe(1);
  });

  it("adopts the first observed ratio directly", () => {
    recordTokenEstimateObservation("m", 10_000, 12_000);
    expect(getTokenEstimateCalibration("m")).toBeCloseTo(1.2, 5);
  });

  it("smooths subsequent observations with an EMA", () => {
    recordTokenEstimateObservation("m", 10_000, 12_000); // ratio 1.2
    recordTokenEstimateObservation("m", 10_000, 10_000); // ratio 1.0
    const ratio = getTokenEstimateCalibration("m");
    // EMA(alpha=0.3): 1.2 + 0.3 * (1.0 - 1.2) = 1.14
    expect(ratio).toBeCloseTo(1.14, 5);
  });

  it("converges on the true ratio when fed the raw estimate, not the calibrated one", () => {
    const trueRatio = 1.3;
    for (let i = 0; i < 40; i++) {
      recordTokenEstimateObservation("m", 50_000, 50_000 * trueRatio);
    }
    expect(getTokenEstimateCalibration("m")).toBeCloseTo(trueRatio, 3);
  });

  it("measures the residual the ratio cannot fix and decays it slowly", () => {
    expect(getTokenEstimateUndercount("m")).toBe(0);
    recordTokenEstimateObservation("m", 50_000, 50_000); // ratio 1.0
    recordTokenEstimateObservation("m", 50_000, 60_000); // ratio 1.0 → 1.06, still 60k / 53k short
    const spike = getTokenEstimateUndercount("m");
    expect(spike).toBeCloseTo(60_000 / (50_000 * 1.06) - 1, 5);
    recordTokenEstimateObservation("m", 50_000, 53_000); // dead-on observation
    const after = getTokenEstimateUndercount("m");
    expect(after).toBeLessThan(spike);
    expect(after).toBeGreaterThan(0);
  });

  it("clamps extreme observations", () => {
    recordTokenEstimateObservation("m", 10_000, 1_000_000);
    expect(getTokenEstimateCalibration("m")).toBeLessThanOrEqual(2.0);
    resetTokenEstimateCalibration();
    recordTokenEstimateObservation("m", 100_000, 2_000);
    expect(getTokenEstimateCalibration("m")).toBeGreaterThanOrEqual(0.5);
  });

  it("ignores small prompts where template overhead dominates", () => {
    recordTokenEstimateObservation("m", 500, 1_500);
    expect(getTokenEstimateCalibration("m")).toBe(1);
  });

  it("ignores invalid observations", () => {
    recordTokenEstimateObservation("m", Number.NaN, 5_000);
    recordTokenEstimateObservation("m", 5_000, 0);
    recordTokenEstimateObservation("", 5_000, 5_000);
    expect(getTokenEstimateCalibration("m")).toBe(1);
  });

  it("keeps calibration per model", () => {
    recordTokenEstimateObservation("a", 10_000, 12_000);
    expect(getTokenEstimateCalibration("a")).toBeCloseTo(1.2, 5);
    expect(getTokenEstimateCalibration("b")).toBe(1);
  });

  it("seeds unlearned models with a conservative family prior, replaced by the EMA", () => {
    // Cold start: family prior protects the first big request.
    expect(getTokenEstimateCalibration("qwen3.6-35b-a3b")).toBeCloseTo(1.05, 5);
    expect(getTokenEstimateCalibration("gemma4-27b-it")).toBeCloseTo(1.12, 5);
    expect(getTokenEstimateCalibration("gpt-oss-120b")).toBe(1);
    expect(getTokenEstimateCalibration("totally-unknown-model")).toBe(1);

    // A real usage sample replaces the prior entirely.
    recordTokenEstimateObservation("qwen3.6-35b-a3b", 10_000, 9_000);
    expect(getTokenEstimateCalibration("qwen3.6-35b-a3b")).toBeCloseTo(0.9, 5);
  });
});

describe("chars-per-token calibration", () => {
  beforeEach(() => {
    resetTokenEstimateCalibration();
  });

  it("falls back to the historical constant until measured", () => {
    expect(getCharsPerToken("m")).toBe(DEFAULT_CHARS_PER_TOKEN);
  });

  it("learns the real rate from prompt chars and provider tokens", () => {
    // 30k chars over 10k actual tokens = 3.0 chars/token (code-heavy prompt).
    recordTokenEstimateObservation("m", 10_000, 10_000, 30_000);
    expect(getCharsPerToken("m")).toBeCloseTo(3.0, 5);
  });

  it("quantizes so derived thresholds stay byte-stable across turns", () => {
    // 31_500 / 10_000 = 3.15 — a raw EMA would churn the KV prefix; snapped
    // to the 0.25 grid it does not.
    recordTokenEstimateObservation("m", 10_000, 10_000, 31_500);
    expect(getCharsPerToken("m")).toBe(3.25);
  });

  it("keeps the previous rate when an observation carries no char count", () => {
    recordTokenEstimateObservation("m", 10_000, 10_000, 30_000);
    recordTokenEstimateObservation("m", 10_000, 11_000);
    expect(getCharsPerToken("m")).toBeCloseTo(3.0, 5);
  });

  it("clamps implausible rates", () => {
    recordTokenEstimateObservation("m", 10_000, 10_000, 900_000);
    expect(getCharsPerToken("m")).toBeLessThanOrEqual(6);
    resetTokenEstimateCalibration();
    recordTokenEstimateObservation("m", 10_000, 10_000, 100);
    expect(getCharsPerToken("m")).toBeGreaterThanOrEqual(1);
  });

  it("learns the density of a Chinese/Japanese conversation instead of clamping it to 2", () => {
    resetTokenEstimateCalibration();
    recordTokenEstimateObservation("m", 10_000, 10_000, 14_000);
    expect(getCharsPerToken("m")).toBeLessThan(1.6);
  });
});

describe("token calibration persistence", () => {
  let dir: string;

  beforeEach(() => {
    resetTokenEstimateCalibration();
    dir = makeTempDirSync("mokun-calibration-");
  });

  afterEach(() => {
    resetTokenEstimateCalibration();
    rmSync(dir, { recursive: true, force: true });
  });

  it("restores learned values in a fresh process instead of the family prior", async () => {
    configureTokenCalibrationStore(dir);
    // 27_000 chars over 9_000 actual tokens = exactly 3.0 chars/token.
    recordTokenEstimateObservation("gemma4-27b-it", 10_000, 9_000, 27_000);
    await flushTokenCalibration();

    // Simulate a restart: in-memory state gone, same store directory.
    resetTokenEstimateCalibration();
    configureTokenCalibrationStore(dir);

    expect(getTokenEstimateCalibration("gemma4-27b-it")).toBeCloseTo(0.9, 5);
    expect(getCharsPerToken("gemma4-27b-it")).toBeCloseTo(3.0, 5);
  });

  it("continues with priors but never overwrites a future calibration store", async () => {
    configureTokenCalibrationStore(dir);
    recordTokenEstimateObservation("m", 10000, 12000);
    await flushTokenCalibration();
    const file = path.join(dir, "token-calibration.json");
    const original = JSON.stringify({ schemaVersion: 99, data: { future: true } });
    writeFileSync(file, original);
    resetTokenEstimateCalibration();
    configureTokenCalibrationStore(dir);
    expect(getTokenEstimateCalibration("m")).toBe(1);
    recordTokenEstimateObservation("m", 10000, 12000);
    expect(await flushTokenCalibration()).toBe(false);
    expect(readFileSync(file, "utf8")).toBe(original);
  });

  it("discards a v1 store once (possibly poisoned by cache-excluding prompt counts)", async () => {
    const file = path.join(dir, "token-calibration.json");
    writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 1,
        data: { "claude-sonnet-4-5": { ratio: 0.5, charsPerToken: 6 } }
      })
    );
    configureTokenCalibrationStore(dir);
    expect(getTokenEstimateCalibration("claude-sonnet-4-5")).toBe(1);
    recordTokenEstimateObservation("claude-sonnet-4-5", 10_000, 10_500);
    expect(await flushTokenCalibration()).toBe(true);
    const saved = JSON.parse(readFileSync(file, "utf8")) as {
      schemaVersion: number;
      data: Record<string, { ratio: number }>;
    };
    expect(saved.schemaVersion).toBe(2);
    expect(saved.data["claude-sonnet-4-5"]?.ratio).toBeCloseTo(1.05, 5);
  });

  it("stays on priors when no store is configured", async () => {
    recordTokenEstimateObservation("gemma4-27b-it", 10_000, 9_000, 27_000);
    await flushTokenCalibration();
    resetTokenEstimateCalibration();
    expect(getTokenEstimateCalibration("gemma4-27b-it")).toBeCloseTo(1.12, 5);
  });
});
