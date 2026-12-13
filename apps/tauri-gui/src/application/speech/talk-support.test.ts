import { describe, expect, it } from "vitest";
import type { SpeechStatus } from "../../domain/speech.js";
import { readTalkState } from "../../domain/talk-state.js";
import { availabilityOf, failureOfRefusal, talkBeingPhase } from "./talk-support.js";

const status: SpeechStatus = {
  canSpeak: true,
  recognitionAvailable: true,
  dictationAvailable: true,
  voices: [],
  terms: { version: 1, accepted: true, locale: "en", title: "", text: "" },
  settings: { voiceId: null, speed: 1 }
};
const ready = { shellAvailable: true, connected: true, status, captureSupported: true };

describe("failureOfRefusal", () => {
  it("maps the refusals a person can act on and keeps the rest as a start failure", () => {
    expect(failureOfRefusal("unavailable", "x")).toEqual({ kind: "speech-unavailable" });
    expect(failureOfRefusal("too_many_streams", "x")).toEqual({ kind: "too-many-streams" });
    expect(failureOfRefusal("invalid", "bad")).toEqual({ kind: "start-failed", message: "bad" });
  });
});

describe("availabilityOf", () => {
  it("is available when everything is there", () => {
    expect(availabilityOf(ready)).toEqual({ kind: "available" });
  });

  it("names the first thing that is missing", () => {
    expect(availabilityOf({ ...ready, shellAvailable: false })).toEqual({
      kind: "unavailable",
      reason: "no-native-shell"
    });
    expect(availabilityOf({ ...ready, connected: false })).toMatchObject({
      reason: "no-connection"
    });
    expect(availabilityOf({ ...ready, status: null })).toMatchObject({ reason: "status-failed" });
    expect(availabilityOf({ ...ready, status: { ...status, canSpeak: false } })).toMatchObject({
      reason: "no-voices"
    });
    expect(
      availabilityOf({ ...ready, status: { ...status, recognitionAvailable: false } })
    ).toMatchObject({ reason: "no-recognition" });
    expect(availabilityOf({ ...ready, captureSupported: false })).toMatchObject({
      reason: "no-capture"
    });
  });
});

describe("talkBeingPhase", () => {
  const wire = { active: true, phase: "speaking", streamId: "s1" };
  it("is idle outside a running session", () => {
    expect(talkBeingPhase({ stage: "off", streamId: null }, readTalkState(wire))).toBe("idle");
    expect(talkBeingPhase({ stage: "starting", streamId: null }, null)).toBe("idle");
  });

  it("follows the runtime's phase of its own stream, listening until it reports", () => {
    const running = { stage: "running", streamId: "s1" } as const;
    expect(talkBeingPhase(running, readTalkState(wire))).toBe("speaking");
    expect(talkBeingPhase(running, null)).toBe("listening");
    expect(talkBeingPhase(running, readTalkState({ ...wire, streamId: "other" }))).toBe(
      "listening"
    );
  });
});
