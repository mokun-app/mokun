import { describe, expect, it } from "vitest";
import { readTalkState, sameTalkState } from "./talk-state.js";

const wire = {
  active: true,
  phase: "speaking",
  locale: "de-DE",
  output: "audio",
  streamId: "s-1",
  startedAt: 1_700_000_000_000,
  lastUserText: "Wie spät ist es?",
  status: "Searching",
  statusIcon: "search",
  interruptedMessageId: "m-9"
};

describe("readTalkState", () => {
  it("reads every field of the runtime's state", () => {
    expect(readTalkState(wire)).toEqual({
      phase: "speaking",
      locale: "de-DE",
      output: "audio",
      streamId: "s-1",
      startedAt: 1_700_000_000_000,
      lastUserText: "Wie spät ist es?",
      status: "Searching",
      statusIcon: "search",
      interruptedMessageId: "m-9"
    });
  });

  it("is off for null, absent, inactive and stream-less values", () => {
    expect(readTalkState(null)).toBeNull();
    expect(readTalkState(undefined)).toBeNull();
    expect(readTalkState("talk")).toBeNull();
    expect(readTalkState({ ...wire, active: false })).toBeNull();
    expect(readTalkState({ ...wire, streamId: "" })).toBeNull();
  });

  it("keeps a state with a phase this client does not know, as listening", () => {
    expect(readTalkState({ ...wire, phase: "dreaming" })?.phase).toBe("listening");
  });

  it("drops optional fields that are empty or mistyped", () => {
    const state = readTalkState({ active: true, streamId: "s", lastUserText: "", status: 3 });
    expect(state?.lastUserText).toBeUndefined();
    expect(state?.status).toBeUndefined();
    expect(state?.output).toBe("audio");
  });
});

describe("sameTalkState", () => {
  it("compares by value", () => {
    expect(sameTalkState(readTalkState(wire), readTalkState({ ...wire }))).toBe(true);
    expect(sameTalkState(readTalkState(wire), readTalkState({ ...wire, phase: "thinking" }))).toBe(
      false
    );
    expect(sameTalkState(readTalkState(wire), null)).toBe(false);
    expect(sameTalkState(null, null)).toBe(true);
  });
});
