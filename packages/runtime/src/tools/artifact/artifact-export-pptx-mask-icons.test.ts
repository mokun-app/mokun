import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { exportEditableDeck } from "./artifact-export-pptx-editable.js";
import { differingShare } from "./artifact-export-pptx-sources.js";
import { rasterizeSvg } from "../browser-verify/render-export.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];
const EMU_PER_PX = 12_192_000 / 1920;

const svgFile = (inner: string, attrs = 'viewBox="0 0 24 24"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}</svg>`;
const ROCKET = '<path fill="currentColor" d="M12 2 L22 22 L12 17 L2 22 Z"/>';

interface Pic {
  x: number;
  y: number;
  w: number;
  h: number;
  svg?: string;
  alpha?: string;
  media: Uint8Array;
  mediaName: string;
}

/** The pictures of slide 1 of an unzipped pptx in stacking order, with their media resolved. */
function picturesOf(files: Record<string, Uint8Array>): Pic[] {
  const xml = strFromU8(files["ppt/slides/slide1.xml"]!);
  const rels = strFromU8(files["ppt/slides/_rels/slide1.xml.rels"]!);
  const target = (id: string): string =>
    `ppt/${new RegExp(`Id="${id}"[^>]*Target="\\.\\./(media/[^"]+)"`).exec(rels)![1]}`;
  return [...xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)].map(([block]) => {
    const [, x, y, w, h] = /<a:off x="(\d+)" y="(\d+)"\s*\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/.exec(
      block
    )!;
    const svgId = /<asvg:svgBlip[^>]*r:embed="(rId\d+)"/.exec(block)?.[1];
    const media = target(/<a:blip r:embed="(rId\d+)"/.exec(block)![1]!);
    const alpha = /<a:alphaModFix amt="(\d+)"/.exec(block)?.[1];
    return {
      x: Number(x) / EMU_PER_PX,
      y: Number(y) / EMU_PER_PX,
      w: Number(w) / EMU_PER_PX,
      h: Number(h) / EMU_PER_PX,
      media: files[media]!,
      mediaName: media,
      ...(svgId ? { svg: strFromU8(files[target(svgId)]!) } : {}),
      ...(alpha ? { alpha } : {})
    };
  });
}

const near = (actual: number, expected: number, tolerance = 0.05) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);

const masked = (box: string, layer: string, paint = "background:#aa3366") =>
  `<span class="abs" style="${box};${paint};-webkit-mask:${layer};mask:${layer}"></span>`;

describe.skipIf(!chromiumAvailable())("icons tinted through a CSS mask (Chromium)", () => {
  let pics: Pic[];

  beforeAll(async () => {
    const root = makeTempDirSync("mokun-mask-icons-");
    const write = (name: string, text: string) => writeFileSync(path.join(root, name), text);
    write("rocket.svg", svgFile(ROCKET));
    write("black.svg", svgFile('<path fill="#000000" d="M12 2 L22 22 L12 17 L2 22 Z"/>'));
    write("styled.svg", svgFile(`<style>.a{fill:#000}</style><path class="a" d="M2 2h20v20H2z"/>`));
    write(
      "gradient.svg",
      svgFile(
        `<linearGradient id="g"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient><rect width="24" height="24" fill="url(#g)"/>`
      )
    );
    const rocket = (size: string, position = "center") =>
      `url(rocket.svg) ${position}/${size} no-repeat`;
    const slide = [
      masked(
        "left:100px;top:100px;width:96px;height:96px",
        rocket("contain"),
        "color:#aa3366;background:currentColor"
      ),
      masked("left:260px;top:100px;width:160px;height:96px", rocket("contain")),
      masked("left:480px;top:100px;width:96px;height:96px;opacity:.5", rocket("contain")),
      masked(
        "left:640px;top:100px;width:96px;height:96px",
        rocket("contain"),
        "background:rgba(170,51,102,.4)"
      ),
      masked(
        "left:800px;top:100px;width:160px;height:96px",
        "url(black.svg) 0 0/contain no-repeat"
      ),
      masked("left:1020px;top:100px;width:200px;height:100px", rocket("cover")),
      masked("left:1280px;top:100px;width:160px;height:96px", rocket("100% 100%")),
      masked("left:100px;top:300px;width:96px;height:96px", "linear-gradient(#000, transparent)"),
      masked(
        "left:260px;top:300px;width:96px;height:96px",
        "url(rocket.svg) center/32px 32px repeat"
      ),
      masked(
        "left:420px;top:300px;width:96px;height:96px",
        "url(styled.svg) center/contain no-repeat"
      ),
      masked(
        "left:580px;top:300px;width:96px;height:96px",
        "url(gradient.svg) center/contain no-repeat"
      )
    ].join("\n");
    const html = `<!doctype html><html><head><title>Garden plan</title>${STAGE_STYLE}
<style>body{margin:0}[data-slide]{background:#f4efe6}.abs{position:absolute;display:block}</style></head><body>
<div data-deck><section data-slide>${slide}</section></div>${STAGE_SCRIPT}</body></html>`;
    const deck = await exportEditableDeck(html, { title: "mask icons", baseDir: root });
    pics = picturesOf(unzipSync(new Uint8Array(deck!.body)));
  }, 120_000);

  it("embeds a masked icon as an svg tinted in the box colour, placed where the mask paints it", () => {
    const [centered, wide, , , black, cover, fill] = pics;
    for (const pic of pics.slice(0, 7)) expect(pic.svg).toContain('fill="#AA3366"');
    expect(centered!.svg).not.toMatch(/currentColor|class=|<style/);
    [centered!.x, centered!.y, centered!.w, centered!.h].forEach((value, at) =>
      near(value, [100, 100, 96, 96][at]!, 0.01)
    );
    // a contained 1:1 icon in a 160 x 96 box: 96 wide, centred (32 px of band left and right)
    expect(wide!.svg).toMatch(/width="96" height="96" x="32" y="0"/);
    // a file that draws its own black is drawn in the box colour; position 0 0 puts it at the left
    expect(black!.svg).toContain('x="0" y="0"');
    expect(black!.svg).not.toContain("#000000");
    // cover scales the icon to the box width and cuts the overflow with the unit's viewport
    expect(cover!.svg).toMatch(/width="200" height="200" x="0" y="-50"/);
    expect(fill!.svg).toMatch(/width="160" height="96"/);
  });

  it("keeps the box colour's alpha and the element's opacity as picture transparency", () => {
    expect(pics[2]!.alpha).toBe("50000");
    expect(pics[3]!.alpha).toBe("40000");
    expect(pics[0]!.alpha).toBeUndefined();
  });

  it("draws the same pixels as the page: the svg rasterised equals the unit's capture", async () => {
    const { default: sharp } = await import("sharp");
    // PowerPoint applies a picture's transparency itself, so only the fully opaque ones compare flat
    for (const pic of pics.slice(0, 7).filter((entry) => !entry.alpha)) {
      const rendered = await rasterizeSvg(pic.svg!, pic.w, pic.h, 2);
      const capture = await sharp(Buffer.from(pic.media))
        .flatten({ background: "#ffffff" })
        .png()
        .toBuffer();
      expect(await differingShare(capture, rendered!)).toBeLessThan(0.005);
    }
  });

  it("keeps a screenshot for a mask it cannot express: gradient, repeat, style sheet, gradient-filled file", async () => {
    const { default: sharp } = await import("sharp");
    for (const kept of pics.slice(7)) {
      expect(kept.svg).toBeUndefined();
      expect((await sharp(Buffer.from(kept.media)).metadata()).format).toBe("png");
    }
    expect(pics).toHaveLength(11);
  });
});
