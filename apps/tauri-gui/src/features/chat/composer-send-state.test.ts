import { describe, expect, it } from "vitest";
import { modelIsMissing, sendControl } from "./composer-send-state.js";

describe("sendControl", () => {
  const cases: Array<[boolean, boolean, boolean, string]> = [
    // generating, stopping, sendable -> control
    [false, false, false, "disabled"],
    [false, false, true, "ready"],
    [false, true, false, "disabled"],
    [false, true, true, "ready"],
    [true, false, false, "stop"],
    [true, false, true, "stop-queue"],
    [true, true, false, "stopping"],
    [true, true, true, "stopping"]
  ];
  it.each(cases)("generating=%s stopping=%s sendable=%s -> %s", (g, s, send, expected) => {
    expect(sendControl({ generating: g, stopping: s, sendable: send })).toBe(expected);
  });
});

describe("modelIsMissing", () => {
  const base = { ready: true, canChoose: true, activeModel: null };
  it("is true only when ready, able to choose, and nothing is selected", () => {
    expect(modelIsMissing(base)).toBe(true);
    expect(modelIsMissing({ ...base, activeModel: "" })).toBe(true);
    expect(modelIsMissing({ ...base, activeModel: "alpha-7b" })).toBe(false);
    expect(modelIsMissing({ ...base, ready: false })).toBe(false);
    expect(modelIsMissing({ ...base, canChoose: false })).toBe(false);
    expect(modelIsMissing({ ...base, activeModel: undefined })).toBe(false);
  });
});
