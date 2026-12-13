import { describe, expect, it } from "vitest";

import {
  effectiveNotifyMode,
  finalAnswerOf,
  isNothingNewAnswer,
  NOTHING_NEW_TOKEN,
  QUIET_RUN_INSTRUCTION
} from "./quiet-run.js";

describe("isNothingNewAnswer", () => {
  it("accepts the token alone, whitespace around it ignored", () => {
    expect(isNothingNewAnswer(NOTHING_NEW_TOKEN)).toBe(true);
    expect(isNothingNewAnswer(`\n  ${NOTHING_NEW_TOKEN}  \n`)).toBe(true);
  });

  it("rejects the token inside prose, a different case, or no answer", () => {
    expect(isNothingNewAnswer(`Nothing today ${NOTHING_NEW_TOKEN}`)).toBe(false);
    expect(isNothingNewAnswer("[nothing_new]")).toBe(false);
    expect(isNothingNewAnswer("")).toBe(false);
    expect(isNothingNewAnswer(undefined)).toBe(false);
  });
});

describe("effectiveNotifyMode", () => {
  it("defaults to when_result with an unattended trigger and always without", () => {
    expect(effectiveNotifyMode(undefined, true)).toBe("when_result");
    expect(effectiveNotifyMode(undefined, false)).toBe("always");
  });

  it("keeps a written mode", () => {
    expect(effectiveNotifyMode("never", true)).toBe("never");
    expect(effectiveNotifyMode("always", true)).toBe("always");
  });
});

describe("finalAnswerOf", () => {
  it("returns the last visible assistant text", () => {
    expect(
      finalAnswerOf([
        { role: "user", text: "go" },
        { role: "assistant", text: "first" },
        { role: "tool", text: "result" },
        { role: "assistant", text: NOTHING_NEW_TOKEN },
        { role: "assistant", text: "steer", audience: "control" }
      ])
    ).toBe(NOTHING_NEW_TOKEN);
  });

  it("is undefined without an assistant message", () => {
    expect(finalAnswerOf([{ role: "user", text: "go" }])).toBeUndefined();
  });
});

describe("QUIET_RUN_INSTRUCTION", () => {
  it("names the token", () => {
    expect(QUIET_RUN_INSTRUCTION).toContain(NOTHING_NEW_TOKEN);
  });
});
