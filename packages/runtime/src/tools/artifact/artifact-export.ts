/**
 * Export of an HTML artifact as a download: PDF, PNG and PPTX (editable text boxes
 * over a picture of each slide, `artifact-export-pptx-editable.ts`; `pptx_image` =
 * one picture per PDF page, `artifact-export-pptx.ts`) on the one Chromium owner
 * (`browser-verify/render-export.ts`), a single self-contained HTML file, or a
 * ZIP of the artifact's folder. Exports never land in the chat folder — they
 * would show up as extra pages — the client saves the bytes where the user
 * chooses. Relative assets resolve from the page's own folder only
 * (`artifact-export-inline.ts` makes the page self-contained). Motion
 * pages also export as MP4 / GIF / WebM (`artifact-video.ts`), and as the WAV
 * of the sound they declare (`artifact-motion-sound.ts`; the preview plays the
 * same file).
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { zipSync } from "fflate";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  availableVideoExportFormats,
  exportHtmlVideo,
  isVideoExportFormat,
  VIDEO_EXPORT_FORMATS,
  VIDEO_MIME,
  type VideoExportFormat,
  type VideoExportOptions
} from "./artifact-video.js";
import { EXPORT_NOTE_KEYS as KEY } from "../../contracts/export-note-keys.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { deckNotePhrases } from "./artifact-export-note-text.js";
import { motionSoundtrackFor } from "./artifact-motion-sound.js";
import type { ChartFallback } from "./artifact-export-pptx-chart-capture.js";
import type { DeckTemplateSource } from "./artifact-export-pptx-template.js";
import type { TableFallback } from "./artifact-export-pptx-table-capture.js";
import { missingFontFamilies } from "./artifact-export-pptx-fonts.js";
import { inlineHtmlAssets, MAX_EXPORT_SOURCE_BYTES } from "./artifact-export-inline.js";

const STILL_EXPORT_FORMATS = ["pdf", "png", "html", "zip", "pptx", "pptx_image"] as const;
/** The slide formats: only a deck offers them. */
const SLIDE_EXPORT_FORMATS: readonly string[] = ["pptx", "pptx_image"];
/** The soundtrack of a motion page that declares sound. */
const SOUND_EXPORT_FORMATS = ["wav"] as const;
export const ARTIFACT_EXPORT_FORMATS = [
  ...STILL_EXPORT_FORMATS,
  ...VIDEO_EXPORT_FORMATS,
  ...SOUND_EXPORT_FORMATS
] as const;
export type ArtifactExportFormat = (typeof ARTIFACT_EXPORT_FORMATS)[number];

export function isArtifactExportFormat(value: unknown): value is ArtifactExportFormat {
  return (
    typeof value === "string" && (ARTIFACT_EXPORT_FORMATS as readonly string[]).includes(value)
  );
}

/**
 * The Mokun deck stage (`design-pack/parts/deck-stage.html`): a `data-deck`
 * stage of `data-slide` sections that prints one slide per landscape page —
 * the structure the slide export (PPTX = one image per PDF page) needs.
 */
const DECK_STAGE = /<[a-z][^>]*\sdata-deck(?=[\s=>/])/i;

export function isDeckStagePage(html: string): boolean {
  return DECK_STAGE.test(html);
}

/**
 * The formats that make sense for a page: every page prints, renders and
 * packs; slides (PPTX) only for a deck — a page with the deck stage, or any
 * page of a project whose declared output is a deck (decks written before
 * the stage existed); video (MP4 / GIF / WebM) only for motion — an
 * animation or 3D project, or a page with running motion — and only the
 * formats this machine can produce; the soundtrack (WAV) only for a motion
 * page that declares sound.
 */
export function artifactExportFormatsFor(input: {
  deckStage: boolean;
  deckProject: boolean;
  motion?: boolean;
  /** The page declares sound (`pageHasSound`). */
  sound?: boolean;
  /** Producible video formats (default: probed on this machine). */
  videoFormats?: readonly VideoExportFormat[];
}): ArtifactExportFormat[] {
  const stills = STILL_EXPORT_FORMATS.filter(
    (format) => !SLIDE_EXPORT_FORMATS.includes(format) || input.deckStage || input.deckProject
  );
  if (!input.motion) return stills;
  const producible = input.videoFormats ?? availableVideoExportFormats();
  return [
    ...stills,
    ...VIDEO_EXPORT_FORMATS.filter((format) => producible.includes(format)),
    ...(input.sound ? SOUND_EXPORT_FORMATS : [])
  ];
}

export type ArtifactExport =
  | {
      ok: true;
      body: Buffer;
      mimeType: string;
      filename: string;
      /** Report-only remark on what the export could not do (`exportNote`). */
      note?: string;
      /** The same remark as sentences (`artifact-export-note-text.ts`). */
      noteLine?: DisplayPhrase[];
    }
  | { ok: false; status: number; message: string };

