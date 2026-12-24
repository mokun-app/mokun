import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { exportEditableDeck } from "./artifact-export-pptx-editable.js";
import { applyPicturePatches } from "./artifact-export-pptx-pictures.js";
import { differingShare, svgSelfContained } from "./artifact-export-pptx-sources.js";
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

/** Four flat quadrants with a horizontal ramp: any wrong crop, fit or offset shows. */
async function quadrants(width: number, height: number, format: "png" | "jpeg"): Promise<Buffer> {
  const { default: sharp } = await import("sharp");
  const raw = Buffer.alloc(width * height * 3);
  const colors = [
    [220, 40, 40],
    [40, 180, 60],
    [40, 70, 220],
    [230, 200, 30]
  ];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 3;
      const [r, g, b] = colors[(x < width / 2 ? 0 : 1) + (y < height / 2 ? 0 : 2)]!;
      raw[at] = Math.min(255, r! + Math.round((x / width) * 25));
      raw[at + 1] = g!;
      raw[at + 2] = b!;
    }
  }
  const image = sharp(raw, { raw: { width, height, channels: 3 } });
  return format === "png" ? image.png().toBuffer() : image.jpeg({ quality: 92 }).toBuffer();
}

const dataUrl = (bytes: Buffer, type: string): string =>
  `data:${type};base64,${bytes.toString("base64")}`;

interface Pic {
  name: string;
  media: Uint8Array;
  svg?: string;
  srcRect?: string;
  geometry: string;
  alpha?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The pictures of one slide or layout part of an unzipped pptx, in order, with their media resolved. */
function picturesOf(files: Record<string, Uint8Array>, part: string, rels: string): Pic[] {
  const xml = strFromU8(files[part]!);
  const relsXml = strFromU8(files[rels]!);
  const target = (id: string): string => {
    const found = new RegExp(`Id="${id}"[^>]*Target="\\.\\./(media/[^"]+)"`).exec(relsXml)?.[1];
    return `ppt/${found}`;
  };
  return [...xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)].map(([block]) => {
    const [, x, y, w, h] = /<a:off x="(\d+)" y="(\d+)"\s*\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/.exec(
      block
    )!;
    const svgId = /<asvg:svgBlip[^>]*r:embed="(rId\d+)"/.exec(block)?.[1];
    return {
      name: /name="([^"]*)"/.exec(block)![1]!,
      media: files[target(/<a:blip r:embed="(rId\d+)"/.exec(block)![1]!)]!,
      ...(svgId ? { svg: strFromU8(files[target(svgId)]!) } : {}),
      ...(/<a:srcRect[^>]*>/.exec(block) ? { srcRect: /<a:srcRect[^>]*>/.exec(block)![0] } : {}),
      geometry: /<a:prstGeom[\s\S]*?<\/a:prstGeom>/.exec(block)![0],
      ...(/<a:alphaModFix amt="(\d+)"/.exec(block)
        ? { alpha: /<a:alphaModFix amt="(\d+)"/.exec(block)![1]! }
        : {}),
      x: Number(x) / EMU_PER_PX,
      y: Number(y) / EMU_PER_PX,
      w: Number(w) / EMU_PER_PX,
      h: Number(h) / EMU_PER_PX
    };
  });
}

const near = (actual: number, expected: number, tolerance = 0.05) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);

describe("svgSelfContained", () => {
  it("accepts an svg that only references itself and data, rejects anything else", () => {
    const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
    expect(svgSelfContained(svg('<use href="#a"/><path fill="url(#g)"/>'))).toBe(true);
    expect(svgSelfContained(svg('<image href="data:image/png;base64,AAAA"/>'))).toBe(true);
    expect(svgSelfContained(svg('<image href="https://example.invalid/a.png"/>'))).toBe(false);
    expect(svgSelfContained(svg('<path style="fill:url(other.svg#g)"/>'))).toBe(false);
    expect(svgSelfContained(svg("<script>1</script>"))).toBe(false);
    expect(svgSelfContained("<p>not an svg</p>")).toBe(false);
  });
});

