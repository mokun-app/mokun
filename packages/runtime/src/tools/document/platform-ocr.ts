/** OCR: the helper's Vision engine first (with a high-resolution retry for hard pages), else PP-OCRv5. */

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { reportToolProgress } from "../tool-progress.js";
import { phrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import { PPOCR_LOW_CONFIDENCE, ppocrModelDir } from "./ocr/ppocr.js";
import { portableOcrSoakEnabled, soakLogRoot, soakPortableOcr } from "./portable-ocr-soak.js";
import { chromiumAvailable, getPlatformCapabilities } from "./platform-capabilities.js";
import { callHelper, helperPath, withSlot } from "./platform-helper.js";
import { chromiumPages } from "./platform-raster.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface OcrLine {
  text: string;
  confidence?: number;
}

export interface OcrPageResult {
  /** 1-based page (PDF) — 1 for a single image. */
  page: number;
  text: string;
  engine: string;
  /** Mean line confidence (helper: comparable between reads of one page only, not across scripts). */
  confidence?: number;
  /** Recognised table grids (Vision document request). */
  tables?: string[][][];
  /** Share of 3+ letter words the system spell checker knows (helper tier). */
  knownWordShare?: number;
  words?: number;
  /** Median thickness in pixels of the recognised lines of the raster the engine read (helper tier). */
  lineHeightPx?: number;
  /** The page still read poorly after the high-resolution retry. */
  lowQuality?: boolean;
}

/**
 * Page-quality floor for OCR escalation (known-word share). Measured with the
 * helper on the cowork corpus: clean pages 0.96–1.0 (300 dpi, and still 0.96
 * at 60 dpi); degraded reads 0.44 (40 dpi) and 0 (28 dpi). Pages with fewer
 * than OCR_MIN_WORDS checkable words are not judged (stamps, cover pages).
 * @provenance measured
 */
export const OCR_KNOWN_WORD_FLOOR = 0.7;
const OCR_MIN_WORDS = 5;
/**
 * Language-free floor of the escalation: the thickness of the recognised lines
 * in pixels of the first-pass raster (300 dpi), which the high-resolution retry
 * is the remedy for. Measured with the helper on invented one-paragraph PDFs in
 * nine scripts (zh ja ko th de en fr ru ar; 3 + 2 texts each, two typefaces):
 * 10.5–12 pt text 41–62 px (n=44, median 51); 3.5–6 pt text 14–28 px (n=50
 * below the floor, one outlier read 55). Pages below 34 px (midpoint of the gap
 * 27.5..41.25, the helper's boxes snap to 6.9 px steps) read at a mean
 * character similarity of 0.44 (2 of 50 at 0.9 or better), pages at or above
 * it at 0.95 (43 of 47); at 450 dpi the same split holds (0.51 and 0.95), so
 * the floor also marks a retry that stayed too small. Held-out pages (other
 * texts, typefaces, sizes, degradations): 0 of 17 good pages below it. The
 * known-word share cannot see this in CJK, Thai or Korean (words of 1–2
 * letters, no dictionary), and the line confidence cannot either: its scale
 * differs by recognition model (clean pages 0.40 Korean, 0.59 Thai, 0.65–0.74
 * Latin, Cyrillic and Arabic, 0.95 Chinese and Japanese; the same Japanese page
 * 0.97 auto-detected, 0.40 with a language hint).
 * @provenance measured
 */
export const OCR_MIN_LINE_PX = 34;
const OCR_RETRY_DPI = 450;
/** Pages per helper OCR call — one progress step on the rail. */
const OCR_HELPER_BATCH_PAGES = 8; // @provenance design

/**
 * Poor read: the dictionary says so where it can judge (enough checkable
 * words), or the lines are too thin for any script to read reliably. An older
 * helper without `lineHeightPx` is judged by the dictionary alone.
 */
export function readsPoorly(page: OcrPageResult): boolean {
  const garbled =
    (page.words ?? 0) >= OCR_MIN_WORDS && (page.knownWordShare ?? 1) < OCR_KNOWN_WORD_FLOOR;
  const tooThin = page.lineHeightPx !== undefined && page.lineHeightPx < OCR_MIN_LINE_PX;
  return garbled || tooThin;
}

/**
 * The better of two reads of one page. Line confidence is comparable between
 * reads of the same page whatever its script, so it decides when both carry
 * it (picked the better read in 32 of 37 retry pairs that differed, against 9
 * for the known-word share, which ties at 1.0 outside Latin); an older helper
 * falls back to the known-word share. A read with text beats one without.
 */
export function betterRead(first: OcrPageResult, retry: OcrPageResult): OcrPageResult {
  if (!retry.text.trim()) return first;
  if (!first.text.trim()) return retry;
  if (first.confidence !== undefined && retry.confidence !== undefined) {
    return retry.confidence > first.confidence ? retry : first;
  }
  return (retry.knownWordShare ?? 0) > (first.knownWordShare ?? 0) ? retry : first;
}

export interface OcrOptions {
  /** BCP-47 / ISO hints ("de", "en"); empty = engine auto-detect. */
  languages?: string[];
}

