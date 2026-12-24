import { describe, expect, it } from "vitest";

import { filmSheetHtml, sheetColumns, stageCrop } from "./artifact-film-sheet.js";

const jpeg = Buffer.from("tile");

describe("film sheet layout", () => {
  it("sets up to four tiles in two columns and more in three", () => {
    expect([1, 2, 3, 4, 5, 8].map(sheetColumns)).toEqual([1, 2, 2, 2, 3, 3]);
  });

  it("labels each tile with its time in seconds, in the order given", () => {
    const sheet = filmSheetHtml(
      [
        { at: 0, jpeg },
        { at: 1.5, jpeg },
        { at: 12, jpeg },
        { at: 2.25, jpeg },
        { at: 3, jpeg }
      ],
      { width: 1280, height: 800 }
    );
    const labels = [...sheet.html.matchAll(/<figcaption>([^<]+)<\/figcaption>/g)].map((m) => m[1]);
    expect(labels).toEqual(["0 s", "1.5 s", "12 s", "2.25 s", "3 s"]);
    expect(sheet.html).toContain("repeat(3,440px)");
    expect(sheet.width).toBe(3 * 440 + 4 * 14);
    expect(sheet.tileHeight).toBe(275);
  });
});

describe("crop to the stage", () => {
  const image = { width: 1280, height: 800 };
  const stage = { name: "div#stage", x: 0, y: 40, w: 1280, h: 720, declared: null };

  it("takes the stage's rectangle out of the viewport shot", () => {
    expect(stageCrop(stage, image)).toEqual({ left: 0, top: 40, width: 1280, height: 720 });
  });

  it("clamps to the image, and keeps the whole shot when there is no stage or it fills the image", () => {
    expect(stageCrop({ ...stage, x: -10, y: 700, w: 1400, h: 300 }, image)).toEqual({
      left: 0,
      top: 700,
      width: 1280,
      height: 100
    });
    expect(stageCrop(null, image)).toBeNull();
    expect(stageCrop({ ...stage, y: 0, h: 800 }, image)).toBeNull();
    expect(stageCrop({ ...stage, w: 1, h: 1 }, image)).toBeNull();
  });
});
