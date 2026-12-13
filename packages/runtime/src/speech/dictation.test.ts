import { describe, expect, it } from "vitest";
import { dictate } from "./dictation.js";
import { floatToS16le } from "./speech-wire.js";
import type { VadPort } from "./talk/talk-vad.js";

function pcmOf(seconds: number): Buffer {
  return floatToS16le(new Float32Array(16_000 * seconds).fill(0.1));
}

/** A detector that reports one segment per second of audio fed, as long as `speech` says so. */
function vadOf(speech: (second: number) => boolean): VadPort {
  let second = 0;
  let pending: Float32Array[] = [];
  return {
    accept(samples) {
      if (speech(second)) pending.push(samples);
      second += 1;
    },
    speaking: () => false,
    takeSegments() {
      const out = pending;
      pending = [];
      return out;
    },
    flush() {}
  };
}

describe("dictate", () => {
  it("transcribes each speech segment and joins them with the language heard", async () => {
    const wavs: number[] = [];
    const heard = ["Guten Morgen", "wie geht es dir"];
    const result = await dictate(pcmOf(3), {
      createVad: async () => ({ status: "ready", vad: vadOf((second) => second !== 1) }),
      transcribe: async (wav) => {
        wavs.push(wav.length);
        return { text: ` ${heard[wavs.length - 1]} `, locale: "de" };
      }
    });
    expect(result).toEqual({ text: "Guten Morgen wie geht es dir", locale: "de" });
    expect(wavs).toEqual([44 + 16_000 * 2, 44 + 16_000 * 2]);
  });

  it("never sends silence to the recognizer", async () => {
    let calls = 0;
    const result = await dictate(pcmOf(2), {
      createVad: async () => ({ status: "ready", vad: vadOf(() => false) }),
      transcribe: async () => {
        calls += 1;
        return { text: "Thanks for watching!" };
      }
    });
    expect(result).toEqual({ text: "" });
    expect(calls).toBe(0);
  });

  it("transcribes the whole recording when there is no detector", async () => {
    const sizes: number[] = [];
    const result = await dictate(pcmOf(2), {
      createVad: async () => ({ status: "unavailable", detail: "no model" }),
      transcribe: async (wav) => {
        sizes.push(wav.length);
        return { text: "hello there" };
      }
    });
    expect(result).toEqual({ text: "hello there" });
    expect(sizes).toEqual([44 + 32_000 * 2]);
  });
});
