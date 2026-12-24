/**
 * Encoders of the design video export (`artifact-video.ts`) — every one reads
 * the PNG frames `artifact-video-capture.ts` wrote:
 *  - GIF: `gifenc` (pure JS, MIT), one 256-colour palette per frame;
 *  - WebM: WebCodecs VP9 (VP8 fallback) in the bundled Chromium, fed with
 *    explicit timestamps (no real-time recorder), muxed by
 *    `artifact-video-webm.ts`; a soundtrack becomes an Opus track
 *    (`artifact-video-audio.ts`);
 *  - MP4 (H.264): AVFoundation through the macOS platform helper, else
 *    `ffmpeg` — `MOKUN_FFMPEG`, the copy Linux/Windows bundles ship
 *    (`$MOKUN_RESOURCES/ffmpeg`, staged by `scripts/stage-ffmpeg.mjs`: an
 *    LGPL build whose H.264 encoder is OpenH264), or PATH. A soundtrack
 *    becomes an AAC track in either.
 */

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { execFileInProcessGroup } from "../../platform/process-group.js";
import { findOnPath } from "../../utils/os-secret-store.js";
import { toolExecEnv } from "../../utils/bundled-tools.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { runWithToolCallSignal } from "../../utils/tool-call-context.js";
import { LONG_RENDER_DEADLINE_MS } from "../browser-verify/render-page.js";
import { reportToolProgress } from "../tool-progress.js";
import { phrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import {
  audioFramesWithin,
  CHUNK_DRAIN_SOURCE,
  encodeOpusTrack,
  type PcmAudio
} from "./artifact-video-audio.js";
import { muxWebm, type WebmChunk } from "./artifact-video-webm.js";
import type { VideoCapture } from "./artifact-video-capture.js";
import type { GifencModule } from "gifenc";

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new Error("Video export cancelled");
}

/** GIF delays are centiseconds: frame i lasts round((i+1)·100/fps) − round(i·100/fps), so the total never drifts. */
export function gifFrameDelaysMs(count: number, fps: number): number[] {
  return Array.from(
    { length: count },
    (_, index) => (Math.round(((index + 1) * 100) / fps) - Math.round((index * 100) / fps)) * 10
  );
}

/** gifenc is CJS: depending on the loader its API sits on the namespace, `default`, or `default.default`'s parent. */
async function loadGifenc(): Promise<GifencModule> {
  const mod = (await import("gifenc")) as Record<string, unknown>;
  const candidates = [mod, mod.default, mod["module.exports"]];
  for (const candidate of candidates) {
    if (candidate && typeof (candidate as GifencModule).GIFEncoder === "function") {
      return candidate as GifencModule;
    }
  }
  throw new Error("gifenc did not load");
}

export async function encodeGif(capture: VideoCapture, signal?: AbortSignal): Promise<Buffer> {
  const gifenc = await loadGifenc();
  const { default: sharp } = await import("sharp");
  const gif = gifenc.GIFEncoder();
  const delays = gifFrameDelaysMs(capture.frames.length, capture.fps);
  for (const [index, file] of capture.frames.entries()) {
    throwIfAborted(signal);
    const { data, info } = await sharp(file)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const rgba = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const palette = gifenc.quantize(rgba, 256);
    const indexed = gifenc.applyPalette(rgba, palette);
    gif.writeFrame(indexed, info.width, info.height, {
      palette,
      delay: delays[index] ?? 0,
      repeat: 0
    });
    if (index % 15 === 0) {
      reportToolProgress({
        activity: phrase("progress.encoding_gif_frame", {
          index: index + 1,
          count: capture.frames.length
        })
      });
    }
  }
  gif.finish();
  return Buffer.from(gif.bytes());
}

