// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { LiveThoughtWindow, liveThoughtFrame, plainReasoning } from "./LiveThoughtWindow.js";

describe("LiveThoughtWindow", () => {
  it("drops markdown markers and keeps the words", () => {
    expect(plainReasoning("## Plan\n**Check** the `seed` list\n1. first")).toBe(
      "Plan\nCheck the seed list\n1. first"
    );
  });

  it("draws the stream as plain text", () => {
    render(<LiveThoughtWindow mode="light" text={"**Weigh** options"} uiSize={14} lines={8} />);
    expect(screen.getByText("Weigh options")).toBeDefined();
  });

  it("has one line budget per window", () => {
    const { container } = render(
      <LiveThoughtWindow mode="light" text={"a\nb"} uiSize={12} lines={2} />
    );
    expect(container.querySelector('[data-role="thinking-body"]')?.getAttribute("data-lines")).toBe(
      "2"
    );
  });
});

describe("liveThoughtFrame", () => {
  it("grows with the text up to the budget, then scrolls the text inside the frame", () => {
    const max = 200;
    const frames = [0, 20, 100, 200, 240, 900].map((whole) => liveThoughtFrame(whole, max));
    expect(frames.map((f) => f.height)).toEqual([0, 20, 100, 200, 200, 200]);
    expect(frames.map((f) => f.offset)).toEqual([0, 0, 0, 0, -40, -700]);
    expect(frames.map((f) => f.fade)).toEqual([false, false, false, false, true, true]);
  });
});
