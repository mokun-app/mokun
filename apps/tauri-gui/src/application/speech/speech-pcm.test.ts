import { describe, expect, it } from "vitest";
import {
  createDownsampler,
  createPcmBatcher,
  floatToS16le,
  levelFromRms,
  rmsOf,
  s16leToFloat,
  smoothLevel
} from "./speech-pcm.js";

describe("s16le conversion", () => {
  it("reads little-endian samples at any alignment and drops an odd byte", () => {
    const bytes = new Uint8Array([0x00, 0x00, 0xff, 0x7f, 0x00, 0x80, 0x07]);
    const shifted = new Uint8Array(bytes.length + 1);
    shifted.set(bytes, 1);
    const floats = s16leToFloat(shifted.subarray(1));
    expect(floats).toHaveLength(3);
    expect(floats[0]).toBe(0);
    expect(floats[1]).toBeCloseTo(32767 / 32768, 6);
    expect(floats[2]).toBe(-1);
  });

  it("round-trips and clamps", () => {
    const samples = Float32Array.from([0, 0.5, -0.5, 1, -1, 3, -3]);
    const back = s16leToFloat(floatToS16le(samples));
    expect(back[1]).toBeCloseTo(0.5, 3);
    expect(back[2]).toBeCloseTo(-0.5, 3);
    expect(back[5]).toBeCloseTo(1, 3);
    expect(back[6]).toBe(-1);
  });
});

describe("createDownsampler", () => {
  it("averages whole ratios", () => {
    const down = createDownsampler(48_000, 16_000);
    const out = down.push(Float32Array.from([0, 3, 6, 1, 1, 1]));
    expect([...out]).toEqual([3, 1]);
  });

  it("yields the right count for a fractional ratio, across pushes", () => {
    const down = createDownsampler(44_100, 16_000);
    let total = 0;
    for (let i = 0; i < 100; i++) total += down.push(new Float32Array(441)).length;
    // 44 100 input samples a second -> 16 000 output samples a second.
    expect(total).toBeGreaterThanOrEqual(15_999);
    expect(total).toBeLessThanOrEqual(16_000);
  });

  it("keeps a constant signal constant and a slow tone's level", () => {
    const down = createDownsampler(44_100, 16_000);
    const dc = down.push(new Float32Array(4410).fill(0.5));
    for (const value of dc) expect(value).toBeCloseTo(0.5, 5);
    const tone = new Float32Array(44_100);
    for (let i = 0; i < tone.length; i++)
      tone[i] = 0.5 * Math.sin((2 * Math.PI * 300 * i) / 44_100);
    expect(rmsOf(createDownsampler(44_100, 16_000).push(tone))).toBeCloseTo(0.5 / Math.SQRT2, 1);
  });

  it("splits the same signal the same way however it arrives", () => {
    const tone = new Float32Array(9000);
    for (let i = 0; i < tone.length; i++) tone[i] = Math.sin(i / 7);
    const whole = createDownsampler(48_000, 16_000).push(tone);
    const down = createDownsampler(48_000, 16_000);
    const parts = [down.push(tone.subarray(0, 1234)), down.push(tone.subarray(1234))];
    expect([...parts[0]!, ...parts[1]!]).toEqual([...whole]);
  });

  it("passes a rate at or below the output rate through", () => {
    const input = Float32Array.from([1, 2, 3]);
    expect(createDownsampler(16_000, 16_000).push(input)).toBe(input);
    expect(createDownsampler(8_000, 16_000).push(input)).toBe(input);
  });
});

describe("createPcmBatcher", () => {
  it("emits full batches and holds the rest", () => {
    const batcher = createPcmBatcher(4);
    expect(batcher.push(new Float32Array(3))).toHaveLength(0);
    const batches = batcher.push(new Float32Array(6));
    expect(batches).toHaveLength(2);
    expect(batches.every((batch) => batch.length === 8)).toBe(true);
    expect(batcher.flush().map((batch) => batch.length)).toEqual([2]);
    expect(batcher.flush()).toEqual([]);
  });
});

describe("level", () => {
  it("maps loudness into 0..1 and silence to 0", () => {
    expect(levelFromRms(0)).toBe(0);
    expect(levelFromRms(-1)).toBe(0);
    expect(levelFromRms(0.1)).toBeGreaterThan(0.4);
    expect(levelFromRms(10)).toBe(1);
  });

  it("rises faster than it falls", () => {
    expect(smoothLevel(0, 1)).toBeGreaterThan(1 - smoothLevel(1, 0));
    expect(smoothLevel(0.5, 0.5)).toBe(0.5);
  });
});