/** In the encoder page: a VideoEncoder for the first supported codec, chunks kept until drained. */
const WEBM_SETUP_SCRIPT = `async (a) => {
  const candidates = [["vp9", "vp09.00.40.08"], ["vp8", "vp8"]];
  for (const [name, codec] of candidates) {
    const config = { codec, width: a.width, height: a.height, bitrate: a.bitrate, framerate: a.fps, latencyMode: "quality" };
    const support = await VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }));
    if (!support.supported) continue;
    const state = { chunks: [], failure: null };
    state.encoder = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        state.chunks.push({ t: chunk.timestamp, key: chunk.type === "key", data });
      },
      error: (error) => { state.failure = String((error && error.message) || error); }
    });
    state.encoder.configure(config);
    ${CHUNK_DRAIN_SOURCE}
    window.__mokunEncoder = state;
    return name;
  }
  return null;
}`;

const WEBM_FRAME_SCRIPT = `async (a) => {
  const state = window.__mokunEncoder;
  const blob = await (await fetch(a.url)).blob();
  const bitmap = await createImageBitmap(blob);
  const frame = new VideoFrame(bitmap, { timestamp: a.timestamp, duration: a.duration });
  state.encoder.encode(frame, { keyFrame: a.key });
  frame.close();
  bitmap.close();
  while (state.encoder.encodeQueueSize > 2) await new Promise((resolve) => setTimeout(resolve, 2));
  return state.drain();
}`;

const WEBM_FLUSH_SCRIPT = `async () => {
  const state = window.__mokunEncoder;
  await state.encoder.flush();
  const out = state.drain();
  state.encoder.close();
  return out;
}`;

interface PageChunk {
  t: number;
  key: boolean;
  b64: string;
}

/** Bits per second for a clip: ~0.12 bit per pixel per frame, within 1–20 Mbit/s. */
function videoBitrate(capture: VideoCapture): number {
  return Math.min(
    20_000_000,
    Math.max(1_000_000, Math.round(capture.width * capture.height * capture.fps * 0.12))
  );
}

export interface WebmAudioOptions {
  /** The soundtrack to mux as an Opus track. */
  audio?: PcmAudio;
  /** Called when the soundtrack could not be encoded and the file is silent. */
  onAudioSkipped?: (reason: "opus") => void;
}

/** Null when Chromium is unavailable. */
export async function encodeWebm(
  capture: VideoCapture,
  signal?: AbortSignal,
  options: WebmAudioOptions = {}
): Promise<Buffer | null> {
  const { withArtifactPage } = await import("../browser-verify/render-export.js");
  const framesDir = path.dirname(capture.frames[0] ?? ".");
  const gop = Math.max(1, Math.round(capture.fps * 2));
  return withArtifactPage(
    "<!doctype html><html><body></body></html>",
    {
      baseDir: framesDir,
      secureOrigin: true,
      width: 64,
      height: 64,
      deadlineMs: LONG_RENDER_DEADLINE_MS
    },
    async (page, load) => {
      await load();
      const codec = await page.evaluate<"vp9" | "vp8" | null>(
        `(${WEBM_SETUP_SCRIPT})(${JSON.stringify({
          width: capture.width,
          height: capture.height,
          fps: capture.fps,
          bitrate: videoBitrate(capture)
        })})`
      );
      if (!codec) throw new Error("This Chromium cannot encode VP8 or VP9");
      const chunks: WebmChunk[] = [];
      const take = (list: PageChunk[]): void => {
        for (const chunk of list) {
          chunks.push({
            timestampUs: chunk.t,
            key: chunk.key,
            data: new Uint8Array(Buffer.from(chunk.b64, "base64"))
          });
        }
      };
      for (const [index, file] of capture.frames.entries()) {
        throwIfAborted(signal);
        const args = {
          url: path.basename(file),
          timestamp: Math.round((index * 1e6) / capture.fps),
          duration: Math.round(1e6 / capture.fps),
          key: index % gop === 0
        };
        take(await page.evaluate<PageChunk[]>(`(${WEBM_FRAME_SCRIPT})(${JSON.stringify(args)})`));
        if (index % 15 === 0) {
          reportToolProgress({
            activity: phrase("progress.encoding_video_frame", {
              index: index + 1,
              count: capture.frames.length
            })
          });
        }
      }
      take(await page.evaluate<PageChunk[]>(`(${WEBM_FLUSH_SCRIPT})()`));
      chunks.sort((a, b) => a.timestampUs - b.timestampUs);
      let opus: Awaited<ReturnType<typeof encodeOpusTrack>> = null;
      if (options.audio) {
        const frames = audioFramesWithin(options.audio, capture.frames.length / capture.fps);
        opus = await encodeOpusTrack(page, options.audio, frames, () => throwIfAborted(signal));
        if (!opus) options.onAudioSkipped?.("opus");
      }
      return Buffer.from(
        muxWebm(
          {
            codec,
            width: capture.width,
            height: capture.height,
            fps: capture.fps,
            durationMs: (capture.frames.length * 1000) / capture.fps
          },
          chunks,
          opus ?? undefined
        )
      );
    }
  );
}

