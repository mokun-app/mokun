import { describe, expect, it } from "vitest";

import { parseAbc } from "./abc.js";
import { RATE } from "./dsp.js";
import { renderMotionSoundtrack, type MotionSoundtrackInput } from "./index.js";

const frames = (wav: Buffer): number => wav.readUInt32LE(40) / 4;

describe("malformed input", () => {
  it("renders a garbage score and non-finite times without throwing", () => {
    const garbage = "%%\n::: [[[ ((( !!! ,,, ''' |||| [V: [K:";
    const r = renderMotionSoundtrack({
      duration: 3,
      scenes: [
        { id: "a", at: Number.NaN },
        { id: "b", at: 1 }
      ],
      sounds: [
        { name: "pop", at: Number.NaN },
        { name: "pop", at: 1, gain: -3, pan: Number.POSITIVE_INFINITY }
      ],
      score: { abc: garbage }
    });
    expect(frames(r.wav)).toBe(3 * RATE);
    expect(r.warnings.some((w) => w.includes("no notes"))).toBe(true);
  });

  it("falls back from a nonsense tempo and an unknown drop scene", () => {
    const odd = renderMotionSoundtrack({
      duration: 2,
      scenes: [],
      sounds: [],
      score: { style: "pulse", bpm: Number.NaN, drop: "nowhere" }
    });
    expect(odd.warnings.length).toBeGreaterThan(0);
    expect(frames(odd.wav)).toBe(2 * RATE);
  });

  it("survives scenes and sounds that are not lists", () => {
    const input = { duration: 1, scenes: null, sounds: "pop", score: null } as unknown;
    const r = renderMotionSoundtrack(input as MotionSoundtrackInput);
    expect(frames(r.wav)).toBe(RATE);
  });

  it("reads a very long score in linear time and cuts it at the note cap", () => {
    const abc = `X:1\nM:4/4\nL:1/8\nK:C\nV:1 inst=piano\n${"C D E F | ".repeat(20000)}`;
    const started = performance.now();
    const score = parseAbc(abc);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(score.events.length).toBe(8000);
    expect(score.warnings.join(" ")).toContain("cut off");
  });
});
