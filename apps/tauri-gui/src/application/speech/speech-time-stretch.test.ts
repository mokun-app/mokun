import { describe, expect, it } from "vitest";
import { createTimeStretcher, needsStretch, stretchSpeech } from "./speech-time-stretch.js";

const SAMPLE_RATE = 24_000;

function sine(hertz: number, seconds: number, amplitude = 0.5): Float32Array {
  const out = new Float32Array(Math.round(SAMPLE_RATE * seconds));
  for (let i = 0; i < out.length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * hertz * i) / SAMPLE_RATE);
  }
  return out;
}

/** Upward zero crossings per second: the pitch of a pure tone. */
function frequencyOf(samples: Float32Array): number {
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i - 1]! < 0 && samples[i]! >= 0) crossings += 1;
  }
  return crossings / (samples.length / SAMPLE_RATE);
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const value of samples) sum += value * value;
  return Math.sqrt(sum / samples.length);
}

describe("stretchSpeech", () => {
  it("plays a pace of 1 as it is", () => {
    const input = sine(220, 0.2);
    expect(needsStretch(1)).toBe(false);
    expect(needsStretch(1.005)).toBe(false);
    expect(stretchSpeech(input, SAMPLE_RATE, 1)).toBe(input);
  });

  it.each([0.75, 1.25, 1.5, 2])("shortens by the pace and keeps the pitch (pace %s)", (rate) => {
    const input = sine(220, 2);
    const output = stretchSpeech(input, SAMPLE_RATE, rate);
    const expected = input.length / rate;
    expect(Math.abs(output.length - expected)).toBeLessThan(SAMPLE_RATE * 0.06);
    // The middle, away from the fade-in and fade-out.
    const middle = output.subarray(
      Math.round(output.length * 0.2),
      Math.round(output.length * 0.8)
    );
    expect(frequencyOf(middle)).toBeGreaterThan(210);
    expect(frequencyOf(middle)).toBeLessThan(230);
    expect(rms(middle)).toBeGreaterThan(rms(input) * 0.85);
    expect(rms(middle)).toBeLessThan(rms(input) * 1.15);
  });

  it("gives the same samples whether the input comes whole or in small pieces", () => {
    const input = sine(180, 1);
    const whole = stretchSpeech(input, SAMPLE_RATE, 1.4);
    const stretcher = createTimeStretcher(SAMPLE_RATE, 1.4);
    const parts: Float32Array[] = [];
    for (let at = 0; at < input.length; at += 777) {
      parts.push(stretcher.push(input.subarray(at, Math.min(input.length, at + 777))));
    }
    parts.push(stretcher.flush());
    const pieced = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      pieced.set(part, offset);
      offset += part.length;
    }
    expect(pieced.length).toBe(whole.length);
    expect(pieced).toEqual(whole);
  });

  it("answers an input shorter than one frame without throwing or growing", () => {
    const output = stretchSpeech(sine(300, 0.01), SAMPLE_RATE, 1.5);
    expect(output.length).toBeLessThan(SAMPLE_RATE * 0.05);
    expect(output.every((value) => Number.isFinite(value))).toBe(true);
  });

  it("clamps an extreme pace instead of skipping the input", () => {
    const input = sine(220, 1);
    const output = stretchSpeech(input, SAMPLE_RATE, 40);
    expect(output.length).toBeGreaterThan(input.length / 2.6);
  });

  it("keeps silence silent", () => {
    const output = stretchSpeech(new Float32Array(SAMPLE_RATE), SAMPLE_RATE, 1.3);
    expect(rms(output)).toBe(0);
  });
});