describe("differingShare", () => {
  it("is zero for the same picture and counts the pixels that changed", async () => {
    const { default: sharp } = await import("sharp");
    const flat = (color: string) =>
      sharp({ create: { width: 10, height: 10, channels: 4, background: color } })
        .png()
        .toBuffer();
    expect(await differingShare(await flat("#336699"), await flat("#336699"))).toBe(0);
    expect(await differingShare(await flat("#336699"), await flat("#aa6633"))).toBe(1);
    const half = await sharp(await flat("#336699"))
      .composite([
        {
          input: await sharp({
            create: { width: 10, height: 5, channels: 4, background: "#ffffff" }
          })
            .png()
            .toBuffer(),
          top: 0,
          left: 0
        }
      ])
      .png()
      .toBuffer();
    expect(await differingShare(await flat("#336699"), half)).toBe(0.5);
  });
});

describe.skipIf(!chromiumAvailable())("picture sources (Chromium)", () => {
  let png: Buffer;
  let jpeg: Buffer;
  let big: Buffer;
  let files: Record<string, Uint8Array>;
  let pics: Pic[];

  beforeAll(async () => {
    png = await quadrants(600, 400, "png");
    jpeg = await quadrants(600, 400, "jpeg");
    big = await quadrants(1000, 1000, "jpeg");
    const html = `<!doctype html><html><head><title>Garden plan</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #f4efe6; }
  .abs { position: absolute; margin: 0; }
  .icon { color: #2f5a50; }
  .tri { fill: currentColor; stroke: #c1512f; stroke-width: 2; }
</style></head><body>
<div data-deck>
  <section data-slide>
    <img class="abs" style="left:100px;top:100px;width:400px;height:200px;object-fit:cover;border-radius:40px" src="${dataUrl(png, "image/png")}">
    <img class="abs" style="left:560px;top:100px;width:300px;height:300px;object-fit:contain" src="${dataUrl(jpeg, "image/jpeg")}">
    <img class="abs" style="left:920px;top:100px;width:300px;height:200px;filter:grayscale(1)" src="${dataUrl(png, "image/png")}">
    <svg class="abs icon" style="left:100px;top:400px" width="64" height="64" viewBox="0 0 24 24"><path class="tri" d="M12 2 L22 22 L2 22 Z"/></svg>
    <svg class="abs" style="left:200px;top:400px" width="100" height="100"><image href="https://example.invalid/x.png" width="100" height="100"/></svg>
    <img class="abs" style="left:400px;top:400px;width:200px;height:200px;object-fit:cover;border-radius:50%" src="${dataUrl(jpeg, "image/jpeg")}">
    <img class="abs" style="left:700px;top:450px;width:300px;height:200px;opacity:.5" src="${dataUrl(png, "image/png")}">
    <img class="abs" style="left:1100px;top:450px;width:100px;height:100px" src="${dataUrl(big, "image/jpeg")}">
  </section>
</div>${STAGE_SCRIPT}</body></html>`;
    const deck = await exportEditableDeck(html, { title: "sources" });
    files = unzipSync(new Uint8Array(deck!.body));
    pics = picturesOf(files, "ppt/slides/slide1.xml", "ppt/slides/_rels/slide1.xml.rels");
  }, 120_000);

  it("captures layers at twice the resolution and places them in slide inches", async () => {
    const { default: sharp } = await import("sharp");
    const filtered = pics[2]!;
    near(filtered.x, 920, 1);
    near(filtered.y, 100, 1);
    near(filtered.w, 300, 2);
    const picture = await sharp(Buffer.from(filtered.media)).metadata();
    expect(picture.width).toBeGreaterThanOrEqual(2 * 300);
    expect(picture.width).toBeLessThanOrEqual(2 * (filtered.w + 1));
    expect(picture.height).toBeLessThanOrEqual(2 * (filtered.h + 1));
    const background = /<p:bg>[\s\S]*?r:embed="(rId\d+)"/.exec(
      strFromU8(files["ppt/slides/slide1.xml"]!)
    )![1]!;
    const rels = strFromU8(files["ppt/slides/_rels/slide1.xml.rels"]!);
    const target = new RegExp(`Id="${background}"[^>]*Target="\\.\\./(media/[^"]+)"`).exec(
      rels
    )![1]!;
    const page = await sharp(Buffer.from(files[`ppt/${target}`]!)).metadata();
    expect([page.width, page.height]).toEqual([3840, 2160]);
  });

  it("embeds the original file of an object-fit cover image, cropped and rounded as in the page", () => {
    const [cover] = pics;
    expect(Buffer.from(cover!.media).equals(png)).toBe(true);
    // 600x400 covers 400x200: the painted image is 400x267, a ninth of its height is cut at top and bottom
    expect(cover!.srcRect).toBe('<a:srcRect t="12500" b="12500"/>');
    expect(cover!.geometry).toContain('prst="roundRect"');
    expect(cover!.geometry).toContain('fmla="val 20000"');
    [cover!.x, cover!.y, cover!.w, cover!.h].forEach((value, at) =>
      near(value, [100, 100, 400, 200][at]!, 0.01)
    );
  });

  it("places a contained image at its painted rect without a crop", () => {
    const contained = pics[1]!;
    expect(Buffer.from(contained.media).equals(jpeg)).toBe(true);
    expect(contained.srcRect).toBeUndefined();
    expect(contained.geometry).toContain('prst="rect"');
    [contained.x, contained.y, contained.w, contained.h].forEach((value, at) =>
      near(value, [560, 150, 300, 200][at]!, 0.01)
    );
  });

  it("keeps a screenshot where a CSS filter changes the image", async () => {
    const { default: sharp } = await import("sharp");
    const filtered = pics[2]!;
    expect(Buffer.from(filtered.media).equals(png)).toBe(false);
    expect((await sharp(Buffer.from(filtered.media)).metadata()).format).toBe("png");
    expect(filtered.srcRect).toBeUndefined();
  });

  it("embeds an inline svg icon as svg with its 2x capture as fallback, equal to what the page showed", async () => {
    const { default: sharp } = await import("sharp");
    const icon = pics[3]!;
    expect(icon.svg).toContain("<svg");
    // currentColor and the class rule are resolved into presentation attributes
    expect(icon.svg).toContain('fill="#2F5A50"');
    expect(icon.svg).toContain('stroke="#C1512F"');
    expect(icon.svg).not.toMatch(/currentColor|class=|<style/);
    expect((await sharp(Buffer.from(icon.media)).metadata()).width).toBe(128);
    const rendered = await rasterizeSvg(icon.svg!, 64, 64, 2);
    const capture = await sharp(Buffer.from(icon.media))
      .flatten({ background: "#ffffff" })
      .png()
      .toBuffer();
    expect(await differingShare(capture, rendered!)).toBeLessThan(0.005);
  });

  it("falls back to the capture when an svg references an external file", () => {
    const external = pics[4]!;
    expect(external.svg).toBeUndefined();
    expect(external.srcRect).toBeUndefined();
  });

  it("maps a 50 % corner to an ellipse and a translucent image to picture transparency", () => {
    const circle = pics[5]!;
    expect(Buffer.from(circle.media).equals(jpeg)).toBe(true);
    expect(circle.geometry).toContain('prst="ellipse"');
    expect(circle.srcRect).toBe('<a:srcRect l="16667" r="16667"/>');
    const faded = pics[6]!;
    expect(Buffer.from(faded.media).equals(png)).toBe(true);
    expect(faded.alpha).toBe("50000");
  });

  it("shrinks an original that carries more pixels than twice its displayed size", async () => {
    const { default: sharp } = await import("sharp");
    const shown = pics[7]!;
    const meta = await sharp(Buffer.from(shown.media)).metadata();
    expect([meta.format, meta.width]).toEqual(["jpeg", 200]);
    expect(Buffer.from(shown.media).length).toBeLessThan(big.length);
  });
});

