import { describe, expect, it } from "vitest";
import {
  CommandRefusedError,
  commandOutcomeOf,
  outcomeFailureMessage,
  requireDone
} from "./command-outcome.js";

describe("commandOutcomeOf", () => {
  it("treats a success:false result as a refusal with its reason", () => {
    expect(
      commandOutcomeOf({
        kind: "ok",
        id: "1",
        result: { success: false, reason: "generation in progress — stop it first" }
      })
    ).toEqual({
      kind: "refused",
      reason: "generation in progress — stop it first",
      unknown: false
    });
  });

  it("keeps any other ok result as done", () => {
    expect(commandOutcomeOf({ kind: "ok", id: "1", result: { success: true } })).toEqual({
      kind: "done",
      result: { success: true }
    });
    expect(commandOutcomeOf({ kind: "ok", id: "1", result: null })).toEqual({
      kind: "done",
      result: null
    });
  });

  it("marks a transport error as an unknown outcome, an envelope error as known", () => {
    expect(commandOutcomeOf({ kind: "transportError", id: "1", message: "timeout" })).toEqual({
      kind: "refused",
      reason: "timeout",
      unknown: true
    });
    expect(
      commandOutcomeOf({ kind: "envelopeError", id: "1", code: -32000, message: "no chat" })
    ).toEqual({ kind: "refused", reason: "no chat", unknown: false });
  });
});

describe("requireDone", () => {
  it("throws the refusal so existing catch-and-roll-back code runs", () => {
    expect(() => requireDone({ kind: "refused", reason: "denied", unknown: false })).toThrow(
      CommandRefusedError
    );
    expect(requireDone({ kind: "done", result: 3 })).toBe(3);
  });
});

describe("outcomeFailureMessage", () => {
  it("shows the runtime's reason for an envelope or a transport error", () => {
    expect(
      outcomeFailureMessage(
        { kind: "envelopeError", id: "1", code: 500, message: "needs a url" },
        "fallback"
      )
    ).toBe("needs a url");
    expect(
      outcomeFailureMessage(
        { kind: "transportError", id: "1", message: "needs a url (status 500)" },
        "fallback"
      )
    ).toBe("needs a url (status 500)");
  });

  it("falls back when the call answered ok", () => {
    expect(outcomeFailureMessage({ kind: "ok", id: "1", result: {} }, "fallback")).toBe("fallback");
  });
});
