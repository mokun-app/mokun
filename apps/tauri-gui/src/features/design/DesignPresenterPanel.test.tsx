// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesignPresenterPanel } from "./DesignPresenterPanel.js";
import { DesignPresentBar } from "./DesignPresentBar.js";

const SRC = `mokun-design://localhost/${"e".repeat(32)}/artifacts/deck/index.html?r=2`;
const slides = [
  {
    index: 0,
    title: "Welcome",
    notes: "Say hello.\nIntroduce the team.",
    id: "",
    hash: "",
    selector: ""
  },
  { index: 1, title: "Roadmap", notes: "", id: "", hash: "", selector: "" }
];

afterEach(() => vi.useRealTimers());

describe("DesignPresenterPanel", () => {
  it("shows the position, the shown slide's title and notes, and a preview of the next slide", () => {
    const view = render(
      <DesignPresenterPanel
        mode="light"
        src={SRC}
        deck={{ index: 0, total: 3 }}
        slides={slides}
        onGo={vi.fn()}
      />
    );
    expect(screen.getByRole("status").textContent).toBe("Slide 1 of 3");
    expect(screen.getByText("Welcome")).toBeTruthy();
    expect(view.container.textContent).toContain("Say hello.");
    const next = view.container.querySelector("iframe")!;
    expect(next.getAttribute("src")).toBe(`${SRC}#2`);
    expect(next.getAttribute("sandbox")).toBe("allow-scripts allow-modals allow-forms");
    expect(next.style.pointerEvents).toBe("none");
  });

  it("moves the next-slide frame by its address hash alone, and loads it again with the page", () => {
    const view = render(
      <DesignPresenterPanel
        mode="light"
        src={SRC}
        deck={{ index: 0, total: 4 }}
        slides={slides}
        onGo={vi.fn()}
      />
    );
    const first = view.container.querySelector("iframe");
    view.rerender(
      <DesignPresenterPanel
        mode="light"
        src={SRC}
        deck={{ index: 1, total: 4 }}
        slides={slides}
        onGo={vi.fn()}
      />
    );
    const moved = view.container.querySelector("iframe");
    expect(moved).toBe(first);
    expect(moved?.getAttribute("src")).toBe(`${SRC}#3`);
    view.rerender(
      <DesignPresenterPanel
        mode="light"
        src={SRC.replace("r=2", "r=3")}
        deck={{ index: 1, total: 4 }}
        slides={slides}
        onGo={vi.fn()}
      />
    );
    expect(view.container.querySelector("iframe")).not.toBe(first);
  });

  it("says so on the last slide and when a slide has no notes", () => {
    const view = render(
      <DesignPresenterPanel
        mode="light"
        src={SRC}
        deck={{ index: 1, total: 2 }}
        slides={slides}
        onGo={vi.fn()}
      />
    );
    expect(view.container.querySelector("iframe")).toBeNull();
    expect(screen.getByText("Last slide")).toBeTruthy();
    expect(screen.getByText("No notes for this slide.")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Next slide (→)" }) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it("steps through the deck with its buttons", () => {
    const onGo = vi.fn();
    render(
      <DesignPresenterPanel
        mode="light"
        src={SRC}
        deck={{ index: 1, total: 3 }}
        slides={slides}
        onGo={onGo}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Previous slide (←)" }));
    fireEvent.click(screen.getByRole("button", { name: "Next slide (→)" }));
    expect(onGo.mock.calls).toEqual([[-1], [1]]);
  });

  it("counts the time since the presentation started and starts over on Reset", () => {
    vi.useFakeTimers();
    render(
      <DesignPresenterPanel
        mode="light"
        src={SRC}
        deck={{ index: 0, total: 2 }}
        slides={[]}
        onGo={vi.fn()}
      />
    );
    expect(screen.getByRole("timer").textContent).toBe("0:00");
    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    expect(screen.getByRole("timer").textContent).toBe("1:05");
    fireEvent.click(screen.getByRole("button", { name: "Reset timer" }));
    expect(screen.getByRole("timer").textContent).toBe("0:00");
  });

  it("waits for the deck's first report", () => {
    render(<DesignPresenterPanel mode="light" src={SRC} deck={null} slides={[]} onGo={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toBe("…");
  });
});

describe("DesignPresentBar presenter toggle", () => {
  const bar = (presenter?: { on: boolean; onToggle: () => void }) => (
    <DesignPresentBar
      mode="light"
      title="Deck"
      position={1}
      count={1}
      onStep={vi.fn()}
      onExit={vi.fn()}
      presenter={presenter}
    />
  );

  it("offers the presenter view for a deck page only", () => {
    const onToggle = vi.fn();
    const view = render(bar({ on: false, onToggle }));
    const toggle = screen.getByRole("button", { name: /Presenter view/ });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalled();
    view.rerender(bar({ on: true, onToggle }));
    expect(
      screen.getByRole("button", { name: /Presenter view/ }).getAttribute("aria-pressed")
    ).toBe("true");
    view.rerender(bar());
    expect(screen.queryByRole("button", { name: /Presenter view/ })).toBeNull();
  });
});
