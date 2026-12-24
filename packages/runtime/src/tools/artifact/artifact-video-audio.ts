/**
 * The audio side of the video export (`artifact-video-encode.ts`): the soundtrack WAV of a motion page
 * (`artifact-motion-sound.ts`) read as PCM, and the Opus encoding that gives a WebM its second track.
 * Opus is encoded by WebCodecs `AudioEncoder` in the same Chromium page the WebM picture is encoded in,
 * from timestamps of the soundtrack, so the packets line up with the frames however long the encode takes.
 */

import type { RenderPage } from "../browser-verify/render-page.js";
import type { WebmAudioTrack, WebmChunk } from "./artifact-video-webm.js";

/** 16-bit interleaved stereo PCM of a soundtrack. */
export interface PcmAudio {
  sampleRate: number;
  channels: number;
  /** Interleaved s16le samples. */
  pcm: Buffer;
}

/** 16-bit samples. @provenance derived */
const BYTES_PER_SAMPLE = 2;

/** The PCM of a 16-bit WAV (any chunk layout); throws on anything else. */
export function parseWavPcm(wav: Buffer): PcmAudio {
  if (
    wav.length < 12 ||
    wav.toString("ascii", 0, 4) !== "RIFF" ||
    wav.toString("ascii", 8, 12) !== "WAVE"
  ) {
    throw new Error("The soundtrack is not a WAV file");
  }
  let format: { channels: number; sampleRate: number; bits: number } | null = null;
  for (let at = 12; at + 8 <= wav.length;) {
    const id = wav.toString("ascii", at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === "fmt " && body + 16 <= wav.length) {
      format = {
        channels: wav.readUInt16LE(body + 2),
        sampleRate: wav.readUInt32LE(body + 4),
        bits: wav.readUInt16LE(body + 14)
      };
    } else if (id === "data") {
      if (!format || format.bits !== 16 || format.channels < 1) {
        throw new Error("The soundtrack WAV is not 16-bit PCM");
      }
      const end = Math.min(wav.length, body + size);
      return {
        sampleRate: format.sampleRate,
        channels: format.channels,
        pcm: wav.subarray(body, end)
      };
    }
    at = body + size + (size % 2);
  }
  throw new Error("The soundtrack WAV has no samples");
}

/** Frames of `audio` that fit in `seconds`. */
export function audioFramesWithin(audio: PcmAudio, seconds: number): number {
  const total = Math.floor(audio.pcm.length / (audio.channels * BYTES_PER_SAMPLE));
  return Math.min(total, Math.max(0, Math.round(seconds * audio.sampleRate)));
}

/**
 * In an encoder page: turns the encoded chunks collected in `state.chunks` into plain objects
 * (`{ t, key, b64 }`) and empties the list. Shared by the video and the audio encoder.
 */
export const CHUNK_DRAIN_SOURCE = `state.drain = () => {
      if (state.failure) throw new Error(state.failure);
      return state.chunks.splice(0).map((chunk) => {
        let text = "";
        for (let i = 0; i < chunk.data.length; i += 0x8000) {
          text += String.fromCharCode.apply(null, chunk.data.subarray(i, i + 0x8000));
        }
        return { t: chunk.t, key: chunk.key, b64: btoa(text) };
      });
    };`;

/** In the encoder page: an Opus `AudioEncoder` when this Chromium has one; false when it has not. */
const OPUS_SETUP_SCRIPT = `async (a) => {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return false;
  const config = { codec: "opus", sampleRate: a.sampleRate, numberOfChannels: a.channels, bitrate: a.bitrate };
  const support = await AudioEncoder.isConfigSupported(config).catch(() => ({ supported: false }));
  if (!support.supported) return false;
  const state = { chunks: [], failure: null, head: null };
  state.encoder = new AudioEncoder({
    output: (chunk, metadata) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      state.chunks.push({ t: chunk.timestamp, key: true, data });
      const description = metadata && metadata.decoderConfig && metadata.decoderConfig.description;
      if (description && !state.head) {
        const bytes = ArrayBuffer.isView(description)
          ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
          : new Uint8Array(description);
        state.head = Array.from(bytes);
      }
    },
    error: (error) => { state.failure = String((error && error.message) || error); }
  });
  state.encoder.configure(config);
  ${CHUNK_DRAIN_SOURCE}
  window.__mokunAudioEncoder = state;
  return true;
}`;

