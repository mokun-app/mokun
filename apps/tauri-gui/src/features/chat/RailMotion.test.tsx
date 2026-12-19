// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { withGroups } from "../../test/fixtures/turn-groups.js";
import { CrossFade } from "./CrossFade.js";
import { Reveal } from "./Reveal.js";
import { TurnSteps } from "./TurnSteps.js";
import { turnGroupExpansion } from "./turn-group-expansion.js";

afterEach(() => turnGroupExpansion.clear());

const tool = (id: string, title: string): Record<string, unknown> => ({
  id,
  kind: "tool",
  phase: "completed",
  title,
  summary: `${id}.txt`,
  icon: "read",
  toolName: "workspace_read"
});

describe("Reveal", () => {
  it("is drawn at once when open on mount and leaves the DOM after it closes", async () => {
    const { rerender } = render(
      <Reveal open={true}>
        <p>body</p>
      </Reveal>
    );
    expect(screen.getByText("body").closest(".cx-reveal")?.getAttribute("data-open")).toBe("true");
    rerender(
      <Reveal open={false}>
        <p>body</p>
      </Reveal>
    );
    expect(screen.getByText("body").closest("[inert]")).not.toBeNull();
    await waitFor(() => expect(screen.queryByText("body")).toBeNull());
  });
});

describe("CrossFade", () => {
  it("animates only when its id changes, not when the content updates in place", () => {
    const { container, rerender } = render(<CrossFade id="clock">5s</CrossFade>);
    expect(container.querySelector(".cx-xfade-in")).toBeNull();
    rerender(<CrossFade id="clock">6s</CrossFade>);
    expect(container.querySelector(".cx-xfade-in")).toBeNull();
    rerender(<CrossFade id="time">Worked 6s</CrossFade>);
    expect(container.querySelector(".cx-xfade-in")?.textContent).toBe("Worked 6s");
    expect(container.querySelector(".cx-xfade-out")?.textContent).toBe("6s");
  });
});

describe("rail beat entrance", () => {
  const thought = (id: string): Record<string, unknown> => ({
    id,
    kind: "thinking",
    phase: "completed",
    title: "Thought",
    summary: "…",
    icon: "memory",
    reasoning: `reasoning ${id}`
  });
  const turn = (count: number): unknown =>
    withGroups({
      turnId: "live",
      startedAt: 1,
      steps: Array.from({ length: count }, (_, index) => [
        thought(`th${index}`),
        tool(`s${index}`, ["Read", "Grep", "List"][index % 3] ?? "Read")
      ]).flat()
    });

  it("fades in a beat appended to the open live group, and no beat of the first draw", () => {
    const { container, rerender } = render(<TurnSteps mode="light" live={true} turn={turn(2)} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(container.querySelectorAll("li.cx-row-in")).toHaveLength(0);
    act(() => {
      rerender(<TurnSteps mode="light" live={true} turn={turn(3)} />);
    });
    expect(container.querySelectorAll("li.cx-row-in")).toHaveLength(1);
  });
});
