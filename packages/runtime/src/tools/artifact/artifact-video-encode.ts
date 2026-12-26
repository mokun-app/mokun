/**
 * Encoders of the design video export (`artifact-video.ts`) — every one reads
 * the PNG frames `artifact-video-capture.ts` wrote:
 *  - GIF: `gifenc` (pure JS, MIT), one 256-colour palette per frame;
 *  - WebM: WebCodecs VP9 (VP8 fallback) in the bundled Chromium, fed with
 *    explicit timestamps (no real-time recorder), muxed by
 *    `artifact-video-webm.ts`; a soundtrack becomes an Opus track
 *    (`artifact-video-audio.ts`).
 * MP4 (H.264) is `artifact-video-mp4.ts`.
 */

import path from "node:path";

import { LONG_RENDER_DEADLINE_MS } from "../browser-verify/render-page.js";
import { reportToolProgress } from "../../display-catalog/tool-progress.js";
import { phrase } from "../../display-catalog/render-phrase.js";
import {
  audioFramesWithin,
  CHUNK_DRAIN_SOURCE,
  encodeOpusTrack,
  type PcmAudio
} from "./artifact-video-audio.js";
import { muxWebm, type WebmChunk } from "./artifact-video-webm.js";
import type { VideoCapture } from "./artifact-video-capture.js";
import type { GifencModule } from "gifenc";

export function throwIfAborted(signal: AbortSignal | undefined): void {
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
export function videoBitrate(capture: VideoCapture): number {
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
