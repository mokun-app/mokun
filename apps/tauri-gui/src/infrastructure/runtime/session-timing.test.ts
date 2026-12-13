import { afterEach, describe, expect, it, vi } from "vitest";
import { formatMark, timeSession, timingEnabledFrom } from "./session-timing.js";

describe("timingEnabledFrom", () => {
  it("is on for the query flag", () => {
    expect(timingEnabledFrom("?sessionTiming=1", null)).toBe(true);
    expect(timingEnabledFrom("?foo=bar&sessionTiming=1", null)).toBe(true);
  });

  it("is on for the stored flag", () => {
    expect(timingEnabledFrom("", "1")).toBe(true);
  });

  it("stays off for other values", () => {
    expect(timingEnabledFrom("?sessionTiming=0", "0")).toBe(false);
    expect(timingEnabledFrom("?xsessionTiming=1", null)).toBe(false);
    expect(timingEnabledFrom("", null)).toBe(false);
  });
});

describe("formatMark", () => {
  it("matches the runtime and Swift line shape", () => {
    expect(formatMark("rpc", 12.4)).toBe("[session-timing] rpc 12ms");
  });
});

describe("timeSession", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the body's value and stays silent while the flag is off", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    const result = timeSession("rpc", () => 7);
    expect(result).toBe(7);
    expect(debug).not.toHaveBeenCalled();
  });
});
