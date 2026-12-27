/**
 * Video export of a design page: MP4 (H.264), GIF
 * and WebM of an animation, a 3D object or any page with running motion.
 * Frames are filmed deterministically (`artifact-video-capture.ts`) and
 * encoded by `artifact-video-encode.ts` (GIF, WebM) and `artifact-video-mp4.ts`. Which formats a unit offers is
 * decided here from structure — the project's output type and the page's
 * own motion machinery — and from what this machine can encode.
 *
 * A motion page's declared sound (`artifact-motion-sound.ts`) is in every MP4 and
 * WebM; GIF stays silent. A page without sound gives the files it always gave, and
 * a soundtrack that could not be muxed leaves the file silent and says so in the
 * export note (`sound-skipped=opus|encoder|failed`).
 *
 * Wire: `GET /api/artifacts/<sid>/<ref>?export=mp4|gif|webm` with optional
 * `duration` (s, ≤ 120 and ≤ 3600 frames; default the motion timeline's
 * length, else the page's `data-duration`, else its animation length, else 6),
 * `fps` (≤ 60; default 30, GIF 15) and `device`
 * (phone / tablet / desktop — the browser pane's device views).
 */

import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { EXPORT_NOTE_KEYS } from "../../contracts/export-note-keys.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { soundNotePhrases, type SoundSkipReason } from "./artifact-export-note-text.js";
import {
  designDeviceViewport,
  isDesignDevice,
  type DesignDevice
} from "../../contracts/design-devices.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { VideoCapture } from "./artifact-video-capture.js";
import { motionSoundtrackFor } from "./artifact-motion-sound.js";
import { parseWavPcm, type PcmAudio } from "./artifact-video-audio.js";
import { resolvePlaywrightChromiumExecutable } from "../browser-verify/ensure-browsers.js";
import { platformHelperInstalled } from "../document/platform-services.js";
import { findFfmpeg, type Mp4Engine } from "./artifact-video-mp4.js";

export const VIDEO_EXPORT_FORMATS = ["mp4", "gif", "webm"] as const;
export type VideoExportFormat = (typeof VIDEO_EXPORT_FORMATS)[number];

export function isVideoExportFormat(value: unknown): value is VideoExportFormat {
  return typeof value === "string" && (VIDEO_EXPORT_FORMATS as readonly string[]).includes(value);
}

export const VIDEO_MIME: Readonly<Record<VideoExportFormat, string>> = {
  mp4: "video/mp4",
  gif: "image/gif",
  webm: "video/webm"
};

/** Default frame rates: video at 30, GIF at 15 (GIF frames are big; 15 reads smooth). */
const DEFAULT_FPS: Readonly<Record<VideoExportFormat, number>> = { mp4: 30, webm: 30, gif: 15 };
// @provenance contract the export wire documents `fps` as "≤ 60"
export const MAX_VIDEO_FPS = 60;

/** The default filming viewport (the render owner's page size) when no device view is asked. */
export const VIDEO_DEFAULT_VIEWPORT = { width: 1280, height: 800 };

/**
 * Longest side of a frame filmed from a page's stage: the default viewport's, so a 16:9 stage films
 * at 1280×720 and 9:16 at 720×1280 (see `MAX_STAGE_FRAME_PIXELS`).
 * @provenance derived
 */
const MAX_STAGE_FRAME_EDGE = Math.max(VIDEO_DEFAULT_VIEWPORT.width, VIDEO_DEFAULT_VIEWPORT.height);
/**
 * Most pixels of a frame filmed from a stage: the default viewport's, because the frame cap, the
 * PNG work folder and the encoders' time limits were sized for frames that big (a 1:1 stage films
 * at 1010×1010).
 * @provenance derived
 */
const MAX_STAGE_FRAME_PIXELS = VIDEO_DEFAULT_VIEWPORT.width * VIDEO_DEFAULT_VIEWPORT.height;

// ── What this machine can produce ───────────────────────────────────────────

/** H.264 engines on this machine, best first. */
export function mp4Engines(): Mp4Engine[] {
  const engines: Mp4Engine[] = [];
  if (process.platform === "darwin" && platformHelperInstalled()) engines.push("helper");
  if (findFfmpeg()) engines.push("ffmpeg");
  return engines;
}

let formatsCache: { at: number; formats: VideoExportFormat[] } | null = null;
/**
 * Re-probe now and then: ffmpeg may be installed while the app runs.
 * @provenance design
 */
const FORMATS_CACHE_MS = 60_000;

/**
 * Video formats this machine can produce: all need the bundled Chromium to
 * film; GIF and WebM encode there too, MP4 needs the helper or ffmpeg.
 */
