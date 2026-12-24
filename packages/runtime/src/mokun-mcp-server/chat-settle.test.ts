import { describe, expect, it } from "vitest";

import type { SessionActivity } from "../agent/session/session-activity.js";
import { judgeTurn, replyForSubmit, waitForTurn, type TurnProbe } from "./chat-settle.js";

const T0 = 1_000_000;
const idle: SessionActivity = {
  status: "idle",
  generating: false,
  phase: "idle",
  pendingPermission: false,
  pendingUserInput: false
};
const running: SessionActivity = { ...idle, generating: true, phase: "working" };
const mark = { text: "summarize the plan", submittedAt: T0 };

const earlier = [
  { role: "user", text: "summarize the plan", createdAt: T0 - 60_000 },
  { role: "assistant", text: "old summary", createdAt: T0 - 59_000 }
];

describe("judgeTurn — the settle rule", () => {
  it("idle before the turn started is pending, not settled (the old reply does not count)", () => {
    expect(judgeTurn({ activity: idle, messages: earlier }, mark)).toEqual({ kind: "pending" });
    // Not live at all (no activity row) is the same: no new reply yet.
    expect(judgeTurn({ activity: undefined, messages: earlier }, mark)).toEqual({
      kind: "pending"
    });
  });

  it("running is never settled, even with reply text streaming", () => {
    const messages = [
      ...earlier,
      { role: "user", text: "summarize the plan", createdAt: T0 + 5 },
      { role: "assistant", text: "partial", createdAt: T0 + 50 }
    ];
    expect(judgeTurn({ activity: running, messages }, mark)).toEqual({ kind: "running" });
  });

  it("settles on the last assistant text after OUR user row once idle", () => {
    const messages = [
      ...earlier,
      { role: "user", text: "summarize the plan", createdAt: T0 + 5 },
      { role: "assistant", text: "let me look", createdAt: T0 + 50 },
      { role: "tool", text: "read plan.md", createdAt: T0 + 60 },
      { role: "assistant", text: "new summary", createdAt: T0 + 90 }
    ];
    expect(judgeTurn({ activity: idle, messages }, mark)).toEqual({
      kind: "settled",
      reply: "new summary"
    });
  });

  it("a queued message is pending while the earlier turn's reply lands", () => {
    // Our text is still in the composer queue: a reply to the RUNNING turn
    // (created after our submit) must not be taken for ours.
    const messages = [
      { role: "user", text: "first task", createdAt: T0 - 1_000 },
      { role: "assistant", text: "first done", createdAt: T0 + 400 }
    ];
    const probe: TurnProbe = { activity: idle, messages };
    // Between the two turns the chat looks idle and our row is not there yet.
    expect(judgeTurn(probe, { ...mark, queued: true })).toEqual({ kind: "pending" });
    // Unqueued fallback (row text rewritten by the runtime): replies after the submit count.
    expect(replyForSubmit(messages, mark)).toBe("first done");
    // With our row present, the earlier turn's reply is ignored.
    const withOwnRow = [
      ...messages,
      { role: "user", text: "summarize the plan", createdAt: T0 + 500 }
    ];
    expect(judgeTurn({ ...probe, messages: withOwnRow }, mark)).toEqual({ kind: "pending" });
  });

  it("stops at the next user turn (a later submit's reply is not ours)", () => {
    const messages = [
      { role: "user", text: "summarize the plan", createdAt: T0 + 5 },
      { role: "user", text: "something else", createdAt: T0 + 6 },
      { role: "assistant", text: "reply to something else", createdAt: T0 + 90 }
    ];
    expect(replyForSubmit(messages, mark)).toBeUndefined();
  });

  it("control-audience rows never count as a reply", () => {
    const messages = [
      { role: "user", text: "summarize the plan", createdAt: T0 + 5 },
      { role: "assistant", text: "[harness note]", audience: "control", createdAt: T0 + 9 }
    ];
    expect(judgeTurn({ activity: idle, messages }, mark)).toEqual({ kind: "pending" });
  });

  it("asks waiting on the user and failed runs are reported", () => {
    expect(
      judgeTurn({ activity: { ...running, pendingPermission: true }, messages: [] }, mark)
    ).toEqual({ kind: "waiting_for_user", on: "permission" });
    const failed: SessionActivity = { ...idle, phase: "failed", error: "provider down" };
    const own = [{ role: "user", text: "summarize the plan", createdAt: T0 + 5 }];
    expect(judgeTurn({ activity: failed, messages: own }, mark)).toEqual({
      kind: "failed",
      error: "provider down"
    });
    // A failure from before our submit (no own row yet) is not ours.
    expect(judgeTurn({ activity: failed, messages: earlier }, mark)).toEqual({ kind: "pending" });
  });
});

describe("waitForTurn", () => {
  function clock() {
    let now = T0;
    return { now: () => now, sleep: async (ms: number) => void (now += ms) };
  }

  it("polls through 'idle before start' and 'running' until the reply settles", async () => {
    const probes: TurnProbe[] = [
      { activity: idle, messages: earlier },
      {
        activity: running,
        messages: [...earlier, { role: "user", text: mark.text, createdAt: T0 + 5 }]
      },
      {
        activity: undefined,
        messages: [
          ...earlier,
          { role: "user", text: mark.text, createdAt: T0 + 5 },
          { role: "assistant", text: "done", createdAt: T0 + 1500 }
        ]
      }
    ];
    const c = clock();
    const result = await waitForTurn(async () => probes.shift()!, mark, {
      timeoutMs: 10_000,
      intervalMs: 500,
      ...c
    });
    expect(result.verdict).toEqual({ kind: "settled", reply: "done" });
    expect(result.polls).toBe(3);
  });

  it("returns the last verdict at the deadline", async () => {
    const c = clock();
    const result = await waitForTurn(async () => ({ activity: running, messages: [] }), mark, {
      timeoutMs: 2_000,
      intervalMs: 500,
      ...c
    });
    expect(result.verdict).toEqual({ kind: "running" });
    expect(result.waitedMs).toBe(2_000);
  });
});
