import { describe, expect, it } from "vitest";
import {
  ECHO_TAIL_MS,
  echoCancelling,
  microphoneHold,
  type MicrophoneFacts
} from "./speech-echo-policy.js";

const quiet: MicrophoneFacts = {
  muted: false,
  echoCancelling: false,
  phase: "listening",
  playing: false,
  sincePlaybackEnded: Number.POSITIVE_INFINITY
};

describe("echoCancelling", () => {
  it("trusts only a track that reports it", () => {
    expect(echoCancelling({ echoCancellation: true })).toBe(true);
    expect(echoCancelling({ echoCancellation: false })).toBe(false);
    expect(echoCancelling({})).toBe(false);
    expect(echoCancelling({ echoCancellation: "all" })).toBe(false);
  });
});

describe("microphoneHold", () => {
  it("holds a muted microphone whatever the engine does", () => {
    expect(microphoneHold({ ...quiet, muted: true, echoCancelling: true })).toBe("muted");
  });

  it("stays open all the time with echo cancellation (full duplex)", () => {
    const facts = { ...quiet, echoCancelling: true };
    expect(microphoneHold({ ...facts, phase: "speaking", playing: true })).toBe("none");
    expect(microphoneHold({ ...facts, phase: "thinking" })).toBe("none");
  });

  it("closes while the answer is spoken without echo cancellation (half duplex)", () => {
    expect(microphoneHold({ ...quiet, phase: "speaking" })).toBe("echo");
    // The runtime may be done sending while the player still has the answer queued.
    expect(microphoneHold({ ...quiet, phase: "listening", playing: true })).toBe("echo");
  });

  it("stays closed for the echo tail after playback, then opens", () => {
    expect(microphoneHold({ ...quiet, sincePlaybackEnded: ECHO_TAIL_MS - 1 })).toBe("echo");
    expect(microphoneHold({ ...quiet, sincePlaybackEnded: ECHO_TAIL_MS })).toBe("none");
  });

  it("listens in the phases where nothing is spoken", () => {
    for (const phase of ["listening", "thinking", "interrupted", null] as const) {
      expect(microphoneHold({ ...quiet, phase })).toBe("none");
    }
  });
});
