// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { collectSubAgentRuns } from "../../domain/sub-agent-runs.js";
import { SUB_AGENT_CUP_BADGE_MS, SUB_AGENT_CUP_FADE_MS } from "../../domain/sub-agent-cups.js";
import { SubAgentCups } from "./SubAgentCups.js";
import { SubAgentInspectorProvider } from "./sub-agent-inspector.js";

const note = (agentId: string, name: string, order: number, status: string) => ({
  id: `s-${agentId}`,
  order,
  role: "system",
  text: "",
  createdAt: order,
  subAgentRun: {
    agentId,
    name,
    icon: "latte",
    agentType: "explore",
    title: "Look",
    brief: "Look",
    status,
    startedAt: order,
    activity: status === "running" ? "Reading auth.ts" : undefined,
    steps: [{ id: "x", title: "Read", phase: "completed", startedAt: order }]
  }
});

const runsOf = (...statuses: Array<[string, string, string]>) =>
  collectSubAgentRuns(
    statuses.map(([id, name, status], index) => note(id, name, index + 1, status)),
    [],
    0
  );

describe("SubAgentCups", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("draws a cup per running agent with a tooltip and opens the agent on click", () => {
    const open = vi.fn();
    render(
      <SubAgentInspectorProvider shown open={open} stop={vi.fn()}>
        <SubAgentCups mode="light" runs={runsOf(["a1", "Latte", "running"])} />
      </SubAgentInspectorProvider>
    );
    const cup = screen.getByRole("button", { name: "Latte · Reading auth.ts · 1 step" });
    expect(cup.getAttribute("title")).toBe("Latte · Reading auth.ts · 1 step");
    fireEvent.click(cup);
    expect(open).toHaveBeenCalledWith("a1");
  });

  it("shows three cups plus a count for the rest", () => {
    const { container } = render(
      <SubAgentCups
        mode="light"
        runs={runsOf(
          ["a1", "A", "running"],
          ["a2", "B", "running"],
          ["a3", "C", "running"],
          ["a4", "D", "running"]
        )}
      />
    );
    expect(container.querySelectorAll(".cx-pet-cup")).toHaveLength(3);
    expect(screen.getByText("+1")).toBeTruthy();
  });

  it("badges a cup that finishes, fades it, then removes it", () => {
    const { container, rerender } = render(
      <SubAgentCups mode="light" runs={runsOf(["a1", "Latte", "running"])} />
    );
    rerender(<SubAgentCups mode="light" runs={runsOf(["a1", "Latte", "completed"])} />);
    expect(container.querySelector('[data-outcome="completed"]')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(SUB_AGENT_CUP_BADGE_MS + 50);
    });
    expect(container.querySelector(".cx-pet-cup")?.getAttribute("data-phase")).toBe("fading");
    act(() => {
      vi.advanceTimersByTime(SUB_AGENT_CUP_FADE_MS + 50);
    });
    expect(container.querySelector(".cx-pet-cup")).toBeNull();
  });

  it("marks a failed run with the failure badge", () => {
    const { container, rerender } = render(
      <SubAgentCups mode="light" runs={runsOf(["a1", "Latte", "running"])} />
    );
    rerender(<SubAgentCups mode="light" runs={runsOf(["a1", "Latte", "failed"])} />);
    expect(container.querySelector('[data-outcome="failed"]')?.textContent).toBe("!");
  });

  it("draws nothing when no agent ever ran here", () => {
    const { container } = render(
      <SubAgentCups mode="light" runs={runsOf(["a1", "Latte", "completed"])} />
    );
    expect(container.querySelector(".cx-pet-cups")).toBeNull();
  });
});
