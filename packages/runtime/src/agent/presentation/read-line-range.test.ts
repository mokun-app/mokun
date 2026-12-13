import { describe, expect, it } from "vitest";
import {
  DEFAULT_READ_LINE_LIMIT,
  extractActualReadLineRange,
  extractRequestedReadLineRange,
  resolveReadLineRange
} from "./read-line-range.js";

describe("read-line-range", () => {
  it("defaults requested range to the workspace_read line default", () => {
    expect(extractRequestedReadLineRange({})).toEqual({
      start: 1,
      end: DEFAULT_READ_LINE_LIMIT
    });
    expect(extractRequestedReadLineRange({ offset: 100, limit: 50 })).toEqual({
      start: 100,
      end: 149
    });
  });

  it("omits provisional range for anchor/indentation seeks", () => {
    expect(extractRequestedReadLineRange({ anchor_line: 420 })).toBeUndefined();
    expect(extractRequestedReadLineRange({ mode: "indentation" })).toBeUndefined();
  });

  it("reads the actual window from numbered lines", () => {
    const output = [
      "10: const x = 1;",
      "11: const y = 2;",
      "12: export { x, y };",
      "",
      "(End of file - total 12 lines)"
    ].join("\n");
    expect(extractActualReadLineRange(output)).toEqual({ start: 10, end: 12 });
  });

  it("prefers the Showing-lines footer when present", () => {
    const output = [
      "1: a",
      "2: b",
      "",
      "(Output capped at 50 KB. Showing lines 1-180. Use offset=181 to continue.)"
    ].join("\n");
    expect(extractActualReadLineRange(output)).toEqual({ start: 1, end: 180 });
  });

  it("skips multi-file fan-out instead of inventing a span", () => {
    const output = ["=== a.ts ===", "1: a", "2: b", "", "=== b.ts ===", "1: c", "2: d"].join("\n");
    expect(extractActualReadLineRange(output)).toBeUndefined();
  });

  it("resolve prefers evidence over args once rawOutput is present", () => {
    expect(
      resolveReadLineRange({
        args: { offset: 1, limit: 800 },
        rawOutput: "1: hi\n2: there\n\n(End of file - total 2 lines)"
      })
    ).toEqual({ start: 1, end: 2 });

    expect(resolveReadLineRange({ args: { path: "x.ts" }, provisional: true })).toEqual({
      start: 1,
      end: DEFAULT_READ_LINE_LIMIT
    });

    expect(resolveReadLineRange({ args: { path: "x.ts" } })).toBeUndefined();

    expect(
      resolveReadLineRange({
        args: { path: "dir" },
        rawOutput: '{"ok":true,"entries":["a"]}'
      })
    ).toBeUndefined();
  });
});
