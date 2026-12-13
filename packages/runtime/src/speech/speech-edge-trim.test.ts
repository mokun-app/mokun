import { describe, expect, it } from "vitest";
import { createSpeechEdgeTrimmer } from "./speech-edge-trim.js";

const RATE = 1000;

/** `quiet` zeros, `loud` samples of 0.2, `trailing` zeros. */
function wave(quiet: number, loud: number, trailing: number): Float32Array {
  const out = new Float32Array(quiet + loud + trailing);
  out.fill(0.2, quiet, quiet + loud);
  return out;
}

function total(parts: readonly Float32Array[]): number {
  return parts.reduce((sum, part) => sum + part.length, 0);
}

describe("createSpeechEdgeTrimmer", () => {
  it("keeps a short lead and holds the tail back until the chunk ends", () => {
    const trimmer = createSpeechEdgeTrimmer(RATE);
    const out = trimmer.push(wave(500, 100, 600));
    expect(total(out)).toBe(30 + 100);
    expect(trimmer.finish(true)?.length).toBe(250);
  });

  it("keeps a shorter tail when the chunk stops mid-sentence", () => {
    const trimmer = createSpeechEdgeTrimmer(RATE);
    trimmer.push(wave(0, 100, 600));
    expect(trimmer.finish(false)?.length).toBe(100);
  });

  it("never cuts into audible samples, even a soft final phoneme", () => {
    const trimmer = createSpeechEdgeTrimmer(RATE);
    const samples = wave(100, 50, 400);
    samples[149 + 40] = 0.003;
    const out = trimmer.push(samples);
    expect(total(out)).toBe(30 + 50 + 40);
    expect(out.at(-1)?.at(-1)).toBeCloseTo(0.003);
  });

  it("passes a pause inside the chunk whole and splits across frames", () => {
    const trimmer = createSpeechEdgeTrimmer(RATE);
    const parts = [
      ...trimmer.push(wave(200, 20, 150)),
      ...trimmer.push(wave(150, 20, 0)),
      ...trimmer.push(wave(0, 0, 80))
    ];
    expect(total(parts)).toBe(30 + 20 + 300 + 20);
    expect(trimmer.finish(true)?.length).toBe(80);
  });

  it("drops a chunk that is silent throughout", () => {
    const trimmer = createSpeechEdgeTrimmer(RATE);
    expect(trimmer.push(new Float32Array(900))).toEqual([]);
    expect(trimmer.finish(true)).toBeNull();
  });
});
