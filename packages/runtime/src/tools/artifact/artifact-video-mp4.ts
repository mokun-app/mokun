/**
 * MP4 (H.264) of the design video export, from the PNG frames
 * `artifact-video-capture.ts` wrote: AVFoundation through the macOS platform
 * helper, else `ffmpeg` — `MOKUN_FFMPEG`, the copy Linux/Windows bundles ship
 * (`$MOKUN_RESOURCES/ffmpeg`, staged by `scripts/stage-ffmpeg.mjs`: an LGPL
 * build whose H.264 encoder is OpenH264), or PATH. A soundtrack becomes an AAC
 * track in either.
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
import { reportToolProgress } from "../../display-catalog/tool-progress.js";
import { phrase } from "../../display-catalog/render-phrase.js";
import type { VideoCapture } from "./artifact-video-capture.js";
import { throwIfAborted, videoBitrate } from "./artifact-video-encode.js";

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
