// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ChatStepView, TurnGroupRunView } from "../../domain/presentation.js";
import { RunRailRow } from "./RunRailRow.js";
import { projectRail } from "./rail-rows.js";
import { railRowViews } from "./rail-row-view.js";
import { opensByItself } from "./turn-group-expansion.js";

function tool(id: string, overrides: Partial<ChatStepView> = {}): ChatStepView {
  return {
    id,
    kind: "tool",
    phase: "completed",
    title: "Edited board",
    summary: "",
    icon: "write",
    startedAt: 0,
    completedAt: 3_000,
    ...overrides
  };
}

const steps: ChatStepView[] = [
  tool("e1", { phase: "failed" }),
  tool("e2"),
  tool("s1", { title: "Searched the project", icon: "search" }),
  tool("c1", { title: "Tried it in the browser", icon: "browser" }),
  tool("e3")
];

const run: TurnGroupRunView = {
  id: "run_e1",
  stepIds: ["e1", "e2", "s1", "c1", "e3"],
  targetPath: "boards/plan.html",
  targetLabel: "plan.html",
  title: "Edited board",
  rounds: [
    {
      stepIds: ["e1", "e2", "s1", "c1"],
      edits: 2,
      lookups: 1,
      checks: 1,
      retries: 1,
      thoughts: 1,
      checked: true,
      checkMs: 3_000
    },
    { stepIds: ["e3"], edits: 1, lookups: 0, checks: 0, retries: 0, thoughts: 0, checked: false }
  ]
};

function view() {
  const projection = projectRail(steps, false, { recoveredStepIds: ["e1"], runs: [run] });
  return railRowViews(projection, steps, [run])[0]!;
}

describe("RunRailRow", () => {
  it("is one row with the file and the edit count", () => {
    render(<RunRailRow mode="light" chatFontSize={14} view={view()} />);
    expect(screen.getByText("plan.html")).toBeDefined();
    expect(screen.getByText("3 edits")).toBeDefined();
    expect(screen.queryByText("Round 1")).toBeNull();
  });

  it("opens to one line per round, a check only where one ran, and a quiet retry", () => {
    const { container } = render(<RunRailRow mode="light" chatFontSize={14} view={view()} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const rounds = container.querySelectorAll('[data-role="run-round"]');
    expect(rounds).toHaveLength(2);
    expect(rounds[0]?.textContent).toContain("2 edits · 1 search");
    expect(rounds[0]?.textContent).toContain("Checked in browser");
    expect(rounds[0]?.textContent).toContain("1 retry");
    expect(rounds[1]?.textContent).toContain("1 edit");
    expect(rounds[1]?.textContent).not.toContain("Checked");
    expect(rounds[1]?.querySelector('[data-role="retry-line"]')).toBeNull();
  });
});

describe("rows with a retried failure", () => {
  it("opens a settled group with an unretried failure by itself, never a live one", () => {
    expect(opensByItself([{ failed: true }], false)).toBe(true);
    expect(opensByItself([{ failed: true }], true)).toBe(false);
    expect(opensByItself([{ failed: false }], false)).toBe(false);
  });

  it("hands the failed step to the next row as a retry", () => {
    const rows = railRowViews(
      projectRail(
        [tool("f1", { phase: "failed", title: "Read" }), tool("r1", { title: "Read" })],
        false,
        {
          recoveredStepIds: ["f1"]
        }
      ),
      [tool("f1", { phase: "failed", title: "Read" }), tool("r1", { title: "Read" })]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.retrySteps.map((step) => step.id)).toEqual(["f1"]);
  });
});
