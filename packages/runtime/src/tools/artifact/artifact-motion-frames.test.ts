import { describe, expect, it } from "vitest";

import {
  blankFirstFrame,
  deadStretches,
  deadStretchMinSpan,
  isNearUniform,
  motionSampleTimes,
  revisitTimes,
  scrubbedBackFindings,
  type PictureEntry,
  type FrameSample,
  type TextBox
} from "./artifact-motion-frames.js";

const W = 32;
const H = 20;

/** A thumbnail: one flat tone, with a bright block of `cells` cells when asked. */
function gray(tone: number, block?: { x: number; cells: number }): Uint8Array {
  const out = new Uint8Array(W * H).fill(tone);
  for (let i = 0; i < (block?.cells ?? 0); i += 1) out[(block!.x + i) % (W * H)] = 255;
  return out;
}

const stage = { x: 0, y: 0, w: 1280, h: 800 };

function box(key: string, x: number, y: number, over: Partial<TextBox> = {}): TextBox {
  return {
    key,
    name: `p.${key}`,
    x,
    y,
    w: 300,
    h: 60,
    opacity: 1,
    clip: stage,
    coveredBy: null,
    ...over
  };
}

const sample = (at: number, boxes: TextBox[] = [], tone = 20, x = 0, cells = 0): FrameSample => ({
  at,
  gray: gray(tone, { x, cells }),
  boxes
});

describe("blank first frame", () => {
  it("flags a flat frame with no visible text, not a flat frame with a title", () => {
    expect(isNearUniform(gray(30))).toBe(true);
    expect(isNearUniform(gray(30, { x: 0, cells: 40 }))).toBe(false);
    expect(blankFirstFrame(sample(0))?.code).toBe("blank_first_frame");
    expect(blankFirstFrame(sample(0, [box("title", 100, 100)]))).toBeNull();
    expect(blankFirstFrame(sample(0, [box("title", 100, 100, { opacity: 0 })]))?.at).toBe(0);
    expect(blankFirstFrame(sample(0, [], 30))?.line).toContain("first frame");
  });

  it("is quiet when frame 0 draws something", () => {
    expect(blankFirstFrame(sample(0, [], 20, 0, 60))).toBeNull();
    expect(blankFirstFrame(undefined)).toBeNull();
  });
});

describe("dead stretches", () => {
  const moving = (at: number, step: number): FrameSample => sample(at, [], 20, step * 40, 40);

  it("reports a frozen interior stretch of 1.5 s or more", () => {
    const samples = [
      moving(0, 0),
      moving(0.5, 1),
      moving(1, 2),
      moving(1.5, 2),
      moving(2, 2),
      moving(2.5, 2),
      moving(3, 3),
      moving(3.5, 4)
    ];
    const found = deadStretches(samples);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: "dead_stretch", at: 1 });
    expect(found[0]!.line).toContain("from 1 to 2.5 s");
  });

  it("lets a film end on a hold, flags a hold at the start, and the whole film standing still", () => {
    const endHold = [
      moving(0, 0),
      moving(0.5, 1),
      moving(1, 2),
      moving(1.5, 2),
      moving(2, 2),
      moving(2.5, 2)
    ];
    expect(deadStretches(endHold)).toEqual([]);
    const startHold = [
      moving(0, 0),
      moving(0.5, 0),
      moving(1, 0),
      moving(1.5, 0),
      moving(2, 1),
      moving(2.5, 2)
    ];
    expect(deadStretches(startHold)[0]).toMatchObject({ at: 0 });
    const frozen = [moving(0, 1), moving(0.5, 1), moving(1, 1), moving(1.5, 1), moving(2, 1)];
    expect(deadStretches(frozen)[0]!.line).toContain("whole film");
  });

  it("still reports a long still stretch in a film sampled every 1.4 s", () => {
    // 45 s: motionSampleTimes spreads 33 samples; a 5 s freeze covers three or four of them.
    const times = motionSampleTimes(45);
    const phase = (at: number): number => (at <= 14 ? at : at <= 19 ? 14 : at);
    const samples = times.map((at) => sample(at, [], 20, Math.round(phase(at) * 10), 40));
    const found = deadStretches(samples);
    expect(found).toHaveLength(1);
    expect(found[0]!.line).toContain("nothing changes from");
    expect(found[0]!.at).toBeGreaterThanOrEqual(12.5);
    expect(found[0]!.at).toBeLessThanOrEqual(15);
  });

  it("asks a coarse sampling for two gaps of proof, and a closing hold stays unreported", () => {
    const times = motionSampleTimes(45);
    expect(deadStretchMinSpan(times.map((at) => sample(at)))).toBeCloseTo(2 * (45 / 32), 2);
    expect(deadStretchMinSpan(motionSampleTimes(12).map((at) => sample(at)))).toBe(1.5);
    // Two identical coarse samples are a pause, not a stretch.
    const pause = times.map((at, i) => sample(at, [], 20, (i < 5 ? i : i - 1) * 40, 40));
    expect(deadStretches(pause)).toEqual([]);
    const hold = times.map((at, i) => sample(at, [], 20, Math.min(i, 20) * 40, 40));
    expect(deadStretches(hold)).toEqual([]);
  });

  it("ignores a stretch shorter than the minimum", () => {
    expect(
      deadStretches([moving(0, 0), moving(0.5, 1), moving(1, 1), moving(1.5, 2), moving(2, 3)])
    ).toEqual([]);
  });
});

describe("sample times", () => {
  it("samples every half second with frame 0 and the end, spread thinner for a long film", () => {
    expect(motionSampleTimes(2)).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(motionSampleTimes(1.2).at(-1)).toBe(1.2);
    const long = motionSampleTimes(60);
    expect(long.length).toBeLessThanOrEqual(34);
    expect(long[0]).toBe(0);
    expect(long.at(-1)).toBe(60);
  });
});

describe("scrubbing back", () => {
  const scene = (shown: "visible" | "hidden", opacity: number): PictureEntry[] => [
    { name: "div.scene-a", shown, opacity }
  ];
  const withState = (at: number, state: PictureEntry[]): FrameSample => ({ ...sample(at), state });

  it("picks frame 0 and a bounded spread of earlier times, latest first", () => {
    expect(revisitTimes([0, 0.5, 1])).toEqual([0.5, 0]);
    const long = revisitTimes(motionSampleTimes(60));
    expect(long.length).toBeLessThanOrEqual(6);
    expect(long.at(-1)).toBe(0);
    expect(long).not.toContain(60);
    expect(long).toEqual([...long].sort((a, b) => b - a));
  });

  it("reports a time whose visibility is not restored by seeking back", () => {
    const found = scrubbedBackFindings(
      [withState(0, scene("visible", 1)), withState(2, scene("visible", 1))],
      [{ at: 0, state: scene("hidden", 0) }]
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: "scrub_mismatch", at: 0 });
    expect(found[0]!.line).toContain(
      "div.scene-a is opacity 1 playing forward but visibility: hidden"
    );
  });

  it("does not report a difference nobody sees: both states are effectively invisible", () => {
    expect(
      scrubbedBackFindings(
        [withState(0, scene("visible", 0))],
        [{ at: 0, state: scene("hidden", 1) }]
      )
    ).toEqual([]);
  });

  it("accepts the same picture and ignores elements a CSS animation drives", () => {
    expect(
      scrubbedBackFindings(
        [withState(1, [...scene("visible", 0.5), null])],
        [{ at: 1, state: [...scene("visible", 0.51), { name: "x", shown: "none", opacity: 0 }] }]
      )
    ).toEqual([]);
  });
});
