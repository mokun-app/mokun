import { describe, expect, it, vi } from "vitest";
import { floatToS16le } from "../speech-wire.js";
import { BARGE_IN_MIN_SECONDS, createTalkListener } from "./talk-listener.js";
import type { TalkPhase, TalkSession } from "./talk-types.js";
import { VAD_SAMPLE_RATE, type VadPort } from "./talk-vad.js";

function fakeVad() {
  const state = { speaking: false, segments: [] as Float32Array[], flushed: false };
  const vad: VadPort = {
    accept: () => {},
    speaking: () => state.speaking,
    takeSegments() {
      const out = state.segments;
      state.segments = [];
      return out;
    },
    flush: () => {
      state.flushed = true;
    }
  };
  return { vad, state };
}

function fakeSession(phase: TalkPhase) {
  const calls = { submitted: [] as Array<[string, string]>, interrupts: [] as string[] };
  const session = {
    state: () => ({ phase, locale: "de" }),
    submit: async (text: string, locale: string) => {
      calls.submitted.push([text, locale]);
      return { success: true };
    },
    interrupt: async (reason: string) => {
      calls.interrupts.push(reason);
    }
  } as unknown as TalkSession;
  return { session, calls, setPhase: (next: TalkPhase) => (phase = next) };
}

const pcm = (seconds: number) => floatToS16le(new Float32Array(seconds * VAD_SAMPLE_RATE));

describe("talk listener", () => {
  it("transcribes a finished segment without a language hint and answers in the heard language", async () => {
    const { vad, state } = fakeVad();
    const { session, calls } = fakeSession("listening");
    const transcribe = vi.fn(async (_wav: Buffer) => ({ text: " ¿Qué hora es? ", locale: "es" }));
    const listener = createTalkListener({ session, vad, transcribe });
    state.segments.push(new Float32Array(VAD_SAMPLE_RATE));
    listener.feed(pcm(0.2));
    await listener.idle();
    expect(transcribe).toHaveBeenCalledOnce();
    const call = transcribe.mock.calls[0] as unknown as unknown[];
    const wav = call[0] as Buffer;
    expect(call).toHaveLength(1);
    expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(wav.length).toBe(44 + VAD_SAMPLE_RATE * 2);
    expect(calls.submitted).toEqual([["¿Qué hora es?", "es"]]);
  });

  it("answers in the talk locale when the engine could not tell the language", async () => {
    const { vad, state } = fakeVad();
    const { session, calls } = fakeSession("listening");
    const listener = createTalkListener({
      session,
      vad,
      transcribe: async () => ({ text: "Wie spät ist es?" })
    });
    state.segments.push(new Float32Array(VAD_SAMPLE_RATE));
    listener.feed(pcm(0.2));
    await listener.idle();
    expect(calls.submitted).toEqual([["Wie spät ist es?", "de"]]);
  });

  it("submits nothing for an utterance that transcribes to silence", async () => {
    const { vad, state } = fakeVad();
    const { session, calls } = fakeSession("listening");
    const listener = createTalkListener({ session, vad, transcribe: async () => ({ text: "  " }) });
    state.segments.push(new Float32Array(100));
    listener.feed(pcm(0.1));
    await listener.idle();
    expect(calls.submitted).toEqual([]);
  });

  it("interrupts when speech over the spoken answer lasts long enough", () => {
    const { vad, state } = fakeVad();
    const { session, calls } = fakeSession("speaking");
    const listener = createTalkListener({ session, vad, transcribe: async () => ({ text: "" }) });
    state.speaking = true;
    listener.feed(pcm(BARGE_IN_MIN_SECONDS / 2));
    expect(calls.interrupts).toEqual([]);
    listener.feed(pcm(BARGE_IN_MIN_SECONDS / 2));
    expect(calls.interrupts).toEqual(["barge_in"]);
  });

  it("does not count speech that pauses before the minimum", () => {
    const { vad, state } = fakeVad();
    const { session, calls } = fakeSession("speaking");
    const listener = createTalkListener({ session, vad, transcribe: async () => ({ text: "" }) });
    state.speaking = true;
    listener.feed(pcm(0.3));
    state.speaking = false;
    listener.feed(pcm(0.1));
    state.speaking = true;
    listener.feed(pcm(0.3));
    expect(calls.interrupts).toEqual([]);
  });

  it("drops a backchannel segment that ended while the answer still played", async () => {
    const { vad, state } = fakeVad();
    const { session, calls } = fakeSession("speaking");
    const transcribe = vi.fn(async () => ({ text: "mhm" }));
    const listener = createTalkListener({ session, vad, transcribe });
    state.segments.push(new Float32Array(VAD_SAMPLE_RATE / 4));
    listener.feed(pcm(0.1));
    await listener.idle();
    expect(transcribe).not.toHaveBeenCalled();
    expect(calls.submitted).toEqual([]);
  });

  it("stops submitting after stop and flushes the detector", async () => {
    const { vad, state } = fakeVad();
    const { session, calls } = fakeSession("listening");
    const listener = createTalkListener({
      session,
      vad,
      transcribe: async () => ({ text: "hello" })
    });
    listener.stop();
    state.segments.push(new Float32Array(10));
    listener.feed(pcm(0.1));
    await listener.idle();
    expect(state.flushed).toBe(true);
    expect(calls.submitted).toEqual([]);
  });
});
