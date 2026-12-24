import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { rasterizePdfPages } from "../document/platform-services.js";

/**
 * A deck as PowerPoint: the page is printed to PDF first
 * (`renderArtifactPdf` — the deck's own `@page` decides one slide per page,
 * the same pagination the PDF export has), each PDF page becomes one full-bleed
 * slide image of that page's size. A screenshot deck: faithful to the design,
 * text is not editable in PowerPoint (`artifact-export-pptx-editable.ts` is the
 * editable variant).
 */

/**
 * Slide images at this long edge: crisp on a 1080p projector, small enough to mail.
 * @provenance design
 */
const SLIDE_LONG_EDGE_PX = 1920;
/**
 * PDF points per inch (PowerPoint lays slides out in inches).
 * @provenance external
 */
export const POINTS_PER_INCH = 72;

/** A pptxgenjs text run: its own look, plus the paragraph look its first run carries. */
export interface PptxTextRun {
  text: string;
  options: Record<string, unknown>;
}
/** A hyperlink option: a web / mail / phone address or a slide number. */
export interface PptxHyperlink {
  url?: string;
  slide?: number;
  tooltip?: string;
}
export interface PptxSlide {
  /** pptxgenjs's own list of this slide's shapes. */
  _slideObjects: unknown[];
  /** A picture behind everything on the slide (`data` = "image/png;base64,…"). */
  background: { data?: string; color?: string };
  /** `path` or `data` ("image/png;base64,…") names the picture. */
  addImage(options: {
    path?: string;
    data?: string;
    x: number;
    y: number;
    w: number;
    h: number;
    /** The shape's name in the selection pane (`<p:cNvPr name>`). */
    objectName?: string;
    /** Picture transparency, 0 (opaque) to 100. */
    transparency?: number;
    /** What a click on the picture opens. */
    hyperlink?: PptxHyperlink;
  }): void;
  addText(runs: PptxTextRun[], options: Record<string, unknown>): void;
  /** A native shape by its preset name (`rect`, `roundRect`, `ellipse`) without text. */
  addShape(shape: string, options: Record<string, unknown>): void;
  /** A native table (`artifact-export-pptx-shapes.ts` builds the rows). */
  addTable(rows: unknown[][], options: Record<string, unknown>): void;
  /** A native chart (`artifact-export-pptx-charts.ts` builds the arguments). */
  addChart(type: string, data: unknown[], options: Record<string, unknown>): void;
  addNotes(notes: string): void;
}
export interface PptxDeck {
  defineLayout(layout: { name: string; width: number; height: number }): void;
  layout: string;
  title: string;
  /** A slide on the layout of that name, or the default layout. */
  addSlide(options?: { masterName: string }): PptxSlide;
  /** A slide layout with its background picture and shapes (pictures only: use `slideLayouts` for text). */
  defineSlideMaster(props: {
    title: string;
    background?: { data: string };
    objects: Array<Record<string, unknown>>;
  }): void;
  /** pptxgenjs's own list of layouts, each holding its shapes in `_slideObjects`. */
  slideLayouts: Array<{ _name: string; _slideObjects: unknown[] }>;
  write(options: { outputType: "nodebuffer" }): Promise<Buffer | Uint8Array>;
}

/**
 * Text as XML 1.0 can carry it: control characters other than tab and line
 * breaks, the non-characters U+FFFE / U+FFFF and unpaired surrogates make
 * PowerPoint report the file as damaged, so they never reach a text run, a note
 * or the title (a page's text can hold any of them).
 */
export const xmlSafeText = (text: string): string =>
  text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");

/** A fresh pptxgenjs deck as `Deck`, the subset of its API the caller uses; pptxgenjs is optional, so it loads on demand. */
export async function blankPptxDeck<Deck>(): Promise<Deck> {
  const PptxGenJS = await import("pptxgenjs").then((module) => module.default ?? module);
  // pptxgenjs's own typings do not match the subsets Mokun declares.
  return new (PptxGenJS as unknown as new () => Deck)();
}

/** An empty deck whose slides are `width` × `height` inches. */
export async function newPptxDeck(title: string, width: number, height: number): Promise<PptxDeck> {
  const deck = await blankPptxDeck<PptxDeck>();
  deck.defineLayout({ name: "MOKUN_DECK", width, height });
  deck.layout = "MOKUN_DECK";
  deck.title = xmlSafeText(title);
  return deck;
}

export async function pdfToSlideDeck(pdf: Buffer, title: string): Promise<Buffer | null> {
  const { PDFDocument } = await import("@cantoo/pdf-lib");
  const document = await PDFDocument.load(pdf);
  const count = document.getPageCount();
  if (count === 0) return null;
  const first = document.getPage(0).getSize();
  const width = first.width / POINTS_PER_INCH;
  const height = first.height / POINTS_PER_INCH;

  const work = mkdtempSync(path.join(tmpdir(), "mokun-pptx-"));
  try {
    const pdfPath = path.join(work, "deck.pdf");
    writeFileSync(pdfPath, pdf);
    const raster = await rasterizePdfPages(
      pdfPath,
      Array.from({ length: count }, (_, index) => index + 1),
      { outDir: work, longEdge: SLIDE_LONG_EDGE_PX }
    );
    if (raster.pages.length === 0) return null;
    const deck = await newPptxDeck(title, width, height);
    for (const page of [...raster.pages].sort((a, b) => a.page - b.page)) {
      deck.addSlide().addImage({ path: page.path, x: 0, y: 0, w: width, h: height });
    }
    return Buffer.from(await deck.write({ outputType: "nodebuffer" }));
  } finally {
    try {
      rmSync(work, { recursive: true, force: true });
    } catch (error) {
      noteSuppressedError("artifact-export-pptx.cleanup", error, "best-effort");
    }
  }
}