const OPUS_FEED_SCRIPT = `async (a) => {
  const state = window.__mokunAudioEncoder;
  const binary = atob(a.b64);
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) data[i] = binary.charCodeAt(i);
  const audio = new AudioData({
    format: "s16", sampleRate: a.sampleRate, numberOfFrames: a.frames,
    numberOfChannels: a.channels, timestamp: a.timestamp, data
  });
  state.encoder.encode(audio);
  audio.close();
  while (state.encoder.encodeQueueSize > 8) await new Promise((resolve) => setTimeout(resolve, 2));
  return state.drain();
}`;

const OPUS_FLUSH_SCRIPT = `async () => {
  const state = window.__mokunAudioEncoder;
  await state.encoder.flush();
  const out = state.drain();
  state.encoder.close();
  return { chunks: out, head: state.head };
}`;

interface PageChunk {
  t: number;
  key: boolean;
  b64: string;
}

/** Bits per second of the Opus track: transparent for synthesized music and effects. @provenance design */
const OPUS_BITRATE = 128_000;
/** Seconds of audio sent to the encoder page per call (a call carries its samples as base64). @provenance design */
const OPUS_SLICE_SECONDS = 1;
/** Look-ahead of libopus at 48 kHz, in samples, used when the encoder reports no header (RFC 7845). @provenance external */
const OPUS_DEFAULT_PRE_SKIP = 312;

const toChunks = (list: readonly PageChunk[]): WebmChunk[] =>
  list.map((chunk) => ({
    timestampUs: chunk.t,
    key: chunk.key,
    data: new Uint8Array(Buffer.from(chunk.b64, "base64"))
  }));

/**
 * Opus packets of the first `frames` samples of `audio`, encoded in `page` (a secure-origin page of
 * the bundled Chromium). Null when this Chromium has no Opus encoder, so the caller exports silent.
 */
export async function encodeOpusTrack(
  page: RenderPage,
  audio: PcmAudio,
  frames: number,
  throwIfAborted: () => void
): Promise<{ track: WebmAudioTrack; chunks: WebmChunk[] } | null> {
  const ready = await page.evaluate(
    `(${OPUS_SETUP_SCRIPT})(${JSON.stringify({
      sampleRate: audio.sampleRate,
      channels: audio.channels,
      bitrate: OPUS_BITRATE
    })})`
  );
  if (ready !== true) return null;
  const frameBytes = audio.channels * BYTES_PER_SAMPLE;
  const slice = Math.max(1, Math.round(OPUS_SLICE_SECONDS * audio.sampleRate));
  const chunks: WebmChunk[] = [];
  for (let from = 0; from < frames; from += slice) {
    throwIfAborted();
    const count = Math.min(slice, frames - from);
    const args = {
      b64: audio.pcm.subarray(from * frameBytes, (from + count) * frameBytes).toString("base64"),
      sampleRate: audio.sampleRate,
      channels: audio.channels,
      frames: count,
      timestamp: Math.round((from * 1e6) / audio.sampleRate)
    };
    chunks.push(
      ...toChunks(
        await page.evaluate<PageChunk[]>(`(${OPUS_FEED_SCRIPT})(${JSON.stringify(args)})`)
      )
    );
  }
  const flushed = await page.evaluate<{
    chunks: PageChunk[];
    head: number[] | null;
  }>(`(${OPUS_FLUSH_SCRIPT})()`);
  chunks.push(...toChunks(flushed.chunks));
  chunks.sort((a, b) => a.timestampUs - b.timestampUs);
  const head = flushed.head ? Uint8Array.from(flushed.head) : undefined;
  const preSkip =
    head && head.length >= 12
      ? new DataView(head.buffer).getUint16(10, true)
      : OPUS_DEFAULT_PRE_SKIP;
  return {
    track: {
      codec: "opus",
      sampleRate: audio.sampleRate,
      channels: audio.channels,
      preSkip,
      ...(head ? { head } : {})
    },
    chunks
  };
}
