import { describe, expect, it } from "vitest";
import { sessionListState } from "./session-list-state.js";

describe("sessionListState", () => {
  it("is loading until the runtime has answered a listing", () => {
    expect(sessionListState("connecting", false)).toBe("loading");
    expect(sessionListState("reconnecting", true)).toBe("loading");
    expect(sessionListState("ready", false)).toBe("loading");
  });

  it("is ready once it has, whatever the list holds", () => {
    expect(sessionListState("ready", true)).toBe("ready");
  });

  it("is an error when the runtime gave up or is gone", () => {
    for (const connection of ["failed", "incompatible", "stopped"] as const) {
      expect(sessionListState(connection, true)).toBe("error");
    }
  });
});
