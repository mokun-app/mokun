import { describe, expect, it } from "vitest";
import { readChatMessage } from "./presentation.js";
import { readTalkStamp, talkDividerMinutes, talkSessionMinutes } from "./talk-session-divider.js";

const START = 1_700_000_000_000;

function message(id: string, at: number, stamp?: number) {
  return { id, createdAt: at, ...(stamp === undefined ? {} : { talk: { startedAt: stamp } }) };
}

describe("talkDividerMinutes", () => {
  it("marks the first message of each session once", () => {
    const dividers = talkDividerMinutes([
      message("u0", START - 5_000),
      message("u1", START + 1_000, START),
      message("a1", START + 150_000, START),
      message("u2", START + 4_000_000, START + 3_900_000),
      message("a2", START + 4_030_000, START + 3_900_000)
    ]);
    expect([...dividers.keys()]).toEqual(["u1", "u2"]);
    expect(dividers.get("u1")).toBe(3);
    expect(dividers.get("u2")).toBe(3);
  });

  it("counts at least one minute and rounds up", () => {
    expect(talkSessionMinutes(START, START + 500)).toBe(1);
    expect(talkSessionMinutes(START, START + 61_000)).toBe(2);
    expect(talkSessionMinutes(START / 1000, START / 1000 + 120)).toBe(2);
  });
});

describe("readTalkStamp", () => {
  it("reads a stamp tolerantly", () => {
    expect(readTalkStamp({ startedAt: START })).toEqual({ startedAt: START });
    expect(readTalkStamp({ startedAt: "x" })).toBeUndefined();
    expect(readTalkStamp(null)).toBeUndefined();
  });

  it("rides on the decoded message", () => {
    const wire = { id: "m", order: 1, role: "user", text: "hi", talk: { startedAt: START } };
    expect(readChatMessage(wire)?.talk).toEqual({ startedAt: START });
    expect(readChatMessage({ ...wire, talk: "bad" })?.talk).toBeUndefined();
  });
});
