import { afterEach, describe, expect, it, vi } from "vitest";
import { timeSessionOp, timeSessionOpAsync } from "./session-timing.js";

// scripts/session-timing-summary.mjs reads this exact shape.
const MARK = /\[session-timing\] (\S+) (\d+)ms\b/;

describe("session timing", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function captureStderr(): () => string[] {
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    return () => write.mock.calls.map(([line]) => String(line));
  }

  it("is silent and returns the value when the flag is off", () => {
    vi.stubEnv("MOKUN_SESSION_TIMING", "");
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    expect(timeSessionOp("open.scope", () => 7, { sessionId: "s1" })).toBe(7);
    expect(write).not.toHaveBeenCalled();
  });

  it("logs op, duration, start and session when on", () => {
    vi.stubEnv("MOKUN_SESSION_TIMING", "1");
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    expect(timeSessionOp("open.scope", () => "ok", { sessionId: "s1" })).toBe("ok");
    const line = String(write.mock.calls[0]?.[0]);
    expect(line).toMatch(
      /^\[session-timing\] open\.scope \d+ms start=\d{4}-\d\d-\d\dT[\d:.]+Z session=s1\n$/
    );
    expect(MARK.exec(line)?.[1]).toBe("open.scope");
  });

  it("carries extra context scalars and omits an absent session", () => {
    vi.stubEnv("MOKUN_SESSION_TIMING", "1");
    const lines = captureStderr();
    timeSessionOp("memory.consolidate", () => undefined, { project: "abc123", n: 2 });
    expect(lines()[0]).toMatch(/ project=abc123 n=2\n$/);
    expect(lines()[0]).not.toContain("session=");
  });

  it("logs a failing op and rethrows", () => {
    vi.stubEnv("MOKUN_SESSION_TIMING", "1");
    const lines = captureStderr();
    expect(() =>
      timeSessionOp("load.read", () => {
        throw new Error("boom");
      })
    ).toThrow("boom");
    expect(lines()[0]).toMatch(MARK);
  });

  it("times async work", async () => {
    vi.stubEnv("MOKUN_SESSION_TIMING", "1");
    const lines = captureStderr();
    await expect(
      timeSessionOpAsync("memory.extract", async () => 5, { sessionId: "s2" })
    ).resolves.toBe(5);
    expect(lines()[0]).toMatch(/^\[session-timing\] memory\.extract \d+ms start=\S+ session=s2\n$/);
  });
});
