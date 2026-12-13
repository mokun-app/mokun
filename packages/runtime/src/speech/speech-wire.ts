/**
 * The speech stream's wire format (`GET /api/speech/stream/<streamId>`,
 * `Content-Type: application/x-mokun-speech`). A client decodes the chunked
 * body as a sequence of frames:
 *
 *     [u32 LE headerLen][UTF-8 JSON header][u32 LE payloadLen][payload]
 *
 * Every header carries `kind` and a stream-wide `seq` (0, 1, 2 …). Kinds:
 *
 * - `audio`: PCM in the payload (`s16le`, mono, `sampleRate`) for the text
 *   range `textStart..textEnd` of one chunk (`chunkId`). A chunk arrives as
 *   several frames; the last one has an empty payload and `endOfChunk: true`.
 *   `textStart` / `textEnd` are UTF-16 offsets into the message text the chunk
 *   was cut from (`messageId` when the client named it). `rate` is the
 *   listener's pace: the engine always speaks at its own, the client plays
 *   the audio `rate` times as fast without changing its pitch.
 * - `chunk`: text mode — the words to speak (`text`, `lang`, `engine`) with
 *   an empty payload; the client synthesizes them itself.
 *   A chunk with an empty range (`textStart === textEnd`) is the voice's own
 *   sentence (a status line, a filler): it belongs to no message, so a client
 *   plays it and reports it but never moves its caption with it.
 * - `interrupt`: the runtime stopped the turn (barge-in); drop everything
 *   buffered. Empty payload.
 * - `end`: the stream is over (`reason`); the body ends after it.
 *
 * A client reports what it played with `talkPlayback { chunkId }`.
 */

import type { SpeechEngineId } from "./speech-types.js";

export type SpeechEndReason =
  | "done"
  | "stopped"
  | "cancelled"
  | "client_disconnected"
  | "idle"
  | "overflow"
  | "unavailable"
  | "failed";

interface FrameBase {
  seq: number;
}

export interface SpeechAudioHeader extends FrameBase {
  kind: "audio";
  chunkId: string;
  sampleRate: number;
  format: "s16le";
  channels: 1;
  textStart: number;
  textEnd: number;
  messageId?: string;
  /** Playback pace (1 = as synthesized); the client stretches time, never pitch. */
  rate?: number;
  endOfChunk?: true;
}

export interface SpeechChunkHeader extends FrameBase {
  kind: "chunk";
  chunkId: string;
  text: string;
  lang: string;
  engine: SpeechEngineId;
  textStart: number;
  textEnd: number;
  messageId?: string;
}

export interface SpeechInterruptHeader extends FrameBase {
  kind: "interrupt";
  reason: string;
}

export interface SpeechEndHeader extends FrameBase {
  kind: "end";
  reason: SpeechEndReason;
}

export type SpeechFrameHeader =
  | SpeechAudioHeader
  | SpeechChunkHeader
  | SpeechInterruptHeader
  | SpeechEndHeader;

/** A header without its sequence number: the stream stamps it on write. */
export type SpeechFrameDraft = SpeechFrameHeader extends infer Header
  ? Header extends SpeechFrameHeader
    ? Omit<Header, "seq">
    : never
  : never;

export interface SpeechFrame {
  header: SpeechFrameHeader;
  payload: Buffer;
}

export const SPEECH_STREAM_CONTENT_TYPE = "application/x-mokun-speech";

/**
 * Width of a frame length prefix.
 * @provenance contract
 */
const U32_BYTES = 4;

export function encodeSpeechFrame(header: SpeechFrameHeader, payload?: Buffer): Buffer {
  const json = Buffer.from(JSON.stringify(header), "utf8");
  const body = payload ?? Buffer.alloc(0);
  const frame = Buffer.alloc(U32_BYTES + json.length + U32_BYTES + body.length);
  frame.writeUInt32LE(json.length, 0);
  json.copy(frame, U32_BYTES);
  frame.writeUInt32LE(body.length, U32_BYTES + json.length);
  body.copy(frame, U32_BYTES + json.length + U32_BYTES);
  return frame;
}

/** Incremental decoder: feed the body as it arrives, get the frames that completed. */
export function createSpeechFrameDecoder(): { push(bytes: Buffer): SpeechFrame[] } {
  let pending = Buffer.alloc(0);
  return {
    push(bytes) {
      pending = Buffer.concat([pending, bytes]);
      const frames: SpeechFrame[] = [];
      for (;;) {
        if (pending.length < U32_BYTES) break;
        const headerLength = pending.readUInt32LE(0);
        if (pending.length < U32_BYTES + headerLength + U32_BYTES) break;
        const payloadLength = pending.readUInt32LE(U32_BYTES + headerLength);
        const total = U32_BYTES + headerLength + U32_BYTES + payloadLength;
        if (pending.length < total) break;
        const header = JSON.parse(
          pending.subarray(U32_BYTES, U32_BYTES + headerLength).toString("utf8")
        ) as SpeechFrameHeader;
        frames.push({
          header,
          payload: Buffer.from(pending.subarray(total - payloadLength, total))
        });
        pending = pending.subarray(total);
      }
      return frames;
    }
  };
}

/** Float samples in [-1, 1] as little-endian signed 16-bit PCM. */
export function floatToS16le(samples: Float32Array): Buffer {
  const out = Buffer.alloc(samples.length * 2);
  for (let index = 0; index < samples.length; index++) {
    const clamped = Math.max(-1, Math.min(1, samples[index] ?? 0));
    out.writeInt16LE(Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff), index * 2);
  }
  return out;
}

/** Little-endian signed 16-bit PCM as float samples in [-1, 1); a trailing odd byte is dropped. */
export function s16leToFloat(bytes: Buffer): Float32Array {
  const count = Math.floor(bytes.length / 2);
  const out = new Float32Array(count);
  for (let index = 0; index < count; index++) out[index] = bytes.readInt16LE(index * 2) / 0x8000;
  return out;
}

/** Mono 16-bit PCM wrapped in a canonical WAV container. */
export function pcm16ToWav(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
