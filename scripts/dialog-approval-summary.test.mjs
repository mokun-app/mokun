import { describe, expect, it } from "vitest";
import { answeredDialogs, summarizeDialogs } from "./dialog-approval-summary.mjs";

const at = (seconds) => new Date(Date.UTC(2026, 0, 5, 10, 0, seconds)).toISOString();

function dialog({ call, guard, answer = "allow", askAt, answerAt, tool = "shell_exec" }) {
  const events = [];
  if (guard) {
    events.push({
      type: "policy_decision",
      callId: call,
      layer: "guard",
      decision: "ask",
      guardId: guard,
      recordedAt: at(askAt)
    });
  }
  events.push(
    {
      type: "policy_decision",
      callId: call,
      toolName: tool,
      layer: "permission",
      decision: "await_authorization",
      guardId: "permission_gate",
      recordedAt: at(askAt)
    },
    {
      type: "policy_decision",
      callId: call,
      toolName: tool,
      layer: "permission",
      decision: answer,
      recordedAt: at(answerAt)
    }
  );
  return events;
}

describe("dialog approval summary", () => {
  it("attributes a dialog to the guard that forced it, else to the gate by tool", () => {
    const events = [
      ...dialog({
        call: "c1",
        guard: "untrusted_content_in_high_risk_action",
        askAt: 0,
        answerAt: 3
      }),
      ...dialog({ call: "c2", askAt: 10, answerAt: 12, tool: "browser" }),
      {
        type: "policy_decision",
        callId: "c3",
        layer: "permission",
        decision: "allow",
        recordedAt: at(20)
      }
    ];
    const answered = answeredDialogs(events, "session-a");
    expect(answered.map((row) => row.guard)).toEqual([
      "untrusted_content_in_high_risk_action",
      "permission_gate:browser"
    ]);
    expect(answered[0]).toMatchObject({ allowed: true, waitMs: 3000, source: "session-a" });
  });

  it("flags a guard allowed almost every time and skips auto-resolved answers", () => {
    const dialogs = [];
    for (let i = 0; i < 12; i++) {
      dialogs.push({ source: `s${i % 3}`, guard: "noisy_guard", allowed: true, waitMs: 2000 + i });
    }
    for (let i = 0; i < 12; i++) {
      dialogs.push({ source: "s1", guard: "useful_guard", allowed: i % 2 === 0, waitMs: 9000 });
    }
    dialogs.push({ source: "s9", guard: "noisy_guard", allowed: false, waitMs: 40 });
    const rows = summarizeDialogs(dialogs);
    const noisy = rows.find((row) => row.guard === "noisy_guard");
    const useful = rows.find((row) => row.guard === "useful_guard");
    expect(noisy).toMatchObject({ answered: 12, allowed: 12, sessions: 3, fatigued: true });
    expect(useful).toMatchObject({ answered: 12, allowed: 6, fatigued: false });
  });
});