/** What a deck built on the project's PowerPoint template reports. */
export interface TemplateNote {
  name: string;
  layoutFallbacks: readonly number[];
  ratio: string;
  letterboxed: boolean;
}

function templateNote(template: TemplateNote): string[] {
  return [
    `${KEY.template}=${encodeURIComponent(template.name)}`,
    template.layoutFallbacks.length > 0
      ? `${KEY.templateLayoutFallbacks}=${template.layoutFallbacks.join(",")}`
      : "",
    template.letterboxed ? `${KEY.templateLetterboxed}=${template.ratio}` : ""
  ];
}

/**
 * The report-only export note, `key=value` pairs joined by `;`:
 * `image-only-slides=2,5` (slide numbers), `missing-fonts=Nunito,Inter`
 * (typefaces that stay system fonts in the file, each name URI-encoded: a
 * header carries Latin-1 only), `chart-fallbacks=3:data,5:kind` (slide:reason
 * of declared charts that stayed pictures) and `table-fallbacks=2:content,4:paint`
 * (slide:reason of tables that stayed text boxes and pictures). A deck built on
 * the project's PowerPoint template says `template=<file name>` (URI-encoded),
 * `template-layout-fallbacks=2,5` (slides that declared no layout the template
 * has, on its blank layout) and `template-letterboxed=4:3` (the template's slide
 * ratio, when the slides are centred in a frame of another shape).
 */
export function exportNote(
  pictureSlides: readonly number[],
  missingFonts: readonly string[],
  chartFallbacks: readonly ChartFallback[] = [],
  tableFallbacks: readonly TableFallback[] = [],
  template?: TemplateNote
): string {
  return [
    pictureSlides.length > 0 ? `${KEY.imageOnlySlides}=${pictureSlides.join(",")}` : "",
    chartFallbacks.length > 0
      ? `${KEY.chartFallbacks}=${chartFallbacks.map(({ slide, reason }) => `${slide}:${reason}`).join(",")}`
      : "",
    tableFallbacks.length > 0
      ? `${KEY.tableFallbacks}=${tableFallbacks.map(({ slide, reason }) => `${slide}:${reason}`).join(",")}`
      : "",
    missingFonts.length > 0
      ? `${KEY.missingFonts}=${missingFonts.map((name) => encodeURIComponent(name)).join(",")}`
      : "",
    ...(template ? templateNote(template) : [])
  ]
    .filter(Boolean)
    .join(";");
}

const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

const EXPORT_MIME: Record<ArtifactExportFormat, string> = {
  pdf: "application/pdf",
  png: "image/png",
  html: "text/html; charset=utf-8",
  zip: "application/zip",
  pptx: PPTX_MIME,
  pptx_image: PPTX_MIME,
  wav: "audio/wav",
  ...VIDEO_MIME
};

/**
 * Largest folder one ZIP is built from (it is packed in memory).
 * @provenance cap
 */
const MAX_ZIP_SOURCE_BYTES = 512 * 1024 * 1024;

/**
 * Files of the page's artifact folder for a ZIP (dot entries skipped), keyed by
 * archive path; null when they do not fit, so an archive never lacks a file
 * without saying so.
 */
function folderEntries(
  folder: string,
  prefix: string,
  budget: { bytes: number } = { bytes: MAX_ZIP_SOURCE_BYTES }
): Record<string, Uint8Array> | null {
  const out: Record<string, Uint8Array> = {};
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const abs = path.join(folder, entry.name);
    const name = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      const inner = folderEntries(abs, name, budget);
      if (!inner) return null;
      Object.assign(out, inner);
    } else if (entry.isFile()) {
      budget.bytes -= statSync(abs).size;
      if (budget.bytes < 0) return null;
      out[name] = readFileSync(abs);
    }
  }
  return out;
}

/**
 * Print an HTML artifact to PDF: its own `@page` rule decides the page size
 * when it has one. Clipped containers grow so nothing is cut — except on a
 * deck, whose slides are fixed 1920×1080 pages by design (one slide per page).
 */
export async function renderArtifactPdf(
  html: string,
  options: { baseDir?: string; landscape?: boolean } = {}
): Promise<Buffer | null> {
  const { renderHtmlToPdf } = await import("../browser-verify/render-export.js");
  const page = options.baseDir ? inlineHtmlAssets(html, options.baseDir) : html;
  const expandClipped = !isDeckStagePage(page);
  return renderHtmlToPdf(
    page,
    /@page\b/i.test(page)
      ? { javaScript: true, cssPageSize: true, expandClipped }
      : { javaScript: true, landscape: options.landscape ?? true, expandClipped }
  );
}

function exportedFile(
  body: Buffer | Uint8Array,
  ext: string,
  format: ArtifactExportFormat,
  stem: string
): ArtifactExport {
  return {
    ok: true,
    body: Buffer.from(body),
    mimeType: EXPORT_MIME[format],
    filename: `${stem}.${ext}`
  };
}

