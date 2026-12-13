/**
 * Rasterize PDF pages / presentation slides for vision (local VL models).
 * Office files are paged by the one renderer chain (`office-render.ts`) first.
 *
 * Target long edge 1280px — enough for Qwen-class vision to read slide text
 * and charts without the KV cost of full-HD page dumps (budget: ≤3 images/turn).
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";

import { OFFICE_RENDER_EXTENSIONS, renderOfficeToPdf } from "./office-render.js";
import { rasterizePdfPages } from "./platform-services.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Long-edge cap for document page/slide vision (16:9 slide ≈ 1280×720). */
export const DOCUMENT_VISION_LONG_EDGE = 1280; // @provenance design a 16:9 slide renders at 1280×720

/**
 * Page previews Mokun adds on its own for attached documents. Images the user
 * attaches are not counted against it and have no count limit.
 * @provenance design
 */
export const DOCUMENT_VISION_MAX_IMAGES = 3;

function cacheKey(filePath: string, sourceHash: string, indexes: number[]): string {
  const h = createHash("sha1");
  h.update(filePath);
  h.update("|");
  h.update(sourceHash);
  h.update("|");
  h.update(indexes.join(","));
  h.update(`|${DOCUMENT_VISION_LONG_EDGE}`);
  return h.digest("hex").slice(0, 16);
}

async function hashSourceFile(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  const chunks: AsyncIterable<Buffer | string> = createReadStream(filePath);
  for await (const chunk of chunks) hash.update(chunk);
  return hash.digest("hex");
}

async function renderPdfPages(
  filePath: string,
  indexes: number[],
  outDir: string
): Promise<string[]> {
  const tmp = await mkdtemp(path.join(tmpdir(), "mokun-docvis-"));
  try {
    // One owner for rasterization (helper PDFKit → pdf.js in Chromium), sized to the long edge.
    const rendered = await rasterizePdfPages(filePath, indexes, {
      outDir: tmp,
      dpi: 150,
      longEdge: DOCUMENT_VISION_LONG_EDGE
    });
    const outputs: string[] = [];
    for (const page of rendered.pages) {
      const dest = path.join(outDir, `unit-${page.page}.png`);
      await copyFile(page.path, dest);
      outputs.push(dest);
    }
    return outputs;
  } finally {
    await rm(tmp, { recursive: true, force: true }).catch((error: unknown) => {
      noteSuppressedError("page-render.renderPdfPages", error, "best-effort");
    });
  }
}

function isSpreadsheetExt(ext: string): boolean {
  return ["xlsx", "xlsm", "xls", "ods"].includes(ext);
}

/** Page of a rendered workbook where a sheet starts (its title is the page's first line), else its position. */
async function sheetStartPage(
  pdfPath: string,
  title: string | undefined,
  fallback: number
): Promise<number> {
  if (!title) return fallback;
  const { readPdfUnits } = await import("./formats/pdf.js");
  const { units } = await readPdfUnits(pdfPath, { ocr: false });
  const hit = units.find(
    (unit) =>
      unit.text
        .split("\n")
        .find((line) => line.trim())
        ?.trim() === title.trim()
  );
  return hit?.index ?? fallback;
}

export interface RenderDocumentVisionOptions {
  filePath: string;
  indexes: number[];
  cacheDir: string;
  sourceHash?: string;
  /** Sheet titles by unit index (a workbook's sheet N starts on the page headed by its name). */
  unitTitles?: Record<number, string>;
  /** HTML-twin PDF of a Mokun-created .docx (last resort of the Office chain). */
  twin?: () => Promise<Buffer | null>;
}

/**
 * Render up to DOCUMENT_VISION_MAX_IMAGES pages/slides to PNG.
 * Returns absolute paths in stable cache locations.
 */
export async function renderDocumentVisionPages(
  options: RenderDocumentVisionOptions
): Promise<{ paths: string[]; warnings: string[] }> {
  const indexes = [...new Set(options.indexes.filter((n) => Number.isInteger(n) && n >= 1))]
    .sort((a, b) => a - b)
    .slice(0, DOCUMENT_VISION_MAX_IMAGES);

  const warnings: string[] = [];
  if (options.indexes.length > DOCUMENT_VISION_MAX_IMAGES) {
    warnings.push(
      `Vision capped at ${DOCUMENT_VISION_MAX_IMAGES} images/turn (requested ${options.indexes.length}).`
    );
  }
  if (indexes.length === 0) return { paths: [], warnings };

  const ext = path.extname(options.filePath).slice(1).toLowerCase();
  const sourceHash = options.sourceHash ?? (await hashSourceFile(options.filePath));
  const key = cacheKey(options.filePath, sourceHash, indexes);
  const outDir = path.join(options.cacheDir, key);
  await mkdir(outDir, { recursive: true });

  const expected = indexes.map((i) => path.join(outDir, `unit-${i}.png`));
  const hits: string[] = [];
  for (const p of expected) {
    try {
      await stat(p);
      hits.push(p);
    } catch (error) {
      noteSuppressedError("page-render.renderDocumentVisionPages", error, "probe");
      break;
    }
  }
  if (hits.length === expected.length) return { paths: hits, warnings };

  if (ext === "pdf") {
    return { paths: await renderPdfPages(options.filePath, indexes, outDir), warnings };
  }

  if (OFFICE_RENDER_EXTENSIONS.has(ext)) {
    // Office files page through the one renderer chain (Quick Look → LibreOffice → HTML twin).
    const rendered = await renderOfficeToPdf(options.filePath, {
      cacheDir: path.join(options.cacheDir, "office-pdf"),
      sourceHash,
      ...(options.twin ? { twin: options.twin } : {})
    });
    if (!rendered.ok) {
      warnings.push(
        `Could not render this file for vision here (tried: ${rendered.tried.join(", ")}). The extracted text stays the source of truth.`
      );
      return { paths: [], warnings };
    }
    const pages = isSpreadsheetExt(ext)
      ? await Promise.all(
          indexes.map((index) =>
            sheetStartPage(rendered.pdfPath, options.unitTitles?.[index], index)
          )
        )
      : indexes;
    const paths = await renderPdfPages(rendered.pdfPath, [...new Set(pages)], outDir);
    return { paths, warnings };
  }

  warnings.push(`Vision render not supported for .${ext}`);
  return { paths: [], warnings };
}
