// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { withGroups } from "../../test/fixtures/turn-groups.js";
import { TurnSteps } from "./TurnSteps.js";
import { turnGroupExpansion } from "./turn-group-expansion.js";

afterEach(() => {
  cleanup();
  turnGroupExpansion.clear();
});

const card = {
  stepIds: ["b1", "b2"],
  phase: "completed",
  count: 2,
  host: "localhost:3000",
  title: "Browser · localhost:3000 · 2 steps",
  steps: [
    { stepId: "b1", label: "Opens /todos", phase: "completed" },
    { stepId: "b2", label: "Clicks Add", phase: "completed" }
  ],
  show: { url: "http://localhost:3000/todos", tabId: "t1" }
};

const tool = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  kind: "tool",
  phase: "completed",
  title: "Browser",
  summary: "",
  toolName: "browser",
  ...extra
});

const browserTurn = (): unknown =>
  withGroups(
    {
      turnId: "tb",
      startedAt: 1,
      steps: [
        tool("a1", { toolName: "shell_exec", title: "Run tests" }),
        tool("b1", { browser: { card } }),
        tool("b2", { browser: { foldedInto: "b1" } })
      ]
    },
    { chips: [{ phrase: { key: "explore.commands" }, text: "2 steps" }] }
  );

describe("folded browser card", () => {
  it("keeps the last card under the folded header and shows it once when expanded", () => {
    const { container } = render(<TurnSteps mode="light" turn={browserTurn()} live={false} />);
    const cards = (): number => container.querySelectorAll('[data-kind="browser-card"]').length;
    expect(cards()).toBe(1);
    expect(container.querySelector('[data-role="turn-folded-card"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /2 steps/ }));
    expect(cards()).toBe(1);
    expect(container.querySelector('[data-role="turn-folded-card"]')).toBeNull();
  });

  it("leaves a live group alone", () => {
    const { container } = render(<TurnSteps mode="light" turn={browserTurn()} live />);
    expect(container.querySelector('[data-role="turn-folded-card"]')).toBeNull();
  });
});

describe("live thinking row", () => {
  const thinking = withGroups({
    turnId: "tt",
    startedAt: 1,
    steps: [
      {
        id: "th1",
        kind: "thinking",
        phase: "running",
        title: "Thinking",
        summary: "",
        icon: "memory"
      }
    ]
  });

  it("streams the live reasoning in a window and opens it in full on a click", () => {
    const { container } = render(
      <TurnSteps mode="light" turn={thinking} live streamingReasoning="weighing the options" />
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const beat = (): Element | null => container.querySelector('[data-role="beat-thought"]');
    expect(beat()?.getAttribute("data-mode")).toBe("window");
    expect(beat()?.textContent).toBe("weighing the options");
    const toggle = (): HTMLElement =>
      container.querySelector('[data-role="beat-thought"] [role="button"]') as HTMLElement;
    fireEvent.click(toggle());
    expect(beat()?.getAttribute("data-mode")).toBe("full");
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(beat()?.getAttribute("data-mode")).toBe("window");
  });

  it("keeps the ended thought's text and eases it from the window to the tail", () => {
    const { container, rerender } = render(
      <TurnSteps mode="light" turn={thinking} live streamingReasoning="weighing the options" />
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const done = withGroups({
      turnId: "tt",
      startedAt: 1,
      steps: [{ ...thinking.steps[0]!, phase: "completed", reasoning: "weighing the options" }]
    });
    const frame = container.querySelector('[data-role="thinking-body"]');
    rerender(<TurnSteps mode="light" turn={done} live={false} streamingReasoning={null} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const tail = container.querySelector('[data-role="thinking-body"]');
    // The same element: only its line budget changes, and the height eases.
    expect(tail).toBe(frame);
    expect(tail?.getAttribute("data-lines")).toBe("2");
    expect(tail?.textContent).toBe("weighing the options");
  });
});
