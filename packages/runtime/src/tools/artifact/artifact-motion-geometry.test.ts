import { describe, expect, it } from "vitest";

import type { FrameSample, StageBox, TextBox } from "./artifact-motion-frames.js";
import { analyzeTextBoxes, replacedTransformFindings } from "./artifact-motion-layout.js";
import {
  boxSpan,
  frameName,
  outsideNote,
  parseStageBox,
  pixelFrame,
  placedBox,
  stageSize
} from "./artifact-motion-geometry.js";

/** A 1920×1080 stage the viewer scaled to 1280×720 and centred in a 1280×800 window. */
const stage: StageBox = {
  name: "div#stage",
  x: 0,
  y: 40,
  w: 1280,
  h: 720,
  declared: { w: 1920, h: 1080 },
  layout: { w: 1920, h: 1080 }
};
const viewport = { w: 1280, h: 800 };

const rect = (x: number, y: number, w: number, h: number): TextBox["clip"] => ({ x, y, w, h });

describe("stage pixels", () => {
  it("counts the stage by its laid-out size, then its declared one, then as rendered", () => {
    expect(stageSize(stage)).toEqual({ w: 1920, h: 1080 });
    expect(stageSize({ ...stage, layout: { w: 1500, h: 1080 } })).toEqual({ w: 1500, h: 1080 });
    expect(stageSize({ ...stage, layout: null })).toEqual({ w: 1920, h: 1080 });
    expect(stageSize({ ...stage, layout: null, declared: null })).toEqual({ w: 1280, h: 720 });
  });

  it("converts a viewport box into the stage's pixels", () => {
    const frame = pixelFrame(stage, viewport);
    expect(frameName(frame)).toBe(" of a 1920×1080 stage");
    expect(boxSpan(rect(406.67, -20, 466.67, 146.67), frame)).toBe("x 610–1310, y −90–130");
  });

  it("keeps viewport pixels on a page without a stage, and says nothing without either", () => {
    const frame = pixelFrame(null, viewport);
    expect(frameName(frame)).toBe(" of a 1280×800 viewport");
    expect(boxSpan(rect(40, 100, 300, 60), frame)).toBe("x 40–340, y 100–160");
    expect(pixelFrame(undefined, undefined)).toBeNull();
    expect(frameName(null)).toBe("");
  });

  it("names the sides a box reaches past what is shown", () => {
    const frame = pixelFrame(stage, viewport);
    const shown = rect(0, 40, 1280, 720);
    expect(outsideNote(rect(406.67, -20, 466.67, 146.67), shown, frame)).toBe(
      "the top 90 px is outside"
    );
    expect(outsideNote(rect(1200, 700, 200, 100), shown, frame)).toBe(
      "the bottom 60 px and the right 180 px are outside"
    );
    expect(outsideNote(rect(100, 100, 100, 50), shown, frame)).toBe("");
    expect(placedBox(rect(100, 100, 100, 50), shown, frame)).toBe(
      "box x 150–300, y 90–165 of a 1920×1080 stage"
    );
  });

  it("reads a probe's stage box and nothing else", () => {
    expect(parseStageBox(stage)).toEqual(stage);
    expect(parseStageBox(null)).toBeNull();
    expect(parseStageBox({ w: "wide" })).toBeNull();
  });

  it("fills what a malformed probe box leaves out instead of passing it on", () => {
    expect(
      parseStageBox({ w: 800, h: 600, name: 4, declared: { w: "x" }, layout: "none" })
    ).toEqual({
      name: "",
      x: 0,
      y: 0,
      w: 800,
      h: 600,
      declared: null,
      layout: null
    });
  });
});

const box = (key: string, over: Partial<TextBox>): TextBox => ({
  key,
  name: `div#${key}`,
  x: 0,
  y: 0,
  w: 300,
  h: 60,
  opacity: 1,
  clip: rect(0, 0, 1280, 800),
  coveredBy: null,
  ...over
});

const grayFrame = new Uint8Array(4);
const atRest = (...boxes: TextBox[]): FrameSample[] =>
  [1, 1.5].map((at) => ({ at, gray: grayFrame, boxes, stage, viewport }));

