/** The render check on the real Chromium: the page it judges is the page the viewer shows. */

import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { inspectRenderedPage, LOW_CONTRAST_DETAIL_SCRIPT } from "./render-inspect.js";
import { disposeAllWarmBrowsers } from "./warm-session.js";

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

const page = (body: string, head = "") =>
  `<!doctype html><html><head><meta charset="utf-8">${head}</head><body style="margin:0">${body}</body></html>`;

describe.skipIf(!chromiumAvailable())("render check (Chromium)", () => {
  it("loads a design page's linked styles and scripts from its folder", async () => {
    const folder = makeTempDirSync("mokun-inspect-");
    writeFileSync(
      path.join(folder, "tokens.css"),
      "body { background: #102a43; } .lede { font-size: 20px; }"
    );
    writeFileSync(path.join(folder, "app.js"), "document.documentElement.dataset.ready = 'yes';");
    const html = page(
      '<p class="lede" style="color:#fff">Harbor update for the quarter</p>',
      '<link rel="stylesheet" href="tokens.css"><script src="app.js"></script>'
    );
    const withFolder = await inspectRenderedPage(html, [1280], { baseDir: folder });
    expect(withFolder).toMatchObject({ errors: [], lowContrast: [], failedLoads: [] });
    // Without the folder the same markup is white text on a white page.
    const without = await inspectRenderedPage(html, [1280]);
    expect(without!.lowContrast.join(" ")).toContain("p.lede");
  });

  it("reports a sibling file that is not there as missing by its relative path, not as a policy block", async () => {
    const folder = makeTempDirSync("mokun-inspect-missing-");
    mkdirSync(path.join(folder, "vendor", "clip", "lib"), { recursive: true });
    writeFileSync(path.join(folder, "vendor", "clip", "lib", "core.js"), "window.CLIP_CORE = 1;");
    writeFileSync(path.join(folder, "notes.bin"), "not really audio");
    const html = page(
      "<p>clip</p>",
      [
        '<script src="vendor/clip/lib/core.js"></script>',
        '<script src="vendor/clip/lib/util.js"></script>',
        '<link rel="stylesheet" href="theme/missing.css">',
        '<script src="notes.bin"></script>'
      ].join("")
    );
    const result = await inspectRenderedPage(html, [390, 1280], { baseDir: folder });
    expect(result!.missingFiles).toEqual([
      "vendor/clip/lib/util.js (script)",
      "theme/missing.css (stylesheet)"
    ]);
    expect(result!.blockedRequests).toEqual([]);
    expect(result!.failedLoads).toEqual(["notes.bin (file type not served)"]);
    expect(JSON.stringify(result)).not.toContain("mokun.invalid");
    expect(result!.errors.join(" ")).not.toContain("CLIP_CORE");
    const outside = await inspectRenderedPage(html, [390], { baseDir: folder });
    expect(outside!.missingFiles).toContain("vendor/clip/lib/util.js (script)");
  });

  it("still blocks a real foreign host as a policy block", async () => {
    const folder = makeTempDirSync("mokun-inspect-foreign-");
    const html = page('<img src="https://images.example.org/a.png" alt="">');
    const result = await inspectRenderedPage(html, [390], { baseDir: folder });
    expect(result!.blockedRequests).toEqual(["images.example.org (image)"]);
    expect(result!.missingFiles).toEqual([]);
  });

  it("leaves near-transparent and aria-hidden decoration out of the contrast findings", async () => {
    const html = page(
      [
        '<p id="ghost" style="color:rgba(0,0,0,.2);font-size:20px">ghost numeral</p>',
        '<p id="faded" style="color:#000;opacity:.3;font-size:20px">faded watermark</p>',
        '<div aria-hidden="true"><p id="hidden" style="color:#ddd;font-size:20px">decor</p></div>',
        '<p id="real" style="color:#ccc;font-size:20px">pale but meant to be read</p>'
      ].join("")
    );
    const result = await inspectRenderedPage(html, [1280]);
    expect(result!.lowContrast).toHaveLength(1);
    expect(result!.lowContrast[0]).toContain("p#real");
  });

  it("judges text against the ancestors it lies on, not one that is behind a different place", async () => {
    const html = page(
      [
        '<div style="position:relative;margin:80px;width:120px;height:60px;background:#111">',
        '<span id="above" style="position:absolute;left:0;top:-44px;font-size:30px;color:#111">34</span>',
        '<span id="inside" style="position:absolute;left:0;top:10px;font-size:20px;color:#222">dark on dark</span>',
        "</div>"
      ].join(""),
      "<style>html{background:#fff}</style>"
    );
    const result = await inspectRenderedPage(html, [1280]);
    expect(result!.lowContrast).toHaveLength(1);
    expect(result!.lowContrast[0]).toContain("span#inside");
  });

  it("names the outermost element past the right edge, not the clipped or fixed ones", async () => {
    const inspection = await inspectRenderedPage(
      page(
        [
          '<nav class="site-nav"><ul class="nav-links" style="width:520px;margin:0">',
          "<li>Funktionen</li></ul></nav>",
          '<div style="overflow:hidden;width:100px"><div style="width:900px">clipped</div></div>',
          '<div style="position:fixed;top:0;left:0;width:1400px">fixed</div>'
        ].join("")
      ),
      [390, 1280]
    );
    expect(inspection?.overflowWidths).toEqual([390]);
    expect(inspection?.overflowCulprits).toEqual(["ul.nav-links to 560 px"]);
  });

  it("keeps the body's background for text that overflows the body's box", async () => {
    const html = page(
      '<div style="height:10px"><p id="over" style="margin:40px 0 0;font-size:20px;color:#e0e0e0">pale text past the body</p></div>',
      "<style>body{background:#fff;height:20px;overflow:visible}</style>"
    );
    const result = await inspectRenderedPage(html, [1280]);
    expect(result!.lowContrast.join(" ")).toContain("p#over");
  });

  it("skips text that an ancestor with clipped overflow never paints, and keeps text that escapes the clip", async () => {
    const pale = "color:#ddd;font-size:20px";
    const html = page(
      [
        '<div style="position:relative;width:200px;height:50px;overflow:hidden;background:#fff">',
        `<p id="visible" style="margin:0;${pale}">visible pale</p>`,
        `<p id="below" style="margin:80px 0 0;${pale}">clipped below</p>`,
        `<p id="aside" style="position:absolute;left:260px;top:0;margin:0;${pale}">clipped aside</p>`,
        "</div>",
        '<div style="width:200px;height:50px;overflow:clip;background:#fff">',
        `<span id="fixed" style="position:fixed;left:300px;top:200px;background:#fff;${pale}">fixed escapes</span>`,
        "</div>"
      ].join("")
    );
    const result = await inspectRenderedPage(html, [1280]);
    const reported = result!.lowContrast.join(" ");
    expect(reported).toContain("p#visible");
    expect(reported).toContain("span#fixed");
    expect(reported).not.toContain("p#below");
    expect(reported).not.toContain("p#aside");
  });

  it("lists every failing element with its colors in the detail script, the check reports the worst few", async () => {
    const rows = Array.from(
      { length: 12 },
      (_, i) => `<p class="row" style="color:#ccc;font-size:20px">pale row ${i}</p>`
    ).join("");
    const html = page(`<main>${rows}</main>`);
    const result = await inspectRenderedPage(html, [1280]);
    expect(result!.lowContrast).toHaveLength(1);
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    const browser = await chromium.launch();
    try {
      const tab = await browser.newPage();
      await tab.setContent(html);
      const detail = (await tab.evaluate(LOW_CONTRAST_DETAIL_SCRIPT)) as Array<{
        path: string;
        text: string;
        fg: string;
        bg: string;
        ratio: number;
        canvas: boolean;
      }>;
      expect(detail).toHaveLength(12);
      expect(detail[0]).toMatchObject({
        fg: "#cccccc",
        bg: "#ffffff",
        canvas: true,
        text: expect.any(String)
      });
      expect(new Set(detail.map((row) => row.path)).size).toBe(12);
      expect(detail[0]!.ratio).toBeLessThan(2);
      await tab.setContent(
        page('<p style="color:#ccc;background:#fff;font-size:20px">painted white</p>')
      );
      const painted = (await tab.evaluate(LOW_CONTRAST_DETAIL_SCRIPT)) as Array<{
        canvas: boolean;
      }>;
      expect(painted).toEqual([expect.objectContaining({ canvas: false })]);
    } finally {
      await browser.close();
    }
  });

  it("reports a page whose script never returns instead of hanging the check", async () => {
    const html = page(
      "<p>stuck</p><script>addEventListener('load', () => setTimeout(() => { for (;;) {} }, 50))</script>"
    );
    const started = Date.now();
    const result = await inspectRenderedPage(html, [390], { deadlineMs: 3000 });
    expect(result!.errors.join(" ")).toContain("never finished");
    expect(Date.now() - started).toBeLessThan(20_000);
  });
});