export function availableVideoExportFormats(now = Date.now()): VideoExportFormat[] {
  if (formatsCache && now - formatsCache.at < FORMATS_CACHE_MS) return formatsCache.formats;
  const chromium = resolvePlaywrightChromiumExecutable();
  const formats: VideoExportFormat[] =
    chromium && existsSync(chromium)
      ? VIDEO_EXPORT_FORMATS.filter((format) => format !== "mp4" || mp4Engines().length > 0)
      : [];
  formatsCache = { at: now, formats };
  return formats;
}

/** Tests: forget the probe. */
export function resetVideoExportFormats(): void {
  formatsCache = null;
}

// ── Export ──────────────────────────────────────────────────────────────────

export interface VideoExportOptions {
  /** Seconds; clamped to the clip bounds (and to the frame cap at the chosen fps). */
  duration?: number;
  fps?: number;
  device?: DesignDevice;
  signal?: AbortSignal;
}

/** Query values → options (unknown or malformed values are dropped, never guessed). */
export function parseVideoExportQuery(query: {
  duration?: unknown;
  fps?: unknown;
  device?: unknown;
}): Omit<VideoExportOptions, "signal"> {
  const number = (value: unknown): number | undefined => {
    const raw: unknown = Array.isArray(value) ? value[0] : value;
    const parsed = typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  };
  const duration = number(query.duration);
  const fps = number(query.fps);
  const device: unknown = Array.isArray(query.device) ? query.device[0] : query.device;
  return {
    ...(duration !== undefined ? { duration } : {}),
    ...(fps !== undefined ? { fps } : {}),
    ...(isDesignDevice(device) ? { device } : {})
  };
}

export function resolveVideoFps(format: VideoExportFormat, requested?: number): number {
  if (requested === undefined) return DEFAULT_FPS[format];
  return Math.min(MAX_VIDEO_FPS, Math.max(1, Math.round(requested)));
}

const evenSize = (value: number): number => Math.max(2, Math.floor(value / 2) * 2);

/**
 * The frame for a page's declared stage: any stage is filmed at its own aspect — its px, scaled down
 * to the edge and pixel caps — so the video has no bars. A page without a stage keeps the default
 * viewport.
 */
function stageFrame(stage: { w: number; h: number } | null | undefined): {
  width: number;
  height: number;
} {
  if (!stage || !(stage.w > 0) || !(stage.h > 0)) return VIDEO_DEFAULT_VIEWPORT;
  const k = Math.min(
    1,
    MAX_STAGE_FRAME_EDGE / Math.max(stage.w, stage.h),
    Math.sqrt(MAX_STAGE_FRAME_PIXELS / (stage.w * stage.h))
  );
  return { width: stage.w * k, height: stage.h * k };
}

/**
 * The filming viewport: the device view if one is asked, else the page's declared stage (see
 * `stageFrame`; measured by `artifact-film-viewport.ts`), else the default. Even sizes (H.264 needs them).
 */
export function resolveVideoViewport(
  device?: DesignDevice,
  stage?: { w: number; h: number } | null
): {
  width: number;
  height: number;
} {
  const viewport =
    device === undefined ? stageFrame(stage) : designDeviceViewport(device, VIDEO_DEFAULT_VIEWPORT);
  return { width: evenSize(viewport.width), height: evenSize(viewport.height) };
}

export type VideoExportResult =
  | {
      ok: true;
      body: Buffer;
      mimeType: string;
      extension: VideoExportFormat;
      /** Report-only remark (`exportNote`): what the export could not do, and as sentences. */
      note?: string;
      noteLine?: DisplayPhrase[];
    }
  | { ok: false; status: number; message: string };

/** One export at a time: filming and encoding saturate the CPU and hold a browser page. */
let queue: Promise<unknown> = Promise.resolve();

export function serialized<T>(
  job: () => Promise<T>,
  signal: AbortSignal | undefined,
  cancelled: T
): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch((error: unknown) => {
    noteSuppressedError("artifact-video.serialized", error, "probe");
    return undefined;
  });
  if (!signal) return run;
  // A stop while queued answers at once; the job still drains its slot on its turn and exits on the aborted signal.
  return Promise.race([
    run,
    new Promise<T>((resolve) => {
      if (signal.aborted) resolve(cancelled);
      else signal.addEventListener("abort", () => resolve(cancelled), { once: true });
    })
  ]);
}

type Encoders = Pick<typeof import("./artifact-video-encode.js"), "encodeGif" | "encodeWebm"> &
  Pick<typeof import("./artifact-video-mp4.js"), "encodeMp4">;

interface FilmSound {
  /** The WAV in the work folder (ffmpeg and the platform helper read it from there). */
  file: string;
  pcm: PcmAudio;
}

/**
 * The page's soundtrack for an MP4 or WebM, written into `work`; null for a silent page, and for a
 * soundtrack that failed (`failed` is then true: the export goes on silent).
 */
