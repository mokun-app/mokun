import { describe, expect, it, vi } from "vitest";

import { TurnStateMachine } from "./turn-state-machine.js";

describe("TurnStateMachine", () => {
  it("covers the named tool-turn lifecycle and a verification retry", () => {
    const machine = new TurnStateMachine();
    machine.beginSubmit();
    machine.transition("assembling");
    machine.transition("streaming");
    machine.transition("interpreting");
    machine.transition("policy");
    machine.transition("executing");
    machine.transition("recording");
    machine.transition("verifying");
    machine.transition("assembling", "verification_retry");
    machine.transition("streaming");
    machine.transition("interpreting");
    machine.transition("verifying");
    machine.transition("completing");
    machine.transition("completed");
    expect(machine.current).toBe("completed");
  });

  it("models permission suspension explicitly", () => {
    const machine = new TurnStateMachine();
    machine.beginSubmit();
    machine.transition("assembling");
    machine.transition("streaming");
    machine.transition("interpreting");
    machine.transition("policy");
    machine.transition("executing");
    machine.transition("awaiting_permission");
    machine.transition("executing");
    expect(machine.current).toBe("executing");
  });

  it("models user-input suspension explicitly", () => {
    const machine = new TurnStateMachine();
    machine.beginSubmit();
    machine.transition("assembling");
    machine.transition("streaming");
    machine.transition("interpreting");
    machine.transition("policy");
    machine.transition("executing");
    machine.transition("awaiting_input");
    machine.transition("executing");
    expect(machine.current).toBe("executing");
  });

  it.each([
    ["cancelled", "submit"],
    ["failed", "streaming"],
    ["blocked", "verifying"]
  ] as const)("reaches the %s terminal state", (terminal, from) => {
    const machine = new TurnStateMachine();
    machine.beginSubmit();
    if (from !== "submit") machine.transition("assembling");
    if (from === "streaming") machine.transition("streaming");
    if (from === "verifying") {
      machine.transition("streaming");
      machine.transition("interpreting");
      machine.transition("verifying");
    }
    machine.transition(terminal);
    expect(machine.current).toBe(terminal);
    expect(machine.isTerminal()).toBe(true);
  });

  it("rejects impossible transitions", () => {
    expect(() => new TurnStateMachine().transition("streaming")).toThrow("Invalid turn transition");
  });

  it("always allows a new submit, even from a turn wedged mid-execution", () => {
    // A browser-verify that never advances out of `executing` must not trap the
    // session: the user's next message has to start a fresh turn, not throw
    // "Invalid turn transition: executing -> submit" under enforce.
    const machine = new TurnStateMachine(undefined, "enforce");
    machine.beginSubmit();
    machine.transition("assembling");
    machine.transition("streaming");
    machine.transition("interpreting");
    machine.transition("policy");
    machine.transition("executing");
    expect(() => machine.beginSubmit()).not.toThrow();
    expect(machine.current).toBe("submit");
  });

  it.each(["recording", "executing", "interpreting", "streaming"] as const)(
    "can stop a run from %s without throwing",
    (phase) => {
      // The turn limit is reached wherever the loop happens to be. Measured: a
      // run that exhausted its budget right after a tool-recording turn threw
      // `recording -> blocked`, and the harness's "work is paused, not failed"
      // message became a failed run.
      const machine = new TurnStateMachine(undefined, "enforce");
      machine.beginSubmit();
      machine.transition("assembling");
      machine.transition("streaming");
      if (phase !== "streaming") machine.transition("interpreting");
      if (phase === "executing" || phase === "recording") {
        machine.transition("policy");
        machine.transition("executing");
      }
      if (phase === "recording") machine.transition("recording");

      expect(() => machine.transition("blocked", "max_turns")).not.toThrow();
      expect(machine.current).toBe("blocked");
    }
  );

  it("does not re-end a turn that already stopped", () => {
    const machine = new TurnStateMachine(undefined, "enforce");
    machine.beginSubmit();
    machine.transition("assembling");
    machine.transition("cancelled", "abort_signal");

    expect(() => machine.transition("blocked", "max_turns")).toThrow("Invalid turn transition");
  });

  it("emits each real transition once", () => {
    const sink = vi.fn();
    const machine = new TurnStateMachine(sink);
    machine.beginSubmit();
    machine.transition("assembling");
    machine.transition("assembling");
    expect(sink).toHaveBeenCalledTimes(2);
  });

  it("observe mode records an invalid edge without stranding the run", () => {
    const sink = vi.fn();
    const machine = new TurnStateMachine(sink, "observe");
    machine.transition("streaming", "legacy_edge");
    expect(machine.current).toBe("streaming");
    expect(sink).toHaveBeenCalledWith(expect.objectContaining({ valid: false }));
  });
});
