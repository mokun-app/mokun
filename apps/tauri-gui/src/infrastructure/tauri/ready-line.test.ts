import { describe, expect, it } from "vitest";
import { ReadyLineBuffer, parseReadyLine } from "./ready-line.js";

const VALID = JSON.stringify({ port: 5123, pid: 1234, token: "secret", buildHash: "abc" });

describe("parseReadyLine", () => {
  it("parses the single gui-server stdout JSON line", () => {
    expect(parseReadyLine(VALID)).toEqual({
      port: 5123,
      pid: 1234,
      token: "secret",
      buildHash: "abc"
    });
  });

  it("fails closed on invalid JSON and missing fields", () => {
    expect(() => parseReadyLine("not json")).toThrow();
    expect(() => parseReadyLine(JSON.stringify({ port: 1 }))).toThrow();
    expect(() =>
      parseReadyLine(JSON.stringify({ port: 99999, pid: 1, token: "t", buildHash: "b" }))
    ).toThrow();
  });
});

describe("ReadyLineBuffer", () => {
  it("handles fragmented pipe reads", () => {
    const buf = new ReadyLineBuffer();
    expect(buf.push(VALID.slice(0, 10))).toBeNull();
    const payload = buf.push(`${VALID.slice(10)}\n`);
    expect(payload?.port).toBe(5123);
  });

  it("fails closed on early EOF", () => {
    const buf = new ReadyLineBuffer();
    buf.push('{"port": 1');
    expect(() => buf.eof()).toThrow("eof");
  });

  it("fails closed on overflow", () => {
    const buf = new ReadyLineBuffer();
    expect(() => buf.push("x".repeat(70 * 1024))).toThrow("overflow");
  });
});
