/**
 * The formats a design exports to (runtime `ArtifactExportFormat`, the
 * artifact route's `?export=`) and the video length a recording asks for.
 * The runtime decides per design which formats make sense
 * (`exports` on a preview unit — a deck exports to PowerPoint, an animation
 * to video, a page with sound to WAV); this only shape-checks its list.
 */

import { uiText } from "../i18n/ui-text.js";
import type { DesignDevice } from "./design-zoom.js";

export type DesignStaticExportFormat = "pdf" | "png" | "html" | "zip" | "pptx" | "pptx_image";
export type DesignVideoExportFormat = "mp4" | "gif" | "webm";
/** The soundtrack of a page that declares sound. */
export type DesignSoundExportFormat = "wav";
export type DesignExportFormat =
  DesignStaticExportFormat | DesignVideoExportFormat | DesignSoundExportFormat;

/** What the export route makes of a page outside the chat folders (`@fs/` ref, a code mockup): stills, no zip or deck formats. */
export const FS_PAGE_EXPORT_FORMATS: readonly DesignStaticExportFormat[] = ["pdf", "png", "html"];

/** What an older runtime (no `exports` list) offers: every still format it knew, never a video. */
export const DESIGN_EXPORT_FORMATS: readonly DesignStaticExportFormat[] = [
  "pdf",
  "png",
  "html",
  "zip",
  "pptx"
];

export const DESIGN_VIDEO_FORMATS: readonly DesignVideoExportFormat[] = ["mp4", "gif", "webm"];

const KNOWN: readonly DesignExportFormat[] = [
  ...DESIGN_EXPORT_FORMATS,
  "pptx_image",
  ...DESIGN_VIDEO_FORMATS,
  "wav"
];

/** The file extension a format saves with (`pptx_image` is a PowerPoint file too). */
export function exportFileExtension(format: DesignExportFormat): string {
  return format === "pptx_image" ? "pptx" : format;
}

export function isVideoExport(format: DesignExportFormat): format is DesignVideoExportFormat {
  return (DESIGN_VIDEO_FORMATS as readonly string[]).includes(format);
}

/** A unit's `exports` list: known formats in the runtime's order; absent stays absent. */
export function readExports(value: unknown): DesignExportFormat[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(
    (format, index): format is DesignExportFormat =>
      KNOWN.includes(format as DesignExportFormat) && value.indexOf(format) === index
  );
}

/** The formats a unit offers: the runtime's list, or the still formats from an older runtime. */
export function designUnitExports(unit: { exports?: DesignExportFormat[] }): DesignExportFormat[] {
  return unit.exports ? [...unit.exports] : [...DESIGN_EXPORT_FORMATS];
}

/**
 * The runtime's remark on a finished export (`X-Mokun-Export-Note`,
 * report-only), `key=value` pairs joined by `;`: `image-only-slides=2,5` names
 * the slides of an editable PowerPoint that stayed pictures, `missing-fonts=A,B`
 * the typefaces (URI-encoded) that could not be embedded in it,
 * `chart-fallbacks=3:data,5:kind` the declared charts (slide:reason) that stayed
 * pictures, `table-fallbacks=2:content` the tables that stayed text boxes and
 * pictures. A deck built on the project's PowerPoint template adds
 * `template=<file>` (URI-encoded), `template-layout-fallbacks=2,5` (slides on
 * the template's blank layout) and `template-letterboxed=4:3` (the template's
 * ratio, its slides centred in a frame of another shape). A video adds
 * `sound-skipped=opus|encoder|failed` when the file came out silent. Null for a
 * note this client does not know.
 */
