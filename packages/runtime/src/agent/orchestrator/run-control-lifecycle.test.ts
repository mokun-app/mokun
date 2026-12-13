import { describe, expect, it } from "vitest";
import { recordRunControlLifecycle } from "./run-control-lifecycle.js";
import { SubmitInputState } from "./host-submit-input-state.js";

function fakeHost() {
  const events: Array<Record<string, unknown>> = [];
  const host = {
    traceRecorder: { record: (e: Record<string, unknown>) => void events.push(e) },
    submitInput: new SubmitInputState()
  };
  return { host: host as never, events };
}

describe("run_control body tracing", () => {
  it("writes the text on the first event, only the hash when unchanged, the text again when it changes", () => {
    const { host, events } = fakeHost();
    recordRunControlLifecycle(host, "write", "auto-verify", undefined, undefined, {
      text: "check failed in app.py"
    });
    recordRunControlLifecycle(host, "write", "auto-verify", undefined, undefined, {
      text: "check failed in app.py"
    });
    recordRunControlLifecycle(host, "write", "auto-verify", undefined, undefined, {
      text: "all green"
    });
    expect(events[0]?.text).toBe("check failed in app.py");
    expect(events[1]?.text).toBeUndefined();
    expect(events[1]?.textHash).toBe(events[0]?.textHash);
    expect(events[2]?.text).toBe("all green");
  });

  it("caps long bodies", () => {
    const { host, events } = fakeHost();
    recordRunControlLifecycle(host, "set", "k", undefined, undefined, { text: "x".repeat(20_000) });
    expect(String(events[0]?.text).length).toBeLessThanOrEqual(4_001);
  });
});
