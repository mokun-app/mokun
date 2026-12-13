import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSpeechStreamRegistry, SpeechRefusal } from "./speech-stream-registry.js";
import { SpeechStream, type SpeechStreamSink } from "./speech-stream.js";
import { createSpeechFrameDecoder, type SpeechFrameHeader } from "./speech-wire.js";

function sink(options: { full?: boolean } = {}) {
  const chunks: Buffer[] = [];
  const state = { ended: false, drain: () => {}, full: options.full === true };
  const port: SpeechStreamSink = {
    write(bytes) {
      chunks.push(bytes);
      return !state.full;
    },
    end() {
      state.ended = true;
    },
    onDrain(listener) {
      state.drain = listener;
    }
  };
  const kinds = (): string[] => {
    const decoder = createSpeechFrameDecoder();
    return decoder.push(Buffer.concat(chunks)).map((frame) => frame.header.kind);
  };
  const headers = (): SpeechFrameHeader[] =>
    createSpeechFrameDecoder()
      .push(Buffer.concat(chunks))
      .map((frame) => frame.header);
  return { port, state, kinds, headers };
}

const speak = { kind: "interrupt" as const, reason: "test" };

describe("SpeechStream", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stamps a running seq and holds frames until a consumer attaches", () => {
    const stream = new SpeechStream({ sessionId: "s1", kind: "read_aloud" });
    stream.push(speak);
    stream.push(speak);
    const out = sink();
    expect(stream.attach(out.port)).toBe(true);
    expect(out.headers().map((header) => header.seq)).toEqual([0, 1]);
  });

  it("delivers the frames of a stream that already ended, then closes the body", () => {
    const stream = new SpeechStream({ sessionId: "s1", kind: "read_aloud" });
    stream.push(speak);
    stream.end("done");
    const out = sink();
    expect(stream.attach(out.port)).toBe(true);
    expect(out.kinds()).toEqual(["interrupt", "end"]);
    expect(out.state.ended).toBe(true);
  });

  it("cancel drops what is queued and tells the consumer why", () => {
    const stream = new SpeechStream({ sessionId: "s1", kind: "talk" });
    const out = sink();
    stream.attach(out.port);
    stream.push(speak);
    stream.cancel("cancelled");
    expect(stream.signal.aborted).toBe(true);
    expect(out.headers().at(-1)).toMatchObject({ kind: "end", reason: "cancelled" });
    expect(out.state.ended).toBe(true);
    expect(stream.push(speak)).toBe(false);
  });

  it("waits for drain when the sink is full and resumes after it", () => {
    const stream = new SpeechStream({ sessionId: "s1", kind: "talk" });
    const out = sink({ full: true });
    stream.attach(out.port);
    stream.push(speak);
    stream.push(speak);
    expect(out.kinds()).toHaveLength(1);
    out.state.full = false;
    out.state.drain();
    expect(out.kinds()).toHaveLength(2);
  });

  it("cancels a stream nobody opens, and a read-aloud whose client left", () => {
    const unopened = new SpeechStream({ sessionId: "s1", kind: "read_aloud" });
    vi.advanceTimersByTime(16_000);
    expect(unopened.endedWith).toBe("idle");

    const gone = new SpeechStream({ sessionId: "s1", kind: "read_aloud" });
    gone.attach(sink().port);
    gone.detach();
    expect(gone.endedWith).toBe("client_disconnected");
  });

  it("gives a talk stream a grace period to reconnect", () => {
    const stream = new SpeechStream({ sessionId: "s1", kind: "talk" });
    stream.attach(sink().port);
    stream.detach();
    vi.advanceTimersByTime(10_000);
    expect(stream.isClosed).toBe(false);
    expect(stream.attach(sink().port)).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(stream.isClosed).toBe(false);
  });

  it("cancels a consumer that falls too far behind", () => {
    const stream = new SpeechStream({ sessionId: "s1", kind: "talk" });
    const out = sink({ full: true });
    stream.attach(out.port);
    const payload = Buffer.alloc(4 * 1024 * 1024);
    for (let n = 0; n < 5; n++) stream.push({ ...speak }, payload);
    expect(stream.endedWith).toBe("overflow");
  });
});

describe("speech stream registry", () => {
  it("bounds streams per conversation and refuses beyond it", () => {
    const registry = createSpeechStreamRegistry();
    registry.open({ sessionId: "s1", kind: "talk" });
    registry.open({ sessionId: "s1", kind: "read_aloud" });
    expect(() => registry.open({ sessionId: "s1", kind: "read_aloud" })).toThrow(SpeechRefusal);
    expect(() => registry.open({ sessionId: "s2", kind: "talk" })).not.toThrow();
  });

  it("closeSession cancels every stream of one conversation", () => {
    const registry = createSpeechStreamRegistry();
    const mine = registry.open({ sessionId: "s1", kind: "talk" });
    const other = registry.open({ sessionId: "s2", kind: "talk" });
    registry.closeSession("s1");
    expect(mine.isClosed).toBe(true);
    expect(other.isClosed).toBe(false);
  });
});