const NO_CHROMIUM: ArtifactExport = {
  ok: false,
  status: 503,
  message: "The bundled Chromium renderer is not available"
};

/** The page's source, or the refusal when it cannot be exported. */
function readExportSource(abs: string): string | ArtifactExport {
  if (!/\.html?$/i.test(abs)) return { ok: false, status: 415, message: "Only HTML pages export" };
  try {
    if (statSync(abs).size > MAX_EXPORT_SOURCE_BYTES) {
      return { ok: false, status: 413, message: "Page too large to export" };
    }
    return readFileSync(abs, "utf8");
  } catch (error) {
    noteSuppressedError("artifact-export.read", error, "best-effort");
    return { ok: false, status: 404, message: "Page not found" };
  }
}

/** One picture per PDF page. */
async function pictureDeckExport(
  html: string,
  baseDir: string,
  format: ArtifactExportFormat,
  stem: string
): Promise<ArtifactExport> {
  const pdf = await renderArtifactPdf(html, { baseDir });
  if (!pdf) return NO_CHROMIUM;
  const { pdfToSlideDeck } = await import("./artifact-export-pptx.js");
  const deck = await pdfToSlideDeck(pdf, stem);
  return deck
    ? exportedFile(deck, "pptx", format, stem)
    : { ok: false, status: 503, message: "The slides could not be rendered" };
}

/** The editable deck of a deck stage page; a picture deck for every other page and when the capture fails. */
async function pptxExport(
  html: string,
  baseDir: string,
  stem: string,
  video: VideoExportOptions,
  template: DeckTemplateSource | undefined
): Promise<ArtifactExport> {
  if (isDeckStagePage(html)) {
    const { exportEditableDeck } = await import("./artifact-export-pptx-editable.js");
    const editable = await exportEditableDeck(html, {
      title: stem,
      baseDir,
      ...(video.signal ? { signal: video.signal } : {}),
      ...(template ? { template } : {})
    });
    if (editable) {
      const note = exportNote(
        editable.pictureSlides,
        missingFontFamilies(editable.fonts),
        editable.chartFallbacks,
        editable.tableFallbacks,
        editable.template
      );
      const noteLine = deckNotePhrases({
        ...editable,
        missingFonts: missingFontFamilies(editable.fonts)
      });
      return {
        ...exportedFile(editable.body, "pptx", "pptx", stem),
        ...(note ? { note, noteLine } : {})
      };
    }
    if (video.signal?.aborted) return { ok: false, status: 499, message: "Export cancelled" };
  }
  return pictureDeckExport(html, baseDir, "pptx", stem);
}

/**
 * Export the HTML page at `abs`. `unitDir` is its artifact folder (the ZIP
 * unit); relative assets resolve from the page's own folder.
 */
export async function exportHtmlArtifact(
  abs: string,
  format: ArtifactExportFormat,
  unitDir: string = path.dirname(abs),
  /** Video formats only: clip length, frame rate, device view, cancellation. */
  video: VideoExportOptions = {},
  /** `pptx` only: the project's PowerPoint template the editable deck is built on. */
  template?: DeckTemplateSource
): Promise<ArtifactExport> {
  const html = readExportSource(abs);
  if (typeof html !== "string") return html;
  const baseDir = path.dirname(abs);
  const stem = path.basename(abs).replace(/\.html?$/i, "");
  if (isVideoExportFormat(format)) {
    const clip = await exportHtmlVideo(html, format, baseDir, video);
    if (!clip.ok) return clip;
    return {
      ...exportedFile(clip.body, clip.extension, format, stem),
      ...(clip.note ? { note: clip.note, noteLine: clip.noteLine } : {})
    };
  }
  switch (format) {
    case "html":
      return exportedFile(
        Buffer.from(inlineHtmlAssets(html, baseDir), "utf8"),
        "html",
        format,
        stem
      );
    case "zip": {
      const entries = folderEntries(unitDir, path.basename(unitDir));
      return entries
        ? exportedFile(zipSync(entries, { level: 6 }), "zip", format, stem)
        : { ok: false, status: 413, message: "Page too large to export" };
    }
    case "pdf": {
      const pdf = await renderArtifactPdf(html, { baseDir });
      return pdf ? exportedFile(pdf, "pdf", format, stem) : NO_CHROMIUM;
    }
    case "pptx":
      return pptxExport(html, baseDir, stem, video, template);
    case "pptx_image":
      return pictureDeckExport(html, baseDir, format, stem);
    case "wav": {
      const track = await motionSoundtrackFor(html, baseDir);
      return track
        ? exportedFile(track.wav, "wav", format, stem)
        : { ok: false, status: 404, message: "This page declares no sound" };
    }
    case "png": {
      const { rasterizeHtml } = await import("../browser-verify/render-export.js");
      const png = await rasterizeHtml(html, { fullPage: true, scale: 2, baseDir });
      return png ? exportedFile(png, "png", format, stem) : NO_CHROMIUM;
    }
  }
}
