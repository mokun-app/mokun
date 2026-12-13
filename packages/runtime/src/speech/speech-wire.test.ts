import { describe, expect, it } from "vitest";
import {
  createSpeechFrameDecoder,
  encodeSpeechFrame,
  floatToS16le,
  pcm16ToWav,
  s16leToFloat,
  type SpeechFrameHeader
} from "./speech-wire.js";

const AUDIO: SpeechFrameHeader = {
  kind: "audio",
  seq: 0,
  chunkId: "1.0.0",
  sampleRate: 44_100,
  format: "s16le",
  channels: 1,
  textStart: 0,
  textEnd: 31,
  messageId: "m-7"
};

describe("speech frames", () => {
  it("round-trips an audio frame with its PCM payload", () => {
    const pcm = floatToS16le(Float32Array.from([0, 0.5, -0.5, 1, -1]));
    const decoded = createSpeechFrameDecoder().push(encodeSpeechFrame(AUDIO, pcm));
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.header).toEqual(AUDIO);
    expect(decoded[0]?.payload.equals(pcm)).toBe(true);
  });

  it("lays out little-endian length prefixes around the JSON header and payload", () => {
    const frame = encodeSpeechFrame({ kind: "end", seq: 3, reason: "done" });
    const headerLength = frame.readUInt32LE(0);
    expect(JSON.parse(frame.subarray(4, 4 + headerLength).toString("utf8"))).toEqual({
      kind: "end",
      seq: 3,
      reason: "done"
    });
    expect(frame.readUInt32LE(4 + headerLength)).toBe(0);
    expect(frame.length).toBe(4 + headerLength + 4);
  });

  it("decodes frames split at any byte and several frames in one read", () => {
    const frames = [
      encodeSpeechFrame(AUDIO, Buffer.from([1, 2, 3, 4])),
      encodeSpeechFrame({
        kind: "chunk",
        seq: 1,
        chunkId: "1.0.1",
        text: "Grüße aus Köln. 你好",
        lang: "de",
        engine: "supertonic",
        textStart: 31,
        textEnd: 45
      }),
      encodeSpeechFrame({ kind: "interrupt", seq: 2, reason: "barge_in" })
    ];
    const whole = Buffer.concat(frames);
    const decoder = createSpeechFrameDecoder();
    const seen: SpeechFrameHeader[] = [];
    for (let at = 0; at < whole.length; at += 3) {
      for (const frame of decoder.push(whole.subarray(at, at + 3))) seen.push(frame.header);
    }
    expect(seen.map((header) => header.kind)).toEqual(["audio", "chunk", "interrupt"]);
    expect(seen[1]).toMatchObject({ text: "Grüße aus Köln. 你好" });
    expect(createSpeechFrameDecoder().push(whole)).toHaveLength(3);
  });
});

describe("PCM conversion", () => {
  it("clamps to the s16 range and converts back within one step", () => {
    const pcm = floatToS16le(Float32Array.from([2, -2, 0.25]));
    expect(pcm.readInt16LE(0)).toBe(0x7fff);
    expect(pcm.readInt16LE(2)).toBe(-0x8000);
    const back = s16leToFloat(pcm);
    expect(back[2]).toBeCloseTo(0.25, 3);
  });

  it("drops a trailing odd byte", () => {
    expect(s16leToFloat(Buffer.from([0, 0x40, 9]))).toHaveLength(1);
  });

  it("wraps PCM in a canonical mono WAV header", () => {
    const wav = pcm16ToWav(Buffer.alloc(320), 16_000);
    expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(wav.readUInt32LE(24)).toBe(16_000);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(40)).toBe(320);
    expect(wav.length).toBe(364);
  });
});
