import { describe, expect, it } from "vitest";
import {
  fingerprintOpenWork,
  decodeOpenWorkNote,
  formatOpenWorkAcceptedNote,
  decideOpenWorkYield,
  shouldAcceptOpenWorkBySteer,
  steersAuthorizeTerminalDone,
  unverifiedOpenWorkItem
} from "./done-arbitration.js";
import { renderOpenWorkNote, unverifiedCheckOf } from "./presentation/open-work-note.js";
import { isHarnessStopText } from "../display-catalog/harness-stop.js";
import { formatQaGateFailureStop } from "./qa-gate.js";
import {
  buildExploreRecoveryMode,
  buildOpenWorkRecoveryMode
} from "./policy/recovery/recovery-mode.js";
import { buildVerifyThrashRecoveryMode } from "./behavioral-bug-policy.js";

describe("done-arbitration open-work exhaustion", () => {
  it("fingerprints open work by todo contents", () => {
    const a = fingerprintOpenWork(["Start server", "Fix login"]);
    const b = fingerprintOpenWork(["Start server", "Fix login"]);
    const c = fingerprintOpenWork(["Start server"]);
    expect(a.key).toBe(b.key);
    expect(a.key).not.toBe(c.key);
  });

  it("authorizes terminal Done when steer already allows final answer", () => {
    expect(steersAuthorizeTerminalDone(buildExploreRecoveryMode(5))).toBe(true);
    expect(steersAuthorizeTerminalDone(buildOpenWorkRecoveryMode(["x"]))).toBe(false);
    expect(steersAuthorizeTerminalDone(null)).toBe(false);
  });

  it("until_done + unsatisfied open work retries instead of accepting by steer", () => {
    const thrash = buildVerifyThrashRecoveryMode({ ladderSatisfied: true });
    expect(thrash.requiredNextAction).toBe("finish_with_done");
    expect(shouldAcceptOpenWorkBySteer({ actClass: "until_done", mode: thrash })).toBe(false);
    expect(
      decideOpenWorkYield({
        actClass: "until_done",
        mode: thrash,
        recoveryAllowed: true
      })
    ).toBe("retry_turn");
    expect(
      decideOpenWorkYield({
        actClass: "bounded_act",
        mode: buildExploreRecoveryMode(5),
        recoveryAllowed: true
      })
    ).toBe("retry_turn");
    expect(
      decideOpenWorkYield({
        actClass: "ask",
        mode: buildExploreRecoveryMode(5),
        recoveryAllowed: true
      })
    ).toBe("accept_steer");
    expect(
      decideOpenWorkYield({
        actClass: "until_done",
        mode: thrash,
        recoveryAllowed: false
      })
    ).toBe("accept_budget_spent");
  });

  it("the residual open-work note is delivered with the answer, not a harness stop", () => {
    const note = formatOpenWorkAcceptedNote([
      { status: "pending", content: "Start the development server" }
    ]);
    expect(note).toContain("Still open after this answer");
    expect(note).toContain("- [pending] Start the development server");
    expect(isHarnessStopText(note)).toBe(false);
    expect(isHarnessStopText(formatQaGateFailureStop("x"))).toBe(true);
    expect(isHarnessStopText("Done.")).toBe(false);
  });

  it("spells a status as words, never as its enum name", () => {
    const note = formatOpenWorkAcceptedNote([{ status: "in_progress", content: "Draft" }]);
    expect(note).toContain("- [in progress] Draft");
    expect(note).not.toContain("in_progress");
  });

  it("reads its own still-open note back, the rest counted", () => {
    const openWork = Array.from({ length: 13 }, (_, index) => ({
      status: index === 0 ? "in_progress" : "pending",
      content: `Step ${index + 1}`
    }));
    const note = formatOpenWorkAcceptedNote(openWork);
    const decoded = decodeOpenWorkNote(`Answer.\n\n---\n\n${note}`);
    expect(decoded?.items).toHaveLength(12);
    expect(decoded?.items[0]).toEqual({ status: "in_progress", content: "Step 1" });
    expect(decoded?.more).toBe(1);
    expect(decoded && renderOpenWorkNote(decoded)).toBe(note);
    expect(decodeOpenWorkNote("Answer without a note.")).toBeUndefined();
  });

  it("names the check of an unverified item and keeps the note's base text stable", () => {
    const item = unverifiedOpenWorkItem("lint", "eslint is not installed: run the install");
    expect(unverifiedCheckOf(item)).toBe("lint");
    expect(unverifiedCheckOf({ status: "pending", content: "lint: x" })).toBeUndefined();
    expect(unverifiedOpenWorkItem("lint", "").content).toBe("lint: no reason recorded");
    expect(formatOpenWorkAcceptedNote([item])).toBe(
      "**Still open after this answer:**\n- [unverified] lint: eslint is not installed: run the install"
    );
  });
});
