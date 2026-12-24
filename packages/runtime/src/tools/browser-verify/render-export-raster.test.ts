/**
 * rasterizeHtml on the real Chromium: sibling assets load from the page's own
 * folder only, never from outside it, and the screenshot reflects them.
 */

import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";
import sharp from "sharp";

import { makeTempDirSync } from "@mokun/core/test-support";
import { inspectRenderedPage, rasterizeHtml } from "./render-export.js";
import { disposeAllWarmBrowsers } from "./warm-session.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false; // playwright not installed in this checkout
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

async function centerPixel(png: Buffer): Promise<[number, number, number]> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const offset =
    (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
  return [data[offset]!, data[offset + 1]!, data[offset + 2]!];
}

describe.skipIf(!chromiumAvailable())("rasterizeHtml (Chromium)", () => {
  it("loads sibling CSS from the page folder and nothing outside it", async () => {
    const root = makeTempDirSync("mokun-raster-");
    const folder = path.join(root, "artifacts", "deck");
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      path.join(folder, "style.css"),
      "html,body{margin:0;height:100%;background:#ff0000}"
    );
    writeFileSync(path.join(root, "secret.css"), "html,body{background:#00ff00 !important}");
    const html =
      '<!doctype html><html><head><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="../../secret.css"></head><body></body></html>';

    const png = await rasterizeHtml(html, { width: 200, height: 120, baseDir: folder });
    expect(png).not.toBeNull();
    expect(await centerPixel(png!)).toEqual([255, 0, 0]);

    const bare = await rasterizeHtml(html, { width: 200, height: 120 });
    expect(await centerPixel(bare!)).toEqual([255, 255, 255]);
  });

  it("loads a mounted folder's script and opens under reduced motion on request", async () => {
    const root = makeTempDirSync("mokun-raster-mount-");
    const folder = path.join(root, "page");
    const vendor = path.join(root, "vendor-source");
    mkdirSync(folder, { recursive: true });
    mkdirSync(vendor, { recursive: true });
    writeFileSync(
      path.join(vendor, "paint.js"),
      "document.body.style.background = matchMedia('(prefers-reduced-motion: reduce)').matches ? '#0000ff' : '#ff0000';"
    );
    const html =
      '<!doctype html><html><body style="margin:0;height:100vh"><script src="vendor/paint.js"></script></body></html>';
    const mounts = [{ prefix: "vendor/", dirs: [vendor] }];
    const base = { width: 200, height: 120, baseDir: folder, mounts };

    expect(await centerPixel((await rasterizeHtml(html, base))!)).toEqual([255, 0, 0]);
    expect(
      await centerPixel((await rasterizeHtml(html, { ...base, reducedMotion: true }))!)
    ).toEqual([0, 0, 255]);
    const unmounted = await rasterizeHtml(html, { width: 200, height: 120, baseDir: folder });
    expect(await centerPixel(unmounted!)).toEqual([255, 255, 255]);
  });

  it("renders below 1x for small covers", async () => {
    const png = await rasterizeHtml("<html><body>cover</body></html>", {
      width: 1280,
      height: 800,
      scale: 0.5
    });
    const meta = await sharp(png!).metadata();
    expect([meta.width, meta.height]).toEqual([640, 400]);
  });

  it("writes JPEG when asked", async () => {
    const jpeg = await rasterizeHtml("<html><body>hi</body></html>", {
      width: 100,
      height: 80,
      type: "jpeg",
      quality: 60
    });
    expect(jpeg?.subarray(0, 2).toString("hex")).toBe("ffd8");
  });

  it("flags a page whose first screen stays empty because its reveal script failed", async () => {
    // The live-eval deck variant: slides hidden until a script adds .is-active,
    // and the script throws on classList.add('') before it does.
    const broken = `<html><head><style>
      .slide { position: absolute; inset: 0; opacity: 0; transition: opacity .6s }
      .slide.is-active { opacity: 1 }
    </style></head><body>
      <section class="slide"><h1>Title</h1></section><section class="slide"><h1>Two</h1></section>
      <script>
        var slides = document.querySelectorAll(".slide"), current = 0;
        function show(n) { slides[current].classList.add(n > current ? "is-prev" : ""); slides[n].classList.add("is-active"); }
        show(0);
      </script></body></html>`;
    const inspected = await inspectRenderedPage(broken);
    expect(inspected?.blankWidths).toEqual([390, 1280]);
    expect(inspected?.errors.join(" ")).toMatch(/token/i);

    const fixed = broken.replace('n > current ? "is-prev" : ""', '"is-seen"');
    const ok = await inspectRenderedPage(fixed);
    expect(ok?.blankWidths).toEqual([]);
    expect(ok?.errors).toEqual([]);
  }, 30_000);
});
