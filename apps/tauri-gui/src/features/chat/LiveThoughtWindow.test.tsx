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
    render(<LiveThoughtWindow mode="light" text={"**Weigh** options"} uiSize={14} />);
    expect(screen.getByText("Weigh options")).toBeDefined();
  });

  it("keeps one frame height from the first token to a long thought", () => {
    const height = (text: string): string => {
      const { container, unmount } = render(
        <LiveThoughtWindow mode="light" text={text} uiSize={12} />
      );
      const box = container.querySelector<HTMLElement>('[data-role="thinking-body"]')!;
      const value = box.style.height;
      unmount();
      return value;
    };
    expect(height("a")).toBe(height("line\n".repeat(40)));
    expect(height("a")).not.toBe("0px");
  });
});

describe("liveThoughtFrame", () => {
  it("holds the frame while the text grows, then scrolls the text inside it", () => {
    const max = 200;
    const frames = [0, 20, 100, 200, 240, 900].map((whole) => liveThoughtFrame(whole, max, false));
    expect(new Set(frames.map((f) => f.height))).toEqual(new Set([max]));
    expect(frames.map((f) => f.offset)).toEqual([0, 0, 0, 0, -40, -700]);
    expect(frames.map((f) => f.fade)).toEqual([false, false, false, false, true, true]);
  });

  it("follows the whole text only when opened", () => {
    expect(liveThoughtFrame(900, 200, true)).toEqual({
      height: 900,
      offset: 0,
      clipped: true,
      fade: false
    });
  });
});
