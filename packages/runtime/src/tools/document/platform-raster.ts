/** PDF rasterization: the helper's PDFKit renderer first, else pdf.js in the bundled Chromium. */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { getPlatformCapabilities } from "./platform-capabilities.js";
import { callHelper, helperPath, withSlot } from "./platform-helper.js";

export interface RasterizedPage {
  page: number;
  path: string;
}

/** pdf.js in the bundled Chromium → PNG files in `outDir`. */
export async function chromiumPages(
  filePath: string,
  pages: number[],
  outDir: string,
  options: { dpi?: number; longEdge?: number }
) {
  const { rasterizePdfInBrowser } = await import("../browser-verify/render-export.js");
  const rendered = await rasterizePdfInBrowser(await readFile(filePath), pages, options);
  if (!rendered) throw new Error("Chromium is not available to render the PDF");
  const out: RasterizedPage[] = [];
  for (const image of rendered) {
    const target = path.join(outDir, `page-${String(image.page).padStart(4, "0")}.png`);
    await writeFile(target, image.png);
    out.push({ page: image.page, path: target });
  }
  return out;
}

/**
 * Rasterize PDF pages (1-based) to PNG files in `outDir` — the helper's
 * PDFKit renderer first, else pdf.js in the bundled Chromium; both sized to
 * `longEdge` when given, else at `dpi`. Pages that could not be rendered are absent.
 */
export async function rasterizePdfPages(
  filePath: string,
  pages: number[],
  options: { outDir: string; longEdge?: number; dpi?: number }
): Promise<{ pages: RasterizedPage[]; engine: string; sized: boolean }> {
  if (pages.length === 0) return { pages: [], engine: "none", sized: true };
  const caps = await getPlatformCapabilities();
  const raster = caps["rasterize-pdf"];
  if (!raster.available) {
    throw new Error(
      `No PDF rasterizer is available on this machine (${raster.reason ?? "unavailable"}).`
    );
  }
  return withSlot(async () => {
    if (raster.engine !== "chromium-pdfjs" && helperPath()) {
      const result = await callHelper<{ images: RasterizedPage[] }>("rasterize-pdf", {
        path: filePath,
        pages,
        outDir: options.outDir,
        dpi: options.dpi ?? 150,
        ...(options.longEdge ? { longEdge: options.longEdge } : {})
      });
      return {
        pages: result.images.map((image) => ({ page: image.page, path: image.path })),
        engine: raster.engine ?? "helper",
        sized: true
      };
    }
    return {
      pages: await chromiumPages(filePath, pages, options.outDir, {
        ...(options.dpi ? { dpi: options.dpi } : {}),
        ...(options.longEdge ? { longEdge: options.longEdge } : {})
      }),
      engine: "chromium-pdfjs",
      sized: true
    };
  });
}