describe.skipIf(!chromiumAvailable())(
  "picture sources: clips, placement, svg files (Chromium)",
  () => {
    let png: Buffer;
    let pics: Pic[];

    beforeAll(async () => {
      png = await quadrants(600, 400, "png");
      const file = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80"><rect width="120" height="80" rx="12" fill="#3366aa"/><circle cx="60" cy="40" r="25" fill="#ffffff"/></svg>`;
      const html = `<!doctype html><html><head><title>Garden plan</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #f4efe6; }
  .abs { position: absolute; margin: 0; }
  .tint { color: #aa3366; }
</style></head><body>
<svg width="0" height="0" style="position:absolute" xmlns="http://www.w3.org/2000/svg">
  <symbol id="star" viewBox="0 0 24 24"><path d="M12 2 L15 9 L22 9 L16 14 L18 22 L12 17 L6 22 L8 14 L2 9 L9 9Z" fill="currentColor"/></symbol>
  <clipPath id="disc"><circle cx="40" cy="40" r="30"/></clipPath>
  <linearGradient id="fade" x1="0" x2="1"><stop offset="0" stop-color="#ff8800"/><stop offset="1" stop-color="rgba(0,100,200,0.6)"/></linearGradient>
</svg>
<div data-deck>
  <section data-slide>
    <svg class="abs tint" style="left:100px;top:100px" width="80" height="80"><use href="#star"/></svg>
    <svg class="abs" style="left:220px;top:100px" width="160" height="80" viewBox="0 0 160 80"><rect x="2" y="2" width="156" height="76" rx="10" fill="url(#fade)"/></svg>
    <svg class="abs" style="left:420px;top:100px" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80" fill="#228844" clip-path="url(#disc)"/></svg>
    <div class="abs" style="left:560px;top:100px;width:120px;height:120px;border-radius:24px;overflow:hidden"><img style="width:100%;height:100%;object-fit:cover" src="${dataUrl(png, "image/png")}"></div>
    <img class="abs" style="left:740px;top:100px;width:200px;height:120px;object-fit:cover;object-position:0% 0%" src="${dataUrl(png, "image/png")}">
    <img class="abs" style="left:1000px;top:100px;width:120px;height:80px" src="${dataUrl(Buffer.from(file), "image/svg+xml")}">
    <div class="abs" style="left:100px;top:300px;width:150px;height:100px;overflow:hidden"><img style="position:absolute;left:-50px;top:-20px;width:300px;height:200px" src="${dataUrl(png, "image/png")}"></div>
    <img class="abs" style="left:300px;top:300px;width:200px;height:200px;object-fit:none" src="${dataUrl(png, "image/png")}">
    <img class="abs" style="left:900px;top:300px;width:200px;height:100px;transform:rotate(5deg)" src="${dataUrl(png, "image/png")}">
    <img class="abs" style="left:1150px;top:300px;width:200px;height:100px;border:4px solid #cc0000" src="${dataUrl(png, "image/png")}">
    <svg class="abs tint" style="left:1400.4px;top:100.7px" width="33.3" height="33.3" viewBox="0 0 24 24"><use href="#star"/></svg>
    <img class="abs" style="left:1300.3px;top:500.6px;width:150.7px;height:90.4px;object-fit:cover;border-radius:14.3px" src="${dataUrl(png, "image/png")}">
  </section>
</div>${STAGE_SCRIPT}</body></html>`;
      const deck = await exportEditableDeck(html, { title: "clips" });
      const files = unzipSync(new Uint8Array(deck!.body));
      pics = picturesOf(files, "ppt/slides/slide1.xml", "ppt/slides/_rels/slide1.xml.rels");
    }, 120_000);

    it("embeds svgs whose symbol, clip path and gradient live elsewhere in the page, colours resolved", () => {
      const [star, fade, disc] = pics;
      expect(star!.svg).toContain('<symbol id="star"');
      expect(star!.svg).toContain('color="#AA3366"');
      expect(fade!.svg).toContain("<linearGradient");
      expect(fade!.svg).toContain('stop-color="#FF8800"');
      expect(fade!.svg).toContain('stop-opacity="0.6"');
      expect(disc!.svg).toContain("<clipPath");
      expect(disc!.svg).toContain('clip-path="url(#disc)"');
    });

    it("takes the corner radius of a clipping wrapper that hugs the image", async () => {
      const { default: sharp } = await import("sharp");
      const avatar = pics[3]!;
      // painted 180 px wide: the 600 px original is shrunk to twice that, still the image's own file
      near((await sharp(Buffer.from(avatar.media)).metadata()).width!, 360, 1);
      expect(avatar.geometry).toContain('fmla="val 20000"');
      expect(avatar.srcRect).toBe('<a:srcRect l="16667" r="16667"/>');
    });

    it("writes object-position and a clipping ancestor's cut as crop", () => {
      expect(pics[4]!.srcRect).toBe('<a:srcRect b="10000"/>');
      // the wrapper shows x 50..200 and y 20..120 of a 300x200 image
      expect(pics[6]!.srcRect).toBe('<a:srcRect l="16667" t="10000" r="33333" b="40000"/>');
      // object-fit none: the 200x200 box shows the middle of the natural-size image
      expect(pics[7]!.srcRect).toBe('<a:srcRect l="33333" t="25000" r="33333" b="25000"/>');
    });

    it("places pictures at fractional positions as the browser paints them", () => {
      // the svg keeps its own viewport inside a viewport of the whole-pixel unit rect
      const icon = pics[10]!;
      expect(icon.svg).toContain('viewBox="0 0 34 34"');
      expect(icon.svg).toMatch(/<svg width="33\.3" height="33\.3" viewBox="0 0 24 24"/);
      const photo = pics[11]!;
      expect(photo.srcRect).toBeDefined();
      expect(photo.geometry).toContain("roundRect");
      [photo.x, photo.y, photo.w, photo.h].forEach((value, at) =>
        near(value, [1300, 501, 151, 90][at]!, 0.01)
      );
    });

    it("embeds an svg file as svg, and keeps a rotated or bordered image a screenshot", async () => {
      const { default: sharp } = await import("sharp");
      expect(pics[5]!.svg).toContain('fill="#3366aa"');
      for (const kept of [pics[8]!, pics[9]!]) {
        expect(Buffer.from(kept.media).equals(png)).toBe(false);
        expect(kept.srcRect).toBeUndefined();
        expect((await sharp(Buffer.from(kept.media)).metadata()).format).toBe("png");
      }
    });
  }
);