export interface FfmpegLookup {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  exists?: (file: string) => boolean;
  /** The tool PATH (bundled bin, Homebrew, the process PATH). */
  toolPath?: string;
}

/**
 * The ffmpeg to run, or null: `MOKUN_FFMPEG` (authoritative when set), then
 * the bundled copy under `$MOKUN_RESOURCES/ffmpeg` (flat or nested
 * `Resources/` layout), then the tool PATH.
 */
export function resolveFfmpeg(lookup: FfmpegLookup = {}): string | null {
  const env = lookup.env ?? process.env;
  const exists = lookup.exists ?? existsSync;
  const binary = (lookup.platform ?? process.platform) === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const override = env.MOKUN_FFMPEG?.trim();
  if (override) return exists(override) ? override : null;
  const resources = env.MOKUN_RESOURCES?.trim();
  if (resources) {
    for (const root of [resources, path.join(resources, "Resources")]) {
      const bundled = path.join(root, "ffmpeg", binary);
      if (exists(bundled)) return bundled;
    }
  }
  const toolEnv = toolExecEnv();
  // Windows names the variable `Path`.
  const toolPath = Object.entries(toolEnv).find(([key]) => key.toUpperCase() === "PATH")?.[1];
  return findOnPath(binary, lookup.toolPath ?? toolPath, exists);
}

export function findFfmpeg(): string | null {
  return resolveFfmpeg();
}

/**
 * Safety caps. An encode scales with the clip's frame count and a video export
 * is rare; the encoder probe runs once per process and is cached.
 * @provenance cap
 */
const FFMPEG_TIMEOUT_MS = 10 * 60_000;
// @provenance cap
const FFMPEG_PROBE_TIMEOUT_MS = 15_000;

export type H264Encoder = "libx264" | "libopenh264";

/** The H.264 encoder an `ffmpeg -encoders` listing offers, x264 first (GPL builds), else OpenH264 (LGPL builds). */
export function pickH264Encoder(encoderListing: string): H264Encoder | null {
  const names = new Set(
    encoderListing
      .split("\n")
      .map((line) => line.trim().split(/\s+/)[1])
      .filter((name): name is string => Boolean(name))
  );
  if (names.has("libx264")) return "libx264";
  if (names.has("libopenh264")) return "libopenh264";
  return null;
}

const h264EncoderCache = new Map<string, H264Encoder | null>();

async function h264EncoderOf(ffmpeg: string): Promise<H264Encoder | null> {
  if (!h264EncoderCache.has(ffmpeg)) {
    const { stdout } = await promisify(execFile)(ffmpeg, ["-hide_banner", "-encoders"], {
      encoding: "utf8",
      env: toolExecEnv(),
      timeout: FFMPEG_PROBE_TIMEOUT_MS,
      maxBuffer: 4 * 1024 * 1024
    });
    h264EncoderCache.set(ffmpeg, pickH264Encoder(stdout));
  }
  return h264EncoderCache.get(ffmpeg) ?? null;
}

/** Audio bitrate of an MP4 soundtrack, bits per second. @provenance design */
const AAC_BITRATE = 160_000;