async function filmSound(
  html: string,
  baseDir: string,
  work: string,
  signal: AbortSignal | undefined
): Promise<{ sound: FilmSound | null; failed: boolean }> {
  try {
    const track = await motionSoundtrackFor(html, baseDir);
    if (!track) return { sound: null, failed: false };
    const file = path.join(work, "sound.wav");
    await writeFile(file, track.wav);
    return { sound: { file, pcm: parseWavPcm(track.wav) }, failed: false };
  } catch (error) {
    if (signal?.aborted) throw error;
    noteSuppressedError("artifact-video.sound", error, "best-effort");
    return { sound: null, failed: true };
  }
}

/** The filmed frames as a file of `format`, with what the export could not do. */
async function encodeCapture(
  capture: VideoCapture,
  format: VideoExportFormat,
  {
    encoders,
    sound,
    soundFailed,
    work,
    signal
  }: {
    encoders: Encoders;
    sound: FilmSound | null;
    soundFailed: boolean;
    work: string;
    signal: AbortSignal | undefined;
  }
): Promise<{ body: Buffer | null; skipped: SoundSkipReason[] }> {
  const skipped: SoundSkipReason[] = [];
  let body: Buffer | null;
  if (format === "gif") body = await encoders.encodeGif(capture, signal);
  else if (format === "webm") {
    body = await encoders.encodeWebm(capture, signal, {
      ...(sound ? { audio: sound.pcm } : {}),
      onAudioSkipped: (reason) => skipped.push(reason)
    });
  } else {
    const mp4 = await encoders.encodeMp4(capture, path.join(work, "clip.mp4"), {
      engines: mp4Engines(),
      ...(sound ? { audio: sound.file } : {}),
      ...(signal ? { signal } : {})
    });
    body = mp4.body;
    if (sound && !mp4.audio) skipped.push("encoder");
  }
  if (soundFailed) skipped.push("failed");
  return { body, skipped };
}

/** The export note of a video that lost its sound, as the header's pairs and as sentences. */
function soundRemark(skipped: readonly SoundSkipReason[]): {
  note?: string;
  noteLine?: DisplayPhrase[];
} {
  if (skipped.length === 0) return {};
  const note = skipped.map((reason) => `${EXPORT_NOTE_KEYS.soundSkipped}=${reason}`).join(";");
  return { note, noteLine: soundNotePhrases(skipped) };
}

/** Film `html` (its assets resolve from `baseDir`) and encode it as `format`. */
export function exportHtmlVideo(
  html: string,
  format: VideoExportFormat,
  baseDir: string,
  options: VideoExportOptions = {}
): Promise<VideoExportResult> {
  const { signal } = options;
  return serialized(
    async () => {
      if (signal?.aborted) return { ok: false, status: 499, message: "Video export cancelled" };
      if (!availableVideoExportFormats().includes(format)) {
        return { ok: false, status: 503, message: `This machine cannot produce ${format}` };
      }
      const work = await mkdtemp(path.join(tmpdir(), "mokun-video-"));
      try {
        const { sound, failed: soundFailed } =
          format === "gif"
            ? { sound: null, failed: false }
            : await filmSound(html, baseDir, work, signal);
        if (signal?.aborted) return { ok: false, status: 499, message: "Video export cancelled" };
        const { captureArtifactFrames } = await import("./artifact-video-capture.js");
        const encode = await import("./artifact-video-encode.js");
        const { encodeMp4 } = await import("./artifact-video-mp4.js");
        const { resolveFilmViewport } = await import("./artifact-film-viewport.js");
        const viewport = await resolveFilmViewport({
          html,
          baseDir,
          ...(options.device ? { device: options.device } : {}),
          ...(signal ? { signal } : {})
        });
        if (signal?.aborted) return { ok: false, status: 499, message: "Video export cancelled" };
        const capture = await captureArtifactFrames(html, {
          ...viewport,
          fps: resolveVideoFps(format, options.fps),
          ...(options.duration !== undefined ? { duration: options.duration } : {}),
          baseDir,
          outDir: work,
          ...(signal ? { signal } : {})
        });
        if (!capture) {
          return {
            ok: false,
            status: 503,
            message: "The bundled Chromium renderer is not available"
          };
        }
        const { body, skipped } = await encodeCapture(capture, format, {
          encoders: { ...encode, encodeMp4 },
          sound,
          soundFailed,
          work,
          signal
        });
        if (!body) {
          return {
            ok: false,
            status: 503,
            message: "The bundled Chromium renderer is not available"
          };
        }
        return {
          ok: true,
          body,
          mimeType: VIDEO_MIME[format],
          extension: format,
          ...soundRemark(skipped)
        };
      } catch (error) {
        if (signal?.aborted) return { ok: false, status: 499, message: "Video export cancelled" };
        throw error;
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    },
    signal,
    { ok: false, status: 499, message: "Video export cancelled" }
  );
}
