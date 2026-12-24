import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { exportHtmlArtifact } from "./artifact-export.js";
import { inlineHtmlAssets } from "./artifact-export-inline.js";

type Playwright = typeof import("playwright");
type Browser = Awaited<ReturnType<Playwright["chromium"]["launch"]>>;

function playwrightWithChromium(): Playwright | null {
  try {
    const require = createRequire(import.meta.url);
    const playwright = require("playwright") as Playwright;
    return existsSync(playwright.chromium.executablePath()) ? playwright : null;
  } catch {
    return null;
  }
}

const SOLID_SQUARE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
const MASK = "center/contain no-repeat";

/** A page folder with one icon, one photo and a file outside the folder. */
function pageFolder(): { root: string; folder: string } {
  const root = makeTempDirSync("mokun-inline-");
  const folder = path.join(root, "artifacts", "harbor");
  mkdirSync(path.join(folder, "icons"), { recursive: true });
  writeFileSync(path.join(folder, "icons", "pier.svg"), SOLID_SQUARE);
  writeFileSync(path.join(folder, "icons", "pier@2x.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(path.join(folder, "icons", "pier.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(path.join(root, "outside.svg"), SOLID_SQUARE);
  return { root, folder };
}

const DATA_SVG = "data:image/svg+xml;base64,";

describe("inlineHtmlAssets in style attributes", () => {
  it("turns masks and backgrounds into data URIs in either quote style", () => {
    const { folder } = pageFolder();
    const html = inlineHtmlAssets(
      [
        `<div style="background:currentColor;-webkit-mask:url(icons/pier.svg) ${MASK};mask:url('icons/pier.svg') ${MASK}"></div>`,
        `<div style='mask:url("icons/pier.svg") ${MASK};background:url(icons/pier.png)'></div>`
      ].join("\n"),
      folder
    );
    const [double, single] = html.split("\n") as [string, string];
    expect(double).toMatch(
      /^<div style="background:currentColor;-webkit-mask:url\(data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+\) center\/contain no-repeat;mask:url\(data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+\) center\/contain no-repeat"><\/div>$/
    );
    expect(single).toMatch(
      /^<div style='mask:url\(data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+\) center\/contain no-repeat;background:url\(data:image\/png;base64,[A-Za-z0-9+/=]+\)'><\/div>$/
    );
  });

  it("leaves remote, out-of-folder and missing urls and plain text untouched", () => {
    const { folder } = pageFolder();
    const source = [
      '<div style="mask:url(https://cdn.example/a.svg)"></div>',
      '<div style="mask:url(../../outside.svg)"></div>',
      '<div style="mask:url(icons/absent.svg)"></div>',
      '<div style="mask:url(data:image/svg+xml;base64,AAAA)"></div>',
      '<p>style="mask:url(icons/pier.svg)" in prose</p>'
    ].join("\n");
    expect(inlineHtmlAssets(source, folder)).toBe(source);
  });

  it("also inlines srcset candidates and SVG images", () => {
    const { folder } = pageFolder();
    const html = inlineHtmlAssets(
      '<img srcset="icons/pier.png 1x, icons/pier@2x.png 2x, https://cdn.example/p.png 3x">' +
        '<svg><image href="icons/pier.svg"/><use href="icons/pier.svg#a"/></svg>',
      folder
    );
    expect(html).toMatch(
      /srcset="data:image\/png;base64,[A-Za-z0-9+/=]+ 1x, data:image\/png;base64,[A-Za-z0-9+/=]+ 2x, https:\/\/cdn\.example\/p\.png 3x"/
    );
    expect(html).toContain(`<image href="${DATA_SVG}`);
    expect(html).toContain('<use href="icons/pier.svg#a"/>');
  });
});

const playwright = playwrightWithChromium();

describe.skipIf(!playwright)("an exported page over file:// (Chromium)", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await playwright!.chromium.launch({ headless: true });
  });
  afterAll(async () => {
    await browser?.close();
  });

  const MASKED = `<!doctype html><body style="margin:0;background:#fff">
<div style="width:40px;height:40px;background:rgb(255,0,0);-webkit-mask:url(icons/pier.svg) ${MASK};mask:url(icons/pier.svg) ${MASK}"></div>
<div style='width:40px;height:40px;background:rgb(255,0,0);mask:url("icons/pier.svg") ${MASK}'></div></body>`;

  /** Red channel at the centre of the first and the second 40px box of the page opened over file://. */
  async function paintedOverFile(file: string): Promise<[number, number]> {
    const tab = await browser.newPage({ viewport: { width: 80, height: 90 } });
    try {
      await tab.goto(pathToFileURL(file).href);
      const png = await tab.screenshot({ clip: { x: 0, y: 0, width: 80, height: 90 } });
      // The page runs in the browser; this package compiles without the DOM lib, so it is a string.
      return await tab.evaluate<[number, number]>(`(async () => {
        const image = new Image();
        image.src = "data:image/png;base64,${png.toString("base64")}";
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        const green = (x, y) => context.getImageData(x, y, 1, 1).data[1];
        return [green(20, 20), green(20, 60)];
      })()`);
    } finally {
      await tab.close();
    }
  }

  it("paints a masked box once the export has inlined the mask", async () => {
    const { root, folder } = pageFolder();
    const page = path.join(folder, "harbor.html");
    writeFileSync(page, MASKED);
    const exported = await exportHtmlArtifact(page, "html", folder);
    if (!exported.ok) throw new Error(exported.message);
    const standalone = path.join(root, "copy", "harbor.html");
    mkdirSync(path.dirname(standalone), { recursive: true });
    writeFileSync(standalone, exported.body);
    expect(readFileSync(standalone, "utf8")).not.toContain("icons/pier.svg");
    // Red on white: the green channel is 0 where the box paints and 255 where nothing does.
    expect(await paintedOverFile(standalone)).toEqual([0, 0]);
  });
});