/**
 * ffmpeg arguments for an H.264 MP4 of the PNG frames: x264 at its CRF default, OpenH264 at the clip's
 * bitrate. A soundtrack file becomes an AAC track padded with silence and cut at the film's length,
 * so the file lasts exactly frames / fps whatever the length of the WAV.
 */
export function ffmpegMp4Args(
  capture: VideoCapture,
  encoder: H264Encoder,
  out: string,
  audio?: string
): string[] {
  const pattern = path.join(path.dirname(capture.frames[0] ?? "."), "frame-%05d.png");
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-framerate",
    String(capture.fps),
    "-i",
    pattern,
    ...(audio ? ["-i", audio] : []),
    "-frames:v",
    String(capture.frames.length),
    "-c:v",
    encoder,
    ...(encoder === "libopenh264" ? ["-b:v", String(videoBitrate(capture))] : []),
    "-pix_fmt",
    "yuv420p",
    "-vf",
    "pad=ceil(iw/2)*2:ceil(ih/2)*2",
    ...(audio
      ? [
          "-map",
          "0:v:0",
          "-map",
          "1:a:0",
          "-c:a",
          "aac",
          "-b:a",
          String(AAC_BITRATE),
          "-af",
          "apad",
          "-t",
          String(capture.frames.length / capture.fps)
        ]
      : []),
    "-movflags",
    "+faststart",
    out
  ];
}

async function encodeMp4WithFfmpeg(
  ffmpeg: string,
  capture: VideoCapture,
  out: string,
  signal?: AbortSignal,
  audio?: string
): Promise<void> {
  const encoder = await h264EncoderOf(ffmpeg);
  if (!encoder) throw new Error(`${ffmpeg} has no H.264 encoder (libx264 or libopenh264)`);
  await execFileInProcessGroup(ffmpeg, ffmpegMp4Args(capture, encoder, out, audio), {
    env: toolExecEnv(),
    timeout: FFMPEG_TIMEOUT_MS,
    maxBuffer: 4 * 1024 * 1024,
    ...(signal ? { signal } : {})
  });
}

export type Mp4Engine = "helper" | "ffmpeg";

/**
 * H.264 MP4 at `out`: the platform helper first, ffmpeg otherwise. With a soundtrack `audio` (a WAV
 * file) the first engine that can mux it does; when none can, the clip is made silent and
 * `audio` is false in the result.
 */
export async function encodeMp4(
  capture: VideoCapture,
  out: string,
  options: { engines: readonly Mp4Engine[]; signal?: AbortSignal; audio?: string }
): Promise<{ body: Buffer; engine: Mp4Engine; audio: boolean }> {
  const errors: string[] = [];
  const attempts = options.audio ? [options.audio, undefined] : [undefined];
  for (const audio of attempts) {
    for (const engine of options.engines) {
      throwIfAborted(options.signal);
      try {
        reportToolProgress({ activity: phrase("progress.encoding_mp4") });
        if (engine === "helper") {
          const { encodeVideoFrames, getPlatformCapabilities } =
            await import("../document/platform-services.js");
          if (audio && !(await getPlatformCapabilities())["encode-video"].audio) {
            throw new Error("this helper cannot mux audio");
          }
          await runWithToolCallSignal(options.signal, () =>
            encodeVideoFrames({
              frames: capture.frames,
              fps: capture.fps,
              width: capture.width,
              height: capture.height,
              out,
              ...(audio ? { audio } : {})
            })
          );
        } else {
          const ffmpeg = findFfmpeg();
          if (!ffmpeg) throw new Error("no ffmpeg (MOKUN_FFMPEG, bundled, or on PATH)");
          await encodeMp4WithFfmpeg(ffmpeg, capture, out, options.signal, audio);
        }
        return { body: await readFile(out), engine, audio: audio !== undefined };
      } catch (error) {
        throwIfAborted(options.signal);
        errors.push(`${engine}: ${unknownErrorMessage(error)}`);
      }
    }
  }
  throw new Error(`MP4 encoding failed (${errors.join("; ") || "no encoder"})`);
}
