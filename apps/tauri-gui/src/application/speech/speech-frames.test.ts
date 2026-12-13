import { describe, expect, it } from "vitest";
import {
  MAX_SPEECH_SECTION_BYTES,
  SpeechFrameError,
  createSpeechFrameDecoder,
  type SpeechFrame
} from "./speech-frames.js";

function frame(
  header: Record<string, unknown>,
  payload: Uint8Array = new Uint8Array(0)
): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(4 + json.length + 4 + payload.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, json.length, true);
  out.set(json, 4);
  view.setUint32(4 + json.length, payload.length, true);
  out.set(payload, 8 + json.length);
  return out;
}

function join(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

describe("createSpeechFrameDecoder", () => {
  it("decodes frames split at any byte", () => {
    const pcm = new Uint8Array([0x01, 0x00, 0xff, 0x7f]);
    const bytes = join(
      frame(
        {
          kind: "audio",
          seq: 0,
          chunkId: "1.0.0",
          sampleRate: 44100,
          format: "s16le",
          channels: 1,
          textStart: 0,
          textEnd: 12,
          rate: 1.5,
          messageId: "m1"
        },
        pcm
      ),
      frame({
        kind: "audio",
        seq: 1,
        chunkId: "1.0.0",
        sampleRate: 44100,
        textStart: 0,
        textEnd: 12,
        endOfChunk: true
      }),
      frame({ kind: "end", seq: 2, reason: "done" })
    );
    const decoder = createSpeechFrameDecoder();
    const frames: SpeechFrame[] = [];
    for (const byte of bytes) frames.push(...decoder.push(new Uint8Array([byte])));

    expect(frames).toHaveLength(3);
    const [first, last, end] = frames;
    expect(first).toMatchObject({
      kind: "audio",
      chunkId: "1.0.0",
      sampleRate: 44100,
      messageId: "m1",
      endOfChunk: false,
      rate: 1.5
    });
    expect(first?.kind === "audio" && [...first.pcm]).toEqual([...pcm]);
    expect(last).toMatchObject({ kind: "audio", endOfChunk: true, rate: 1 });
    expect(last?.kind === "audio" && last.pcm.length).toBe(0);
    expect(end).toEqual({ kind: "end", seq: 2, reason: "done" });
  });

  it("returns several complete frames of one push and keeps the rest for the next", () => {
    const decoder = createSpeechFrameDecoder();
    const both = join(
      frame({ kind: "interrupt", seq: 0, reason: "barge_in" }),
      frame({ kind: "end", seq: 1, reason: "stopped" })
    );
    const cut = both.length - 3;
    expect(decoder.push(both.subarray(0, cut)).map((f) => f.kind)).toEqual(["interrupt"]);
    expect(decoder.push(both.subarray(cut)).map((f) => f.kind)).toEqual(["end"]);
  });

  it("decodes text chunks and skips unknown kinds", () => {
    const decoder = createSpeechFrameDecoder();
    const frames = decoder.push(
      join(
        frame({
          kind: "chunk",
          seq: 0,
          chunkId: "2.0.0",
          text: "Guten Morgen.",
          lang: "de",
          engine: "supertonic",
          textStart: 0,
          textEnd: 13
        }),
        frame({ kind: "later-kind", seq: 1 }),
        frame({ kind: "interrupt", seq: 2, reason: "barge_in" })
      )
    );
    expect(frames[0]).toMatchObject({ kind: "chunk", text: "Guten Morgen.", lang: "de" });
    expect(frames[1]).toEqual({ kind: "unknown", seq: 1, rawKind: "later-kind" });
    expect(frames[2]).toEqual({ kind: "interrupt", seq: 2, reason: "barge_in" });
  });

  it("reads a header with multi-byte text by bytes, not characters", () => {
    const decoder = createSpeechFrameDecoder();
    const [chunk] = decoder.push(
      frame({ kind: "chunk", seq: 0, chunkId: "1.0.0", text: "你好，世界 — ünï", lang: "zh" })
    );
    expect(chunk).toMatchObject({ kind: "chunk", text: "你好，世界 — ünï" });
  });

  it("gives the payload an aligned copy that survives the next push", () => {
    const decoder = createSpeechFrameDecoder();
    const body = frame({ kind: "audio", seq: 0, chunkId: "c" }, new Uint8Array([1, 0, 2, 0]));
    // The network hands bytes over at any offset of a larger buffer.
    const shifted = new Uint8Array(body.length + 1);
    shifted.set(body, 1);
    const [audio] = decoder.push(shifted.subarray(1));
    decoder.push(frame({ kind: "end", seq: 1, reason: "done" }));
    expect(audio?.kind === "audio" && audio.pcm.byteOffset % 2).toBe(0);
    expect(audio?.kind === "audio" && [...audio.pcm]).toEqual([1, 0, 2, 0]);
  });

  it("refuses an absurd section length and a header that is not an object", () => {
    const huge = new Uint8Array(4);
    new DataView(huge.buffer).setUint32(0, MAX_SPEECH_SECTION_BYTES + 1, true);
    expect(() => createSpeechFrameDecoder().push(huge)).toThrow(SpeechFrameError);
    const text = new TextEncoder().encode("[1]");
    const bad = new Uint8Array(4 + text.length + 4);
    new DataView(bad.buffer).setUint32(0, text.length, true);
    bad.set(text, 4);
    expect(() => createSpeechFrameDecoder().push(bad)).toThrow(SpeechFrameError);
  });
});