describe.skipIf(!chromiumAvailable())("picture sources in layouts (Chromium)", () => {
  it("keeps the crop, geometry and original of a logo that repeats on every slide in the layout", async () => {
    const logo = await quadrants(300, 200, "png");
    const slide = (title: string) => `<section data-slide>
      <img style="position:absolute;left:60px;top:40px;width:120px;height:120px;object-fit:cover;border-radius:50%" src="${dataUrl(logo, "image/png")}">
      <h2 style="position:absolute;left:300px;top:400px;margin:0;font:700 48px Arial">${title}</h2></section>`;
    const html = `<!doctype html><html><head><title>Garden plan</title>${STAGE_STYLE}
<style>body{margin:0;font-family:Arial}[data-slide]{background:#f4efe6}</style></head><body>
<div data-deck>${slide("One")}${slide("Two")}${slide("Three")}</div>${STAGE_SCRIPT}</body></html>`;
    const deck = await exportEditableDeck(html, { title: "layout" });
    const files = unzipSync(new Uint8Array(deck!.body));
    const layouts = Object.keys(files).filter((name) =>
      /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(name)
    );
    const holder = layouts.find((name) => strFromU8(files[name]!).includes("<p:pic>"))!;
    const rels = holder.replace("slideLayouts/", "slideLayouts/_rels/") + ".rels";
    const [mark] = picturesOf(files, holder, rels);
    expect(Buffer.from(mark!.media).equals(logo)).toBe(true);
    expect(mark!.geometry).toContain('prst="ellipse"');
    expect(mark!.srcRect).toContain("l=");
    for (const number of [1, 2, 3]) {
      expect(strFromU8(files[`ppt/slides/slide${number}.xml`]!)).not.toContain("<p:pic>");
    }
  }, 120_000);
});

