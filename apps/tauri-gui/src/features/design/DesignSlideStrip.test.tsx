// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DesignDeckSlide } from "../../domain/design-presenter.js";
import { DesignSlideStrip } from "./DesignSlideStrip.js";

afterEach(cleanup);

const slide = (index: number, title: string, selector: string): DesignDeckSlide => ({
  index,
  title,
  notes: "",
  id: "",
  hash: `h${index}`,
  selector
});
const slides = [
  slide(0, "Welcome", "#welcome"),
  slide(1, "Roadmap", "#roadmap"),
  slide(2, "", ""),
  slide(3, "Budget", "#budget")
];

function strip(extra: { onReorder?: (edit: unknown) => void; onGo?: (i: number) => void } = {}) {
  const pictures = { get: () => undefined, request: vi.fn() };
  const view = render(
    <DesignSlideStrip
      mode="light"
      slides={slides}
      current={1}
      pictures={pictures}
      onGo={extra.onGo ?? vi.fn()}
      onReorder={extra.onReorder}
    />
  );
  return { view, pictures };
}

/** A press on `from` that travels into the lower half of `to` and is released there, as a browser reports it. */
function dragOnto(from: Element, to: Element): void {
  fireEvent.pointerDown(from, { button: 0, isPrimary: true, clientX: 10, clientY: 5 });
  fireEvent.pointerMove(to, { clientX: 10, clientY: 30 });
  fireEvent.pointerUp(to, { clientX: 10, clientY: 30 });
  // The browser follows a release with a click on the row under it.
  fireEvent.click(to);
}

describe("DesignSlideStrip", () => {
  it("lists the slides, marks the shown one and goes to a clicked slide", () => {
    const onGo = vi.fn();
    strip({ onGo });
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(4);
    expect(buttons[1]!.getAttribute("aria-current")).toBe("true");
    expect(buttons[0]!.getAttribute("aria-current")).toBeNull();
    expect(buttons[2]!.getAttribute("aria-label")).toBe("Slide 3: Untitled slide");
    fireEvent.click(buttons[3]!);
    expect(onGo).toHaveBeenCalledWith(3);
  });

  it("shows the number beside the thumbnail and keeps the title out of the visible text", () => {
    const { view } = strip();
    const first = screen.getAllByRole("button")[0]!;
    expect(first.textContent).toBe("1");
    expect(first.getAttribute("aria-label")).toBe("Slide 1: Welcome");
    expect(first.getAttribute("title")).toBe("Welcome");
    expect(view.container.textContent).not.toContain("Welcome");
  });

  it("asks for the picture of each row", () => {
    const { pictures } = strip();
    expect(pictures.request).toHaveBeenCalledTimes(4);
  });

  it("moves the focused slide with Alt+Arrow, and plain arrows go to the neighbouring slide", () => {
    const onReorder = vi.fn();
    strip({ onReorder });
    const [first, second] = screen.getAllByRole("button");
    fireEvent.keyDown(second!, { key: "ArrowUp", altKey: true });
    expect(onReorder).toHaveBeenCalledWith({
      kind: "reorder",
      selector: "#roadmap",
      relativeTo: "#welcome",
      position: "before"
    });
    onReorder.mockClear();
    fireEvent.keyDown(first!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(second);
    expect(onReorder).not.toHaveBeenCalled();
    fireEvent.keyDown(second!, { key: "ArrowDown", altKey: true });
    expect(onReorder).not.toHaveBeenCalled();
  });

  it("drags a slide onto another and writes the reorder; a slide without selector stays put", () => {
    const onReorder = vi.fn();
    const { view } = strip({ onReorder });
    const rows = view.container.querySelectorAll("li");
    rows[3]!.getBoundingClientRect = () => ({ top: 0, height: 40 }) as DOMRect;
    dragOnto(rows[2]!, rows[3]!);
    expect(onReorder).not.toHaveBeenCalled();
    dragOnto(rows[0]!, rows[3]!);
    expect(onReorder).toHaveBeenCalledWith({
      kind: "reorder",
      selector: "#welcome",
      relativeTo: "#budget",
      position: "after"
    });
  });

  it("selects with Cmd-click, moves the block by dragging a member, and a plain click ends it", () => {
    const onReorder = vi.fn();
    const onGo = vi.fn();
    const { view } = strip({ onReorder, onGo });
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[0]!, { metaKey: true });
    expect(onGo).not.toHaveBeenCalled();
    expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual([
      "true",
      "true",
      null,
      null
    ]);
    const rows = view.container.querySelectorAll("li");
    rows[3]!.getBoundingClientRect = () => ({ top: 0, height: 40 }) as DOMRect;
    dragOnto(rows[0]!, rows[3]!);
    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith({
      kind: "reorder",
      selector: "#welcome",
      relativeTo: "#budget",
      position: "after",
      with: ["#roadmap"]
    });
    fireEvent.click(buttons[0]!, { shiftKey: true });
    fireEvent.click(buttons[3]!);
    expect(onGo).toHaveBeenCalledWith(3);
    expect(buttons[0]!.getAttribute("aria-pressed")).toBeNull();
  });

  it("does not drag without a way to write", () => {
    const { view } = strip();
    const rows = view.container.querySelectorAll("li");
    rows[3]!.getBoundingClientRect = () => ({ top: 0, height: 40 }) as DOMRect;
    dragOnto(rows[0]!, rows[3]!);
    expect(view.container.querySelector("li[style*='opacity: 0.5']")).toBeNull();
  });

  it("goes to the neighbouring slide with any plain arrow and focuses it", () => {
    const onGo = vi.fn();
    strip({ onGo });
    const [, second, third] = screen.getAllByRole("button");
    fireEvent.keyDown(second!, { key: "ArrowRight" });
    expect(onGo).toHaveBeenLastCalledWith(2);
    expect(document.activeElement).toBe(third);
    fireEvent.keyDown(second!, { key: "ArrowUp" });
    expect(onGo).toHaveBeenLastCalledWith(0);
  });

  it("deletes the focused slide with Delete or Backspace, and the selection as one edit", () => {
    const onReorder = vi.fn();
    strip({ onReorder });
    const [first, second, , fourth] = screen.getAllByRole("button");
    fireEvent.keyDown(second!, { key: "Backspace" });
    expect(onReorder).toHaveBeenLastCalledWith({
      kind: "slides",
      action: "delete",
      selectors: ["#roadmap"]
    });
    fireEvent.click(first!, { metaKey: true });
    fireEvent.click(fourth!, { metaKey: true });
    fireEvent.keyDown(fourth!, { key: "Delete" });
    expect(onReorder).toHaveBeenLastCalledWith({
      kind: "slides",
      action: "delete",
      selectors: ["#welcome", "#roadmap", "#budget"]
    });
  });

  it("offers duplicate and delete in a slide's menu", () => {
    const onReorder = vi.fn();
    strip({ onReorder });
    fireEvent.contextMenu(screen.getAllByRole("button")[0]!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    expect(onReorder).toHaveBeenLastCalledWith({
      kind: "slides",
      action: "duplicate",
      selectors: ["#welcome"]
    });
  });
});
