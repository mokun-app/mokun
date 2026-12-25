import { describe, expect, it } from "vitest";
import { listOpenTodos } from "./todo-completion-gate.js";
import { formatOpenWorkAcceptedNote } from "./done-arbitration.js";
import { isHarnessStopText } from "../display-catalog/harness-stop.js";
import { formatQaGateFailureStop } from "./qa-gate.js";

describe("listOpenTodos", () => {
  it("returns pending and in-progress work-kind todos", () => {
    const open = listOpenTodos(
      [
        { id: "1", status: "completed", content: "Scaffold arena" },
        { id: "2", status: "in_progress", content: "Add plasma weapon" },
        { id: "3", status: "pending", content: "Add health pickups" },
        {
          id: "4",
          status: "pending",
          content: "Run workspace_verify_project",
          kind: "verify_project"
        },
        { id: "5", status: "cancelled", content: "Old approach" }
      ],
      "work"
    );
    expect(open.map((t) => t.content)).toEqual(["Add plasma weapon", "Add health pickups"]);
  });

  it("treats verify-worded work-kind items as open work (wording irrelevant)", () => {
    const open = listOpenTodos(
      [{ id: "1", status: "pending", content: "Run verification", kind: "work" }],
      "work"
    );
    expect(open.map((t) => t.content)).toEqual(["Run verification"]);
  });

  it("lists open verify-kind todos for structural yield", () => {
    const open = listOpenTodos(
      [
        { id: "1", status: "in_progress", content: "Python verify", kind: "verify_project" },
        { id: "2", status: "completed", content: "Done", kind: "verify_project" },
        { id: "3", status: "pending", content: "Ship feature", kind: "work" }
      ],
      "verify"
    );
    expect(open.map((t) => t.content)).toEqual(["Python verify"]);
  });
});

describe("harness stops append to the answer (D5) and the open-work note (D1)", () => {
  const answer = "Built the arena, wired the HUD, and documented the controls.";

  it("still detects a QA stop when it follows the model's answer", () => {
    const combined = `${answer}\n\n---\n\n${formatQaGateFailureStop("behavioral_verify: FAIL")}`;
    expect(isHarnessStopText(combined)).toBe(true);
    expect(combined).toContain(answer);
  });

  it("the steer-accept note is NOT a hard stop — the turn completed normally", () => {
    const note = formatOpenWorkAcceptedNote([{ status: "pending", content: "Add health pickups" }]);
    expect(note).toContain("Add health pickups");
    expect(note).toContain("Still open after this answer");
    expect(isHarnessStopText(note)).toBe(false);
    expect(isHarnessStopText(`${answer}\n\n---\n\n${note}`)).toBe(false);
  });
});
