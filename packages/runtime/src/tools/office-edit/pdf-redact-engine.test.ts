import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { buildMinimalPdf } from "../document/fixtures/minimal-pdf.js";
import { editDocument } from "./edit-document.js";

// The page "render": a red bitmap at 2 px/pt, standing in for the unredacted ink.
vi.mock("../document/platform-services.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../document/platform-services.js")>()),
  rasterizePdfPages: async (
    _file: string,
    pages: number[],
    options: { outDir: string }
  ): Promise<{ pages: Array<{ page: number; path: string }>; engine: string; sized: boolean }> => {
    const rendered = [];
    for (const page of pages) {
      if (page === 99) continue;
      const target = path.join(options.outDir, `page-${page}.png`);
      await sharp({
        create: { width: 1224, height: 1584, channels: 3, background: { r: 200, g: 30, b: 30 } }
      })
        .png()
        .toFile(target);
      rendered.push({ page, path: target });
    }
    return { pages: rendered, engine: "test", sized: true };
  }
}));

/** The first embedded image of page 1, decoded by pdf.js to RGBA. */
async function firstImage(file: string) {
  const require = createRequire(import.meta.url);
  const pdfjs = await import(
    pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href
  );
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
    require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs")
  ).href;
  const task = pdfjs.getDocument({ data: new Uint8Array(await readFile(file)) });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const ops = await page.getOperatorList();
    const at = ops.fnArray.indexOf(pdfjs.OPS.paintImageXObject);
    expect(at).toBeGreaterThanOrEqual(0);
    const image = await new Promise<{
      width: number;
      height: number;
      data: Uint8ClampedArray;
    }>((resolve) => page.objs.get(ops.argsArray[at][0], resolve));
    const channels = image.data.length / (image.width * image.height);
    return {
      width: image.width,
      height: image.height,
      pixel: (x: number, y: number) => {
        const o = (y * image.width + x) * channels;
        return [image.data[o], image.data[o + 1], image.data[o + 2]];
      }
    };
  } finally {
    await task.destroy();
  }
}

describe("edit_document redact on the pdf-lib engine", () => {
  it("embeds a bitmap whose box pixels are black, not an image with a rectangle on top", async () => {
    const dir = await makeTempDir("mokun-pdf-burn-");
    const file = path.join(dir, "Akte.pdf");
    await writeFile(
      file,
      buildMinimalPdf([{ texts: [{ x: 72, y: 700, size: 14, text: "Konto 4711 Beispiel" }] }])
    );
    const result = await editDocument(
      file,
      [{ op: "redact", area: { page: 1, x: 0, y: 0, width: 0.5, height: 0.25 } }],
      { beforeWrite: () => {}, pdfEngine: "pdf-lib" }
    );
    expect(result).toMatchObject({ written: true, failed: [] });
    const image = await firstImage(file);
    // Top-left quarter-width, quarter-height region is gone; the rest keeps its pixels.
    expect(image.pixel(100, 100)).toEqual([0, 0, 0]);
    expect(image.pixel(image.width - 100, image.height - 100)).toEqual([200, 30, 30]);
  }, 60_000);

  it("refuses to claim a redaction for a page that could not be rendered", async () => {
    const dir = await makeTempDir("mokun-pdf-burn-miss-");
    const file = path.join(dir, "Akte.pdf");
    const specs = Array.from({ length: 99 }, () => ({ texts: [{ x: 72, y: 700, text: "Zeile" }] }));
    await writeFile(file, buildMinimalPdf(specs));
    const before = await readFile(file);
    const result = await editDocument(file, [{ op: "redact", pages: "99" }], {
      beforeWrite: () => {},
      pdfEngine: "pdf-lib"
    });
    expect(result).toMatchObject({ written: false });
    expect((result as { failed: Array<{ reason: string }> }).failed[0]?.reason).toContain(
      "could not be rendered"
    );
    expect(Buffer.compare(before, await readFile(file))).toBe(0);
  }, 60_000);
});