export interface ParsedExportNote {
  imageOnlySlides?: number[];
  missingFonts?: string[];
  /** Declared charts that stayed pictures: one-based slide and the runtime's reason. */
  chartFallbacks?: SlideReason[];
  /** Tables that stayed text boxes and pictures: one-based slide and the runtime's reason. */
  tableFallbacks?: SlideReason[];
  /** The PowerPoint template file the deck was built on. */
  template?: string;
  /** One-based slides that sat on the template's blank layout. */
  templateLayoutFallbacks?: number[];
  /** The template's slide ratio (`4:3`) when the slides are letterboxed in it. */
  templateLetterboxed?: string;
  /** Why a video with a soundtrack was saved without it. */
  soundSkipped?: SoundSkipReason;
}

/** `opus`: no WebM audio encoder; `encoder`: the MP4 encoder took no audio; `failed`: the page's sound could not be made. */
export type SoundSkipReason = "opus" | "encoder" | "failed";

const SOUND_SKIP_KEYS = {
  opus: "design.export.soundSkippedOpus",
  encoder: "design.export.soundSkippedEncoder",
  failed: "design.export.soundSkippedFailed"
} as const;

function isSoundSkipReason(value: string): value is SoundSkipReason {
  return Object.hasOwn(SOUND_SKIP_KEYS, value);
}

interface SlideReason {
  slide: number;
  reason: string;
}

/** `3:data,5:kind` as slide / reason pairs; malformed entries are dropped. */
function slideReasons(value: string): SlideReason[] {
  return value.split(",").flatMap((entry) => {
    const [slide, reason = ""] = entry.split(":", 2);
    return /^\d+$/.test(slide ?? "") && Number(slide) > 0 && /^[a-z_]+$/.test(reason)
      ? [{ slide: Number(slide), reason }]
      : [];
  });
}

/** The slides of a fallback list, each once, in order. */
function slidesOf(entries: readonly SlideReason[]): string {
  return [...new Set(entries.map((entry) => entry.slide))].sort((a, b) => a - b).join(", ");
}

export function parseExportNote(note: string | null | undefined): ParsedExportNote | null {
  const parsed: ParsedExportNote = {};
  for (const pair of (note ?? "").split(";")) {
    const [key, value = ""] = pair.trim().split("=", 2);
    if (key === "image-only-slides" && /^\d+(?:,\d+)*$/.test(value)) {
      const slides = [...new Set(value.split(",").map(Number))]
        .filter((slide) => slide > 0)
        .sort((a, b) => a - b);
      if (slides.length > 0) parsed.imageOnlySlides = slides;
    } else if (key === "chart-fallbacks" || key === "table-fallbacks") {
      const found = slideReasons(value);
      if (found.length > 0) {
        if (key === "chart-fallbacks") parsed.chartFallbacks = found;
        else parsed.tableFallbacks = found;
      }
    } else if (key === "template") {
      const name = decodeNoteText(value).trim();
      if (name.length > 0) parsed.template = name;
    } else if (key === "template-layout-fallbacks" && /^\d+(?:,\d+)*$/.test(value)) {
      const slides = [...new Set(value.split(",").map(Number))]
        .filter((slide) => slide > 0)
        .sort((a, b) => a - b);
      if (slides.length > 0) parsed.templateLayoutFallbacks = slides;
    } else if (key === "template-letterboxed" && /^\d+:\d+$/.test(value)) {
      parsed.templateLetterboxed = value;
    } else if (key === "sound-skipped" && isSoundSkipReason(value)) {
      parsed.soundSkipped = value;
    } else if (key === "missing-fonts") {
      const fonts = value
        .split(",")
        .map(decodeNoteText)
        .filter((font) => font.length > 0);
      if (fonts.length > 0) parsed.missingFonts = fonts;
    }
  }
  return Object.keys(parsed).length > 0 ? parsed : null;
}

