/**
 * Decoder for the runtime's speech stream (`GET /api/speech/stream/<id>`,
 * `application/x-mokun-speech`). The wire format belongs to the runtime
 * (`packages/runtime/src/speech/speech-wire.ts`): each frame is
 * `[u32 LE headerLen][UTF-8 JSON header][u32 LE payloadLen][payload]`. The body arrives in
 * arbitrary slices, so the decoder is incremental; Swift twin: `SpeechStreamFrames.swift`.
 */

import { isRecord } from "../../domain/is-record.js";

export interface SpeechAudioFrame {
  kind: "audio";
  seq: number;
  chunkId: string;
  sampleRate: number;
  /** UTF-16 offsets into the message the chunk was cut from; equal = the voice's own sentence. */
  textStart: number;
  textEnd: number;
  messageId: string | undefined;
  /** The chunk's last frame has an empty payload and this flag. */
  endOfChunk: boolean;
  /** Little-endian signed 16-bit mono samples. */
  pcm: Uint8Array;
  /** Playback pace: the engine speaks at its own, the player stretches time (never pitch) by this. */
  rate: number;
}

/** Text mode: words the client synthesizes itself (this client asks for audio and never gets one). */
export interface SpeechChunkFrame {
  kind: "chunk";
  seq: number;
  chunkId: string;
  text: string;
  lang: string;
  engine: string;
  textStart: number;
  textEnd: number;
  messageId: string | undefined;
}

/** The runtime stopped the turn (barge-in): drop everything buffered. */
export interface SpeechInterruptFrame {
  kind: "interrupt";
  seq: number;
  reason: string;
}

/** The stream is over; the body ends after it. */
export interface SpeechEndFrame {
  kind: "end";
  seq: number;
  reason: string;
}

/** A kind this client does not know: skipped, never fatal. */
export interface SpeechUnknownFrame {
  kind: "unknown";
  seq: number;
  rawKind: string;
}

export type SpeechFrame =
  | SpeechAudioFrame
  | SpeechChunkFrame
  | SpeechInterruptFrame
  | SpeechEndFrame
  | SpeechUnknownFrame;

/**
 * A header or payload longer than this is a broken stream, not a big frame.
 * @provenance cap
 */
export const MAX_SPEECH_SECTION_BYTES = 16 * 1024 * 1024;

/**
 * Width of a frame length prefix.
 * @provenance contract
 */
const U32_BYTES = 4;

export class SpeechFrameError extends Error {
  constructor(readonly reason: "section-too-large" | "malformed-header") {
    super(`speech stream: ${reason}`);
    this.name = "SpeechFrameError";
  }
}

export interface SpeechFrameDecoder {
  /** Appends `bytes` and returns every frame that is now complete, in order. */
  push(bytes: Uint8Array): SpeechFrame[];
}

export function createSpeechFrameDecoder(): SpeechFrameDecoder {
  let pending: Uint8Array = new Uint8Array(0);
  const header = new TextDecoder();
  return {
    push(bytes) {
      pending = concat(pending, bytes);
      const frames: SpeechFrame[] = [];
      for (;;) {
        const frame = takeFrame(pending, header);
        if (frame === null) return frames;
        pending = pending.subarray(frame.consumed);
        frames.push(frame.frame);
      }
    }
  };
}

function concat(first: Uint8Array, second: Uint8Array): Uint8Array {
  if (first.length === 0) return second;
  const joined = new Uint8Array(first.length + second.length);
  joined.set(first, 0);
  joined.set(second, first.length);
  return joined;
}

function sectionLength(bytes: Uint8Array, offset: number): number | null {
  if (bytes.length < offset + U32_BYTES) return null;
  const length = new DataView(bytes.buffer, bytes.byteOffset + offset, U32_BYTES).getUint32(
    0,
    true
  );
  if (length > MAX_SPEECH_SECTION_BYTES) throw new SpeechFrameError("section-too-large");
  return length;
}

function takeFrame(
  bytes: Uint8Array,
  decoder: TextDecoder
): { frame: SpeechFrame; consumed: number } | null {
  const headerLength = sectionLength(bytes, 0);
  if (headerLength === null) return null;
  const payloadOffset = U32_BYTES + headerLength;
  const payloadLength = sectionLength(bytes, payloadOffset);
  if (payloadLength === null) return null;
  const consumed = payloadOffset + U32_BYTES + payloadLength;
  if (bytes.length < consumed) return null;
  const head = bytes.subarray(U32_BYTES, payloadOffset);
  // A copy: the payload outlives the buffer slice it came from and must be 2-byte aligned for views.
  const payload = bytes.slice(payloadOffset + U32_BYTES, consumed);
  return { frame: readFrame(decoder.decode(head), payload), consumed };
}

function integer(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : 0;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readFrame(json: string, payload: Uint8Array): SpeechFrame {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new SpeechFrameError("malformed-header");
  }
  if (!isRecord(parsed) || typeof parsed.kind !== "string") {
    throw new SpeechFrameError("malformed-header");
  }
  const seq = integer(parsed.seq);
  const messageId = typeof parsed.messageId === "string" ? parsed.messageId : undefined;
  switch (parsed.kind) {
    case "audio":
      return {
        kind: "audio",
        seq,
        chunkId: text(parsed.chunkId),
        sampleRate: integer(parsed.sampleRate),
        textStart: integer(parsed.textStart),
        textEnd: integer(parsed.textEnd),
        messageId,
        endOfChunk: parsed.endOfChunk === true,
        pcm: payload,
        rate: typeof parsed.rate === "number" && parsed.rate > 0 ? parsed.rate : 1
      };
    case "chunk":
      return {
        kind: "chunk",
        seq,
        chunkId: text(parsed.chunkId),
        text: text(parsed.text),
        lang: text(parsed.lang),
        engine: text(parsed.engine),
        textStart: integer(parsed.textStart),
        textEnd: integer(parsed.textEnd),
        messageId
      };
    case "interrupt":
      return { kind: "interrupt", seq, reason: text(parsed.reason) };
    case "end":
      return { kind: "end", seq, reason: text(parsed.reason) };
    default:
      return { kind: "unknown", seq, rawKind: parsed.kind };
  }
}
