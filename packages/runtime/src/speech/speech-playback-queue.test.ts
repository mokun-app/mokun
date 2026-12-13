import { describe, expect, it } from "vitest";
import { createSpeechPlaybackQueue } from "./speech-playback-queue.js";
import { createSpeechStreamRegistry } from "./speech-stream-registry.js";
import type { SpeechSynthesizer, SynthesisOutcome, SynthesisRequest } from "./speech-types.js";
import { createSpeechFrameDecoder, type SpeechFrame } from "./speech-wire.js";

type Behavior = (
  request: SynthesisRequest,
  emit: (samples?: Float32Array) => void
) => SynthesisOutcome;

function synthesizerOf(behavior: Behavior): SpeechSynthesizer {
  return {
    async synthesize(request, onChunk) {
      return behavior(request, (samples) =>
        onChunk({ samples: samples ?? Float32Array.from([0.1, -0.1]), sampleRate: 24_000 })
      );
    },
    availability: () => ({
      supertonic: { available: true, modelDir: "/models/supertonic" },
      "kokoro-zh": { available: false, modelDir: null }
    }),
    prewarm: async () => {},
    dispose: async () => {}
  };
}

const spoken: SynthesisOutcome = {
  status: "done",
  engine: "supertonic",
  sampleRate: 24_000,
  samples: 2
};

function rig(kind: "talk" | "read_aloud", behavior: Behavior) {
  const streams = createSpeechStreamRegistry();
  const stream = streams.open({ sessionId: "chat-1", kind });
  const frames: SpeechFrame[] = [];
  const decoder = createSpeechFrameDecoder();
  stream.attach({
    write: (bytes) => {
      frames.push(...decoder.push(bytes));
      return true;
    },
    end: () => {},
    onDrain: () => {}
  });
  const skipped: string[] = [];
  const queue = createSpeechPlaybackQueue({
    stream,
    synthesizer: synthesizerOf(behavior),
    output: "audio",
    voice: () => ({}),
    lang: () => "en",
    onSkipped: (chunkId) => skipped.push(chunkId)
  });
  const chunk = (chunkId: string, text: string, start: number) => ({
    chunkId,
    text,
    start,
    end: start + text.length
  });
  return { stream, frames, queue, skipped, chunk };
}

const endOfChunks = (frames: SpeechFrame[]) =>
  frames
    .filter((frame) => (frame.header as { endOfChunk?: boolean }).endOfChunk)
    .map((frame) => (frame.header as unknown as { chunkId: string }).chunkId);

describe("speech playback queue", () => {
  it("skips a chunk the engine failed on and keeps the stream open for the next one", async () => {
    const { stream, frames, queue, skipped, chunk } = rig("talk", (request, emit) => {
      if (request.text.startsWith("Bad"))
        return { status: "failed", engine: "supertonic", message: "boom" };
      emit();
      return spoken;
    });
    queue.enqueue(chunk("1.0.0", "Bad one.", 0));
    queue.enqueue(chunk("1.0.1", "Good one.", 9));
    expect(await queue.settled()).toBe("done");
    expect(skipped).toEqual(["1.0.0"]);
    expect(endOfChunks(frames)).toEqual(["1.0.1"]);
    expect(stream.isClosed).toBe(false);
  });

  it("skips an unavailable engine's chunk without ending a talk stream", async () => {
    const { stream, queue, skipped, chunk } = rig("talk", () => ({
      status: "unavailable",
      engine: "kokoro-zh",
      reason: "models_missing",
      detail: "no models"
    }));
    queue.enqueue(chunk("1.0.0", "你好，今天天气很好。", 0));
    expect(await queue.settled()).toBe("unavailable");
    expect(skipped).toEqual(["1.0.0"]);
    expect(stream.isClosed).toBe(false);
  });

  it("skips a synthesis that finished without any samples", async () => {
    const { frames, queue, skipped, chunk } = rig("talk", () => ({
      status: "done",
      engine: "supertonic",
      sampleRate: 0,
      samples: 0
    }));
    queue.enqueue(chunk("1.0.0", "Hmm.", 0));
    await queue.settled();
    expect(skipped).toEqual(["1.0.0"]);
    expect(endOfChunks(frames)).toEqual([]);
  });

  it("reports why a read-aloud that spoke nothing ended, and calls it done when one chunk played", async () => {
    const silent = rig("read_aloud", () => ({
      status: "unavailable",
      engine: "supertonic",
      reason: "native_unavailable",
      detail: "no native"
    }));
    silent.queue.enqueue(silent.chunk("r.0", "One.", 0));
    silent.queue.enqueue(silent.chunk("r.1", "Two.", 5));
    expect(await silent.queue.settled()).toBe("unavailable");

    let calls = 0;
    const mixed = rig("read_aloud", (_request, emit) => {
      if (calls++ === 0) return { status: "failed", engine: "supertonic", message: "boom" };
      emit();
      return spoken;
    });
    mixed.queue.enqueue(mixed.chunk("r.0", "One.", 0));
    mixed.queue.enqueue(mixed.chunk("r.1", "Two.", 5));
    expect(await mixed.queue.settled()).toBe("done");
  });

  it("trims the engine's silence at both edges, with a longer tail after a sentence end", async () => {
    const padded = new Float32Array(24_000);
    padded.fill(0.2, 12_000, 12_100);
    const { stream, frames, queue, chunk } = rig("talk", (_request, emit) => {
      emit(padded);
      return spoken;
    });
    queue.enqueue(chunk("a", "Ends here.", 0));
    queue.enqueue(chunk("b", "Stops at a clause,", 10));
    await queue.settled();
    stream.end("done");
    const samplesOf = (id: string) =>
      frames
        .filter((frame) => (frame.header as unknown as { chunkId: string }).chunkId === id)
        .reduce((sum, frame) => sum + frame.payload.length / 2, 0);
    expect(samplesOf("a")).toBe(720 + 100 + 6_000);
    expect(samplesOf("b")).toBe(720 + 100 + 2_400);
    expect(endOfChunks(frames)).toEqual(["a", "b"]);
  });
});
