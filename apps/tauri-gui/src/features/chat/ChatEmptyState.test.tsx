// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  COMPOSER_CENTRE_RATIO,
  stageHeadHeight,
  EmptyConversationHead,
  EmptyConversationStarters,
  starterPills
} from "./ChatEmptyState.js";

afterEach(cleanup);

function starters(props: { surface: "chat" | "code"; incognito?: boolean }) {
  const onFill = vi.fn();
  const onAttach = vi.fn();
  render(
    <EmptyConversationStarters
      mode="light"
      {...props}
      onFillComposer={onFill}
      onAttach={onAttach}
    />
  );
  return { onFill, onAttach };
}

describe("EmptyConversationHead", () => {
  it("greets with one heading", () => {
    render(<EmptyConversationHead mode="light" surface="chat" />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading").textContent?.length).toBeGreaterThan(0);
  });

  it("centres the greeting's column on the composer's axis in a wide window", () => {
    render(<EmptyConversationHead mode="light" surface="code" />);
    const heading = screen.getByRole("heading");
    // A margin shorthand after the column style once reset these, so a wide
    // window put the greeting at the column's left edge.
    expect(heading.style.marginLeft).toBe("auto");
    expect(heading.style.marginRight).toBe("auto");
  });

  it("names incognito instead of greeting, in the chat only", () => {
    const { unmount } = render(<EmptyConversationHead mode="light" surface="chat" incognito />);
    expect(screen.getByRole("heading").textContent).toBe("Incognito. Nothing sticks.");
    unmount();
    render(<EmptyConversationHead mode="light" surface="code" incognito />);
    expect(screen.getByRole("heading").textContent).not.toBe("Incognito. Nothing sticks.");
  });
});

describe("stageHeadHeight", () => {
  it("puts the composer's centre at the ratio of the stage at any height", () => {
    for (const [stage, composer, above] of [
      [1000, 140, 0],
      [650, 140, 0],
      [900, 220, 36]
    ] as const) {
      const head = stageHeadHeight({ stage, composer, above });
      expect(above + head + composer / 2).toBeCloseTo(COMPOSER_CENTRE_RATIO * stage, 6);
    }
  });

  it("never goes negative on a stage too short for the ratio", () => {
    expect(stageHeadHeight({ stage: 200, composer: 300, above: 0 })).toBe(0);
  });
});

describe("EmptyConversationStarters", () => {
  it("offers Think, Read and Make in the chat: two fill the composer, one attaches", () => {
    const { onFill, onAttach } = starters({ surface: "chat" });
    expect(starterPills("chat").map((pill) => pill.label)).toEqual([
      "Think it through",
      "Read a file…",
      "Make a page"
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Make a page" }));
    expect(onFill).toHaveBeenCalledWith("Draft a small file — HTML, prose, a clean table.");
    fireEvent.click(screen.getByRole("button", { name: "Read a file…" }));
    expect(onAttach).toHaveBeenCalledTimes(1);
    expect(onFill).toHaveBeenCalledTimes(1);
  });

  it("offers three code starters that fill the composer", () => {
    const { onFill } = starters({ surface: "code" });
    fireEvent.click(screen.getByRole("button", { name: "Fix a bug" }));
    expect(onFill).toHaveBeenCalledWith("Explain this bug and patch it.");
    expect(screen.getByRole("button", { name: "Review" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Ship an idea" })).toBeDefined();
  });

  it("shows the incognito facts as labels that never act", () => {
    const { onFill, onAttach } = starters({ surface: "chat", incognito: true });
    expect(screen.queryAllByRole("button")).toEqual([]);
    for (const label of ["Not saved", "Not remembered", "Gone after"]) {
      fireEvent.click(screen.getByText(label));
    }
    expect(onFill).not.toHaveBeenCalled();
    expect(onAttach).not.toHaveBeenCalled();
  });

  it("ignores incognito on the code surface", () => {
    starters({ surface: "code", incognito: true });
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("does not repeat a pill's label in its tooltip", () => {
    for (const pill of [...starterPills("chat"), ...starterPills("code")]) {
      if (pill.prompt !== undefined) expect(pill.prompt).not.toBe(pill.label);
    }
  });
});