function decodeNoteText(encoded: string): string {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

/** The note shown after an export, or null when there is nothing to tell. */
export function exportNoteLine(note: string | null | undefined): string | null {
  const parsed = parseExportNote(note);
  if (!parsed) return null;
  const lines: string[] = [];
  if (parsed.soundSkipped) lines.push(uiText(SOUND_SKIP_KEYS[parsed.soundSkipped]));
  if (parsed.template) lines.push(uiText("design.export.template", { name: parsed.template }));
  if (parsed.templateLayoutFallbacks) {
    lines.push(
      uiText("design.export.templateLayoutFallbacks", {
        slides: parsed.templateLayoutFallbacks.join(", ")
      })
    );
  }
  if (parsed.templateLetterboxed) {
    lines.push(uiText("design.export.templateLetterboxed", { ratio: parsed.templateLetterboxed }));
  }
  if (parsed.imageOnlySlides) {
    const shown = parsed.imageOnlySlides.slice(0, 8);
    const more = parsed.imageOnlySlides.length - shown.length;
    lines.push(
      uiText("design.export.imageOnlySlides", {
        slides: shown.join(", ") + (more > 0 ? ` +${more}` : "")
      })
    );
  }
  if (parsed.chartFallbacks) {
    lines.push(uiText("design.export.chartFallbacks", { slides: slidesOf(parsed.chartFallbacks) }));
  }
  if (parsed.tableFallbacks) {
    lines.push(uiText("design.export.tableFallbacks", { slides: slidesOf(parsed.tableFallbacks) }));
  }
  if (parsed.missingFonts) {
    lines.push(uiText("design.export.missingFonts", { fonts: parsed.missingFonts.join(", ") }));
  }
  return lines.join(" ");
}

/**
 * The recording's length: "auto" lets the runtime read it from the page
 * (`data-duration`, the detected animation length); seconds otherwise. The
 * runtime caps it (`contracts/artifact-export-formats.json`).
 */
export type DesignVideoDuration = "auto" | 5 | 10 | 15 | 30 | 60;

export const DESIGN_VIDEO_DURATIONS: readonly DesignVideoDuration[] = ["auto", 5, 10, 15, 30, 60];

/** The export request's optional `duration` (seconds); absent = the runtime's own choice. */
export function videoDurationParam(duration: DesignVideoDuration): number | undefined {
  return duration === "auto" ? undefined : duration;
}

/** What a recording is filmed with; each absent value is the runtime's own choice. */
export interface DesignExportOptions {
  /** Seconds. */
  duration?: number;
  /** The preview's device view, so the film has the layout the user looks at. */
  device?: DesignDevice;
  /** Frames per second (1–60). */
  fps?: number;
  /** Abort stops the export (a recording can take minutes); the save then resolves null. */
  signal?: AbortSignal;
  /** The runtime's remark on the finished export (`X-Mokun-Export-Note`), when it gave one. */
  onNote?: (note: string) => void;
}

/**
 * Native export (Tauri: the save dialog over `?export=`, asked before the
 * runtime renders): where the file was saved, null when the user cancelled
 * the dialog or the export. Options only for a recording.
 */
export type DesignExportArtifact = (
  connectionId: string,
  sessionId: string,
  ref: string,
  format: DesignExportFormat,
  options: DesignExportOptions
) => Promise<string | null>;

/** An export on its way: what, since when, and the asked length of a recording. */
export interface DesignExportRun {
  format: DesignExportFormat;
  startedAt: number;
  duration?: number;
}

/**
 * The bar's line while a recording runs: the seconds recorded against the
 * asked length, then encoding. The export is one request with no progress
 * events, so the line counts the time honestly instead of guessing a share.
 */
export function videoExportLine(run: DesignExportRun, now: number): string | null {
  if (!isVideoExport(run.format)) return null;
  const elapsed = Math.max(0, Math.floor((now - run.startedAt) / 1000));
  if (run.duration === undefined) return uiText("app.domain.designExport.recording", { elapsed });
  return elapsed < run.duration
    ? uiText("app.domain.designExport.recordingOf", { elapsed, duration: run.duration })
    : run.format === "gif"
      ? uiText("app.domain.designExport.encodingGif")
      : uiText("app.domain.designExport.encodingVideo");
}
