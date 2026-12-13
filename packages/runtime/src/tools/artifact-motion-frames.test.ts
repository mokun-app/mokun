import { describe, expect, it } from "vitest";

import {
  analyzeTextBoxes,
  blankFirstFrame,
  deadStretches,
  deadStretchMinSpan,
  isNearUniform,
  motionSampleTimes,
  revisitTimes,
  scrubbedBackFindings,
  type PictureEntry,
  stageDistortion,
  type FrameSample,
  type StageBox,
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

describe("text boxes at rest", () => {
  const rest = (...boxes: TextBox[]): FrameSample[] => [sample(1, boxes), sample(1.5, boxes)];

  it("flags two resting text boxes laid over each other", () => {
    const found = analyzeTextBoxes(rest(box("title", 100, 100), box("lede", 140, 120)));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: "text_overlap", at: 1.5 });
    expect(found[0]!.line).toContain("p.title and p.lede overlap by");
  });

  it("does not flag a styled word against the heading that holds it", () => {
    // "After" in <span class="accent"> inside the heading's own text: one block of text.
    const heading = box("title", 100, 100);
    const accent = box("accent", 110, 104, { within: [heading.key] });
    expect(analyzeTextBoxes(rest(heading, accent))).toEqual([]);
  });

  it("does not flag boxes that are apart, moving, or faded", () => {
    expect(analyzeTextBoxes(rest(box("a", 100, 100), box("b", 100, 300)))).toEqual([]);
    const moving: FrameSample[] = [
      sample(1, [box("a", 100, 100), box("b", 100, 100)]),
      sample(1.5, [box("a", 100, 100), box("b", 160, 100)])
    ];
    expect(analyzeTextBoxes(moving)).toEqual([]);
    expect(
      analyzeTextBoxes(rest(box("a", 100, 100), box("b", 120, 110, { opacity: 0.2 })))
    ).toEqual([]);
  });

  it("flags text partly outside its clip, but not text parked off the stage", () => {
    const clip = { x: 0, y: 0, w: 400, h: 800 };
    const cut = analyzeTextBoxes(rest(box("wide", 250, 100, { clip })));
    expect(cut[0]).toMatchObject({ code: "text_cut_off" });
    expect(cut[0]!.line).toContain("50% hidden");
    expect(analyzeTextBoxes(rest(box("parked", 900, 100, { clip })))).toEqual([]);
    expect(analyzeTextBoxes(rest(box("inside", 50, 100, { clip })))).toEqual([]);
  });

  describe("against the stage element", () => {
    const stageBox: StageBox = { name: "div#stage", x: 0, y: 0, w: 1280, h: 720, declared: null };
    const open = { x: 0, y: 0, w: 4000, h: 800 };
    const onStage = (...boxes: TextBox[]): FrameSample[] =>
      [1, 1.5].map((at) => ({ ...sample(at, boxes), stage: stageBox }));

    it("flags text of the stage that runs off its box, and says so", () => {
      const found = analyzeTextBoxes(
        onStage(box("title", 1200, 100, { clip: open, inStage: true }))
      );
      expect(found).toEqual([
        expect.objectContaining({
          code: "text_cut_off",
          at: 1.5,
          line: expect.stringContaining("p.title runs off the stage (73% outside)")
        })
      ]);
    });

    it("leaves text inside the stage, parked beyond it, or outside the stage element alone", () => {
      expect(analyzeTextBoxes(onStage(box("in", 100, 100, { clip: open, inStage: true })))).toEqual(
        []
      );
      expect(
        analyzeTextBoxes(onStage(box("parked", 1500, 100, { clip: open, inStage: true })))
      ).toEqual([]);
      expect(
        analyzeTextBoxes(onStage(box("caption", 1200, 100, { clip: open, inStage: false })))
      ).toEqual([]);
      expect(analyzeTextBoxes(onStage(box("caption", 1200, 100, { clip: open })))).toEqual([]);
    });

    it("reports a box cut by a clipping container once, not twice", () => {
      const clip = { x: 0, y: 0, w: 1300, h: 800 };
      const found = analyzeTextBoxes(onStage(box("wide", 1200, 100, { clip, inStage: true })));
      expect(found).toHaveLength(1);
    });
  });

  it("flags text covered by an opaque element and names it", () => {
    const found = analyzeTextBoxes(rest(box("price", 100, 100, { coveredBy: "div.card" })));
    expect(found).toEqual([
      expect.objectContaining({ code: "text_covered", line: expect.stringContaining("div.card") })
    ]);
  });

  it("reports each problem once, at its first resting sample", () => {
    const samples = [
      sample(1, [box("a", 100, 100), box("b", 120, 100)]),
      sample(1.5, [box("a", 100, 100), box("b", 120, 100)]),
      sample(2, [box("a", 100, 100), box("b", 120, 100)])
    ];
    const found = analyzeTextBoxes(samples);
    expect(found).toHaveLength(1);
    expect(found[0]!.at).toBe(1.5);
  });
});

describe("stage distortion", () => {
  const at = (stage: StageBox | null): FrameSample[] => [{ ...sample(0), stage }];
  const declared = { w: 1920, h: 1080 };

  it("names a stage that renders in another aspect than it declares", () => {
    const found = stageDistortion(at({ name: "div#stage", x: 0, y: 40, w: 853, h: 720, declared }));
    expect(found).toMatchObject({ code: "stage_distorted", at: 0 });
    expect(found!.line).toContain("declared 1920×1080 but renders 853×720");
    expect(found!.line).toContain("flex: none");
  });

  it("accepts a scaled stage in its own aspect, an undeclared stage and no stage", () => {
    expect(
      stageDistortion(at({ name: "div#stage", x: 0, y: 40, w: 1280, h: 720, declared }))
    ).toBeNull();
    expect(
      stageDistortion(at({ name: "div#stage", x: 0, y: 0, w: 853, h: 720, declared: null }))
    ).toBeNull();
    expect(stageDistortion(at(null))).toBeNull();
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