describe("applyPicturePatches", () => {
  it("links one media part per distinct svg and leaves other pictures untouched", () => {
    const pic = (name: string, id: string) =>
      `<p:pic><p:nvPicPr><p:cNvPr id="2" name="${name}"/></p:nvPicPr><p:blipFill><a:blip r:embed="${id}"></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    const files: Record<string, Uint8Array> = {
      "ppt/slides/slide1.xml": new TextEncoder().encode(
        `<p:sld>${pic("Picture 1", "rId2")}${pic("Picture 2", "rId3")}${pic("Picture 3", "rId4")}</p:sld>`
      ),
      "ppt/slides/_rels/slide1.xml.rels": new TextEncoder().encode(
        '<Relationships><Relationship Id="rId1" Type="x" Target="a"/></Relationships>'
      )
    };
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
    applyPicturePatches(
      files,
      new Map([
        ["slide:1|Picture 1", { svg, descr: "", decorative: false }],
        ["slide:1|Picture 2", { svg, descr: "", decorative: false }]
      ])
    );
    const xml = strFromU8(files["ppt/slides/slide1.xml"]!);
    expect(xml.match(/<asvg:svgBlip/g)).toHaveLength(2);
    expect(Object.keys(files).filter((name) => name.endsWith(".svg"))).toHaveLength(1);
    const rels = strFromU8(files["ppt/slides/_rels/slide1.xml.rels"]!);
    expect(rels).toContain('Id="rId2"');
    expect(rels).toContain('Id="rId3"');
    expect(xml.lastIndexOf("<a:blip r:embed")).toBeGreaterThan(xml.indexOf("svgBlip"));
  });
});
