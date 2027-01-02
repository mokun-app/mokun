// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { collectSubAgentRuns } from "../../domain/sub-agent-runs.js";
import { AgentsPanel } from "./AgentsPanel.js";

const start = (id: string, order: number, run: Record<string, unknown>) => ({
  id,
  order,
  role: "system",
  text: "",
  createdAt: order,
  subAgentRun: {
    agentType: "explore",
    brief: "Brief",
    steps: [],
    startedAt: 1_000,
    ...run
  }
});

const messages = [
  start("s1", 1, {
    agentId: "a1",
    name: "Latte",
    icon: "latte",
    title: "Trace the login",
    brief: "Trace the login flow end to end and list every file it touches",
    status: "completed",
    endedAt: 604_000,
    report: "Login touches three files.",
    steps: [{ id: "st1", title: "Read auth.ts", phase: "completed", startedAt: 2_000 }],
    usage: { promptTokens: 400_000, completionTokens: 12_000 }
  }),
  start("s2", 2, {
    agentId: "a2",
    name: "Cortado",
    icon: "cortado",
    title: "Map the schema",
    status: "running",
    activity: "Reading schema.sql"
  })
];

function panel(selectedId: string | null, onSelect = vi.fn()) {
  const runs = collectSubAgentRuns(messages, [], 0);
  return {
    onSelect,
    ui: <AgentsPanel mode="light" runs={runs} selectedId={selectedId} onSelect={onSelect} />
  };
}

describe("AgentsPanel", () => {
  it("groups running and done agents and selects one", () => {
    const { ui, onSelect } = panel(null);
    const { container } = render(ui);
    expect(screen.getByText("Running · 1")).toBeTruthy();
    expect(screen.getByText("Done · 1")).toBeTruthy();
    const rows = container.querySelectorAll('[data-role="agent-row"]');
    expect(rows[0]?.textContent).toContain("Cortado");
    expect(rows[0]?.textContent).toContain("Reading schema.sql");
    expect(rows[1]?.textContent).toContain("Latte");
    expect(rows[1]?.textContent).toContain("Done");
    const icons = [...container.querySelectorAll('[data-role="sub-agent-icon"]')];
    expect(icons.map((icon) => icon.getAttribute("width"))).toEqual(["36", "28"]);
    fireEvent.click(rows[1] as Element);
    expect(onSelect).toHaveBeenCalledWith("a1");
  });

  it("drills into one agent with task, report and folded steps behind a back control", () => {
    const { ui, onSelect } = panel("a1");
    const { container } = render(ui);
    expect(screen.getByText("Task")).toBeTruthy();
    expect(container.textContent).toContain("Trace the login flow end to end");
    expect(screen.getByText("Report")).toBeTruthy();
    expect(container.querySelector('[data-role="sub-agent-report"]')?.textContent).toBe(
      "Login touches three files."
    );
    expect(container.textContent).toContain("Explore");
    expect(container.textContent).toContain("1 step");
    expect(container.textContent).toContain("412.0k tokens");
    // Steps start folded.
    expect(screen.queryByRole("list", { name: "Latte steps" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Steps/ }));
    expect(screen.getByRole("list", { name: "Latte steps" }).textContent).toContain("Read auth.ts");
    fireEvent.click(screen.getByRole("button", { name: "All sub-agents" }));
    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it("falls back to the list when the selected agent is gone", () => {
    const { ui } = panel("missing");
    render(ui);
    expect(screen.getByText("Running · 1")).toBeTruthy();
  });

  it("stops a running agent and offers no stop once it is done", async () => {
    const runs = collectSubAgentRuns(messages, [], 0);
    const onStop = vi.fn(async () => true);
    const shown = (selectedId: string) => (
      <AgentsPanel
        mode="light"
        runs={runs}
        selectedId={selectedId}
        onSelect={vi.fn()}
        onStop={onStop}
      />
    );
    const { rerender } = render(shown("a2"));
    fireEvent.click(screen.getByRole("button", { name: "Stop this sub-agent" }));
    expect(onStop).toHaveBeenCalledWith("a2");
    rerender(shown("a1"));
    expect(screen.queryByRole("button", { name: "Stop this sub-agent" })).toBeNull();
  });
});
