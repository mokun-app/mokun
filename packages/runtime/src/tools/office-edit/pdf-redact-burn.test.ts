import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { burnRedactionBoxes } from "./pdf-redact-burn.js";

async function pixels(png: Uint8Array) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => {
    const o = (y * info.width + x) * info.channels;
    return [data[o], data[o + 1], data[o + 2]];
  };
  return { info, at };
}

describe("burnRedactionBoxes", () => {
  // A 200x100 pt page rendered at 2 px/pt, all white-on-grey "ink" so any survivor is visible.
  const render = () =>
    sharp({
      create: { width: 400, height: 200, channels: 3, background: { r: 200, g: 40, b: 40 } }
    })
      .png()
      .toBuffer();

  it("blacks out the box pixels (origin bottom-left) and leaves the rest untouched", async () => {
    const burned = await burnRedactionBoxes(
      await render(),
      [{ x: 20, y: 10, w: 40, h: 20 }],
      200,
      100
    );
    const { info, at } = await pixels(burned);
    expect([info.width, info.height]).toEqual([400, 200]);
    // Box spans x 20..60 pt, y 10..30 pt from the bottom => px x 40..120, px y 140..180 from the top.
    expect(at(80, 160)).toEqual([0, 0, 0]);
    expect(at(41, 141)).toEqual([0, 0, 0]);
    expect(at(119, 179)).toEqual([0, 0, 0]);
    expect(at(80, 100)).toEqual([200, 40, 40]);
    expect(at(10, 160)).toEqual([200, 40, 40]);
    expect(at(300, 20)).toEqual([200, 40, 40]);
  });

  it("scales by the bitmap, not by an assumed dpi, and clips boxes at the page edge", async () => {
    const small = await sharp({
      create: {
        width: 100,
        height: 50,
        channels: 4,
        background: { r: 10, g: 200, b: 10, alpha: 1 }
      }
    })
      .png()
      .toBuffer();
    const burned = await burnRedactionBoxes(small, [{ x: 150, y: 70, w: 100, h: 100 }], 200, 100);
    const { at } = await pixels(burned);
    expect(at(99, 0)).toEqual([0, 0, 0]);
    expect(at(80, 10)).toEqual([0, 0, 0]);
    expect(at(10, 40)).toEqual([10, 200, 10]);
  });
});
