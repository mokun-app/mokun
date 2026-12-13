import { describe, expect, it } from "vitest";

import { resentOrigin } from "./generation-processor.js";

describe("resentOrigin", () => {
  it("carries the sender and the declared outside content of the original row", () => {
    const fromSession = { sessionId: "s-9", hop: 2 };
    const untrustedInput = {
      text: "outside words",
      sourcePaths: ["in/a.txt"],
      foreignRoots: ["in"]
    };
    expect(resentOrigin({ fromSession, untrustedInput })).toEqual({ fromSession, untrustedInput });
  });

  it("adds nothing for a row the user typed", () => {
    expect(resentOrigin({})).toEqual({});
  });
});
