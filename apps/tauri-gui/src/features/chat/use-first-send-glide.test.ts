import { describe, expect, it } from "vitest";
import { playsFirstSendGlide, type GlideFacts } from "./use-first-send-glide.js";

const FIRST_SEND: GlideFacts = {
  before: { sessionId: "s1", empty: true },
  now: { sessionId: "s1", timeline: true },
  sentFromEmpty: true
};

describe("playsFirstSendGlide", () => {
  it("plays when the same empty conversation gets its first turn from a send", () => {
    expect(playsFirstSendGlide(FIRST_SEND)).toBe(true);
  });

  it("plays when a new chat receives its id with the send", () => {
    expect(playsFirstSendGlide({ ...FIRST_SEND, before: { sessionId: null, empty: true } })).toBe(
      true
    );
  });

  it("does not play when a snapshot fills the conversation without a send", () => {
    expect(playsFirstSendGlide({ ...FIRST_SEND, sentFromEmpty: false })).toBe(false);
  });

  it("does not play when another conversation took the place", () => {
    expect(playsFirstSendGlide({ ...FIRST_SEND, now: { sessionId: "s2", timeline: true } })).toBe(
      false
    );
  });

  it("does not play from a conversation that already had turns", () => {
    expect(playsFirstSendGlide({ ...FIRST_SEND, before: { sessionId: "s1", empty: false } })).toBe(
      false
    );
  });

  it("waits while the conversation is still empty", () => {
    expect(playsFirstSendGlide({ ...FIRST_SEND, now: { sessionId: "s1", timeline: false } })).toBe(
      false
    );
  });
});
