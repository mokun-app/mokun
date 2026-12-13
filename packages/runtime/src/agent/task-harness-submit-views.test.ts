import { describe, expect, it } from "vitest";

import {
  actClassRunGoal,
  answerIsDeliverable,
  foldRunGoal,
  resolveOpenRunGoal,
  resolveResearchOnly
} from "./task-harness-submit-views.js";

describe("task-harness submit views", () => {
  it("is research-only exactly when an ask is answered from the web", () => {
    expect(resolveResearchOnly("research", "ask")).toBe(true);
    expect(resolveResearchOnly("none", "ask")).toBe(false);
    expect(resolveResearchOnly("collection", "ask")).toBe(false);
    expect(resolveResearchOnly("research", "bounded_act")).toBe(false);
  });

  it("records who decided the run goal: only the overlay's non-hit is a default", () => {
    expect(foldRunGoal("until_done", "investigate")).toEqual({
      runGoal: "change",
      runGoalSource: "act_class"
    });
    expect(foldRunGoal("ask", "change")).toEqual({
      runGoal: "investigate",
      runGoalSource: "act_class"
    });
    expect(foldRunGoal("bounded_act", "investigate")).toEqual({
      runGoal: "investigate",
      runGoalSource: "overlay"
    });
    expect(foldRunGoal("bug_report", "change")).toEqual({
      runGoal: "change",
      runGoalSource: "default"
    });
  });

  it("commits commitment classes to a change goal without embedding", () => {
    expect(actClassRunGoal("until_done")).toBe("change");
    expect(actClassRunGoal("greenfield_build")).toBe("change");
  });
});

describe("resolveSubmitWebIntent (snapshot web view)", () => {
  it("reads a web address structurally and nothing else without the overlay", async () => {
    const { resolveSubmitWebIntent } = await import("./task-harness-submit-views.js");
    await expect(
      resolveSubmitWebIntent("was steht auf https://nextjs.org/blog/next-15 ?")
    ).resolves.toBe("research");
    await expect(resolveSubmitWebIntent("最新のNext.jsの変更点を調べて")).resolves.toBe("none");
    await expect(resolveSubmitWebIntent("fix the failing test in src/app.ts")).resolves.toBe(
      "none"
    );
  });

  it("answers ask runs with investigate and leaves open classes to the overlay", async () => {
    expect(actClassRunGoal("ask")).toBe("investigate");
    expect(actClassRunGoal("bounded_act")).toBeUndefined();
    expect(actClassRunGoal("bug_report")).toBeUndefined();
    await expect(resolveOpenRunGoal("Explique-moi le routeur")).resolves.toBe("change");
  });

  it("takes the answer as the deliverable for a chat submit without a deliverable family", () => {
    const research = { researchOnly: true };
    const plain = { researchOnly: false };
    const deck = { researchOnly: false, deliverableFamily: "whiteboard" as const };
    expect(answerIsDeliverable(research, "code")).toBe(true);
    expect(answerIsDeliverable(plain, "chat")).toBe(true);
    expect(answerIsDeliverable(plain, "code")).toBe(false);
    expect(answerIsDeliverable(deck, "chat")).toBe(false);
  });
});
