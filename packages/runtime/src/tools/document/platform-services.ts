/**
 * Platform services adapter — the ONLY caller of OS-native document
 * capabilities: OCR, PDF rasterization, transcription, iWork export, PDF
 * editing and video encoding.
 *
 * Engine tiers, best first, each reporting `unavailable` honestly:
 *  1. the bundled `mokun-platform` helper (macOS: Vision / PDFKit / Speech),
 *     JSON in → JSON out, versioned contract (`platform-helper.ts`);
 *  2. portable engines that ship with every product: PP-OCRv5 on onnxruntime
 *     (`ocr/ppocr.ts`, bundled models) and pdf.js in the bundled Chromium
 *     (`browser-verify/render-export.ts`) for rasterization.
 *
 * The adapter owns timeouts, a concurrency cap and capability discovery; no
 * handler spawns the helper or the legacy tools for these jobs directly. This
 * module is the public surface: OCR lives in `platform-ocr.ts`, rasterization
 * in `platform-raster.ts`, transcription in `platform-transcribe.ts`,
 * capability discovery in `platform-capabilities.ts`.
 */

import path from "node:path";

import { getPlatformCapabilities } from "./platform-capabilities.js";
import { callHelper, helperPath, withSlot } from "./platform-helper.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export { getPlatformCapabilities, resetPlatformCapabilities } from "./platform-capabilities.js";
export {
  platformHelperInstalled,
  type PlatformCapabilities,
  type PlatformCapability,
  type PlatformSubcommand
} from "./platform-helper.js";
export {
  OCR_KNOWN_WORD_FLOOR,
  ocrImage,
  ocrPdfPages,
  type OcrLine,
  type OcrOptions,
  type OcrPageResult
} from "./platform-ocr.js";
export { rasterizePdfPages, type RasterizedPage } from "./platform-raster.js";
export {
  MEDIA_EXTENSIONS,
  transcriptLanguageNote,
  transcribeMedia,
  type TranscriptResult
} from "./platform-transcribe.js";

export const IWORK_EXTENSIONS = ["numbers", "pages", "key"] as const;
const IWORK_TARGET: Record<string, string> = { numbers: "xlsx", pages: "docx", key: "pptx" };

/**
 * Export an iWork file to its Office twin (xlsx / docx / pptx) in `outDir`
 * through the installed app (macOS helper). Throws with a user-facing reason
 * — and the manual export as the fix — when no exporter is available.
 */
export async function exportIworkFile(filePath: string, outDir: string): Promise<string> {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const app = ext === "numbers" ? "Numbers" : ext === "pages" ? "Pages" : "Keynote";
  const manual = `Open it in ${app} and export it (File → Export To → ${IWORK_TARGET[ext] === "xlsx" ? "Excel" : IWORK_TARGET[ext] === "docx" ? "Word" : "PowerPoint"}), then read the exported file.`;
  const caps = await getPlatformCapabilities();
  const exporter = caps["iwork-export"];
  if (!exporter.available || !helperPath()) {
    throw new Error(
      `"${path.basename(filePath)}" is a ${app} file and cannot be read here (${exporter.reason ?? "no exporter"}). ${manual}`
    );
  }
  return withSlot(async () => {
    try {
      const result = await callHelper<{ path: string }>("iwork-export", { path: filePath, outDir });
      return result.path;
    } catch (error) {
      throw new Error(
        `${app} could not export "${path.basename(filePath)}": ${unknownErrorMessage(error)}. ${manual}`
      );
    }
  });
}

export interface PdfEditResult {
  pages: number;
  changes: string[];
  failed: Array<{ index: number; op: string; reason: string }>;
  /** What an applied op could not do, said for the model. */
  notes?: string[];
  outputs: string[];
  written: boolean;
}

/**
 * Apply PDF ops (PDFKit via the helper) to `filePath`, writing `out`. The
 * request travels on stdin — it may carry a password the user supplied, which
 * is never logged or put on a command line.
 */
export async function editPdf(
  filePath: string,
  out: string,
  ops: Array<Record<string, unknown>>
): Promise<PdfEditResult> {
  const caps = await getPlatformCapabilities();
  if (!caps["pdf-edit"].available || !helperPath()) {
    throw new Error(
      `PDF editing is not available here (${caps["pdf-edit"].reason ?? "no PDF editor"}).`
    );
  }
  return withSlot(() =>
    callHelper<PdfEditResult>("pdf-edit", { path: filePath, out, ops }, undefined, true)
  );
}

export interface EncodedVideo {
  path: string;
  frames: number;
  width: number;
  height: number;
  duration: number;
}

/**
 * The longest clip (60 s at 60 fps = 3,600 frames) with headroom for slow disks.
 * @provenance derived
 */
const ENCODE_VIDEO_TIMEOUT_MS = 10 * 60_000;

/**
 * Encode image frames (PNG/JPEG paths, in order) into an H.264 MP4 at `out`
 * with AVFoundation via the helper. The frame list travels on stdin (long
 * clips exceed a comfortable argv). `audio` is a WAV file that becomes an AAC
 * track, cut at the clip's length (only when the helper reports `audio` in its
 * `encode-video` capability: an older helper would drop it silently). Throws
 * when the helper cannot.
 */
export async function encodeVideoFrames(request: {
  frames: readonly string[];
  fps: number;
  width: number;
  height: number;
  out: string;
  audio?: string;
}): Promise<EncodedVideo> {
  const caps = await getPlatformCapabilities();
  if (!caps["encode-video"].available || !helperPath()) {
    throw new Error(
      `Video encoding is not available here (${caps["encode-video"].reason ?? "no encoder"}).`
    );
  }
  return withSlot(() =>
    callHelper<EncodedVideo>(
      "encode-video",
      { ...request, frames: [...request.frames] },
      ENCODE_VIDEO_TIMEOUT_MS,
      true
    )
  );
}