describe("findings in stage pixels", () => {
  it("quotes a cut-off box, the stage and the hidden side in the stage's pixels", () => {
    const count = box("count", {
      x: 406.67,
      y: -20,
      w: 466.67,
      h: 146.67,
      clip: rect(0, 40, 1280, 720)
    });
    const [found] = analyzeTextBoxes(atRest(count));
    expect(found).toMatchObject({ code: "text_cut_off", at: 1.5 });
    expect(found!.line).toContain("div#count is cut off by its stage (41% hidden)");
    expect(found!.line).toContain(
      "box x 610–1310, y −90–130 of a 1920×1080 stage — the top 90 px is outside"
    );
  });

  it("quotes the box that runs off the stage element", () => {
    const title = box("title", { x: 1100, y: 100, w: 400, h: 60, inStage: true });
    const [found] = analyzeTextBoxes(atRest({ ...title, clip: rect(0, 0, 4000, 800) }));
    expect(found!.line).toContain("div#title runs off the stage (");
    expect(found!.line).toContain("of a 1920×1080 stage — the right 330 px is outside");
  });

  it("quotes both boxes of an overlap and the covered box", () => {
    const overlap = analyzeTextBoxes(
      atRest(box("a", { x: 100, y: 100 }), box("b", { x: 140, y: 120 }))
    );
    expect(overlap[0]!.line).toContain(
      "div#a x 150–600, y 90–180, div#b x 210–660, y 120–210 of a 1920×1080 stage"
    );
    const covered = analyzeTextBoxes(
      atRest(box("price", { x: 100, y: 100, coveredBy: "div.card" }))
    );
    expect(covered[0]!.line).toContain("box x 150–600, y 90–180 of a 1920×1080 stage");
  });

  it("falls back to the viewport's pixels on a page without a stage", () => {
    const samples = atRest(box("wide", { x: 250, y: 100, clip: rect(0, 0, 400, 800) })).map(
      (sample) => ({ ...sample, stage: null })
    );
    expect(analyzeTextBoxes(samples)[0]!.line).toContain(
      "box x 250–550, y 100–160 of a 1280×800 viewport — the right 150 px is outside"
    );
  });
});

describe("a warped stage", () => {
  const warped: StageBox = { ...stage, x: 200, y: 100, w: 1432, h: 1058, warped: true };

  it("counts pixels in the viewport's, not in a projection's", () => {
    expect(frameName(pixelFrame(warped, viewport))).toBe(" of a 1280×800 viewport");
    expect(frameName(pixelFrame(stage, viewport))).toBe(" of a 1920×1080 stage");
  });

  it("does not call text cut off by the stage's projected box", () => {
    const title = box("title", { x: 1500, y: 300, inStage: true, clip: rect(0, 0, 4000, 4000) });
    const samples = atRest(title).map((sample) => ({ ...sample, stage: warped }));
    expect(analyzeTextBoxes(samples)).toEqual([]);
    const flat = atRest(title).map((sample) => ({
      ...sample,
      stage: { ...warped, warped: false }
    }));
    expect(analyzeTextBoxes(flat)[0]).toMatchObject({ code: "text_cut_off" });
  });
});

describe("replaced transforms", () => {
  it("names the element, its CSS transform and the tweened properties", () => {
    const sample: FrameSample = {
      at: 0,
      gray: grayFrame,
      boxes: [],
      replaced: [{ name: "div#dot", declared: "translate(-50%, -50%)", props: ["scale"] }]
    };
    expect(replacedTransformFindings([sample])).toEqual([
      {
        code: "transform_replaced",
        line: expect.stringContaining(
          "div#dot has transform: translate(-50%, -50%) in its CSS; the timeline animates its transform (scale) and replaces it, so it leaves its place"
        )
      }
    ]);
  });

  it("says which declared component is lost", () => {
    const sample: FrameSample = {
      at: 0,
      gray: grayFrame,
      boxes: [],
      replaced: [
        {
          name: "div#number",
          declared: "translate(-50%, -50%) scale(1.6)",
          props: ["scale"],
          lost: ["translate"]
        }
      ]
    };
    expect(replacedTransformFindings([sample])[0]!.line).toContain(
      "replaces it, so its translation (offset or centring) is lost and it leaves its place"
    );
  });

  it("is quiet without a scan", () => {
    expect(replacedTransformFindings([{ at: 0, gray: grayFrame, boxes: [] }])).toEqual([]);
    expect(replacedTransformFindings([])).toEqual([]);
  });
});