/** PP-OCRv5 on one image file; low mean confidence marks the read as poor. */
async function ppocrFile(
  imagePath: string,
  page: number,
  languages: string[] | undefined
): Promise<OcrPageResult> {
  const { ppocrImage } = await import("./ocr/ppocr.js");
  const result = await ppocrImage(await readFile(imagePath), {
    ...(languages ? { languages } : {})
  });
  return {
    page,
    text: result.text,
    engine: `ppocr-${result.script}`,
    confidence: result.confidence,
    ...(result.lines.length >= OCR_MIN_WORDS && result.confidence < PPOCR_LOW_CONFIDENCE
      ? { lowQuality: true }
      : {})
  };
}

function reportOcrProgress(filePath: string, done: number, batch: number, total: number): void {
  const range = batch > 1 ? `${done + 1}–${done + batch}` : `${done + 1}`;
  reportToolProgress({
    activity: phrase("progress.reading_scanned_pages", {
      range,
      total,
      file: path.basename(filePath)
    })
  });
}

/** The portable tier for PDF pages: pdf.js in Chromium at 200 dpi, then PP-OCRv5. */
async function portableOcrPages(
  filePath: string,
  pages: number[],
  languages: string[] | undefined
): Promise<OcrPageResult[]> {
  const dir = await mkdtemp(path.join(tmpdir(), "mokun-ocr-"));
  try {
    const images = await chromiumPages(filePath, pages, dir, { dpi: 200 });
    const out: OcrPageResult[] = [];
    for (const [index, image] of images.entries()) {
      reportOcrProgress(filePath, index, 1, images.length);
      try {
        const read = await ppocrFile(image.path, image.page, languages);
        if (read.text) out.push(read);
      } catch (error) {
        console.warn(
          `[platform-services] OCR failed for page ${image.page}: ${unknownErrorMessage(error)}`
        );
      }
    }
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * One helper OCR call. Hard-page escalation: pages that read poorly get one
 * high-resolution retry; the better read wins, a still-poor page is marked
 * (never silently trusted).
 */
async function helperOcrBatch(
  filePath: string,
  pages: number[],
  languages: string[],
  engine: string | undefined
): Promise<OcrPageResult[]> {
  const first = (
    await callHelper<{ pages: OcrPageResult[] }>("ocr", { path: filePath, pages, languages })
  ).pages;
  const poor = first.filter(readsPoorly).map((page) => page.page);
  const retried = new Map<number, OcrPageResult>();
  if (poor.length) {
    try {
      const second = await callHelper<{ pages: OcrPageResult[] }>("ocr", {
        path: filePath,
        pages: poor,
        languages,
        dpi: OCR_RETRY_DPI
      });
      for (const page of second.pages) retried.set(page.page, page);
    } catch (error) {
      console.warn(
        `[platform-services] OCR retry failed for ${filePath}: ${unknownErrorMessage(error)}`
      );
    }
  }
  return first.map((page) => {
    const retry = retried.get(page.page);
    const best = retry ? betterRead(page, retry) : page;
    return {
      ...best,
      engine: best.engine || engine || "helper",
      ...(readsPoorly(best) ? { lowQuality: true } : {})
    };
  });
}

/**
 * OCR selected PDF pages (1-based). Pages the engine could not read are
 * absent from the result — callers report them, never invent text.
 */
export async function ocrPdfPages(
  filePath: string,
  pages: number[],
  options: OcrOptions = {}
): Promise<OcrPageResult[]> {
  if (pages.length === 0) return [];
  const caps = await getPlatformCapabilities();
  if (!caps.ocr.available) return [];
  return withSlot(async () => {
    if (caps.ocr.engine !== "ppocr" && helperPath()) {
      const languages = options.languages ?? [];
      // Batched so a long scan shows which pages are being read and no single
      // helper call has to fit a 100-page document into one timeout.
      const results: OcrPageResult[] = [];
      for (let start = 0; start < pages.length; start += OCR_HELPER_BATCH_PAGES) {
        const batch = pages.slice(start, start + OCR_HELPER_BATCH_PAGES);
        reportOcrProgress(filePath, start, batch.length, pages.length);
        results.push(...(await helperOcrBatch(filePath, batch, languages, caps.ocr.engine)));
      }
      // Standing soak: Vision is the reference for the portable tier (background, opt-in).
      if (portableOcrSoakEnabled() && ppocrModelDir() && chromiumAvailable()) {
        void soakPortableOcr(soakLogRoot(), filePath, results, (wanted) =>
          portableOcrPages(filePath, wanted, options.languages)
        );
      }
      return results;
    }
    if (!caps["rasterize-pdf"].available) return [];
    return portableOcrPages(filePath, pages, options.languages);
  });
}

/** OCR one raster image. Empty text = nothing recognised. */
export async function ocrImage(filePath: string, options: OcrOptions = {}): Promise<OcrPageResult> {
  const caps = await getPlatformCapabilities();
  if (!caps.ocr.available) {
    throw new Error(
      `No OCR engine is available on this machine (${caps.ocr.reason ?? "unavailable"}).`
    );
  }
  return withSlot(async () => {
    if (caps.ocr.engine !== "ppocr" && helperPath()) {
      const result = await callHelper<{ pages: OcrPageResult[] }>("ocr", {
        path: filePath,
        languages: options.languages ?? []
      });
      const page = result.pages[0];
      return page ?? { page: 1, text: "", engine: caps.ocr.engine ?? "helper" };
    }
    return ppocrFile(filePath, 1, options.languages);
  });
}
