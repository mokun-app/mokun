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
  /** The runtime's sentence about the finished export (`X-Mokun-Export-Note-Text`), when it gave one. */
  onNote?: (sentence: string) => void;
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
