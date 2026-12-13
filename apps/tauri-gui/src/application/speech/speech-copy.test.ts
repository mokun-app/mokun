import { describe, expect, it } from "vitest";
import type { MicrophoneFailure } from "./mic-capture.js";
import {
  readAloudFailureText,
  talkAvailabilityText,
  talkFailureText,
  talkNoticeText
} from "./speech-copy.js";
import type { TalkAvailability, TalkFailure } from "./talk-types.js";

const microphoneReasons: MicrophoneFailure[] = [
  "permission-denied",
  "no-microphone",
  "not-readable",
  "unsupported",
  "timeout",
  "start-failed"
];

describe("speech copy", () => {
  it("has a distinct sentence for every microphone failure", () => {
    const texts = microphoneReasons.map((reason) =>
      talkFailureText({ kind: "microphone", reason })
    );
    expect(new Set(texts).size).toBe(texts.length);
    for (const text of texts) expect(text).not.toMatch(/^speech\./);
  });

  it("words every kind of talk failure", () => {
    const failures: TalkFailure[] = [
      { kind: "speech-unavailable" },
      { kind: "recognition-unavailable" },
      { kind: "too-many-streams" },
      { kind: "no-chat" },
      { kind: "start-failed", message: "" },
      { kind: "connection-lost" },
      { kind: "ended", notice: "idle" },
      { kind: "ended", notice: "overflow" },
      { kind: "ended", notice: "unavailable" },
      { kind: "ended", notice: "unexpected" }
    ];
    for (const failure of failures) expect(talkFailureText(failure)).not.toMatch(/^speech\.|^$/);
  });

  it("shows the runtime's own words for a start failure that has some", () => {
    expect(talkFailureText({ kind: "start-failed", message: "boom" })).toBe("boom");
  });

  it("words the notices, the unavailable states and the read-aloud failures", () => {
    expect(talkNoticeText({ kind: "half-duplex" })).not.toMatch(/^speech\./);
    const reasons = [
      "no-native-shell",
      "no-connection",
      "status-failed",
      "no-voices",
      "no-recognition",
      "no-capture"
    ] as const;
    for (const reason of reasons) {
      const availability: TalkAvailability = { kind: "unavailable", reason };
      expect(talkAvailabilityText(availability)).not.toMatch(/^speech\.|^$/);
    }
    expect(talkAvailabilityText({ kind: "available" })).toBeNull();
    for (const failure of [
      { kind: "unavailable" },
      { kind: "too-many-streams" },
      { kind: "connection-lost" },
      { kind: "failed", message: "" }
    ] as const) {
      expect(readAloudFailureText(failure)).not.toMatch(/^speech\.|^$/);
    }
  });
});
