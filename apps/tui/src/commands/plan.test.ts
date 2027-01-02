import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { newSession, send } from "../session.js";
import { settle, testHost, testPrompt } from "../test-support/host.js";
import { openPlan, planCommands, waitingPlan } from "./plan.js";

const planOf = (planSteps: object[]) => ({
  id: "p1",
  order: 1,
  role: "assistant",
  text: "1. Read the tides\n2. Write the table",
  createdAt: 0,
  planApproval: true,
  planSteps
});
const steps = [
  { id: "s1", title: "Read the tides" },
  { id: "s2", title: "Write the table" }
];

function opened(planSteps: object[]) {
  const host = testHost({}, { stream: { messages: [planOf(planSteps)], scalars: {} } });
  openPlan(host.app, waitingPlan(host.app)!);
  const labels = () => host.top().options.items.map((item) => item.label);
  const space = (index: number) => {
    const { items, keys } = host.top().options;
    keys![0]!.run(items[index]!, index);
  };
  return { host, labels, space };
}

describe("a plan's steps", () => {
  it("are all taken at first", async () => {
    const { host, labels } = opened(steps);
    expect(labels().slice(2)).toEqual(["[✓] Read the tides", "[✓] Write the table"]);
    await host.pick("Approve and start");
    expect(host.calls).toEqual([["resolvePlanApproval", { messageId: "p1", decision: "approve" }]]);
  });

  it("are left out of the approval once unticked", async () => {
    const { host, labels, space } = opened(steps);
    await host.pick("[✓] Read the tides");
    space(3);
    space(3);
    expect(labels()).toEqual([
      "Approve 1 of 2 steps and start",
      "Request changes…",
      "[ ] Read the tides",
      "[✓] Write the table"
    ]);
    await host.pick("Approve 1 of 2 steps and start");
    expect(host.calls).toEqual([
      ["resolvePlanApproval", { messageId: "p1", decision: "approve", leaveOut: ["s1"] }]
    ]);
  });

  it("cannot all be left out, and space never approves", async () => {
    const { host, space } = opened(steps);
    space(0);
    space(2);
    space(3);
    host.top().options.items[0]!.run!();
    await settle();
    expect(host.calls).toEqual([]);
    expect(host.app.notice).toBe("Every step is left out");
  });

  it("are not offered where the plan lists none", () => {
    const { host, labels } = opened([]);
    expect(labels()).toEqual(["Approve and start", "Request changes…"]);
    expect(host.top().options.keys).toEqual([]);
  });
});

describe("/plan", () => {
  const plan = {
    ...planOf([]),
    text: "## Steps\n\n1. Edit [tides.ts](file:///w/tides.ts)"
  };
  const open = async () => {
    const host = testHost({}, { stream: { messages: [plan], scalars: {} } });
    host.app.prompt = testPrompt(host.app);
    await planCommands[0]!.run(host.app, "");
    return host;
  };

  it("draws the Markdown without the file addresses", async () => {
    const host = await open();
    const text = stripVTControlCharacters(host.top().render(80).join("\n"));
    expect(text).toContain("tides.ts");
    expect(text).not.toContain("file://");
    expect(text).not.toContain("## ");
  });

  it("takes changes of several lines through the prompt", async () => {
    const host = await open();
    await host.pick("Request changes…");
    expect(host.boxes).toEqual([]);
    // The box is gone; the plan stands in the chat above the prompt.
    expect(host.app.draft.editing?.escape).toContain("pgup");
    const session = newSession(host.app);
    await expect(send(session, "  ")).rejects.toThrow("Say what should change");
    await send(session, "First this.\nThen that.");
    await settle();
    expect(host.calls).toEqual([
      [
        "resolvePlanApproval",
        { messageId: "p1", decision: "request_changes", feedback: "First this.\nThen that." }
      ]
    ]);
    expect(host.app.notice).toBe("Changes requested");
  });
});
