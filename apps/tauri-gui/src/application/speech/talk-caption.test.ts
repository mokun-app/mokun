import { describe, expect, it } from "vitest";
import type { SpeechAudioFrame } from "./speech-frames.js";
import { EMPTY_CAPTION, createTalkCaptionTracker } from "./talk-caption.js";

function audio(
  chunkId: string,
  textStart: number,
  textEnd: number,
  messageId = "m1"
): SpeechAudioFrame {
  return {
    kind: "audio",
    seq: 0,
    chunkId,
    sampleRate: 24_000,
    textStart,
    textEnd,
    messageId,
    endOfChunk: false,
    pcm: new Uint8Array(2),
    rate: 1
  };
}

describe("createTalkCaptionTracker", () => {
  it("moves the heard mark only when a chunk has been played", () => {
    const tracker = createTalkCaptionTracker();
    expect(tracker.received(audio("1.0.0", 0, 12))).toBe(true);
    expect(tracker.received(audio("1.0.1", 12, 30))).toBe(true);
    expect(tracker.caption()).toMatchObject({
      receivingSegment: "1.0",
      chunkBoundaries: [12, 30],
      heardEnd: 0
    });
    expect(tracker.played("1.0.0")).toBe(true);
    expect(tracker.caption()).toMatchObject({
      spokenSegment: "1.0",
      spokenEnd: 12,
      messageId: "m1",
      heardEnd: 12
    });
    tracker.played("1.0.1");
    expect(tracker.caption().heardEnd).toBe(30);
    expect(tracker.hasChunksInFlight()).toBe(false);
  });

  it("counts a repeated chunk id once in the boundaries", () => {
    const tracker = createTalkCaptionTracker();
    tracker.received(audio("1.0.0", 0, 12));
    tracker.received(audio("1.0.0", 0, 12));
    expect(tracker.caption().chunkBoundaries).toEqual([12]);
  });

  it("restarts the boundaries in a new segment and shows no heard text until it plays", () => {
    const tracker = createTalkCaptionTracker();
    tracker.received(audio("1.0.0", 0, 12));
    tracker.played("1.0.0");
    tracker.received(audio("1.1.0", 0, 9));
    expect(tracker.caption()).toMatchObject({
      receivingSegment: "1.1",
      chunkBoundaries: [9],
      heardEnd: 0
    });
    tracker.played("1.1.0");
    expect(tracker.caption().heardEnd).toBe(9);
  });

  it("lets the voice's own sentences play without moving the caption", () => {
    const tracker = createTalkCaptionTracker();
    expect(tracker.received(audio("1.0.0", 0, 0, "m1"))).toBe(true);
    expect(tracker.played("1.0.0")).toBe(false);
    expect(tracker.caption()).toEqual(EMPTY_CAPTION);
  });

  it("drops the late frames of an answer the user cut off, not the next answer", () => {
    const tracker = createTalkCaptionTracker();
    tracker.received(audio("2.0.0", 0, 12));
    tracker.interruptedByUser();
    expect(tracker.received(audio("2.0.1", 12, 20))).toBe(false);
    expect(tracker.received(audio("3.0.0", 0, 8))).toBe(true);
    expect(tracker.hasChunksInFlight()).toBe(true);
  });

  it("forgets what was buffered when the runtime interrupts, and keeps what was heard", () => {
    const tracker = createTalkCaptionTracker();
    tracker.received(audio("1.0.0", 0, 12));
    tracker.played("1.0.0");
    tracker.received(audio("1.0.1", 12, 30));
    tracker.interruptedByRuntime();
    expect(tracker.hasChunksInFlight()).toBe(false);
    expect(tracker.caption()).toMatchObject({ spokenEnd: 12, chunkBoundaries: [] });
  });

  it("clears the queued flag when audio of a later turn arrives", () => {
    const tracker = createTalkCaptionTracker();
    tracker.received(audio("1.0.0", 0, 12));
    tracker.queuedBehindNewestTurn();
    expect(tracker.caption().answerQueued).toBe(true);
    tracker.received(audio("1.0.1", 12, 20));
    expect(tracker.caption().answerQueued).toBe(true);
    tracker.received(audio("2.0.0", 0, 5));
    expect(tracker.caption().answerQueued).toBe(false);
  });

  it("resets everything for the next session", () => {
    const tracker = createTalkCaptionTracker();
    tracker.received(audio("1.0.0", 0, 12));
    tracker.reset();
    expect(tracker.caption()).toEqual(EMPTY_CAPTION);
    expect(tracker.hasChunksInFlight()).toBe(false);
    expect(tracker.received(audio("1.0.0", 0, 12))).toBe(true);
  });
});
