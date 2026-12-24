import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { attachmentDisposition } from "../../ipc/artifact-export-route.js";
import {
  artifactExportFormatsFor,
  exportHtmlArtifact,
  isDeckStagePage
} from "./artifact-export.js";
import { inlineHtmlAssets, MAX_EXPORT_SOURCE_BYTES } from "./artifact-export-inline.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";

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

function artifactFolder(): { root: string; folder: string; page: string } {
  const root = makeTempDirSync("mokun-export-");
  const folder = path.join(root, "artifacts", "deck");
  mkdirSync(path.join(folder, "img"), { recursive: true });
  writeFileSync(path.join(folder, "style.css"), "body{background:url(img/dot.png)}");
  writeFileSync(path.join(folder, "app.js"), "window.ready = true; // </script> inside");
  writeFileSync(path.join(folder, "img", "dot.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(path.join(root, "secret.css"), "body{color:red}");
  const page = path.join(folder, "deck.html");
  writeFileSync(
    page,
    [
      "<!doctype html><html><head>",
      '<link rel="stylesheet" href="style.css">',
      '<link rel="stylesheet" href="../../secret.css">',
      '<link rel="stylesheet" href="https://fonts.example/x.css">',
      '<script src="app.js"></script>',
      "</head><body>",
      '<img src="img/dot.png" alt="">',
      '<img src="https://cdn.example/a.png" alt="">',
      "<style>.x{background:url('img/dot.png')}</style>",
      "</body></html>"
    ].join("")
  );
  return { root, folder, page };
}

describe("inlineHtmlAssets", () => {
  it("embeds the page folder's CSS, JS and images and leaves remote or outside refs alone", () => {
    const { folder, page } = artifactFolder();
    const html = inlineHtmlAssets(readFileSync(page, "utf8"), folder);
    expect(html).toContain('<style>body{background:url("data:image/png;base64,');
    expect(html).toContain('href="../../secret.css"');
    expect(html).toContain('href="https://fonts.example/x.css"');
    expect(html).toContain("<script>window.ready = true; // <\\/script> inside</script>");
    expect(html).toContain('<img src="data:image/png;base64,');
    expect(html).toContain('src="https://cdn.example/a.png"');
    expect(html).toContain('.x{background:url("data:image/png;base64,');
  });
});

describe("inlineHtmlAssets with a stray percent sign", () => {
  it("reads an asset whose name holds a literal % instead of throwing", () => {
    const { folder } = artifactFolder();
    writeFileSync(path.join(folder, "100%.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(path.join(folder, "my pic.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const html = inlineHtmlAssets('<img src="100%.png"><img src="my%20pic.png">', folder);
    expect(html.match(/data:image\/png;base64,/g)).toHaveLength(2);
  });
});

describe("export formats", () => {
  it("offers slides only for a deck stage or a deck project", () => {
    expect(isDeckStagePage('<div class="x" data-deck><section data-slide></section></div>')).toBe(
      true
    );
    expect(isDeckStagePage("<div data-deck-x></div><style data-deck-stage></style>")).toBe(false);
    expect(isDeckStagePage("<p>data-deck in prose</p>")).toBe(false);
    expect(artifactExportFormatsFor({ deckStage: false, deckProject: false })).toEqual([
      "pdf",
      "png",
      "html",
      "zip"
    ]);
    for (const input of [
      { deckStage: true, deckProject: false },
      { deckStage: false, deckProject: true }
    ]) {
      expect(artifactExportFormatsFor(input)).toEqual(
        expect.arrayContaining(["pptx", "pptx_image"])
      );
    }
  });
});

describe("exportHtmlArtifact", () => {
  it("exports one self-contained HTML file and the artifact folder as ZIP", async () => {
    const { folder, page } = artifactFolder();
    const html = await exportHtmlArtifact(page, "html", folder);
    expect(html.ok && html.filename).toBe("deck.html");
    expect(html.ok && html.body.toString("utf8")).toContain("data:image/png;base64,");

    const zip = await exportHtmlArtifact(page, "zip", folder);
    if (!zip.ok) throw new Error(zip.message);
    expect(zip.filename).toBe("deck.zip");
    expect(Object.keys(unzipSync(zip.body)).sort()).toEqual([
      "deck/app.js",
      "deck/deck.html",
      "deck/img/dot.png",
      "deck/style.css"
    ]);
  });

  it("packs a file too large to embed into the ZIP as well", async () => {
    const { folder, page } = artifactFolder();
    writeFileSync(path.join(folder, "clip.bin"), Buffer.alloc(MAX_EXPORT_SOURCE_BYTES + 1));
    const zip = await exportHtmlArtifact(page, "zip", folder);
    if (!zip.ok) throw new Error(zip.message);
    expect(unzipSync(zip.body)["deck/clip.bin"]).toHaveLength(MAX_EXPORT_SOURCE_BYTES + 1);
  });

  it("keeps a deferred script running after the page is parsed", () => {
    const { folder } = artifactFolder();
    const html = inlineHtmlAssets(
      '<head><script defer src="app.js"></script></head><body></body>',
      folder
    );
    const source = readFileSync(path.join(folder, "app.js")).toString("base64");
    expect(html).toContain(
      `<script defer src="data:text/javascript;charset=utf-8;base64,${source}"></script>`
    );
  });

  it("embeds the images a deferred script writes, as for a plain one", () => {
    const { folder } = artifactFolder();
    writeFileSync(
      path.join(folder, "show.js"),
      'document.body.innerHTML = `<img src="img/dot.png">`;'
    );
    const html = inlineHtmlAssets('<script defer src="show.js"></script>', folder);
    const data = /base64,([^"]+)"><\/script>/.exec(html)?.[1] ?? "";
    expect(Buffer.from(data, "base64").toString("utf8")).toContain(
      '<img src="data:image/png;base64,'
    );
  });

  it("refuses non-HTML files and missing pages", async () => {
    const { folder } = artifactFolder();
    expect(await exportHtmlArtifact(path.join(folder, "style.css"), "pdf")).toMatchObject({
      ok: false,
      status: 415
    });
    expect(await exportHtmlArtifact(path.join(folder, "nope.html"), "html")).toMatchObject({
      ok: false,
      status: 404
    });
  });

  it("names downloads safely in any script", () => {
    expect(attachmentDisposition("Präsentation 東京.pdf")).toBe(
      "attachment; filename=\"Pr_sentation __.pdf\"; filename*=UTF-8''Pr%C3%A4sentation%20%E6%9D%B1%E4%BA%AC.pdf"
    );
  });
});

describe.skipIf(!chromiumAvailable())("exportHtmlArtifact (Chromium)", () => {
  it("prints PDF with the page's own @page size and renders a full-page PNG", async () => {
    const { folder, page } = artifactFolder();
    writeFileSync(
      page,
      "<html><head><style>@page{size:1920px 1080px;margin:0}</style></head><body><section style='height:1080px'>1</section><section style='height:1080px'>2</section></body></html>"
    );
    const pdf = await exportHtmlArtifact(page, "pdf", folder);
    if (!pdf.ok) throw new Error(pdf.message);
    expect(pdf.body.subarray(0, 4).toString()).toBe("%PDF");
    expect(pdf.body.toString("latin1")).toMatch(/\/MediaBox \[0 0 1440 810\]/);

    const png = await exportHtmlArtifact(page, "png", folder);
    if (!png.ok) throw new Error(png.message);
    expect(png.body.subarray(1, 4).toString()).toBe("PNG");
  });

  it("prints every slide of a clipped deck stage and never captures mid-fade", async () => {
    const { folder, page } = artifactFolder();
    // The live-eval deck shape: a 100vh stage that clips, slides fading in from opacity 0.
    writeFileSync(
      page,
      `<html><head><style>
        @page { size: 1280px 720px; margin: 0 }
        html, body { margin: 0 }
        .deck { height: 100vh; overflow: hidden }
        .slide { height: 720px; background: #c00000; opacity: 0; transition: opacity .8s }
        .slide.is-active { opacity: 1 }
        @media print { .slide { break-after: page; opacity: 1 } }
      </style></head><body><div class="deck">
        <section class="slide">1</section><section class="slide">2</section><section class="slide">3</section>
      </div><script>
        requestAnimationFrame(() => document.querySelectorAll(".slide").forEach((s) => s.classList.add("is-active")));
      </script></body></html>`
    );
    const pdf = await exportHtmlArtifact(page, "pdf", folder);
    if (!pdf.ok) throw new Error(pdf.message);
    expect(pdf.body.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length).toBe(3);

    const { rasterizeHtml } = await import("../browser-verify/render-export.js");
    const sharp = (await import("sharp")).default;
    const png = await rasterizeHtml(readFileSync(page, "utf8"), { width: 400, height: 300 });
    const { data, info } = await sharp(png!).raw().toBuffer({ resolveWithObject: true });
    const center = (150 * info.width + 200) * info.channels;
    expect([data[center], data[center + 1], data[center + 2]]).toEqual([192, 0, 0]);
  });

  it("prints a deck stage one slide per landscape page, even when a slide overflows", async () => {
    const { folder, page } = artifactFolder();
    writeFileSync(
      page,
      `<html><head><style>
        [data-deck] > [data-slide] { width: 1920px; height: 1080px; overflow: hidden; background: #234 }
        @media print {
          @page { size: 1920px 1080px; margin: 0 }
          html, body { margin: 0 }
          [data-deck] > [data-slide] { break-after: page }
        }
      </style></head><body><div data-deck>
        <section data-slide><div style="height: 2400px">tall</div></section>
        <section data-slide>2</section>
      </div></body></html>`
    );
    const pdf = await exportHtmlArtifact(page, "pdf", folder);
    if (!pdf.ok) throw new Error(pdf.message);
    const text = pdf.body.toString("latin1");
    expect(text.match(/\/Type\s*\/Page\b/g)?.length).toBe(2);
    expect(text).toMatch(/\/MediaBox \[0 0 1440 810\]/);
  }, 60_000);

  it("turns a deck page without the stage into PowerPoint pictures: one full-bleed slide per printed page, at the page's size", async () => {
    const { folder, page } = artifactFolder();
    writeFileSync(
      page,
      "<html><head><style>@page{size:1280px 720px;margin:0} html,body{margin:0} section{height:720px;break-after:page;background:#123456}</style></head><body><section>1</section><section>2</section></body></html>"
    );
    const pptx = await exportHtmlArtifact(page, "pptx", folder);
    if (!pptx.ok) throw new Error(pptx.message);
    expect(pptx.filename.endsWith(".pptx")).toBe(true);
    const { unzipSync, strFromU8 } = await import("fflate");
    const files = unzipSync(new Uint8Array(pptx.body));
    const slides = Object.keys(files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
    expect(slides).toHaveLength(2);
    expect(Object.keys(files).some((name) => name.startsWith("ppt/media/"))).toBe(true);
    // 1280×720 CSS px print as 960×540 pt = 13.333×7.5 in (EMU 12192000×6858000).
    expect(strFromU8(files["ppt/presentation.xml"]!)).toContain('cx="12192000" cy="6858000"');
  }, 60_000);
});
