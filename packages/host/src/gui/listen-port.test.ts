import { describe, expect, it } from "vitest";

import { parseListenPort } from "./listen-port.js";

describe("parseListenPort", () => {
  it("accepts a whole port and 0 for any free port", () => {
    expect(parseListenPort("8790")).toBe(8790);
    expect(parseListenPort(" 0 ")).toBe(0);
    expect(parseListenPort("65535")).toBe(65535);
  });

  it("refuses anything that would reach listen() as NaN or out of range", () => {
    for (const raw of ["abc", "80x", "-1", "65536", "1.5", "0x50", "1e3"]) {
      expect(() => parseListenPort(raw)).toThrow(/--port must be a whole number/);
    }
  });
});
